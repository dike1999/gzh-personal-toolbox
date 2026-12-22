import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { _electron as electron } from 'playwright-core'
import { PDFDocument } from 'pdf-lib'

const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'gzh-smoke-'))
const profile = path.join(root, 'profile')
const input = path.join(root, 'sample.pdf')
const doc = await PDFDocument.create()
doc.addPage().drawText('GZH sample')
const bytes = await doc.save()
await fs.writeFile(input, bytes)
async function closeTestWindow(application) {
  if (!application) return
  const process = application.process()
  const exited = new Promise(resolve => {
    if (process.exitCode != null || process.signalCode != null) resolve()
    else process.once('exit', resolve)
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
  page.setDefaultTimeout(7000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const ui = selector => page.locator(selector)
  await ui('.vp-empty').waitFor()
  assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), profile)

  page.setDefaultTimeout(25000)
  const entry = (await fs.readdir('dist/assets')).find(name => /^ocr\.worker-.*\.js$/.test(name))
  assert.ok(entry)
  const words = await page.evaluate(async entry => {
    const assets = await Promise.all(['det', 'rec', 'dict'].map(key => window.ciphertextApi.readOcrAsset(key)))
    const worker = new Worker(new URL('./assets/' + entry, location.href), { type: 'module' })
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 240
    const c = canvas.getContext('2d')
    c.fillStyle = 'white'
    c.fillRect(0, 0, 640, 240)
    c.fillStyle = 'black'
    c.font = '42px sans-serif'
    c.fillText('测试报告 2026', 45, 110)
    try {
      return await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('OCR timeout')), 60000)
        worker.onmessage = e => {
          clearTimeout(timeout)
          resolve(e.data)
        }
        worker.onerror = e => reject(new Error(e.message))
        worker.postMessage({ assets, data: c.getImageData(0,0,640,240).data, width:640, height:240 })
      })
    } finally {
      worker.terminate()
    }
  }, entry)
  assert.match(JSON.stringify(words), /2026/)
  assert.match(JSON.stringify(words), /测试|报告/)
  console.log('PASS: offline OCR worker with synthetic Chinese image')

  const samples = path.join(root, 'queue')
  const out = path.join(root, 'output')
  await fs.mkdir(samples)
  await fs.mkdir(out)
  for (let i = 0; i < 2000; i += 50) {
    await Promise.all(Array.from({ length: 50 }, (_, j) =>
      fs.writeFile(path.join(samples, 'report-' + String(i + j).padStart(4, '0') + '.pdf'), bytes)))
  }
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
  }, samples)
  await ui('.vp-import button:last-child').click()
  await ui('.pdf-queue ul li button').first().waitFor()
  assert.ok(await ui('.pdf-queue ul li').count() < 40)
  if (process.argv.includes('--screenshot')) {
    await page.waitForTimeout(4000)
    await page.screenshot({ path: '/private/tmp/gzh-large-queue.png', scale: 'css' })
  }
  const rows = ui('.pdf-queue ul')
  await rows.evaluate(el => { el.scrollTop = el.scrollHeight })
  for (const n of [1999, 1998]) await page.getByLabel('选中 report-' + n + '.pdf').check()
  await ui('.vp-field input').fill('selected')
  await ui('.vp-run button').click()
  await ui('.report').waitFor()
  const selected = (await fs.readdir(samples)).filter(file => file.endsWith('-selected.pdf'))
  assert.deepEqual(selected.sort(), ['report-1998-selected.pdf', 'report-1999-selected.pdf'])
  await ui('.report-close').click()
  console.log('PASS: 2000 input files, virtual scrolling to the last row and checked-only processing')

  // Pause an active batch in the UI, run another tool and resume from the task center.
  await ui('.pdf-queue-tools input[type="checkbox"]').check()
  await ui('.pdf-queue-tools input[type="checkbox"]').uncheck()
  await page.locator('.tool-entry').filter({ hasText: '自动打水印' }).click()
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, input)
  await ui('.wm-source .btn-clear').first().click()
  await ui('.wm-page-watermark').first().waitFor()
  await page.locator('.tool-entry').filter({ hasText: '虚拟打印' }).click()
  await ui('.vp-field input').fill('control')
  await ui('.vp-run button').click()
  await ui('.vp-run button[title="暂停任务"]').click()
  await ui('.vp-run button[title="继续任务"]').waitFor()
  await page.locator('.tool-entry').filter({ hasText: '自动打水印' }).click()
  await ui('.wm-foot .btn-primary').click()
  await ui('.wm-result').waitFor()
  assert.match(await ui('.wm-result').innerText(), /已核验 1 页/)
  await ui('.rail-tasks').click()
  await ui('.task-center button[title="继续任务"]').click()
  await ui('.task-center button[title="暂停任务"]').waitFor()
  await ui('.task-center button[title="取消任务"]').click()
  await page.keyboard.press('Escape')
  await page.locator('.tool-entry').filter({ hasText: '虚拟打印' }).click()
  await ui('.report').waitFor()
  assert.match(await ui('.report-title').innerText(), /取消/)
  await ui('.report-close').click()
  await page.waitForFunction(async () => !!await window.pdfApi.recovery('print'))
  await page.evaluate(() => window.pdfApi.discardRecovery('print'))
  console.log('PASS: task center pause, watermark verification, resume and cancel')

  const paths = Array.from({ length: 120 }, (_, n) => path.join(samples, 'report-' + String(n).padStart(4, '0') + '.pdf'))
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
  }, out)
  await page.evaluate(() => window.pdfApi.pickOutputDir())
  const opts = { outputDir: out, outputMode: 'suffix', suffix: '-resumed' }
  const unselected = path.join(root, 'unselected.pdf')
  await fs.writeFile(unselected, bytes)
  const refused = await page.evaluate(([input, options]) => window.pdfApi.runBatch([input], options), [unselected, opts])
  assert.equal(refused.ok, false)
  await page.evaluate(([files, options]) => {
    const done = window.pdfApi.onBatchProgress(event => {
      if (event.phase === 'write' && event.done > 0) {
        done()
        void window.pdfApi.pauseBatch('print', true)
        document.body.dataset.paused = 'yes'
      }
    })
    void window.pdfApi.runBatch(files, options)
  }, [paths, opts])
  await page.waitForFunction(() => document.body.dataset.paused)
  await page.waitForTimeout(500)
  const written = await fs.readdir(out)
  assert.ok(written.length > 0 && written.length < paths.length)
  await page.waitForTimeout(300)
  assert.deepEqual(await fs.readdir(out), written)
  await closeTestWindow(app)
  app = await electron.launch({
    args: ['--user-data-dir=' + profile, '.'],
    env: { ...process.env, VITE_DEV_SERVER_URL: '' },
    timeout: 25000,
  })
  const restored = await app.firstWindow()
  restored.setDefaultTimeout(25000)
  await app.evaluate(({dialog}) => {
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: true })
  })
  const recovery = restored.getByTitle('按上次配置继续未完成的文件')
  await recovery.waitFor()
  assert.match(await recovery.innerText(), new RegExp(String(paths.length - written.length)))
  if (process.argv.includes('--screenshot')) {
    await restored.locator('.rail-themes button:nth-child(2)').click()
    await restored.waitForTimeout(550)
    await restored.screenshot({ path: '/private/tmp/gzh-batch-recovery.png', scale: 'css' })
  }
  await recovery.click()
  await restored.locator('.report').waitFor()
  assert.equal((await fs.readdir(out)).length, paths.length)
  assert.equal(await restored.evaluate(() => window.pdfApi.recovery('print')), null)
  assert.deepEqual(errors, [])
  console.log('PASS: IPC denial, pause, process exit and recovery with no duplicates', written.length, '+', paths.length - written.length)
} finally {
  await closeTestWindow(app)
  await fs.rm(root, { recursive: true, force: true, maxRetries: 4 })
}
