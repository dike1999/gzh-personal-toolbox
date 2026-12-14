import path from 'node:path'
import type { RaProcessSettings, ToolConfigResult, ToolUserProfile } from '../../src/shared/types'
import { getStoragePath, readSettings } from '../appConfig/store'

const DEFAULT_EMAIL_TEMPLATES: Record<string, string> = {
  receipt_payment_template: '{salutation}\n\n请见附件。\n\nBest Regards\n{signature_name}',
  receipt_only_template: '{salutation}\n\n请见附件~\n\nBest Regards\n{signature_name}',
  single_template: '{salutation}\n\n请见附件~\n\nBest Regards\n{signature_name}',
}

export function expandUserPath(value: unknown): string {
  if (value === null || value === undefined) return ''
  const text = String(value).trim().replace(/[\\/]+/g, path.sep)
  if (!text) return ''
  if (text.startsWith('~')) return path.join(process.env.HOME ?? process.env.USERPROFILE ?? '', text.slice(1))
  return text
}

function pickUsername(profiles: Record<string, unknown>, preferred?: string): string {
  if (preferred && profiles[preferred]) return preferred
  const envUser = process.env.USERNAME || process.env.USER || ''
  const matched = Object.keys(profiles).find((key) => key.toLowerCase() === envUser.toLowerCase())
  if (matched) return matched
  const keys = Object.keys(profiles)
  if (keys.length === 1) return keys[0]
  throw new Error(
    `无法匹配当前用户（${envUser || '未知'}）。请在应用配置中选择用户。可用：${keys.join(', ')}`,
  )
}

export function loadToolConfig(preferredUsername?: string): ToolConfigResult {
  const settings = readSettings()
  const legacy = settings.legacyConfig as
    | {
        site?: Record<string, unknown>
        user_profiles?: Record<string, Record<string, unknown>>
      }
    | undefined
  if (!legacy?.user_profiles) {
    throw new Error('尚未导入 config.json，请先到「应用配置」导入用户配置')
  }
  const username = pickUsername(legacy.user_profiles, settings.username || preferredUsername)
  const source = legacy.user_profiles[username]
  if (!source || typeof source !== 'object') {
    throw new Error(`user_profiles.${username} 不是对象`)
  }
  const signatureKey = `signature_html_${username.toLowerCase()}`
  const signatureHtml =
    (source[signatureKey] as string | undefined) ||
    (source.signature_html_default as string | undefined) ||
    ''
  const profile: ToolUserProfile = {
    username,
    submissionTrackerPath: expandUserPath(source.submission_tracker_path),
    approvalTrackerPath: expandUserPath(source.approval_tracker_path),
    peopleMappingPath: expandUserPath(source.people_mapping_path),
    todayFileFolder: expandUserPath(source.today_file_folder),
    chromeDownloadDir: expandUserPath(source.chrome_download_dir || '~/Downloads'),
    archiveBasePrefix: expandUserPath(source.archive_base_prefix),
    archiveCompanyFolder: String(source.archive_company_folder ?? ''),
    signatureName: String(source.signature_name ?? ''),
    signatureHtml: String(signatureHtml),
    emailTemplates: {
      ...DEFAULT_EMAIL_TEMPLATES,
      ...(source.email_templates as Record<string, string> | undefined),
    },
    chromeExecutable: String(legacy.site?.chrome_executable ?? ''),
    chromeUserDataFolder: expandUserPath(legacy.site?.chrome_user_data_folder),
  }
  const raProcess = settings.raProcess
  return {
    configPath: getStoragePath(),
    username,
    profile,
    raProcessProjectUrl: raProcess?.projectUrl ?? '',
    raProcessTrackingUrl: raProcess?.trackingUrl ?? '',
  }
}

export function requireRaProcessSettings(): RaProcessSettings {
  const settings = readSettings().raProcess
  if (!settings) {
    throw new Error('尚未配置 RA Process 规则，请先到「应用配置」导入或编辑 raProcess 配置')
  }
  return settings
}
