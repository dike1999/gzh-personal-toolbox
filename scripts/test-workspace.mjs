import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Excel from 'exceljs'
import { atomicSave, findSummary, localTarget } from '../electron/localTools/output.ts'
import { mergeFiles } from '../src/hooks/useFileQueue.ts'

async function workspace(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'toolbox-test-'))
  t.after(() => fs.rm(directory, { recursive: true, force: true }))
  return directory
}

test('仅使用当天汇总，忽略历史 Excel 和目录', async t => {
  const dir = await workspace(t)
  const date = new Date(2026, 11, 2)
  const pattern = '日报{date}.xlsx'
  const lookup = () => findSummary(dir, pattern, date)
  await fs.writeFile(path.join(dir, '日报20261201.xlsx'), 'old')
  assert.deepEqual(await lookup(), { canceled: true, path: '' })
  const target = path.join(dir, '日报20261202.xlsx')
  await fs.writeFile(target, 'today')
  assert.deepEqual(await lookup(), { canceled: false, path: target })
  await assert.rejects(findSummary(dir, '../日报{date}.xlsx', date))
  await assert.rejects(findSummary(dir, '日报.xlsx', date))
})

test('写出中断不覆盖原件，不遗留临时文件', async t => {
  const dir = await workspace(t)
  const file = localTarget(dir, 'out.xlsx')
  await fs.writeFile(file, 'original')
  await assert.rejects(atomicSave(file, async temp => {
    await fs.writeFile(temp, 'incomplete')
    throw new Error('interrupt')
  }))
  assert.equal(await fs.readFile(file, 'utf8'), 'original')
  assert.deepEqual(await fs.readdir(dir), ['out.xlsx'])
})

test('原表与备份可分别打开', async t => {
  const dir = await workspace(t)
  const file = localTarget(dir, 'out.xlsx')
  const book = new Excel.Workbook()
  const sheet = book.addWorksheet('测试')
  sheet.addRow(['before'])
  await book.xlsx.writeFile(file)
  sheet.getCell('A1').value = 'after'
  await atomicSave(file, temp => book.xlsx.writeFile(temp), true)
  const files = await fs.readdir(dir)
  assert.equal(files.length, 2)
  for (const item of files) {
    const copy = new Excel.Workbook()
    await copy.xlsx.readFile(path.join(dir, item))
    assert.equal(copy.worksheets[0].getCell('A1').value, item === 'out.xlsx' ? 'after' : 'before')
  }
})

test('导入按路径去重，保留同名不同目录的文件与既有状态', () => {
  const a = { path: 'C:\\docs\\A.pdf', selected: false }
  const b = { path: 'c:\\docs\\a.pdf' }
  const c = { path: 'C:\\tmp\\A.pdf' }
  assert.deepEqual(mergeFiles([a], [b, c, c]), [a, c])
})
