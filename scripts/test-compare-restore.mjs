import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { _electron as electron } from 'playwright-core'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'gzh-compare-restore-'))
const profile = path.join(root, 'profile')

async function makePdf({ product, remark, checked }) {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595, 842])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const color = rgb(0, 0, 0)
  const draw = (text, y) => page.drawText(text, { x: 60, y, size: 12, font, color })
  draw(`Product Name: ${product}`, 760)
  draw('Serial Code: AB-123', 720)
  draw(`Remark: ${remark}`, 680)
  draw('Option A', 600)
  page.drawRectangle({ x: 220, y: 596, width: 16, height: 16, borderWidth: 1.2, borderColor: color })
  if (checked) {
    page.drawLine({ start: { x: 223, y: 599 }, end: { x: 233, y: 609 }, thickness: 1.5, color })
    page.drawLine({ start: { x: 223, y: 609 }, end: { x: 233, y: 599 }, thickness: 1.5, color })
  }
  return doc.save()
}

const fileA = path.join(root, '历史申请表 A.pdf')
const fileB = path.join(root, '历史申请表20261228.pdf')
await fs.writeFile(fileA, await makePdf({ product: 'Model X', remark: 'alpha', checked: true }))
await fs.writeFile(fileB, await makePdf({ product: 'Model Y', remark: 'beta', checked: false }))

const runsFile = path.join(profile, 'history', 'compare-runs.json')
const tasksFile = path.join(profile, 'history', 'tasks.json')

async function waitForFile(file, timeout = 10000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    try {
      await fs.access(file)
      return
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }
  throw new Error(`等待文件超时：${path.basename(file)}`)
}

async function closeApp(application) {
  if (!application) return
  const child = application.process()
  const exited = new Promise((resolve) => {
    if (child.exitCode != null || child.signalCode != null) resolve()
    else child.once('exit', resolve)
  })
  await application.evaluate(({ app }) => app.exit(0)).catch(() => {})
  await exited
}

async function launch() {
  const application = await electron.launch({
    args: ['--user-data-dir=' + profile, '.'],
    env: { ...process.env, VITE_DEV_SERVER_URL: '' },
    timeout: 25000,
  })
  const page = await application.firstWindow({ timeout: 15000 })
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  return { application, page, errors }
}

let current
try {
  current = await launch()
  let page = current.page
  await page.locator('.tool-entry').filter({ hasText: '文件比对' }).click()
  await page.locator('.cmp-page').waitFor()
  await current.application.evaluate(({ dialog }, files) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files })
  }, [fileA, fileB])
  await page.locator('.cmp-toolbar .cmp-btn-primary').click()
  await page.locator('.cmp-diff-panel').waitFor()
  await page.locator('.cmp-sheet.is-ready').first().waitFor({ timeout: 20000 })
  const diffCount = await page.locator('.cmp-diff-row').count()
  assert.ok(diffCount >= 2, '首次比对应生成多条差异')
  await waitForFile(runsFile)

  await page.locator('.rail-tasks').click()
  await page.locator('.task-center[open]').waitFor()
  const compareRow = page.locator('.task-center .task-main').filter({ hasText: '文件比对' }).first()
  await compareRow.waitFor()
  assert.equal(await compareRow.locator('.task-restore').innerText(), '可回溯')
  const subtitle = await compareRow.locator('.task-subtitle').innerText()
  assert.match(subtitle, /历史申请表 A\.pdf/)
  assert.match(subtitle, /历史申请表20261228\.pdf/)
  const tasks = JSON.parse(await fs.readFile(tasksFile, 'utf8'))
  assert.ok(tasks.some((item) => item.tool === 'file-compare' && typeof item.ref === 'string' && item.ref.length >= 6))
  const runs = JSON.parse(await fs.readFile(runsFile, 'utf8'))
  assert.equal(runs.length, 1)
  assert.deepEqual(current.errors, [])

  await closeApp(current.application)
  current = null

  current = await launch()
  page = current.page
  await page.locator('.rail-tasks').click()
  await page.locator('.task-center[open]').waitFor()
  const taskRow = page.locator('.task-center .task-main').filter({ hasText: '文件比对' }).first()
  await taskRow.waitFor()
  assert.equal(await taskRow.locator('.task-restore').count(), 1)
  await taskRow.click()

  await page.locator('.cmp-page').waitFor()
  await page.locator('.cmp-diff-panel').waitFor()
  await page.locator('.cmp-sheet.is-ready').first().waitFor({ timeout: 20000 })
  assert.equal(await page.locator('.cmp-diff-row').count(), diffCount)
  assert.equal(await page.locator('.cmp-alert.is-error').count(), 0)
  const names = await page.locator('.cmp-file-card').evaluateAll(
    (cards) => cards.map((card) => card.getAttribute('title')),
  )
  assert.deepEqual(names, ['历史申请表 A.pdf', '历史申请表20261228.pdf'])
  const taskRowsAfterRestore = await page.evaluate(async () => {
    const raw = await window.workspaceApi.getHistory('tasks')
    return JSON.parse(raw).filter((item) => item.tool === 'file-compare').length
  })
  assert.equal(taskRowsAfterRestore, 1, '恢复历史不应新增任务记录')

  await fs.rm(fileB)
  await page.locator('.rail-tasks').click()
  await page.locator('.task-center[open]').waitFor()
  await page.locator('.task-center .task-main').filter({ hasText: '文件比对' }).first().click()
  await page.locator('.cmp-alert.is-error').waitFor()
  assert.match(await page.locator('.cmp-alert.is-error').innerText(), /源文件已移动、删除或变更：B（历史申请表20261228\.pdf）/)
  assert.equal(await page.locator('.cmp-diff-row').count(), diffCount, '源文件缺失时仍展示历史差异清单')
  assert.equal(await page.locator('.cmp-file-card.is-b').getAttribute('title'), '历史申请表20261228.pdf')

  await page.locator('.rail-tasks').click()
  await page.locator('.task-center[open]').waitFor()
  await page.locator('.task-center button[aria-label="清除已结束的任务记录"]').click()
  await page.locator('.task-center').filter({ hasText: '暂无任务记录' }).waitFor()
  const started = Date.now()
  while (Date.now() - started < 5000) {
    try {
      await fs.access(runsFile)
      await new Promise((resolve) => setTimeout(resolve, 100))
    } catch {
      break
    }
  }
  await assert.rejects(fs.access(runsFile))
  assert.deepEqual(current.errors, [])
  console.log('PASS: task center restores compare snapshot across restart, reports missing files, and clears snapshots')
} finally {
  await closeApp(current?.application)
  await fs.rm(root, { recursive: true, force: true, maxRetries: 4 })
}
