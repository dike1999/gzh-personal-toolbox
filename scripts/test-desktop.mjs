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
  const executablePath = process.argv[2]
  app = await electron.launch({
    executablePath,
    args: ['--user-data-dir=' + profile, ...(executablePath ? [] : ['.'])],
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
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, input)
  const imported = await page.evaluate(file => window.workspaceApi.readDrop([file], false), input)
  assert.deepEqual(imported, [])
  assert.equal(await page.evaluate(file => window.pdfApi.readPdf(file), input), null)
  assert.equal(await page.evaluate(file => window.docRenameApi.readFile(file), input), null)
  await ui('.vp-import button:first-child').click()
  await ui('.vp-document').waitFor()
  await ui('.vp-import button:first-child').click()
  await ui('.vp-field input').fill('output')
  await ui('.vp-run button').click()
  await ui('.report').waitFor()
  const printed = await PDFDocument.load(await fs.readFile(path.join(root, 'sample-output.pdf')))
  assert.equal(printed.getPageCount(), 1)
  assert.deepEqual(await fs.readFile(input), Buffer.from(bytes))
  await page.waitForFunction(async () => (await window.workspaceApi.getHistory('tasks')).includes('virtual-print'))
  await page.reload()
  await ui('.rail-tasks').click()
  await ui('.task-center .task-main').first().waitFor()
  await page.keyboard.press('Escape')
  await ui('.vp-top button').click()
  await ui('.history-item').first().waitFor()
  await page.keyboard.press('Escape')
  await ui('.vp-field input').fill('state-check')
  for (const button of await ui('.tool-entry').all()) {
    await button.click()
    assert.equal(await ui('main.workspace:visible').count(), 1)
    await ui('main.workspace:visible > *').first().waitFor()
  }
  await page.getByRole('button', { name: '虚拟打印工具', exact: false }).first().click()
  assert.equal(await ui('.vp-field input').inputValue(), 'state-check')
  await ui('.rail-themes button:nth-child(2)').click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  await ui('.rail-themes button:first-child').click()
  await ui('.rail-collapse').click()
  await page.getByRole('button', { name: '邮件草稿', exact: true }).click()
  await ui('.ed-page').waitFor()
  await page.reload()
  await ui('.tool-rail.is-collapsed .tool-entry[aria-current="page"][aria-label="邮件草稿"]').waitFor()
  await ui('main[data-tool="email-draft"]:visible .ed-page').waitFor()
  assert.equal(await ui('main.workspace:visible').count(), 1)
  assert.equal(await page.title(), '邮件草稿')

  await ui('.rail-command').click()
  await ui('.cmd-search input').fill('自动打水印')
  await ui('.cmd-search input').press('Enter')
  await ui('main[data-tool="auto-watermark"]:visible').waitFor()
  await page.reload()
  await ui('main[data-tool="auto-watermark"]:visible').waitFor()
  await page.evaluate(() => sessionStorage.setItem('toolbox.activeTool', 'removed-tool'))
  await page.reload()
  await ui('.vp-empty').waitFor()
  await ui('.tool-entry[aria-current="page"][aria-label="虚拟打印工具"]').waitFor()
  const focusToggle = ui('.focus-toggle')
  const focusBefore = await focusToggle.boundingBox()
  assert.ok(focusBefore)
  const focusStart = { x: focusBefore.x + focusBefore.width / 2, y: focusBefore.y + focusBefore.height / 2 }
  await page.mouse.move(focusStart.x, focusStart.y)
  await page.mouse.down()
  await page.mouse.move(focusStart.x - 120, focusStart.y - 90, { steps: 5 })
  await page.mouse.up()
  await page.waitForTimeout(100)
  assert.equal(await focusToggle.getAttribute('aria-pressed'), 'false')
  const focusStored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('toolbox.focusTogglePosition') || 'null'))
  assert.ok(focusStored)
  await page.reload()
  await ui('.vp-empty').waitFor()
  const focusRestored = await focusToggle.boundingBox()
  assert.ok(focusRestored)
  assert.ok(Math.abs(focusRestored.x - focusStored.x) <= 1 && Math.abs(focusRestored.y - focusStored.y) <= 1)
  assert.deepEqual(errors, [])
  console.log('PASS: desktop IPC, PDF output, preserved original, history, 8 tools, state, themes, focus toggle drag, reload and fallback')
} finally {
  await closeTestWindow(app)
  await fs.rm(root, { recursive: true, force: true, maxRetries: 4 })
}
