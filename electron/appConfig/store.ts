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

function validateLegacyConfig(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object') throw new Error('config.json 不是对象')
  const record = value as Record<string, unknown>
  const profiles = record.user_profiles
  if (!profiles || typeof profiles !== 'object') {
    throw new Error('config.json 缺少 user_profiles')
  }
  return record
}

function validateRaProcess(value: unknown): RaProcessSettings {
  if (!value || typeof value !== 'object') throw new Error('RA Process 配置不是对象')
  const record = value as Partial<RaProcessSettings>
  if (!record.projectUrl || !record.trackingUrl) {
    throw new Error('RA Process 配置缺少 projectUrl / trackingUrl')
  }
  if (!record.columns || typeof record.columns !== 'object') {
    throw new Error('RA Process 配置缺少 columns')
  }
  if (!Array.isArray(record.classification)) {
    throw new Error('RA Process 配置缺少 classification')
  }
  if (!Array.isArray(record.summaryHeaders) || !record.summaryHeaders.length) {
    throw new Error('RA Process 配置缺少 summaryHeaders')
  }
  if (!record.trackingFileName || !record.summaryFilePattern || !record.outputFilePattern) {
    throw new Error('RA Process 配置缺少文件名规则')
  }
  return record as RaProcessSettings
}

export async function importSettingsFile(
  kind: 'legacy' | 'raProcess' | 'all',
  filePath: string,
): Promise<SensitiveSettingsResult> {
  const raw = (await fs.readFile(filePath, 'utf8')).replace(/^\uFEFF/, '')
  const parsed = JSON.parse(raw) as unknown
  if (kind === 'all') {
    if (!parsed || typeof parsed !== 'object') throw new Error('配置文件不是对象')
    const candidate = sanitizeSettings(parsed as AppSensitiveSettings)
    if (candidate.legacyConfig) validateLegacyConfig(candidate.legacyConfig)
    if (candidate.raProcess) validateRaProcess(candidate.raProcess)
    await writeSettings(candidate)
    return settingsResult(candidate)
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
