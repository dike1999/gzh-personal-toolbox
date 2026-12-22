import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PDFDocument, PDFName } from 'pdf-lib'
import { runPdfBatch } from '../electron/pdf/batch.ts'
import { commitPdf, fileVersion } from '../electron/pdf/commit.ts'

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'toolbox-print-'))
const plain = path.join(dir, 'a.pdf')
const signed = path.join(dir, 'signed.pdf')
const invalid = path.join(dir, 'missing.pdf')
const options = { outputMode: 'suffix', suffix: '-copy', outputDir: dir }
const controller = new AbortController()
const events = []
const controls = {
  signal: controller.signal,
  progress: step => events.push(step),
  confirm: async () => ({ approved: true, backup: true }),
}
try {
  const doc = await PDFDocument.create()
  doc.addPage()
  const bytes = Buffer.from(await doc.save())
  await fs.writeFile(plain, bytes)
  doc.catalog.set(PDFName.of('AcroForm'), doc.context.register(doc.context.obj({ SigFlags: 1 })))
  await fs.writeFile(signed, await doc.save())
  const refused = await runPdfBatch([plain, signed], options, {
    ...controls,
    confirm: async (overwrite, count, names) => {
      assert.deepEqual([overwrite, count, names], [false, 2, ['signed.pdf']])
      return { approved: false, backup: false }
    },
  })
  assert.equal(refused.cancelled, 2)
  assert.equal((await fs.readdir(dir)).length, 2)
  const result = await runPdfBatch([plain, signed, plain, invalid], options, controls)
  assert.deepEqual([result.total, result.failed, result.succeeded], [3, 1, 2])
  assert.ok(result.items[1].result.hasSignature)
  assert.equal(result.items[1].result.outputHasSignature, false)
  assert.deepEqual(events.filter(p => p.phase === 'write' && p.currentName).map(p => p.currentName), ['a.pdf', 'signed.pdf'])
  const watermark = {
    ...options, layout: { mode: 'position', position: 'left' }, pageRange: 'all',
    editable: true, customPages: '', watermark: {
      dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2kr0AAAAASUVORK5CYII=',
      widthPt: 100, heightPt: 30, opacity: 0.3, rotation: 0, label: 'test',
    },
  }
  const stamped = await runPdfBatch([plain], watermark, controls)
  assert.equal(stamped.succeeded, 1)
  const stampedDoc = await PDFDocument.load(await fs.readFile(stamped.items[0].outputPath))
  const annotation = stampedDoc.context.lookup(stampedDoc.getPage(0).node.Annots().get(0))
  assert.equal(annotation.get(PDFName.of('Rect')).get(0).asNumber(), 40)
  assert.match(Buffer.from(annotation.lookup(PDFName.of('AP')).lookup(PDFName.of('N')).contents).toString(), /100 0 0 30/)
  const overwrite = { ...options, outputMode: 'overwrite' }
  const guard = { signal: controller.signal, backup: true, source: await fileVersion(plain) }
  await assert.rejects(commitPdf(plain, plain, bytes, 1, () => { throw Error('reject') }, guard), /reject/)
  assert.deepEqual(await fs.readFile(plain), bytes)
  const covered = await runPdfBatch([plain], overwrite, controls)
  assert.deepEqual(await fs.readFile(covered.items[0].backupPath), bytes)
  const stopped = await runPdfBatch([plain, signed], options, {
    ...controls, progress: state => { if (state.phase === 'write') controller.abort() },
  })
  assert.equal(stopped.cancelled, 2)
  assert.equal((await fs.readdir(dir)).filter(name => name.endsWith('.tmp')).length, 0)
  console.log('PDF batch tests passed')
} finally {
  await fs.rm(dir, { recursive: true, force: true })
}
