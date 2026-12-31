import { existsSync, readFileSync } from 'node:fs'
import { promises as fs } from 'node:fs'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { app } from 'electron'
import type {
  AppSensitiveSettings,
  LegacyConfigShape,
  RaProcessSettings,
  SensitiveSettingsResult,
} from '../../src/shared/types'

const LEGACY_SITE_KEYS = new Set([
  'timeout_seconds',
  'page_load_timeout_seconds',
  'page_wait_milliseconds',
  'verify_ssl',
  'use_system_certificate_store',
  'user_agent',
  'browser_mode',
  'cdp_url',
  'remote_debugging_port',
  'auto_start_chrome',
  'chrome_startup_timeout_seconds',
  'close_chrome_after_run',
  'ra_process_project_url',
  'ra_process_tracking_url',
])

function storagePath(): string {
  return path.join(app.getPath('userData'), 'sensitive-settings.json')
}

export function sanitizeLegacyConfig(legacy: LegacyConfigShape): LegacyConfigShape {
  const site = legacy.site
  if (!site || typeof site !== 'object') return legacy
  const nextSite: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(site)) {
    if (!LEGACY_SITE_KEYS.has(key)) nextSite[key] = value
  }
  return { ...legacy, site: nextSite }
}

function sanitizeSettings(settings: AppSensitiveSettings): AppSensitiveSettings {
  if (!settings.legacyConfig) return settings
  return { ...settings, legacyConfig: sanitizeLegacyConfig(settings.legacyConfig) }
}

export function getStoragePath(): string {
  return storagePath()
}

export function readSettings(): AppSensitiveSettings {
  const target = storagePath()
  if (!existsSync(target)) return {}
  try {
    const raw = readFileSync(target, 'utf8').replace(/^\uFEFF/, '')
    const parsed = JSON.parse(raw) as AppSensitiveSettings
    return parsed && typeof parsed === 'object' ? sanitizeSettings(parsed) : {}
  } catch {
    return {}
  }
}

