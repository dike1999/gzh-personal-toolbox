import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { _electron as electron } from 'playwright-core'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'gzh-compare-'))
const profile = path.join(root, 'profile')

async function makePdf({ product, remark, missing = false, extra = false, checked }) {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595, 842])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const color = rgb(0, 0, 0)
  const draw = (text, y) => page.drawText(text, { x: 60, y, size: 12, font, color })
  draw(`Product Name: ${product}`, 760)
  draw('Serial Code: AB-123', 720)
  draw(`Remark: ${remark}`, 680)
  if (missing) draw('Missing Field: Only In A', 640)
  draw('Option A', 600)
  page.drawRectangle({ x: 220, y: 596, width: 16, height: 16, borderWidth: 1.2, borderColor: color })
  if (checked) {
    page.drawLine({ start: { x: 223, y: 599 }, end: { x: 233, y: 609 }, thickness: 1.5, color })
    page.drawLine({ start: { x: 223, y: 609 }, end: { x: 233, y: 599 }, thickness: 1.5, color })
  }
  if (extra) draw('Extra Field: Only In B', 540)
  const paragraph = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.repeat(3)
  const split = product === 'Model X' ? 54 : 46
  draw('Salutation:', 500)
  page.drawText(paragraph.slice(0, split), { x: 60, y: 480, size: 12, font, color })
  page.drawText(paragraph.slice(split), { x: 60, y: 462, size: 12, font, color })
  draw(product === 'Model X' ? 'Fixed Rule A B' : 'Fixed Rule AB', 430)
  return doc.save()
}

