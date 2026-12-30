import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { _electron as electron } from 'playwright-core'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import ExcelJS from 'exceljs'

const { Workbook } = ExcelJS
const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'gzh-compare-records-'))
const profile = path.join(root, 'profile')
const dirA = path.join(root, '项目A')
const dirB = path.join(root, '项目B')
await fs.mkdir(dirA, { recursive: true })
await fs.mkdir(dirB, { recursive: true })

async function makePdf(lines) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const color = rgb(0, 0, 0)
  const page = doc.addPage([595, 842])
  lines.forEach((line, index) => {
    page.drawText(line, { x: 60, y: 760 - index * 40, size: 12, font, color })
  })
  return doc.save()
}

const a1 = path.join(dirA, '示例申请表 140.pdf')
const b1 = path.join(dirA, '示例申请表20261217.pdf')
const a2 = path.join(dirB, '示例申请表 140.pdf')
const b2 = path.join(dirB, '示例申请表20261218.pdf')
await fs.writeFile(a1, await makePdf(['Code: AAA111', 'Field: Alpha']))
await fs.writeFile(b1, await makePdf(['Code: AAA111', 'Field: Beta']))
await fs.writeFile(a2, await makePdf(['Code: BBB222', 'Field: Gamma']))
await fs.writeFile(b2, await makePdf(['Code: BBB222', 'Field: Delta']))

async function closeTestWindow(application) {
  if (!application) return
  const child = application.process()
  const exited = new Promise((resolve) => {
    if (child.exitCode != null || child.signalCode != null) resolve()
    else child.once('exit', resolve)
  })
  await application.evaluate(({ app }) => app.exit(0)).catch(() => {})
  await exited
}

