import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron as electron } from 'playwright-core'
import { PDFDocument, rgb } from 'pdf-lib'

const temp = await fs.realpath(os.tmpdir())
const root = await fs.mkdtemp(path.join(temp, 'gzh-viewer-'))
const profile = path.join(root, 'profile')
const portrait = [595, 842]
const landscape = [842, 595]

async function sample(name, sizes) {
  const doc = await PDFDocument.create()
  for (const [width, height] of sizes) {
    const page = doc.addPage([width, height])
    const ink = rgb(0.12, 0.18, 0.31)
    const accent = rgb(0.26, 0.33, 0.77)
    for (const y of [12, height - 24]) {
      page.drawRectangle({ x: 30, y, width: width - 60, height: 12, color: accent })
    }
    page.drawText('Quarterly report', { x: 42, y: height - 88, size: 32, color: ink })
    page.drawText('SAMPLE DOCUMENT    /    PAGE ' + doc.getPageCount(), {
      x: 42, y: 44, size: 11, color: accent,
    })
    for (let y = height - 136; y > 96; y -= 132) {
      page.drawRectangle({ x: 42, y, width: 114, height: 12, color: ink })
      for (let i = 1; i <= 4; i++) {
        page.drawRectangle({ x: 42, y: y - i * 20, width: width - (i === 4 ? 214 : 84),
          height: 6, color: rgb(0.75, 0.78, 0.84) })
      }
    }
  }
  const file = path.join(root, name)
  await fs.writeFile(file, await doc.save())
  return file
}

