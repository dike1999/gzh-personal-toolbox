import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import {
  clearCompareRunsFile,
  restoreCompareRunFile,
  saveCompareRunFile,
} from '../electron/compare/runStore.ts'
import {
  consumeCompareRestore,
  requestCompareRestore,
  subscribeCompareRestore,
} from '../src/lib/compareTaskRestore.ts'

async function setup(t) {
  const dir = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'gzh-compare-runs-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const fileA = path.join(dir, 'a.pdf')
  const fileB = path.join(dir, 'b.pdf')
  await fs.writeFile(fileA, '%PDF-1.4 A')
  await fs.writeFile(fileB, '%PDF-1.4 B')
  const store = path.join(dir, 'history', 'compare-runs.json')
  const granted = new Set([fileA, fileB])
  const authorize = async (filePath) => {
    if (!granted.has(filePath)) return null
    return fs.realpath(filePath).catch(() => null)
  }
  return { dir, fileA, fileB, store, authorize, granted }
}

async function makeRun(id, fileA, fileB, overrides = {}) {
  const stamp = async (file) => {
    const data = await fs.readFile(file)
    return { path: file, name: path.basename(file), size: data.length, pageCount: 1, sha256: createHash('sha256').update(data).digest('hex') }
  }
  return {
    id,
    at: Date.now(),
    files: {
      a: await stamp(fileA),
      b: await stamp(fileB),
    },
    result: { pageCount: 1, diffs: [{ id: 'd1', aText: '旧值', bText: '新值' }], pageDiffCounts: [1] },
    review: { reviewedIds: ['d1'], roleOverrides: [['d1', true]], suppressFixedSymbolDiffs: true },
    ...overrides,
  }
}

test('saves and restores an authorized comparison snapshot', async t => {
  const { fileA, fileB, store, authorize } = await setup(t)
  const run = await makeRun('run-abcdef', fileA, fileB)
  assert.deepEqual(await saveCompareRunFile(store, run, authorize), { ok: true })

  const restored = await restoreCompareRunFile(store, 'run-abcdef')
  assert.equal(restored.ok, true)
  assert.equal(restored.run.id, run.id)
  assert.deepEqual(restored.run.files, run.files)
  assert.deepEqual(restored.run.result, run.result)
  assert.deepEqual(restored.run.review, run.review)
  assert.equal('canonical' in restored.run, false)
  assert.equal(Buffer.from(restored.bytesA).toString(), '%PDF-1.4 A')
  assert.equal(Buffer.from(restored.bytesB).toString(), '%PDF-1.4 B')
})

test('rejects unapproved paths and invalid snapshots', async t => {
  const { dir, fileA, fileB, store, authorize } = await setup(t)
  const outside = path.join(dir, 'outside.pdf')
  await fs.writeFile(outside, '%PDF-1.4 X')
  const unapproved = await makeRun('run-outside', outside, fileB)
  assert.equal((await saveCompareRunFile(store, unapproved, authorize)).ok, false)

  const badId = await makeRun('x', fileA, fileB)
  assert.equal((await saveCompareRunFile(store, badId, authorize)).ok, false)

  const badTime = await makeRun('run-badtime', fileA, fileB, { at: 0 })
  assert.equal((await saveCompareRunFile(store, badTime, authorize)).ok, false)

  const badResult = await makeRun('run-badres', fileA, fileB, { result: { pageCount: 1 } })
  assert.equal((await saveCompareRunFile(store, badResult, authorize)).ok, false)
  await assert.rejects(fs.access(store))
})

test('rejects oversized results', async t => {
  const { fileA, fileB, store, authorize } = await setup(t)
  const huge = await makeRun('run-huge', fileA, fileB, {
    result: { pageCount: 1, diffs: [{ id: 'd1', aText: 'x'.repeat(3_000_000), bText: '' }] },
  })
  const saved = await saveCompareRunFile(store, huge, authorize)
  assert.equal(saved.ok, false)
  assert.match(saved.message, /过大/)
  await assert.rejects(fs.access(store))
})

