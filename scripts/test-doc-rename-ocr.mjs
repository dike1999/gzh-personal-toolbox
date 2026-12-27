import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { _electron as electron } from 'playwright-core'
import { PDFDocument } from 'pdf-lib'

const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'gzh-doc-rename-ocr-'))
const profile = path.join(root, 'profile')
const firstDir = path.join(root, '首次识别')
const secondDir = path.join(root, '取消后恢复')
await fs.mkdir(firstDir, { recursive: true })
await fs.mkdir(secondDir, { recursive: true })

const firstSource = path.join(firstDir, '示例注册证扫描件.pdf')
const cancelledSource = path.join(secondDir, '待重命名扫描件.pdf')
const firstExpected = '注册证-20261222-国械注进20990000001-示例器械甲.pdf'
const recoveredExpected = '注册证-20261223-国械注进20990000002-示例器械乙.pdf'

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

async function waitForLog(page, text, timeout = 30000) {
  await page.waitForFunction(
    (needle) => {
      const log = document.querySelector('.doc-log-area')?.textContent ?? ''
      return log.includes(needle)
    },
    text,
    { timeout },
  )
}

let app
try {
  assert.equal(await fs.stat('dist/ocr/PP-OCRv5_mobile_det_onnx_infer.tar').then(() => true), true)
  assert.equal(await fs.stat('dist/ocr/PP-OCRv5_mobile_rec_onnx_infer.tar').then(() => true), true)
  await assert.rejects(fs.access('dist/tesseract'))
  await assert.rejects(fs.access('public/tesseract'))
  const docChunk = (await fs.readdir('dist/assets')).find((name) => /^DocRenamePage-.*\.js$/.test(name))
  assert.ok(docChunk)
  assert.equal((await fs.readFile(path.join('dist/assets', docChunk), 'utf8')).includes('tesseract'), false)

  app = await electron.launch({
    args: ['--user-data-dir=' + profile, '.'],
    env: { ...process.env, VITE_DEV_SERVER_URL: '' },
    timeout: 25000,
  })
  const page = await app.firstWindow({ timeout: 15000 })
  page.setDefaultTimeout(20000)
  const errors = []
  const requestUrls = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes('[W:onnxruntime:')) {
      errors.push(message.text())
    }
  })
  page.on('request', (request) => requestUrls.push(request.url()))

  async function renderScanPng({ title, rows, tone }) {
    const dataUrl = await page.evaluate(({ title, rows, tone }) => {
      const width = 1785
      const height = 2526
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')
      context.fillStyle = tone
      context.fillRect(0, 0, width, height)
      context.fillStyle = '#111111'
      context.textBaseline = 'top'
      context.textAlign = 'center'
      context.font = 'bold 68px "Songti SC", "STSong", "SimSun", serif'
      context.fillText(title, width / 2, 220)
      context.textAlign = 'left'
      context.font = '54px "Songti SC", "STSong", "SimSun", serif'
      rows.forEach((row, index) => {
        context.fillText(row, 220, 500 + index * 170)
      })
      return canvas.toDataURL('image/png')
    }, { title, rows, tone })
    return Buffer.from(dataUrl.split(',')[1], 'base64')
  }

  async function makeScannedPdf(options) {
    const png = await renderScanPng(options)
    const doc = await PDFDocument.create()
    const image = await doc.embedPng(png)
    const pdfPage = doc.addPage([595, 842])
    pdfPage.drawImage(image, { x: 0, y: 0, width: 595, height: 842 })
    return doc.save()
  }

  await fs.writeFile(firstSource, await makeScannedPdf({
    title: '中华人民共和国医疗器械注册证',
    rows: [
      '注册证编号：国械注进20990000001',
      '产品名称：示例器械甲',
      '批准日期：二〇二六年十二月二十二日',
    ],
    tone: '#ffffff',
  }))
  await fs.writeFile(cancelledSource, await makeScannedPdf({
    title: '中华人民共和国医疗器械注册证',
    rows: [
      '注册证编号：国械注进20990000002',
      '产品名称：示例器械乙',
      '批准日期：二〇二六年十二月二十三日',
    ],
    tone: '#fefefc',
  }))

  await page.locator('.tool-entry').filter({ hasText: '文书重命名' }).click()
  await page.locator('.doc-rename-page').waitFor()

  await app.evaluate(({ dialog }, files) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files })
  }, [firstSource])
  await page.locator('.doc-rename-header .doc-btn-clear').first().click()

  await page.locator('.doc-btn-primary').click()
  await page.locator('.ocr-boot-overlay').waitFor({ state: 'visible', timeout: 30000 })
  await page.locator('.ocr-boot-overlay').waitFor({ state: 'detached', timeout: 60000 })
  await page.locator('.doc-status.is-ok').waitFor({ timeout: 60000 })
  await waitForLog(page, 'OCR 识别第 1/1 页')

  const cells = await page.locator('.doc-grid-row').first().locator('[role="cell"]').allInnerTexts()
  assert.equal(cells[0], '示例注册证扫描件.pdf')
  assert.equal(cells[1], '注册证')
  assert.equal(cells[2], '国械注进20990000001')
  assert.equal(cells[3], '示例器械甲')
  assert.equal(cells[4], '20261222')
  assert.match(cells[6], new RegExp(firstExpected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  assert.equal(cells[7], '成功')
  assert.deepEqual(await fs.readdir(firstDir), [firstExpected])
  console.log('PASS: docRename scanned PDF uses shared PP-OCRv5 and extracts fields')

  await page.getByRole('button', { name: '清空队列', exact: true }).click()
  await app.evaluate(({ dialog }, files) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files })
  }, [cancelledSource])
  await page.locator('.doc-rename-header .doc-btn-clear').first().click()
  await page.locator('.doc-btn-primary').click()
  await waitForLog(page, 'OCR 识别第 1/1 页')
  await page.locator('.doc-btn-stop').click()
  await page.locator('.doc-run-stage').filter({ hasText: '已取消' }).waitFor({ timeout: 30000 })
  assert.equal(await page.locator('.doc-status.is-ok').count(), 0)
  assert.deepEqual(await fs.readdir(secondDir), ['待重命名扫描件.pdf'])
  await page.locator('.ocr-boot-overlay').waitFor({ state: 'detached', timeout: 30000 })

  await page.locator('.doc-btn-primary').click()
  await page.locator('.ocr-boot-overlay').waitFor({ state: 'visible', timeout: 30000 })
  await page.locator('.ocr-boot-overlay').waitFor({ state: 'detached', timeout: 60000 })
  await page.locator('.doc-status.is-ok').waitFor({ timeout: 60000 })
  assert.deepEqual(await fs.readdir(secondDir), [recoveredExpected])
  console.log('PASS: docRename cancels OCR promptly and recovers on rerun')

  assert.equal(requestUrls.some((url) => /tesseract/i.test(url)), false)
  assert.deepEqual(errors, [])
  console.log('PASS: unified OCR has no Tesseract asset requests or build remnants')
} finally {
  await closeTestWindow(app)
  await fs.rm(root, { recursive: true, force: true, maxRetries: 4 })
}
