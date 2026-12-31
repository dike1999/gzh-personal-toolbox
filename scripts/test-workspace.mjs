import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { registerHooks } from 'node:module'
import Excel from 'exceljs'
import { atomicSave, findSummary, localTarget } from '../electron/localTools/output.ts'
import { needsSpUploadReview, processSpUploads, readSpUploadNames } from '../electron/localTools/spUpload.ts'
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

test('完整配置先校验并列出替换模块，取消或非法文件不会覆盖旧配置', async t => {
  const dir = await workspace(t)
  const target = path.join(dir, 'sensitive-settings.json')
  const input = path.join(dir, 'import.json')
  const stored = { username: 'example', legacyConfig: { user_profiles: { example: {} } }, raProcess: { summaryHeaders: ['示例'] } }
  const original = JSON.stringify(stored)
  await fs.writeFile(target, original)
  const storeUrl = new URL('../electron/appConfig/store.ts', import.meta.url)
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === 'electron' && context.parentURL === storeUrl.href) {
        return { url: 'data:text/javascript,' + encodeURIComponent(`export const app = { getPath: () => ${JSON.stringify(dir)} }`), shortCircuit: true }
      }
      return nextResolve(specifier, context)
    },
  })
  const { importSettingsFile } = await import(storeUrl.href).finally(() => hook.deregister())
  const untouched = async () => assert.equal(await fs.readFile(target, 'utf8'), original)
  const confirm = async () => assert.fail('非法配置不能进入确认')
  for (const bad of [{ other: true }, [], {}, { legacyConfig: null }, { legacyConfig: { user_profiles: [] } },
    { legacyConfig: stored.legacyConfig, raProcess: { columns: [] } }]) {
    await fs.writeFile(input, JSON.stringify(bad))
    await assert.rejects(importSettingsFile('all', input, confirm), /配置/)
    await untouched()
  }
  const legacyConfig = { user_profiles: { example: { signature_name: '示例' } } }
  await fs.writeFile(input, JSON.stringify({ legacyConfig, other: true }))
  assert.equal(await importSettingsFile('all', input, async modules => {
    assert.deepEqual(modules, ['用户配置'])
    await untouched()
    return false
  }), null)
  await untouched()
  const imported = await importSettingsFile('all', input, async modules => {
    assert.deepEqual(modules, ['用户配置'])
    await untouched()
    return true
  })
  assert.deepEqual(imported.settings, { ...stored, legacyConfig })
  assert.deepEqual(JSON.parse(await fs.readFile(target, 'utf8')), imported.settings)
})

test('SP 上传仅按远端文件确认，未确认项重试只复查、不再次提交', async () => {
  const rows = ['example-a.pdf', 'example-b.pdf'].map((name, i) => ({ row: i + 2, path: `/synthetic/${name}`, name }))
  const observations = [new Set(), new Set([rows[0].name])]
  const once = await processSpUploads(rows, async () => observations.shift(), async (files, markSubmitted) => {
    assert.deepEqual(files, rows)
    markSubmitted()
    // Simulate the dialog disappearing without a per-file result.
  })
  assert.equal(once.get(2), '上传成功')
  assert.equal(needsSpUploadReview(once.get(3)), true)
  const pending = { ...rows[1], priorStatus: once.get(3) }
  const noResubmit = async () => assert.fail('待核对或同名的文件不能重新提交')
  const result = await processSpUploads([pending], async () => new Set(), noResubmit)
  assert.equal(result.get(3), pending.priorStatus)
  const confirmed = await processSpUploads([pending], async () => new Set([pending.name]), noResubmit)
  assert.equal(confirmed.get(3), '上传成功')
  const failed = { ...rows[0], priorStatus: '失败：未进入上传提交步骤' }
  const duplicate = await processSpUploads([failed], async () => new Set([failed.name]), noResubmit)
  assert.match(duplicate.get(2), /^待核对：远端已有同名文件/)
  const unreadable = await processSpUploads([failed], async () => null, noResubmit)
  assert.match(unreadable.get(2), /未重试上传/)
})

test('SP 提交后出错仍可核对部分成功；无远端基线不将同名文件当回执', async () => {
  const file = { row: 2, path: '/synthetic/example.pdf', name: 'example.pdf' }
  const marks = [new Set(), new Set([file.name])]
  const afterSubmit = async (_files, markSubmitted) => {
    markSubmitted()
    throw Error('模拟提交后中断')
  }
  assert.equal((await processSpUploads([file], async () => marks.shift(), afterSubmit)).get(2), '上传成功')
  const uncertain = [null, new Set([file.name])]
  const result = await processSpUploads([file], async () => uncertain.shift(), afterSubmit)
  assert.equal(needsSpUploadReview(result.get(2)), true)
  const failed = await processSpUploads([file], async () => new Set(), async () => { throw Error('提交前中断') })
  assert.match(failed.get(2), /^失败/)
})

test('SP 只读取列表里的精确文件名，上传弹窗和加载中的列表不能作回执', async t => {
  const before = globalThis.document
  const list = {}
  let rows = []
  const drawRow = ({ name = '', header = '', action = false, modal = false } = {}) => ({
    innerText: name,
    closest: (selector) => selector.startsWith('table') ? list : modal ? {} : null,
    getClientRects: () => [1],
    querySelectorAll: (selector) => {
      if (selector.startsWith('th')) return header ? [{ innerText: header }] : []
      if (selector.startsWith('a,')) return action ? [{ innerText: '下载', matches: () => false, getClientRects: () => [1] }] : []
      if (selector.startsWith('td')) return [{ innerText: name, querySelectorAll: () => [] }]
      return []
    },
  })
  globalThis.document = { querySelectorAll: () => rows }
  t.after(() => {
    if (before === undefined) delete globalThis.document
    else globalThis.document = before
  })
  const page = { evaluate: async (inspect, data) => inspect(data) }
  const names = ['example-a.pdf', 'example-b.pdf']
  const header = drawRow({ header: '文件名' })
  rows = [header, drawRow({ name: names[1], action: true, modal: true })]
  assert.equal(await readSpUploadNames(page, names), null)
  rows.push(drawRow({ name: '暂无文件' }))
  assert.deepEqual(await readSpUploadNames(page, names), new Set())
  rows = [header, drawRow({ name: names[0], action: true }), drawRow({ name: names[1] + '.tmp', action: true }),
    drawRow({ name: names[1], action: true, modal: true })]
  assert.deepEqual(await readSpUploadNames(page, names), new Set([names[0]]))
})
