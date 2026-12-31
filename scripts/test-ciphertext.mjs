import assert from 'node:assert/strict'
import { test } from 'node:test'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { registerHooks } from 'node:module'
import { PDFDocument } from 'pdf-lib'
import {
  processPages,
  resolvePreviewPages,
  resolveWindow,
  checkCancelled,
  mergeFilePreview,
} from '../src/pages/ciphertext/lib/batch.ts'
import { assembleCiphertextPdf } from '../electron/ciphertext/assemble.ts'

test('已有标准要求遮盖时仍报告同页未定位的检验结果', async t => {
  const fixture = {
    numPages: 1,
    getPage: async () => ({
      pageNumber: 1,
      getViewport: ({ scale }) => ({ width: 240 * scale, height: 300 * scale }),
      getTextContent: async () => ({ items: [
        { str: '标准要求', width: 40, height: 10, transform: [1, 0, 0, 1, 60, 250] },
        { str: '这里是用于验证两项遮盖分别判断的合成表格正文', width: 100, height: 10, transform: [1, 0, 0, 1, 30, 180] },
      ] }),
      render: () => ({ promise: Promise.resolve() }),
      cleanup: () => {},
    }),
    destroy: async () => {},
  }
  const previous = globalThis.document
  globalThis.ciphertextPdfFixture = fixture
  globalThis.document = { createElement: () => ({
    getContext: () => ({
      fillRect() {}, drawImage() {},
      getImageData: (_, __, width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) }),
    }),
    toBlob: (callback) => callback(new Blob([new Uint8Array(1)])),
  }) }
  t.after(() => {
    delete globalThis.ciphertextPdfFixture
    if (previous === undefined) delete globalThis.document
    else globalThis.document = previous
  })
  const processorUrl = new URL('../src/pages/ciphertext/lib/processor.ts', import.meta.url)
  const mocks = new Map([
    ['pdfjs-dist', 'export const GlobalWorkerOptions = {}; export const getDocument = () => ({ promise: Promise.resolve(globalThis.ciphertextPdfFixture) });'],
    ['pdfjs-dist/build/pdf.worker.min.mjs?url', 'export default "";'],
    ['../../../lib/ocr', 'export const recognizeImage = () => { throw Error("unexpected OCR"); };'],
  ])
  const hook = registerHooks({ resolve(specifier, context, nextResolve) {
    if (context.parentURL === processorUrl.href) {
      if (mocks.has(specifier)) return { url: 'data:text/javascript,' + encodeURIComponent(mocks.get(specifier)), shortCircuit: true }
      if (specifier === './batch') return nextResolve('./batch.ts', context)
    }
    return nextResolve(specifier, context)
  } })
  const { processPdf } = await import(processorUrl.href).finally(() => hook.deregister())
  const options = { standardColumn: true, resultNumbers: true, ocr: false, ratio: 0.5, pageRange: { start: 1, end: 1 } }
  const run = (patch) => processPdf(new Uint8Array(1), { ...options, ...patch })
  const partial = await run({})
  assert.equal(partial.updates.length, 1)
  assert.equal(partial.pages[0].page, 1)
  assert.equal(partial.pages[0].modified, true)
  assert.deepEqual(partial.pages[0].reviewItems, ['检验结果'])
  assert.match(partial.pages[0].note, /待复核：检验结果/)
  const noOutput = await run({ standardColumn: false })
  assert.equal(noOutput.updates.length, 0)
  assert.deepEqual(noOutput.pages[0].reviewItems, ['检验结果'])
  assert.equal((await run({ resultNumbers: false })).pages[0].reviewItems, undefined)
  const manual = await run({ manualRects: { 1: [{ x0: 15, y0: 15, x1: 25, y1: 25 }] } })
  assert.match(manual.pages[0].note, /追加手动矩形/)
  assert.deepEqual(manual.pages[0].reviewItems, ['检验结果'])
})

test('cancellation discards the entire uncommitted PDF, including the final page', async () => {
  for (const stopAfter of [0, 1, 3]) {
    const calls = []
    await assert.rejects(processPages(3, async page => {
      calls.push(page)
      return page
    }, () => calls.length === stopAfter), { name: 'AbortError' })
    assert.equal(calls.length, stopAfter)
  }
  assert.throws(() => checkCancelled(() => true), { name: 'AbortError' })
  assert.deepEqual(await processPages(2, async page => page), [1, 2])
})

