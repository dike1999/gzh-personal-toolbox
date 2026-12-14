export type ToolId =
  | 'doc-rename'
  | 'sp-archive'
  | 'email-draft'
  | 'app-config'
  | 'virtual-print'
  | 'watermark-print'
  | 'ciphertext'
  | 'auto-rename'
  | 'auto-watermark'

export interface ToolDefinition {
  id: ToolId
  name: string
}

export const TOOLS: ToolDefinition[] = [
  { id: 'doc-rename', name: '文书重命名' },
  { id: 'sp-archive', name: 'SP 存档' },
  { id: 'email-draft', name: '邮件草稿' },
  { id: 'app-config', name: '应用配置' },
  { id: 'virtual-print', name: '虚拟打印工具' },
  { id: 'watermark-print', name: '水印文件虚拟打印' },
  { id: 'ciphertext', name: '密文' },
  { id: 'auto-rename', name: '自动识别并重命名' },
  { id: 'auto-watermark', name: '自动打水印' },
]

export type ThemeName = 'light' | 'dark' | 'system'

export interface ThemeDefinition {
  id: ThemeName
  label: string
}

export const THEMES: ThemeDefinition[] = [
  { id: 'light', label: '浅色' },
  { id: 'dark', label: '深色' },
  { id: 'system', label: '跟随系统' },
]