export async function writeSettings(settings: AppSensitiveSettings): Promise<void> {
  const target = storagePath()
  const next = sanitizeSettings(settings)
  const dir = path.dirname(target)
  await fs.mkdir(dir, { recursive: true, mode: 0o700 })
  const temporary = path.join(dir, `.${path.basename(target)}.${randomUUID()}.tmp`)
  try {
    await fs.writeFile(temporary, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    await fs.rename(temporary, target)
  } finally {
    await fs.unlink(temporary).catch(() => undefined)
  }
  try {
    await fs.chmod(target, 0o600)
  } catch {
    // Windows does not map POSIX modes; ACL inheritance applies instead.
  }
}

export function settingsResult(settings = readSettings()): SensitiveSettingsResult {
  const legacy = settings.legacyConfig as
    | { user_profiles?: Record<string, unknown> }
    | undefined
  return {
    storagePath: storagePath(),
    settings,
    profiles: Object.keys(legacy?.user_profiles ?? {}),
  }
}

export async function saveSettings(
  incoming: AppSensitiveSettings,
): Promise<SensitiveSettingsResult> {
  if (!incoming || typeof incoming !== 'object') throw new Error('配置格式不合法')
  if (incoming.legacyConfig) validateLegacyConfig(incoming.legacyConfig)
  if (incoming.raProcess) validateRaProcess(incoming.raProcess)
  const next = sanitizeSettings(incoming)
  await writeSettings(next)
  return settingsResult(next)
}

export async function pruneLegacySiteKeys(): Promise<void> {
  const target = storagePath()
  if (!existsSync(target)) return
  try {
    const raw = readFileSync(target, 'utf8').replace(/^\uFEFF/, '')
    const parsed = JSON.parse(raw) as AppSensitiveSettings
    const next = sanitizeSettings(parsed)
    if (JSON.stringify(next) === JSON.stringify(parsed)) return
    await writeSettings(next)
  } catch {
    // Ignore malformed files here; the config page reports parse errors.
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function textList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}

function validateLegacyConfig(value: unknown): LegacyConfigShape {
  if (!isRecord(value) || !isRecord(value.user_profiles) || !Object.values(value.user_profiles).every(isRecord)) {
    throw new Error('用户配置缺少有效的 user_profiles 对象')
  }
  if ((value.site !== undefined && !isRecord(value.site)) ||
      (value.keywords !== undefined && !textList(value.keywords))) {
    throw new Error('用户配置的站点或关键词格式不合法')
  }
  return value as LegacyConfigShape
}

function validateRaProcess(value: unknown): RaProcessSettings {
  if (!isRecord(value)) throw new Error('RA Process 配置不是对象')
  for (const field of ['projectUrl', 'trackingUrl']) {
    const raw = value[field]
    if (typeof raw !== 'string') throw new Error(`RA Process 配置缺少有效的 ${field}`)
    if (!URL.canParse(raw)) throw new Error(`RA Process 配置的 ${field} 不合法`)
    const url = new URL(raw)
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
      throw new Error(`RA Process 配置的 ${field} 不合法`)
    }
  }
  if (!isRecord(value.columns) || !isRecord(value.columns.tracking) || !isRecord(value.columns.lookup)) {
    throw new Error('RA Process 配置缺少 columns')
  }
  if (!Array.isArray(value.classification) || !value.classification.every(rule =>
    isRecord(rule) && typeof rule.type === 'string' && textList(rule.keywords))) {
    throw new Error('RA Process 配置缺少 classification')
  }
  if (!textList(value.summaryHeaders) || !value.summaryHeaders.length) {
    throw new Error('RA Process 配置缺少 summaryHeaders')
  }
  if (![value.trackingFileName, value.summaryFilePattern, value.outputFilePattern]
    .every(name => typeof name === 'string' && name.trim())) {
    throw new Error('RA Process 配置缺少文件名规则')
  }
  if (!isRecord(value.archiveFolderMap) || !Object.values(value.archiveFolderMap).every(folder => typeof folder === 'string')) {
    throw new Error('RA Process 配置的归档规则不合法')
  }
  return value as unknown as RaProcessSettings
}

export async function importSettingsFile(
  kind: 'legacy' | 'raProcess' | 'all',
  filePath: string,
  confirmImport: (modules: string[]) => Promise<boolean>,
): Promise<SensitiveSettingsResult | null> {
  let parsed: unknown
  try {
    const raw = (await fs.readFile(filePath, 'utf8')).replace(/^\uFEFF/, '')
    parsed = JSON.parse(raw) as unknown
  } catch {
    throw new Error('无法读取有效的 JSON 配置文件')
  }
  if (kind === 'all') {
    if (!isRecord(parsed)) throw new Error('配置文件不是对象')
    const hasField = (name: string) => Object.prototype.hasOwnProperty.call(parsed, name)
    const updates: AppSensitiveSettings = {}
    const modules: string[] = []
    if (hasField('legacyConfig')) {
      updates.legacyConfig = sanitizeLegacyConfig(validateLegacyConfig(parsed.legacyConfig))
      modules.push('用户配置')
    }
    if (hasField('raProcess')) {
      updates.raProcess = validateRaProcess(parsed.raProcess)
      modules.push('RA Process 业务规则')
    }
    if (!modules.length) throw new Error('未找到可导入的应用配置模块')
    if (hasField('username')) {
      if (typeof parsed.username !== 'string') throw new Error('当前用户配置不合法')
      updates.username = parsed.username
      modules.push('当前用户选择')
    }
    if (!await confirmImport(modules)) return null
    const next = { ...readSettings(), ...updates }
    await writeSettings(next)
    return settingsResult(next)
  }
  const settings = readSettings()
  if (kind === 'legacy') {
    settings.legacyConfig = sanitizeLegacyConfig(validateLegacyConfig(parsed))
  } else {
    settings.raProcess = validateRaProcess(parsed)
  }
  await writeSettings(settings)
  return settingsResult(settings)
}