let app
try {
  app = await electron.launch({
    args: ['--user-data-dir=' + profile, '.'],
    env: { ...process.env, VITE_DEV_SERVER_URL: '' },
    timeout: 25000,
  })
  const page = await app.firstWindow({ timeout: 15000 })
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })

  await page.locator('.tool-entry').filter({ hasText: '文件比对' }).click()
  await page.locator('.cmp-page').waitFor()

  await page.locator('.cmp-toolbar-actions .cmp-btn').filter({ hasText: '开始记录' }).click()
  await page.locator('.cmp-toolbar-actions .cmp-btn').filter({ hasText: '记录中' }).waitFor()

  await app.evaluate(({ dialog }, files) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files })
  }, [a1, b1])
  await page.locator('.cmp-toolbar .cmp-btn-primary').click()
  await page.locator('.cmp-diff-panel').waitFor()
  await page.locator('.cmp-sheet.is-ready').first().waitFor({ timeout: 20000 })
  await page.waitForTimeout(500)

  await page.locator('.cmp-toolbar-actions .cmp-btn').filter({ hasText: '重新比对' }).click()
  await page.waitForTimeout(1200)
  await page.locator('.cmp-sheet.is-ready').first().waitFor({ timeout: 20000 })

  await page.locator('.cmp-toolbar-actions .cmp-btn').filter({ hasText: '比对记录 1' }).click()
  const dialog = page.locator('.cmp-records-dialog')
  await dialog.waitFor({ state: 'visible' })
  assert.equal(await page.locator('.cmp-rec-card').count(), 1)
  assert.equal(await page.locator('.cmp-rec-version').count(), 2)
  assert.match(await page.locator('.cmp-rec-ident').innerText(), /20261217/)
  assert.equal(await page.locator('.cmp-rec-field input').nth(0).inputValue(), '20261217')

  const firstVersion = page.locator('.cmp-rec-version').nth(0)
  await firstVersion.locator('.cmp-rec-best-btn').click()
  assert.match(await firstVersion.locator('.cmp-rec-best-btn').innerText(), /最佳导出版/)
  assert.match(await page.locator('.cmp-rec-export-ver').innerText(), /V1 · 最佳导出版/)

  await page.locator('.cmp-rec-field input').nth(1).fill('MANUALCODE123')
  await page.locator('.cmp-rec-field input').nth(2).fill('国械注进20990000001')
  await page.locator('.cmp-rec-field input').nth(3).fill('示例医疗器械')
  assert.equal(await page.locator('.cmp-rec-source select').inputValue(), 'manual')
  assert.match(await page.locator('.cmp-rec-source em').innerText(), /手动填写/)

  await page.locator('.cmp-records-close').click()
  await dialog.waitFor({ state: 'hidden' })

  await app.evaluate(({ dialog }, files) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files })
  }, [a2, b2])
  await page.locator('.cmp-toolbar .cmp-btn-primary').click()
  await page.waitForTimeout(1200)
  await page.waitForFunction(() => {
    const name = document.querySelector('.cmp-pane.is-b .cmp-pane-name')?.textContent ?? ''
    return name.includes('20261218') && !document.querySelector('.cmp-progress')
  })
  await page.locator('.cmp-sheet.is-ready').first().waitFor({ timeout: 20000 })

  await page.locator('.cmp-toolbar-actions .cmp-btn').filter({ hasText: '比对记录 2' }).click()
  await dialog.waitFor({ state: 'visible' })
  assert.equal(await page.locator('.cmp-rec-card').count(), 2)
  assert.match(await page.locator('.cmp-rec-card').nth(0).innerText(), /项目A/)
  assert.match(await page.locator('.cmp-rec-card').nth(1).innerText(), /项目B/)
  assert.match(await page.locator('.cmp-rec-card').nth(1).innerText(), /20261218/)

  const secondCheck = page.locator('.cmp-rec-card').nth(1).locator('.cmp-rec-check input')
  await secondCheck.uncheck()
  await page.locator('.cmp-records-btn.is-primary').filter({ hasText: '导出 Excel（1 组）' }).waitFor()
  await secondCheck.check()
  await page.locator('.cmp-records-btn.is-primary').filter({ hasText: '导出 Excel（2 组）' }).waitFor()

  const exportPath = path.join(root, '比对结果.xlsx')
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target })
  }, exportPath)
  await page.locator('.cmp-records-btn.is-primary').click()
  await page.locator('.cmp-records-notice.is-ok').waitFor()
  assert.match(await page.locator('.cmp-records-notice.is-ok').innerText(), /比对结果\.xlsx/)

  const workbook = new Workbook()
  await workbook.xlsx.load(await fs.readFile(exportPath))
  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), ['差异明细', '比对汇总'])

  const summary = workbook.getWorksheet('比对汇总')
  const summaryHeaders = summary.getRow(1).values.slice(1)
  assert.equal(summaryHeaders.length, 17)
  assert.equal(summaryHeaders[15], 'OCR 待复核')
  assert.equal(summaryHeaders[16], '勾选待确认')
  assert.equal(summaryHeaders.includes('校验码'), false)
  assert.equal(summary.rowCount, 3)
  const row1 = summary.getRow(2).values.slice(1)
  const row2 = summary.getRow(3).values.slice(1)
  assert.equal(row1[0], 1)
  assert.equal(row1[1], 'V1（最佳）')
  assert.equal(row1[3], '示例申请表 140.pdf')
  assert.match(String(row1[4]), /项目A/)
  assert.equal(row1[6], '示例申请表20261217.pdf')
  assert.ok(row1[9] > 0)
  assert.equal(row2[0], 2)
  assert.equal(row2[1], 'V1（最新）')
  assert.equal(row2[3], '示例申请表 140.pdf')
  assert.match(String(row2[4]), /项目B/)
  assert.equal(row2[6], '示例申请表20261218.pdf')

  const detail = workbook.getWorksheet('差异明细')
  const detailHeaders = detail.getRow(1).values.slice(1)
  assert.deepEqual(detailHeaders.slice(-4), ['日期', '校验码', '注册证号', '产品名称'])
  assert.equal(detailHeaders.length, 15)
  const detailRows = []
  for (let rowNumber = 2; rowNumber <= detail.rowCount; rowNumber += 1) {
    detailRows.push({
      values: detail.getRow(rowNumber).values.slice(1),
      file: String(detail.getCell(rowNumber, 6).value ?? ''),
      content: detail.getCell(rowNumber, 9),
      identity: [12, 13, 14, 15].map((col) => String(detail.getCell(rowNumber, col).value ?? '')),
    })
  }
  const combo1Rows = detailRows.filter((row) => row.values[0] === 1)
  const combo2Rows = detailRows.filter((row) => row.values[0] === 2)
  for (const rows of [combo1Rows, combo2Rows]) {
    assert.ok(rows.length > 0)
    assert.equal(rows.length % 2, 0)
    for (let index = 0; index < rows.length; index += 2) {
      assert.equal(rows[index].file, '文件 A')
      assert.equal(rows[index + 1].file, '文件 B')
      assert.deepEqual(rows[index].identity, ['', '', '', ''])
    }
  }
  assert.equal(combo1Rows.length / 2, row1[9])
  assert.equal(combo2Rows.length / 2, row2[9])
  for (const row of combo1Rows.filter((item) => item.file === '文件 B')) {
    assert.deepEqual(row.identity, ['20261217', 'MANUALCODE123', '国械注进20990000001', '示例医疗器械'])
  }
  for (const row of combo2Rows.filter((item) => item.file === '文件 B')) {
    assert.deepEqual(row.identity, ['20261218', '', '', ''])
  }
  const aContent = combo1Rows.filter((row) => row.file === '文件 A').map((row) => row.content)
  const bContent = combo1Rows.filter((row) => row.file === '文件 B').map((row) => row.content)
  assert.ok(aContent.every((cell) => cell.fill?.fgColor?.argb === 'FFFDECEC'))
  assert.ok(bContent.every((cell) => cell.fill?.fgColor?.argb === 'FFEAF7EF'))
  assert.ok(aContent.some((cell) => {
    const runs = cell.value?.richText ?? []
    return runs.some((run) => run.font?.bold && run.font?.color?.argb === 'FFC62828')
  }))
  assert.ok(bContent.some((cell) => {
    const runs = cell.value?.richText ?? []
    return runs.some((run) => run.font?.bold && run.font?.color?.argb === 'FF0F7B4F')
  }))

  assert.deepEqual(errors, [])
  console.log('PASS: compare recording, best version, same-name combos and Excel export')
} finally {
  await closeTestWindow(app)
  await fs.rm(root, { recursive: true, force: true, maxRetries: 4 })
}
