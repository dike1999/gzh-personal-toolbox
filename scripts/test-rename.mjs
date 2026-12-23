import test from 'node:test'
import { strict as assert } from 'node:assert'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { moveDocument, renameBatch } from '../electron/rename/service.ts'

async function sample(t) {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'toolbox-rename-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const from = path.join(dir, 'before.pdf')
  const to = path.join(dir, 'after.pdf')
  await fs.writeFile(from, 'demo')
  return { from, to, dir }
}

test('preview is read only and restore checks identity', async t => {
  const { from, to } = await sample(t)
  const preview = await moveDocument({ from, to }, true)
  assert.ok(preview.stamp)
  assert.equal(await fs.readFile(from, 'utf8'), 'demo')
  const moved = await moveDocument(preview)
  assert.ok(moved.ok)
  const undo = { from: to, to: from, stamp: moved.stamp }
  await fs.writeFile(from, 'keep')
  assert.equal((await moveDocument(undo)).ok, false)
  assert.equal(await fs.readFile(from, 'utf8'), 'keep')
  await fs.unlink(from)
  assert.ok((await moveDocument(undo)).ok)
  assert.ok((await moveDocument(preview)).ok)
  await fs.appendFile(to, 'changed')
  assert.equal((await moveDocument(undo)).ok, false)
  assert.equal(await fs.readFile(to, 'utf8'), 'demochanged')
})

test('collisions, unsupported names, and cross-directory paths do not modify the source', async t => {
  const { from, to, dir } = await sample(t)
  await fs.writeFile(to, 'existing')
  for (const bad of [to, path.join(dir, 'a.exe'), path.join(dir, 'CON.pdf'), path.join(dir, 'sub', 'a.pdf')]) {
    assert.equal((await moveDocument({ from, to: bad })).ok, false)
  }
  assert.equal(await fs.readFile(from, 'utf8'), 'demo')
  assert.equal(await fs.readFile(to, 'utf8'), 'existing')
  assert.equal((await renameBatch([null])).ok, false)
  const result = await renameBatch([{ from, to }, { from, to: path.join(dir, 'ok.pdf') }])
  assert.equal(result.result.failed, 1)
  assert.equal(result.result.renamed, 1)
})

test('directory restore precedes child restore', async t => {
  const { dir } = await sample(t)
  const from = path.join(dir, 'docs')
  const to = path.join(dir, '注册证-20260418-国家示例12345678901-测试')
  await fs.mkdir(from)
  const source = path.join(from, 'a.docx')
  const target = path.join(from, 'b.docx')
  await fs.writeFile(source, 'word')
  const file = await moveDocument({ from: source, to: target })
  const folder = await moveDocument({ from, to, folder: true }, false, true)
  assert.ok(folder.ok)
  assert.ok((await moveDocument({ from: to, to: from, folder: true, stamp: folder.stamp })).ok)
  assert.ok((await moveDocument({ from: target, to: source, stamp: file.stamp })).ok)
  assert.equal(await fs.readFile(source, 'utf8'), 'word')
})