test('page failures stop processing the file', async () => {
  const visited = []
  await assert.rejects(processPages(3, async page => {
    visited.push(page)
    if (page === 2) throw new Error('OCR error')
    return page
  }), /OCR error/)
  assert.deepEqual(visited, [1, 2])
})

test('explicit bounds, per-file stamp detection, and invalid ranges', () => {
  assert.deepEqual(resolveWindow(8, 3), { start: 4, end: 8 })
  assert.deepEqual(resolveWindow(5, null, 0, 3), { start: 1, end: 3 })
  assert.deepEqual(resolveWindow(3, 2, 1, 5), { start: 1, end: 3 })
  assert.throws(() => resolveWindow(8, 2, 7, 4))
  assert.throws(() => resolveWindow(8, null, 1.5, 4))
})

test('preview page selection keeps the default window, focused page, and merged pages', () => {
  assert.deepEqual(resolvePreviewPages(8, 4, 8, 4), [4, 5, 6, 7])
  assert.deepEqual(resolvePreviewPages(8, 5, 8, 4), [5, 6, 7, 8])
  assert.deepEqual(resolvePreviewPages(8, 5, 8, 4, 3), [3])
  assert.deepEqual(resolvePreviewPages(8, 5, 8, 4, undefined, [7, 3, 3, 9, 0]), [3, 7])
})

test('file previews retain all 11 files and only evict after the 20th', () => {
  const file = (number, pages = [1]) => ({
    filePath: `report-${number}.pdf`,
    pages: pages.map(page => ({ page, dataUrl: `image-${page}`, width: 100, height: 100 })),
  })
  const files = Array.from({ length: 21 }, (_, i) => file(i + 1))
  const firstEleven = files.slice(0, 11).reduce((current, item) => mergeFilePreview(current, item), [])
  assert.deepEqual(firstEleven, files.slice(0, 11))
  const firstTwenty = files.slice(11, 20).reduce((current, item) => mergeFilePreview(current, item), firstEleven)
  assert.deepEqual(firstTwenty, files.slice(0, 20))
  const refreshed = mergeFilePreview(firstTwenty, file(1, [3, 1]), true)
  assert.deepEqual(refreshed[0].pages.map(page => page.page), [1, 3])
  assert.deepEqual(refreshed.slice(1), firstTwenty.slice(1))
  assert.deepEqual(mergeFilePreview(refreshed, files[20]), files.slice(1))
})

test('atomic publication retains source + previous outputs and rejects invalid updates', async t => {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'toolbox-cipher-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const source = path.join(dir, 'source.pdf')
  const doc = await PDFDocument.create()
  doc.addPage([100, 100])
  doc.addPage([150, 150])
  const bytes = await doc.save()
  await fs.writeFile(source, bytes)
  const old = path.join(dir, 'source-safe.pdf')
  await fs.writeFile(old, bytes)
  // Synthetic, 1x1 monochrome JPEG.
  const jpeg = new Uint8Array(Buffer.from(
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==',
    'base64',
  ))
  const page = { index: 0, width: 100, height: 100, jpeg }
  const write = pages => assembleCiphertextPdf(source, pages, '-safe')
  for (const bad of [[], [page, page], [{ ...page, index: 2 }], [{ ...page, width: NaN }]]) {
    await assert.rejects(write(bad))
  }
  const outputs = await Promise.all([write([page]), write([page])])
  assert.equal(new Set(outputs.map(item => item.outputPath)).size, 2)
  for (const item of outputs) {
    const result = await PDFDocument.load(await fs.readFile(item.outputPath))
    assert.equal(result.getPageCount(), 2)
    assert.equal(result.getPage(0).getWidth(), 100)
    assert.equal(result.getPage(1).getWidth(), 150)
  }
  assert.deepEqual(new Uint8Array(await fs.readFile(source)), bytes)
  assert.deepEqual(new Uint8Array(await fs.readFile(old)), bytes)
  assert.equal((await fs.readdir(dir)).length, 4)
})
