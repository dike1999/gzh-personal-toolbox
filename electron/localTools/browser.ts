import { chromium, type BrowserContext, type Page } from 'playwright-core'
import { existsSync } from 'node:fs'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { ToolUserProfile } from '../../src/shared/types'

export type LogFn = (message: string) => void

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function safeUrlForLog(raw: string): string {
  try {
    const parsed = new URL(raw)
    return `${parsed.origin}${parsed.pathname}`
  } catch {
    return raw.split('?')[0]
  }
}

export async function launchChrome(
  profile: ToolUserProfile,
  log: LogFn,
): Promise<BrowserContext> {
  const configuredDir = profile.chromeUserDataFolder
  const canReuseProfile =
    configuredDir &&
    existsSync(configuredDir) &&
    !existsSync(path.join(configuredDir, 'SingletonLock'))
  const userDataDir = canReuseProfile ? configuredDir : await fs.mkdtemp(path.join(os.tmpdir(), 'toolbox-chrome-'))
  log(
    canReuseProfile
      ? `启动 Chrome（复用登录态目录：${userDataDir}）`
      : '启动 Chrome（临时用户目录，首次需在窗口内完成 SSO 登录）',
  )
  const options = {
    headless: false,
    args: ['--start-maximized', '--disable-blink-features=AutomationControlled'],
    viewport: null,
    acceptDownloads: true,
    ...(profile.chromeExecutable ? { executablePath: profile.chromeExecutable } : { channel: 'chrome' }),
  }
  try {
    const context = await chromium.launchPersistentContext(userDataDir, options as never)
    if (!canReuseProfile) {
      context.on('close', () => {
        void fs.rm(userDataDir, { recursive: true, force: true })
      })
    }
    return context
  } catch (error) {
    if (!canReuseProfile) throw error
    log(`复用 Chrome 配置失败（${(error as Error).message}），改用临时目录重试`)
    const fallback = await fs.mkdtemp(path.join(os.tmpdir(), 'toolbox-chrome-'))
    const context = await chromium.launchPersistentContext(fallback, options as never)
    context.on('close', () => {
      void fs.rm(fallback, { recursive: true, force: true })
    })
    return context
  }
}

export async function waitForUrlContains(
  page: Page,
  keyword: string,
  initialWaitMs: number,
  timeoutMs: number,
  log: LogFn,
): Promise<boolean> {
  log(`先等待 ${Math.round(initialWaitMs / 1000)} 秒，让 SSO 开始跳转…`)
  await sleep(initialWaitMs)
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      const url = page.url()
      log(`当前 URL：${safeUrlForLog(url)}`)
      if (url.includes(keyword)) {
        log('检测到 SSO 成功标志')
        return true
      }
    } catch (error) {
      log(`读取当前 URL 异常：${(error as Error).message}`)
    }
    await sleep(2000)
  }
  return false
}

export async function dismissBlockingOverlay(page: Page, timeoutMs = 5000): Promise<void> {
  for (let index = 0; index < 2; index += 1) {
    try {
      await page.keyboard.press('Escape')
    } catch {
      // ignore
    }
    await sleep(300)
  }
  const xpaths = [
    "xpath=//button[contains(@class,'close')]",
    "xpath=//button[contains(@aria-label,'close')]",
    "xpath=//*[@role='dialog']//button",
    "xpath=//div[contains(@class,'dialog') or contains(@class,'modal')]//button",
    "xpath=//span[normalize-space()='关闭']/ancestor::button[1]",
    "xpath=//span[normalize-space()='取消']/ancestor::button[1]",
  ]
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    let closed = false
    for (const selector of xpaths) {
      const locator = page.locator(selector)
      const count = await locator.count()
      for (let index = 0; index < count; index += 1) {
        const item = locator.nth(index)
        try {
          if (await item.isVisible()) {
            await item.click({ timeout: 1000 })
            closed = true
            await sleep(300)
          }
        } catch {
          // ignore
        }
      }
    }
    if (!closed) return
    await sleep(300)
  }
}

export async function clickFirstVisible(page: Page, selectors: string[]): Promise<boolean> {
  for (const selector of selectors) {
    const locator = page.locator(selector)
    const count = await locator.count()
    for (let index = 0; index < count; index += 1) {
      const item = locator.nth(index)
      try {
        if (await item.isVisible()) {
          try {
            await item.click({ timeout: 2000 })
          } catch {
            await item.evaluate((element) => (element as HTMLElement).click())
          }
          return true
        }
      } catch {
        // ignore
      }
    }
  }
  return false
}

export function sanitizeStatusText(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  return text.replace(/\s+/g, ' ').trim().slice(0, 300)
}