test('restores results but reports missing or changed source files', async t => {
  const { dir, fileA, fileB, store, authorize } = await setup(t)
  await saveCompareRunFile(store, await makeRun('run-missing', fileA, fileB), authorize)
  await fs.rm(fileA)
  const missing = await restoreCompareRunFile(store, 'run-missing')
  assert.equal(missing.ok, true)
  assert.deepEqual(missing.missing, ['A'])
  assert.equal(missing.bytesA, undefined)
  assert.equal(Buffer.from(missing.bytesB).toString(), '%PDF-1.4 B')

  await fs.writeFile(fileA, '%PDF-1.4 A-changed')
  const changed = await restoreCompareRunFile(store, 'run-missing')
  assert.equal(changed.ok, true)
  assert.deepEqual(changed.missing, ['A'])

  await fs.writeFile(fileA, '%PDF-1.4 A')
  const other = path.join(dir, 'other.pdf')
  await fs.writeFile(other, '%PDF-1.4 A')
  await fs.rm(fileA)
  await fs.symlink(other, fileA)
  const linked = await restoreCompareRunFile(store, 'run-missing')
  assert.equal(linked.ok, true)
  assert.deepEqual(linked.missing, ['A'])
})

test('同大小 PDF 内容变化后只恢复旧差异，不返回替换版', async t => {
  const { fileA, fileB, store, authorize } = await setup(t)
  const run = await makeRun('run-samesize', fileA, fileB)
  // Save the stamp for the bytes used for comparison, not the file at the time of saving.
  await fs.writeFile(fileA, '%PDF-1.4 Z')
  assert.equal((await saveCompareRunFile(store, run, authorize)).ok, true)
  const restored = await restoreCompareRunFile(store, run.id)
  assert.deepEqual(restored.run.result, run.result)
  assert.deepEqual(restored.missing, ['A'])
  assert.equal(restored.bytesA, undefined)
  assert.equal(Buffer.from(restored.bytesB).toString(), '%PDF-1.4 B')
})

test('未记录指纹的旧快照保留报告，但不加载未核验的 PDF', async t => {
  const { fileA, fileB, store, authorize } = await setup(t)
  const run = await makeRun('run-legacy', fileA, fileB)
  delete run.files.a.sha256
  delete run.files.b.sha256
  assert.equal((await saveCompareRunFile(store, run, authorize)).ok, false)
  await fs.mkdir(path.dirname(store), { recursive: true })
  await fs.writeFile(store, JSON.stringify([{ ...run, canonical: { a: fileA, b: fileB } }]))
  const restored = await restoreCompareRunFile(store, run.id)
  assert.equal(restored.ok, true)
  assert.deepEqual(restored.run.result, run.result)
  assert.deepEqual(restored.missing, ['A', 'B'])
  assert.equal(restored.bytesA, undefined)
  assert.equal(restored.bytesB, undefined)
})

test('keeps only the newest thirty snapshots', async t => {
  const { fileA, fileB, store, authorize } = await setup(t)
  for (let index = 0; index < 35; index += 1) {
    const id = `run-${String(index).padStart(6, '0')}`
    assert.deepEqual(await saveCompareRunFile(store, await makeRun(id, fileA, fileB), authorize), { ok: true })
  }
  const stored = JSON.parse(await fs.readFile(store, 'utf8'))
  assert.equal(stored.length, 30)
  assert.equal((await restoreCompareRunFile(store, 'run-000000')).ok, false)
  assert.equal((await restoreCompareRunFile(store, 'run-000034')).ok, true)
})

test('clears all snapshots', async t => {
  const { fileA, fileB, store, authorize } = await setup(t)
  await saveCompareRunFile(store, await makeRun('run-clear', fileA, fileB), authorize)
  await clearCompareRunsFile(store)
  const restored = await restoreCompareRunFile(store, 'run-clear')
  assert.equal(restored.ok, false)
  assert.match(restored.message, /不存在或已清理/)
})

test('restore bridge keeps a pending request until consumed', () => {
  assert.equal(consumeCompareRestore(), null)
  requestCompareRestore('run-pending')
  assert.equal(consumeCompareRestore(), 'run-pending')
  assert.equal(consumeCompareRestore(), null)

  const seen = []
  const unsubscribe = subscribeCompareRestore((id) => seen.push(id))
  requestCompareRestore('run-live')
  unsubscribe()
  requestCompareRestore('run-later')
  assert.deepEqual(seen, ['run-live'])
  assert.equal(consumeCompareRestore(), 'run-later')
})