let app
try {
  const files = [
    await sample('01-report.pdf', [portrait, landscape]),
    await sample('02-chart.pdf', [landscape]),
  ]
  app = await electron.launch({
    args: ['--user-data-dir=' + profile, '.'],
    env: { ...process.env, VITE_DEV_SERVER_URL: '' },
    timeout: 25000,
  })
  const page = await app.firstWindow({ timeout: 15000 })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.locator('.vp-empty').waitFor()
  assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), profile)
  await app.evaluate(({ dialog }, filePaths) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths })
  }, files)
  await page.locator('.tool-entry').filter({ hasText: '自动打水印' }).click()
  await page.getByRole('button', { name: '选择文件', exact: true }).click()
  const viewport = page.locator('.wm-page-scroll')
  const sheet = page.locator('.wm-page-sheet')
  const watermark = page.locator('.wm-page-watermark').first()
  const screenshots = process.argv.includes('--screenshot')
    ? await fs.mkdtemp(path.join(temp, 'gzh-viewer-screenshot-')) : null
  async function capture(label) {
    if (!screenshots) return
    const file = path.join(screenshots, label + '.png')
    await page.screenshot({ path: file, scale: 'css' })
    const windowSize = await page.evaluate(() => [innerWidth, innerHeight])
    console.log(file, { windowSize, viewport: await viewport.boundingBox(), sheet: await sheet.boundingBox() })
  }

  async function checkFit(size) {
    await page.waitForFunction(([w, h]) => {
      const canvas = document.querySelector('canvas.wm-page-image')
      const scroller = document.querySelector('.wm-page-scroll')
      if (!canvas?.width || !scroller || Math.abs(canvas.width / canvas.height - w / h) > 0.01) return false
      const rect = canvas.getBoundingClientRect()
      const area = scroller.getBoundingClientRect()
      if (rect.top < area.top - 1 || rect.left < area.left - 1 ||
        rect.bottom > area.bottom + 1 || rect.right > area.right + 1 ||
        rect.top < 0 || rect.bottom > innerHeight || area.height < innerHeight * 0.55 ||
        Math.abs(rect.width / rect.height - w / h) > 0.01 ||
        rect.height < Math.min(area.height, area.width * h / w) * 0.85) return false
      // Both colored bars must be visible in the actual PDF render.
      const context = canvas.getContext('2d')
      return [18, h - 18].every(y => {
        const [r, , b, a] = context.getImageData(canvas.width / 2, canvas.height * y / h, 1, 1).data
        return a === 255 && b - r > 60
      })
    }, size)
  }

  await checkFit(portrait)
  await watermark.waitFor()
  const measureMark = () => watermark.evaluate(el => [el.src, el.style.width, el.style.top, el.style.left])
  const initialMark = await measureMark()
  const initial = await sheet.boundingBox()
  await capture('portrait')
  const area = await viewport.boundingBox()
  const centerX = Math.round(area.x + area.width / 2)
  const centerY = Math.round(area.y + area.height / 2)
  const pinch = (deltaY, clientX = centerX, clientY = centerY) => viewport.evaluate((el, point) => {
    const wheel = new WheelEvent('wheel', { cancelable: true, bubbles: true, ctrlKey: true,
      ...point })
    el.dispatchEvent(wheel)
    return wheel.defaultPrevented
  }, { clientX, clientY, deltaY })
  for (let i = 0; i < 20; i++) {
    assert.ok(await pinch(-100), 'pinch must not zoom the entire application')
    await page.evaluate(() => new Promise(requestAnimationFrame))
    if (await viewport.evaluate(el => el.scrollWidth > el.clientWidth + 100 && el.scrollHeight > el.clientHeight + 100)) break
  }
  const before = await sheet.boundingBox()
  const x = centerX + 78
  const y = centerY - 95
  assert.ok(await pinch(-20, x, y))
  await page.waitForFunction(h => document.querySelector('.wm-page-sheet').offsetHeight > h + 1, before.height)
  const enlarged = await sheet.boundingBox()
  const dx = enlarged.x + (x - before.x) * enlarged.width / before.width - x
  const dy = enlarged.y + (y - before.y) * enlarged.height / before.height - y
  assert.ok(Math.abs(dx) <= 2 && Math.abs(dy) <= 2, 'pinch drift in pixels: ' + [dx, dy])
  await page.mouse.move(x, y)
  await page.mouse.wheel(32, 64)
  await page.waitForFunction(({ x, y }) => {
    const rect = document.querySelector('.wm-page-sheet').getBoundingClientRect()
    return rect.x < x && rect.y < y
  }, enlarged)
  assert.equal((await sheet.boundingBox()).height, enlarged.height)
  assert.ok(await viewport.evaluate(el => {
    const area = el.getBoundingClientRect()
    const page = el.querySelector('.wm-page-sheet')
    el.scrollTo(0, 0)
    const start = page.getBoundingClientRect()
    el.scrollTo(el.scrollWidth, el.scrollHeight)
    const end = page.getBoundingClientRect()
    return start.top >= area.top - 1 && start.left >= area.left - 1 &&
      end.right <= area.right + 1 && end.bottom <= area.bottom + 1 &&
      el.scrollTop > 0 && el.scrollLeft > 0
  }), 'all four page edges should be reachable')
  assert.deepEqual(await measureMark(), initialMark)
  assert.ok(await pinch(50))
  await page.waitForFunction(h => document.querySelector('.wm-page-sheet').offsetHeight < h - 1, enlarged.height)
  await viewport.dblclick({ position: { x: 68, y: 65 } })
  await checkFit(portrait)
  await page.getByTitle('放大 PDF', { exact: true }).click()
  await page.waitForFunction(h => document.querySelector('.wm-page-sheet').offsetHeight > h + 1, initial.height)
  await page.getByTitle('适应整页', { exact: true }).click()
  await checkFit(portrait)
  await page.locator('.wm-pager button').last().click()
  await checkFit(landscape)
  await page.locator('.wm-pager button').first().click()
  await checkFit(portrait)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 640))
  await page.waitForFunction(() => innerWidth <= 900)
  await checkFit(portrait)
  await capture('narrow')
  await page.locator('.wm-files').click()
  await page.locator('.wm-drawer .pdf-queue').getByText('02-chart.pdf').click()
  await page.locator('.wm-drawer').waitFor({ state: 'hidden' })
  await checkFit(landscape)
  // On macOS the DOM switches before the native window finishes entering fullscreen.
  const win = await app.browserWindow(page)
  const transition = event => win.evaluate((win, name) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Missing native event ' + name)), 8000)
    win.once(name, () => {
      clearTimeout(timer)
      resolve()
    })
  }), event)
  await Promise.all([transition('enter-full-screen'), page.getByTitle('全屏预览').click()])
  await page.getByTitle('退出全屏').waitFor()
  await checkFit(landscape)
  await capture('fullscreen')
  await Promise.all([transition('leave-full-screen'), page.getByTitle('退出全屏').click()])
  await page.getByTitle('全屏预览').waitFor()
  await page.waitForFunction(() => !document.fullscreenElement && innerWidth <= 900)
  await checkFit(landscape)
  assert.deepEqual(errors, [])
  console.log('PASS: PDF pixels, whole-page fit, simulated pinch, scroll, watermark, paging, fullscreen, resize, file switch')
} finally {
  await app?.close()
  await fs.rm(root, { recursive: true, force: true })
}
