import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { _electron as electron } from 'playwright-core'
import { PDFDocument } from 'pdf-lib'

const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'gzh-ocr-tools-'))
const profile = path.join(root, 'profile')
await fs.mkdir(profile, { recursive: true })

const scanA = path.join(root, '扫描件甲.pdf')
const scanB = path.join(root, '扫描件乙.pdf')
const cancelA = path.join(root, '取消扫描甲.pdf')
const cancelB = path.join(root, '取消扫描乙.pdf')
const reportScan = path.join(root, '密文扫描页.pdf')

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
  page.setDefaultTimeout(30000)
  const errors = []
  const requestUrls = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes('[W:onnxruntime:')) {
      errors.push(message.text())
    }
  })
  page.on('request', (request) => requestUrls.push(request.url()))

  async function renderScanPng({ rows, tone, title }) {
    const dataUrl = await page.evaluate(({ rows, tone, title }) => {
      const canvas = document.createElement('canvas')
      canvas.width = 1785
      canvas.height = 2526
      const context = canvas.getContext('2d')
      context.fillStyle = tone
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.fillStyle = '#111111'
      context.textBaseline = 'top'
      context.textAlign = 'center'
      context.font = 'bold 68px "Songti SC", "STSong", "SimSun", serif'
      context.fillText(title, canvas.width / 2, 240)
      context.textAlign = 'left'
      context.font = '54px "Songti SC", "STSong", "SimSun", serif'
      rows.forEach((row, index) => {
        context.fillText(row, 220, 540 + index * 180)
      })
      return canvas.toDataURL('image/png')
    }, { rows, tone, title })
    return Buffer.from(dataUrl.split(',')[1], 'base64')
  }

  async function writeScannedPdf(target, options) {
    const png = await renderScanPng(options)
    const doc = await PDFDocument.create()
    const image = await doc.embedPng(png)
    const pdfPage = doc.addPage([595, 842])
    pdfPage.drawImage(image, { x: 0, y: 0, width: 595, height: 842 })
    await fs.writeFile(target, await doc.save())
  }

  await writeScannedPdf(scanA, {
    title: '示例医疗器械比对样张',
    rows: ['产品名称：示例器械甲', '规格型号：型号A01', '备注：比对文本甲'],
    tone: '#ffffff',
  })
  await writeScannedPdf(scanB, {
    title: '示例医疗器械比对样张',
    rows: ['产品名称：示例器械乙', '规格型号：型号A01', '备注：比对文本乙'],
    tone: '#fefefd',
  })
  await writeScannedPdf(cancelA, {
    title: '示例取消比对样张甲',
    rows: ['产品名称：示例器械丙', '规格型号：型号C01', '备注：取消后恢复甲'],
    tone: '#fdfdfb',
  })
  await writeScannedPdf(cancelB, {
    title: '示例取消比对样张乙',
    rows: ['产品名称：示例器械丁', '规格型号：型号C01', '备注：取消后恢复乙'],
    tone: '#fcfcfa',
  })
  await writeScannedPdf(reportScan, {
    title: '示例检测报告',
    rows: ['标准要求：示例条款一', '技术要求：示例条款二', '备注：密文扫描页'],
    tone: '#fefdfb',
  })

  await page.locator('.tool-entry').filter({ hasText: '文件比对' }).click()
  await page.locator('.cmp-page').waitFor()
  await app.evaluate(({ dialog }, files) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files })
  }, [scanA, scanB])
  await page.locator('.cmp-toolbar .cmp-btn-primary').click()
  await page.locator('.cmp-diff-panel').waitFor({ timeout: 60000 })
  const diffRows = page.locator('.cmp-diff-row')
  assert.ok(await diffRows.count() > 0)
  const diffText = (await page.locator('.cmp-diff-panel').innerText()).replace(/\s+/g, '')
  assert.match(diffText, /示例器械甲|示例器械乙/)
  console.log('PASS: fileCompare OCR extracts and diffs scanned PDFs')

  await app.evaluate(({ dialog }, files) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files })
  }, [cancelA, cancelB])
  await page.locator('.cmp-toolbar .cmp-btn-primary').click()
  await page.waitForFunction(
    () => (document.querySelector('.cmp-progress-head')?.textContent ?? '').includes('识别'),
    { timeout: 30000 },
  )
  await page.locator('.cmp-toolbar .cmp-btn').filter({ hasText: '取消比对' }).click()
  await page.locator('.cmp-viewer-state strong').filter({ hasText: '已取消比对' }).waitFor({ timeout: 30000 })
  assert.equal(await page.locator('.cmp-viewer-error').count(), 0)
  await page.locator('.cmp-empty-action').click()
  await page.locator('.cmp-diff-panel').waitFor({ timeout: 60000 })
  assert.ok(await page.locator('.cmp-diff-row').count() > 0)
  console.log('PASS: fileCompare cancels OCR promptly and recovers on rerun')

  await page.locator('.tool-entry').filter({ hasText: '密文' }).click()
  await page.locator('.cipher-page').waitFor()
  await app.evaluate(({ dialog }, files) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files })
  }, [reportScan])
  await page.locator('.cipher-actions .cipher-btn').first().click()
  await page.locator('.cipher-file').waitFor()
  await page.locator('.cipher-btn').filter({ hasText: '识别预览' }).click()
  await page.locator('.cipher-preview-page img').first().waitFor({ timeout: 60000 })
  const planBadges = await page.locator('.cipher-plan-badges').innerText()
  assert.match(planBadges, /OCR 版/)
  const caption = await page.locator('.cipher-preview-page figcaption').first().innerText()
  assert.equal(caption.includes('OCR 失败'), false)
  const cipherProgress = await page.locator('.cipher-progress').allInnerTexts()
  assert.equal(cipherProgress.some((text) => text.includes('OCR 失败')), false)
  console.log('PASS: ciphertext OCR preview shares PP-OCRv5 without failure')

  assert.equal(requestUrls.some((url) => /tesseract/i.test(url)), false)
  assert.deepEqual(errors, [])
} finally {
  await closeTestWindow(app)
  await fs.rm(root, { recursive: true, force: true, maxRetries: 4 })
}
