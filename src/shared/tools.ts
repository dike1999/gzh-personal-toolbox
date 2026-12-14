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
  { id: 'virtual-print', name: '虚拟打印工具' },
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