const fileA = path.join(root, 'a.pdf')
const fileB = path.join(root, 'b.pdf')
await fs.writeFile(fileA, await makePdf({ product: 'Model X', remark: 'alpha, beta', missing: true, checked: true }))
await fs.writeFile(fileB, await makePdf({ product: 'Model Y', remark: 'alphabeta', extra: true, checked: false }))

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

  const rows = page.locator('.cmp-diff-row')
  assert.equal(await rows.count(), 6)
  const types = await page.locator('.cmp-diff-row .cmp-type').allInnerTexts()
  assert.deepEqual(types.slice().sort(), ['多填', '文字不符', '漏填', '空格符号不符', '空格符号不符', '勾选不符'].sort())
  assert.equal(await page.locator('.cmp-diff-row.is-filled').count(), 5)
  assert.equal(await page.locator('.cmp-diff-row.is-fixed').count(), 1)
  assert.equal(await page.locator('.cmp-suppress-toggle').count(), 1)
  assert.deepEqual(
    await page.locator('.cmp-diff-table thead th').allInnerTexts(),
    ['#', '字段与差异', '内容对比', '疑似原因'],
  )
  const diffScrollHeight = await page.locator('.cmp-diff-scroll').evaluate(
    (el) => el.getBoundingClientRect().height,
  )
  assert.ok(Math.abs(diffScrollHeight - 204) <= 1)
  assert.equal(await page.locator('.cmp-diff-row').first().locator('.cmp-ab-line').count(), 2)
  assert.deepEqual(
    await page.locator('.cmp-diff-row').first().locator('.cmp-ab-tag').allInnerTexts(),
    ['A', 'B'],
  )
  const firstLineXs = await page.locator('.cmp-diff-row').first().locator('.cmp-ab-line .cmp-cell-text').evaluateAll(
    (cells) => cells.map((cell) => cell.getBoundingClientRect().x),
  )
  assert.equal(firstLineXs.length, 2)
  assert.ok(Math.abs(firstLineXs[0] - firstLineXs[1]) <= 0.5)
  assert.ok((await page.locator('.cmp-diff-row .cmp-col-reason').first().getAttribute('title')).length > 0)

  const rowByText = (text) => page.locator('.cmp-diff-row').filter({ hasText: text })
  assert.equal(await rowByText('Product Name').locator('.cmp-span.is-replace').count() > 0, true)
  assert.equal(await rowByText('Remark').locator('.cmp-space-token').count() > 0, true)
  assert.equal(await rowByText('Missing Field').locator('.cmp-span.is-removed').count() > 0, true)
  assert.equal(await rowByText('Extra Field').locator('.cmp-span.is-added').count() > 0, true)
  assert.equal(await page.locator('.cmp-mark.is-checkbox').count(), 2)
  assert.equal(
    await page.locator('.cmp-mark').evaluateAll((marks) =>
      marks.some((mark) => {
        const style = getComputedStyle(mark)
        return parseFloat(style.borderBottomWidth) > 0 || style.boxShadow !== 'none'
      }),
    ),
    false,
  )
  assert.match(await rowByText('Option A').innerText(), /勾选不符/)
  assert.match(await rowByText('Fixed Rule').innerText(), /空格符号不符/)

  const [filledBg, fixedBg] = await Promise.all([
    page.locator('.cmp-diff-row.is-filled:not(.is-active)').first().evaluate((el) => getComputedStyle(el).backgroundColor),
    rowByText('Fixed Rule').evaluate((el) => getComputedStyle(el).backgroundColor),
  ])
  assert.notEqual(filledBg, fixedBg)
  assert.match(await page.locator('.cmp-diff-stat.is-fixed').getAttribute('title'), /浅灰底/)
  assert.ok((await page.locator('.cmp-mark.is-fixed').count()) >= 1)
  assert.ok((await page.locator('.cmp-mark.is-filled').count()) >= 1)
  const fixedMarkOpacity = await page.locator('.cmp-mark.is-fixed:not(.is-active)').first().evaluate((el) => Number(getComputedStyle(el).opacity))
  assert.ok(fixedMarkOpacity < 1)

  await rowByText('Remark').click()
  await page.waitForTimeout(500)
  assert.equal(await page.locator('.cmp-diff-row.is-active').count(), 1)
  assert.ok((await page.locator('.cmp-field-focus').count()) >= 1)
  assert.equal(await page.locator('.cmp-pane-priority.is-filled').count(), 2)

  await rowByText('Remark').locator('.cmp-role-btn').click()
  await page.waitForTimeout(200)
  assert.equal(await page.locator('.cmp-diff-row.is-fixed').count(), 2)
  assert.deepEqual(
    await rows.evaluateAll((elements) => elements.map((el) => el.classList.contains('is-filled'))),
    [true, true, true, true, false, false],
  )
  assert.match(await rows.nth(4).innerText(), /Remark/)
  assert.match(await rowByText('Remark').innerText(), /表单固定/)
  assert.match(await rowByText('Remark').locator('.cmp-role-btn').innerText(), /改为填写/)
  assert.equal(await page.locator('.cmp-suppress-toggle em').innerText(), '2')
  await rowByText('Remark').click()
  await page.waitForTimeout(300)
  assert.equal(await page.locator('.cmp-pane-priority.is-fixed').count(), 2)

  await rowByText('Fixed Rule').click()
  await page.waitForTimeout(300)
  assert.ok((await page.locator('.cmp-field-focus.is-fixed').count()) >= 1)
  assert.equal(await page.locator('.cmp-pane-priority.is-fixed').count(), 2)

  await page.locator('.cmp-diff-filter button').filter({ hasText: '表单固定' }).click()
  assert.equal(await rows.count(), 2)
  assert.equal(await page.locator('.cmp-review-btn').count(), 0)
  await page.locator('.cmp-diff-filter button').filter({ hasText: '精确文本' }).click()
  assert.equal(await rows.count(), 6)
  await page.locator('.cmp-diff-filter button').filter({ hasText: '全部' }).click()
  assert.equal(await rows.count(), 6)

  assert.equal(await page.evaluate(() => localStorage.getItem('toolbox.compareSuppressFixedSymbol')), null)
  await page.locator('.cmp-scope-toggle').click()
  assert.match(await page.locator('.cmp-scope-toggle').innerText(), /仅本次/)
  const suppressToggle = page.locator('.cmp-suppress-toggle')
  assert.match(await suppressToggle.innerText(), /忽略固定空格\/符号差异/)
  assert.match(await suppressToggle.innerText(), /未开启/)
  assert.equal(await suppressToggle.getAttribute('aria-pressed'), 'false')
  await suppressToggle.click()
  assert.equal(await suppressToggle.getAttribute('aria-pressed'), 'true')
  assert.match(await suppressToggle.innerText(), /已开启/)
  assert.equal(await rows.count(), 4)
  assert.equal(await page.locator('.cmp-diff-row.is-fixed').count(), 0)
  assert.equal(await page.locator('.cmp-result-chip').innerText(), '发现 4 项差异')
  assert.match(await page.locator('.cmp-diff-title').innerText(), /已隐藏 2 项符号差异/)
  assert.equal(await page.evaluate(() => localStorage.getItem('toolbox.compareSuppressFixedSymbol')), null)
  assert.ok((await page.locator('.cmp-field-focus.is-filled').count()) >= 1)

  await page.locator('.cmp-reveal-btn').click()
  assert.equal(await rows.count(), 6)
  assert.equal(await page.locator('.cmp-diff-row.is-suppressed').count(), 2)
  assert.equal(await page.locator('.cmp-badge.is-suppressed').count(), 2)
  assert.match(await page.locator('.cmp-reveal-btn').innerText(), /收起已隐藏/)
  await page.locator('.cmp-reveal-btn').click()
  assert.equal(await rows.count(), 4)

  await page.locator('.cmp-diff-filter button').filter({ hasText: '表单固定' }).click()
  assert.equal(await rows.count(), 0)
  assert.match(await page.locator('.cmp-diff-empty-row').innerText(), /当前筛选/)
  assert.equal(await page.locator('.cmp-diff-row.is-active').count(), 0)
  assert.equal(await page.locator('.cmp-field-focus').count(), 0)
  await page.locator('.cmp-diff-filter button').filter({ hasText: '全部' }).click()
  await suppressToggle.click()
  assert.equal(await suppressToggle.getAttribute('aria-pressed'), 'false')
  assert.match(await suppressToggle.innerText(), /未开启/)
  assert.equal(await rows.count(), 6)
  assert.equal(await page.locator('.cmp-diff-row.is-fixed').count(), 2)
  assert.equal(await page.locator('.cmp-result-chip').innerText(), '发现 6 项差异')
  await page.locator('.cmp-diff-filter button').filter({ hasText: '表单固定' }).click()
  assert.equal(await rows.count(), 2)
  assert.equal(await page.locator('.cmp-diff-row.is-active').count(), 1)
  assert.ok((await page.locator('.cmp-field-focus.is-fixed').count()) >= 1)
  await page.locator('.cmp-diff-filter button').filter({ hasText: '全部' }).click()

  await page.locator('.cmp-scope-toggle').click()
  assert.match(await page.locator('.cmp-scope-toggle').innerText(), /记住/)
  assert.equal(await page.evaluate(() => localStorage.getItem('toolbox.compareSuppressFixedSymbol')), '0')
  await rowByText('Remark').locator('.cmp-role-btn').click()
  assert.equal(await page.locator('.cmp-diff-row.is-fixed').count(), 1)
  assert.equal(await page.locator('.cmp-diff-row.is-filled').count(), 5)
  assert.deepEqual(
    await rows.evaluateAll((elements) => elements.map((el) => el.classList.contains('is-filled'))),
    [true, true, true, true, true, false],
  )

  await page.getByRole('button', { name: '上下对照' }).click()
  assert.equal(await page.locator('.cmp-panes.is-stacked').count(), 1)
  await page.getByRole('button', { name: '左右分栏' }).click()
  assert.equal(await page.locator('.cmp-panes.is-split').count(), 1)

  const namesBefore = await page.locator('.cmp-file-card').evaluateAll(
    (cards) => cards.map((card) => card.getAttribute('title')),
  )
  await page.locator('.cmp-swap').click()
  await page.waitForFunction(
    (expected) => document.querySelector('.cmp-file-card.is-a')?.getAttribute('title') === expected,
    namesBefore[1],
  )
  await page.locator('.cmp-diff-panel').waitFor()
  await rows.first().waitFor()
  assert.equal(await rows.count(), 6)

  await app.evaluate(({ dialog }, files) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files })
  }, [fileA, fileA])
  await page.locator('.cmp-toolbar .cmp-btn-primary').click()
  await page.locator('.cmp-consistent').waitFor()
  assert.equal(await rows.count(), 0)
  assert.equal(await page.locator('.cmp-result-chip').innerText(), '内容一致')
  assert.deepEqual(errors, [])
  console.log('PASS: compare tool fields, char diff, checkbox state, fixed-symbol suppression, priority visuals, filters, jump, layouts and identical content')
} finally {
  await closeTestWindow(app)
  await fs.rm(root, { recursive: true, force: true, maxRetries: 4 })
}
