import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { _electron as electron } from 'playwright-core'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'gzh-compare-viewer-'))
const profile = path.join(root, 'profile')

async function makePdf(lines) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const color = rgb(0, 0, 0)
  lines.forEach((line, index) => {
    const page = doc.addPage([595, 842])
    page.drawText(`Page ${index + 1}`, { x: 60, y: 760, size: 18, font, color })
    page.drawText(line, { x: 60, y: 700, size: 12, font, color })
  })
  return doc.save()
}

const fileA = path.join(root, 'a.pdf')
const fileB = path.join(root, 'b.pdf')
await fs.writeFile(fileA, await makePdf(['Name: Alpha', 'Remark: Beta', 'Note: Gamma']))
await fs.writeFile(fileB, await makePdf(['Name: Alpha', 'Remark: Beta changed', 'Note: Gamma']))

async function closeTestWindow(application) {
  if (!application) return
  const process = application.process()
  const exited = new Promise((resolve) => {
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
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })

  await page.locator('.tool-entry').filter({ hasText: '文件比对' }).click()
  await page.locator('.cmp-page').waitFor()
  await app.evaluate(({ dialog }, files) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files })
  }, [fileA, fileB])
  await page.locator('.cmp-toolbar .cmp-btn-primary').click()
  await page.locator('.cmp-diff-panel').waitFor()
  await page.locator('.cmp-sheet.is-ready').first().waitFor({ timeout: 20000 })

  assert.equal(await page.locator('.cmp-sheet').count(), 6)
  assert.equal(await page.locator('.cmp-pane.is-a .cmp-sheet').count(), 3)
  assert.equal(await page.locator('.cmp-page-chip').count(), 3)

  const crisp = await page.locator('.cmp-pane.is-a .cmp-sheet').first().evaluate((sheet) => {
    const canvas = sheet.querySelector('canvas')
    return {
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      cssWidth: sheet.clientWidth,
      cssHeight: sheet.clientHeight,
      dpr: window.devicePixelRatio || 1,
    }
  })
  assert.ok(crisp.canvasWidth >= Math.floor(crisp.cssWidth * crisp.dpr) - 2)
  assert.ok(crisp.canvasHeight >= Math.floor(crisp.cssHeight * crisp.dpr) - 2)

  const scrollA = page.locator('.cmp-pane.is-a .cmp-pane-scroll')
  const scrollB = page.locator('.cmp-pane.is-b .cmp-pane-scroll')

  await scrollA.evaluate((el) => el.scrollTo({ top: 600 }))
  await page.waitForTimeout(400)
  const [topA, topB] = await Promise.all([
    scrollA.evaluate((el) => el.scrollTop),
    scrollB.evaluate((el) => el.scrollTop),
  ])
  assert.ok(Math.abs(topA - topB) <= 2)

  await scrollA.evaluate((el) => el.scrollTo({ top: el.scrollHeight }))
  await page.waitForTimeout(500)
  assert.match(await page.locator('.cmp-page-chip.is-active').innerText(), /3/)

  await page.locator('.cmp-sync-toggle').click()
  await scrollA.evaluate((el) => el.scrollTo({ top: 0 }))
  await page.waitForTimeout(400)
  const topBAfterUnsync = await scrollB.evaluate((el) => el.scrollTop)
  assert.ok(topBAfterUnsync > 100)

  await page.locator('.cmp-sync-toggle').click()
  await scrollB.evaluate((el) => el.scrollTo({ top: 300 }))
  await page.waitForFunction(
    () => {
      const scroller = document.querySelector('.cmp-pane.is-a .cmp-pane-scroll')
      return scroller && Math.abs(scroller.scrollTop - 300) <= 2
    },
    { timeout: 2000 },
  )
  const topAAfterSync = await scrollA.evaluate((el) => el.scrollTop)
  assert.ok(Math.abs(topAAfterSync - 300) <= 2)

  await page.locator('.cmp-page-chip').nth(1).click()
  await page.waitForTimeout(600)
  const [chipTopA, chipTopB] = await Promise.all([
    scrollA.evaluate((el) => el.scrollTop),
    scrollB.evaluate((el) => el.scrollTop),
  ])
  assert.ok(Math.abs(chipTopA - chipTopB) <= 2)
  assert.match(await page.locator('.cmp-page-chip.is-active').innerText(), /2/)

  const zoomValue = page.locator('.cmp-zoom-value')
  assert.equal(await zoomValue.innerText(), '100%')
  const innerWidthBefore = await page.evaluate(() => window.innerWidth)
  const paneRect = await scrollA.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
  })
  const zoomX = paneRect.left + paneRect.width / 2
  const zoomY = paneRect.top + paneRect.height / 2

  await scrollA.dispatchEvent('wheel', {
    deltaY: -100,
    clientX: zoomX,
    clientY: zoomY,
    bubbles: true,
    cancelable: true,
  })
  await page.waitForTimeout(150)
  assert.equal(await zoomValue.innerText(), '100%')

  await scrollA.evaluate((el) => {
    const sheet = el.querySelector('.cmp-sheet[data-page="2"]')
    if (!sheet) return
    const scrollerRect = el.getBoundingClientRect()
    const sheetRect = sheet.getBoundingClientRect()
    el.scrollTo({ top: el.scrollTop + sheetRect.top - scrollerRect.top - 20 })
  })
  await page.waitForTimeout(400)
  const anchorBefore = await page.evaluate(({ x, y }) => {
    const scroller = document.querySelector('.cmp-pane.is-a .cmp-pane-scroll')
    const sheet = Array.from(scroller.querySelectorAll('.cmp-sheet')).find((item) => {
      const rect = item.getBoundingClientRect()
      return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
    })
    if (!sheet) return null
    const rect = sheet.getBoundingClientRect()
    return {
      page: sheet.dataset.page,
      u: (x - rect.left) / rect.width,
      v: (y - rect.top) / rect.height,
      width: rect.width,
    }
  }, { x: zoomX, y: zoomY })
  assert.ok(anchorBefore)
  assert.equal(anchorBefore.page, '2')

  await scrollA.dispatchEvent('wheel', {
    deltaY: -80,
    ctrlKey: true,
    clientX: zoomX,
    clientY: zoomY,
    bubbles: true,
    cancelable: true,
  })
  await page.waitForTimeout(500)
  const zoomAfter = Number((await zoomValue.innerText()).replace('%', ''))
  assert.ok(zoomAfter > 100)
  const [widthA, widthB] = await Promise.all([
    page.locator('.cmp-pane.is-a .cmp-sheet').first().evaluate((el) => el.style.width),
    page.locator('.cmp-pane.is-b .cmp-sheet').first().evaluate((el) => el.style.width),
  ])
  assert.equal(widthA, widthB)
  assert.ok(parseFloat(widthA) > 100)
  assert.equal(await page.evaluate(() => window.innerWidth), innerWidthBefore)
  const [zoomTopA, zoomTopB, zoomLeftA, zoomLeftB] = await Promise.all([
    scrollA.evaluate((el) => el.scrollTop),
    scrollB.evaluate((el) => el.scrollTop),
    scrollA.evaluate((el) => el.scrollLeft),
    scrollB.evaluate((el) => el.scrollLeft),
  ])
  assert.ok(Math.abs(zoomTopA - zoomTopB) <= 2)
  assert.ok(Math.abs(zoomLeftA - zoomLeftB) <= 2)
  const anchorAfter = await page.evaluate(({ x, y, pageNo }) => {
    const scroller = document.querySelector('.cmp-pane.is-a .cmp-pane-scroll')
    const sheet = scroller.querySelector(`.cmp-sheet[data-page="${pageNo}"]`)
    if (!sheet) return null
    const rect = sheet.getBoundingClientRect()
    return {
      u: (x - rect.left) / rect.width,
      v: (y - rect.top) / rect.height,
      width: rect.width,
    }
  }, { x: zoomX, y: zoomY, pageNo: anchorBefore.page })
  assert.ok(anchorAfter)
  assert.ok(anchorAfter.width > anchorBefore.width)
  assert.ok(Math.abs(anchorAfter.u - anchorBefore.u) <= 0.04)
  assert.ok(Math.abs(anchorAfter.v - anchorBefore.v) <= 0.04)

  await zoomValue.click()
  await page.waitForTimeout(250)
  assert.equal(await zoomValue.innerText(), '100%')
  const zoomBPoint = await scrollB.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  })
  await scrollB.dispatchEvent('wheel', {
    deltaY: -80,
    metaKey: true,
    clientX: zoomBPoint.x,
    clientY: zoomBPoint.y,
    bubbles: true,
    cancelable: true,
  })
  await page.waitForTimeout(400)
  assert.ok(Number((await zoomValue.innerText()).replace('%', '')) > 100)
  assert.equal(
    await page.locator('.cmp-pane.is-a .cmp-sheet').first().evaluate((el) => el.style.width),
    await page.locator('.cmp-pane.is-b .cmp-sheet').first().evaluate((el) => el.style.width),
  )
  await zoomValue.click()
  await page.waitForTimeout(250)
  assert.equal(await zoomValue.innerText(), '100%')

  await page.mouse.move(zoomX, zoomY)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -100)
  await page.keyboard.up('Control')
  await page.waitForTimeout(400)
  assert.ok(Number((await zoomValue.innerText()).replace('%', '')) > 100)
  assert.equal(await page.evaluate(() => window.innerWidth), innerWidthBefore)
  await zoomValue.click()
  await page.waitForTimeout(250)
  assert.equal(await zoomValue.innerText(), '100%')

  await page.locator('.cmp-page-chip').first().click()
  await page.waitForTimeout(500)
  const calibrateToggle = page.locator('.cmp-calibrate-toggle')
  await calibrateToggle.click()
  await page.waitForTimeout(200)
  const filledBefore = await page.locator('.cmp-filled-region').count()
  assert.ok(filledBefore > 0)
  assert.match(await page.locator('.cmp-calibrate-bar').innerText(), /浅色底 = 填写内容/)
  const filledRegion = page.locator('.cmp-pane.is-a .cmp-sheet[data-page="1"] .cmp-filled-region').first()
  const regionBox = await filledRegion.boundingBox()
  assert.ok(regionBox)
  await page.mouse.move(regionBox.x - 6, regionBox.y - 6)
  await page.mouse.down()
  await page.mouse.move(regionBox.x + regionBox.width + 6, regionBox.y + regionBox.height + 6, { steps: 6 })
  await page.mouse.up()
  await page.waitForTimeout(200)
  assert.match(await page.locator('.cmp-calibrate-bar').innerText(), /命中 1 处/)
  await page.getByRole('button', { name: '设为表单固定' }).click()
  await page.waitForTimeout(300)
  const storedRules = await page.evaluate(() => localStorage.getItem('toolbox.compareFieldCalibration'))
  assert.ok(storedRules)
  const parsedRules = JSON.parse(storedRules)
  assert.equal(parsedRules.length, 1)
  assert.equal(parsedRules[0].role, 'fixed')
  assert.deepEqual(
    Object.keys(parsedRules[0]).sort(),
    ['page', 'pageHeight', 'pageWidth', 'role', 'x0', 'x1', 'y0', 'y1'],
  )
  const filledAfter = await page.locator('.cmp-filled-region').count()
  assert.ok(filledAfter < filledBefore)
  assert.match(await page.locator('.cmp-calibrate-clear').innerText(), /1/)

  await page.locator('.cmp-toolbar-actions .cmp-btn').filter({ hasText: '重新比对' }).click()
  await page.locator('.cmp-diff-panel').waitFor()
  await page.locator('.cmp-sheet.is-ready').first().waitFor({ timeout: 20000 })
  await page.waitForTimeout(300)
  assert.match(await page.locator('.cmp-calibrate-clear').innerText(), /1/)
  assert.equal(await page.locator('.cmp-filled-region').count(), filledAfter)

  await page.locator('.cmp-calibrate-clear').click()
  await page.waitForTimeout(300)
  assert.equal(await page.evaluate(() => localStorage.getItem('toolbox.compareFieldCalibration')), null)
  assert.equal(await page.locator('.cmp-calibrate-clear').count(), 0)
  assert.equal(await page.locator('.cmp-filled-region').count(), filledBefore)
  await calibrateToggle.click()
  await page.waitForTimeout(150)
  assert.equal(await page.locator('.cmp-filled-region').count(), 0)

  assert.deepEqual(errors, [])
  console.log('PASS: continuous pages, synced scrolling, page navigation, wheel/pinch zoom, field calibration and crisp canvas rendering')
} finally {
  await closeTestWindow(app)
  await fs.rm(root, { recursive: true, force: true, maxRetries: 4 })
}
