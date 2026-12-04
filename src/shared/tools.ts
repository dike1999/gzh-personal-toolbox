export type ToolId =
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
  { id: 'watermark-print', name: '水印文件虚拟打印' },
  { id: 'ciphertext', name: '密文' },
  { id: 'auto-rename', name: '自动识别并重命名' },
  { id: 'auto-watermark', name: '自动打水印' },
]

export type ThemeName = 'dark' | 'warm'

export interface ThemeDefinition {
  id: ThemeName
  label: string
}

export const THEMES: ThemeDefinition[] = [
  { id: 'dark', label: '深色' },
  { id: 'warm', label: '暖色' },
]
