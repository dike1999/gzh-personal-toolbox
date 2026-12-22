import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PDFDocument, PDFName } from 'pdf-lib'
import { journal } from '../electron/pdf/journal.ts'
import { capacity, PauseGate, schedule } from '../electron/pdf/scheduler.ts'
import { validOptions } from '../electron/pdf/validate.ts'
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
  assert.equal(capacity(1, 8, 8e9, 0), 3)
  assert.equal(capacity(50e6 * 2, 8, 8e9, 0), 1)
  assert.equal(capacity(1, 8, 8e9, 12), 1)
  assert.equal(capacity(1, 8, 1e6, 0), 1)
  const gate = new PauseGate()
  const signal = new AbortController().signal
  gate.set(true)
  let count = 0
  const paused = schedule([1, 2], signal, gate, () => 0, async () => { count++ })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(count, 0)
  gate.set(false)
  await paused
  assert.equal(count, 2)
  assert.ok(validOptions(watermark, true))
  assert.ok(!validOptions({ ...watermark, layout: { mode: 'tile', rows: 9999, cols: 1 } }, true))
  assert.ok(!validOptions({ ...watermark, watermark: { ...watermark.watermark, opacity: NaN } }, true))
  await assert.rejects(commitPdf(plain, path.join(dir, 'bad-count.pdf'), bytes, 99, () => {}), /页数/)
  const damaged = path.join(dir, 'damaged.pdf')
  await fs.writeFile(damaged, 'bad')
  const protectedFile = path.join(dir, 'protected.pdf')
  const protectedDoc = await PDFDocument.create()
  protectedDoc.addPage()
  protectedDoc.context.trailerInfo.Encrypt = protectedDoc.context.register(protectedDoc.context.obj({ Filter: 'Standard' }))
  await fs.writeFile(protectedFile, await protectedDoc.save({ useObjectStreams: false }))
  const second = path.join(dir, 'other', 'a.pdf')
  await fs.mkdir(path.dirname(second))
  await fs.writeFile(second, bytes)
  const log = journal(path.join(dir, 'pending'), 'print')
  let plans
  const progress = []
  const mixed = await runPdfBatch([plain, second, damaged, protectedFile, signed], options, {
    signal, progress: p => progress.push(p),
    confirm: async (_, count, signed, risks) => {
      assert.equal(count, 3)
      assert.equal(signed.length, 1)
      assert.deepEqual(risks.collisions, [
        'a.pdf → a-copy_2.pdf', 'a.pdf → a-copy_3.pdf', 'signed.pdf → signed-copy_1.pdf',
      ])
      assert.deepEqual(risks.errors.map(row => row.code).sort(), ['encrypted', 'invalid'])
      return { approved: true, backup: false }
    },
    checkpoint: async entries => { plans = entries; await log.start(entries, options) },
  })
  assert.equal(mixed.succeeded, 3)
  assert.equal(mixed.failed, 2)
  assert.notEqual(mixed.items[0].outputPath, mixed.items[1].outputPath)
  assert.equal(mixed.items[1].verifiedPages, 1)
  assert.ok(progress.some(p => p.etaSeconds !== undefined))
  await log.completed(plans[0])
  const interrupted = await log.read()
  assert.equal(interrupted.conflicts.length, 2)
  assert.equal(interrupted.pending.length, 0)
  await fs.unlink(plans[1].output)
  const pending = await log.read()
  assert.deepEqual(pending.pending.map(p => p.input), [second])
  await fs.writeFile(second, bytes)
  assert.equal((await log.read()).pending.length, 0)
  await log.clear()
  assert.equal(await log.read(), null)
  const tempOut = path.join(dir, 'destination')
  await fs.mkdir(tempOut)
  const source = await fileVersion(plain)
  await log.start([{ input: plain, output: '', source, signed: false, pages: 0 }], { ...options, outputDir: tempOut })
  assert.equal((await log.read()).summary.pending, 1)
  await fs.rename(tempOut, tempOut + '-old')
  await fs.mkdir(tempOut)
  assert.equal((await log.read()).summary.skipped, 1)
  await log.clear()
  console.log('PASS: signature, encryption, damage, collision, recovery, pause, adaptive limits, verification')
} finally {
  await fs.rm(dir, { recursive: true, force: true })
}
