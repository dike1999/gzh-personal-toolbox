import { useEffect, useState } from 'react'
import type {
  PdfBatchProgress,
  PdfFileInfo,
  WatermarkLayout,
  WatermarkLayoutMode,
  WatermarkPosition,
  WatermarkResult,
} from '../../shared/types'

export interface WatermarkFont {
  id: string
  label: string
  family: string
}

export const WATERMARK_FONTS: WatermarkFont[] = [
  {
    id: 'cjk-sans',
    label: '中文黑体',
    family: '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif',
  },
  {
    id: 'cjk-serif',
    label: '中文宋体',
    family: '"Songti SC","SimSun","Noto Serif CJK SC",serif',
  },
  {
    id: 'latin',
    label: '英文 Helvetica',
    family: '"Helvetica Neue","Helvetica","Arial",sans-serif',
  },
]

export const WATERMARK_POSITIONS: Array<{ id: WatermarkPosition; label: string }> = [
  { id: 'top-left', label: '左上' },
  { id: 'top', label: '上' },
  { id: 'top-right', label: '右上' },
  { id: 'left', label: '左' },
  { id: 'center', label: '居中' },
  { id: 'right', label: '右' },
  { id: 'bottom-left', label: '左下' },
  { id: 'bottom', label: '下' },
  { id: 'bottom-right', label: '右下' },
]

interface WatermarkImagePayload {
  dataUrl: string
  widthPt: number
  heightPt: number
}

function renderWatermarkImage(
  text: string,
  fontFamily: string,
  fontSizePt: number,
  color: string,
): WatermarkImagePayload | null {
  if (!text.trim()) return null
  const scale = 3
  const pad = 10
  const fontSizePx = fontSizePt / 0.75
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) return null

  const fontSpec = `500 ${fontSizePx}px ${fontFamily}`
  context.font = fontSpec
  const lines = text.split(/\r?\n/)
  const measured = Math.max(...lines.map((line) => context.measureText(line || ' ').width))
  const lineHeight = fontSizePx * 1.35
  const logicalWidth = Math.ceil(measured) + pad * 2
  const logicalHeight = Math.ceil(lineHeight * lines.length) + pad * 2

  canvas.width = Math.ceil(logicalWidth * scale)
  canvas.height = Math.ceil(logicalHeight * scale)
  context.scale(scale, scale)
  context.font = fontSpec
  context.textBaseline = 'middle'
  context.fillStyle = color
  lines.forEach((line, index) => {
    context.fillText(line, pad, pad + lineHeight * (index + 0.5))
  })

  return {
    dataUrl: canvas.toDataURL('image/png'),
    widthPt: logicalWidth * 0.75,
    heightPt: logicalHeight * 0.75,
  }
}

export interface AutoWatermarkModel {
  mode: 'text' | 'image'
  files: PdfFileInfo[]
  selectedFile: PdfFileInfo | null
  folderPath: string
  text: string
  fontId: string
  fontSize: number
  opacity: number
  rotation: number
  color: string
  imageName: string
  imageNaturalWidth: number
  imageNaturalHeight: number
  imageSize: number
  layoutMode: WatermarkLayoutMode
  position: WatermarkPosition
  xPct: number
  yPct: number
  rows: number
  cols: number
  pageRange: 'all' | 'odd' | 'even' | 'custom'
  customPages: string
  editable: boolean
  outputMode: 'overwrite' | 'suffix'
  suffix: string
  outputDir: string
  preview: WatermarkImagePayload | null
  running: boolean
  progress: PdfBatchProgress | null
  result: WatermarkResult | null
  error: string
  setText: (value: string) => void
  setMode: (value: 'text' | 'image') => void
  setImageSize: (value: number) => void
  applyImage: (dataUrl: string, width: number, height: number, name: string) => void
  setFontId: (value: string) => void
  setFontSize: (value: number) => void
  setOpacity: (value: number) => void
  setRotation: (value: number) => void
  setColor: (value: string) => void
  setLayoutMode: (value: WatermarkLayoutMode) => void
  setPosition: (value: WatermarkPosition) => void
  setPositionPct: (xPct: number, yPct: number) => void
  adjustSize: (delta: number) => void
  setRows: (value: number) => void
  setCols: (value: number) => void
  setPageRange: (value: 'all' | 'odd' | 'even' | 'custom') => void
  setCustomPages: (value: string) => void
  setEditable: (value: boolean) => void
  setOutputMode: (value: 'overwrite' | 'suffix') => void
  setSuffix: (value: string) => void
  pickFiles: () => Promise<void>
  pickFolder: () => Promise<void>
  pickOutputDir: () => Promise<void>
  clear: () => void
  removeFile: (path: string) => void
  selectFile: (path: string) => void
  run: () => Promise<void>
}

export function useAutoWatermark(): AutoWatermarkModel {
  const [mode, setMode] = useState<'text' | 'image'>('text')
  const [files, setFiles] = useState<PdfFileInfo[]>([])
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [folderPath, setFolderPath] = useState('')
  const [text, setText] = useState('内部资料 · 禁止外传')
  const [fontId, setFontId] = useState('cjk-sans')
  const [fontSize, setFontSize] = useState(28)
  const [opacity, setOpacity] = useState(30)
  const [rotation, setRotation] = useState(45)
  const [color, setColor] = useState('#8a8a8a')
  const [imageDataUrl, setImageDataUrl] = useState('')
  const [imageName, setImageName] = useState('')
  const [imageNaturalWidth, setImageNaturalWidth] = useState(0)
  const [imageNaturalHeight, setImageNaturalHeight] = useState(0)
  const [imageSize, setImageSize] = useState(140)
  const [layoutMode, setLayoutMode] = useState<WatermarkLayoutMode>('center')
  const [position, setPosition] = useState<WatermarkPosition>('center')
  const [xPct, setXPct] = useState(0.5)
  const [yPct, setYPct] = useState(0.5)
  const [rows, setRows] = useState(3)
  const [cols, setCols] = useState(3)
  const [pageRange, setPageRange] = useState<'all' | 'odd' | 'even' | 'custom'>('all')
  const [customPages, setCustomPages] = useState('')
  const [editable, setEditable] = useState(true)
  const [outputMode, setOutputMode] = useState<'overwrite' | 'suffix'>('suffix')
  const [suffix, setSuffix] = useState('-水印')
  const [outputDir, setOutputDir] = useState('')
  const [preview, setPreview] = useState<WatermarkImagePayload | null>(null)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<PdfBatchProgress | null>(null)
  const [result, setResult] = useState<WatermarkResult | null>(null)
  const [error, setError] = useState('')

  const font = WATERMARK_FONTS.find((item) => item.id === fontId) ?? WATERMARK_FONTS[0]
  const selectedFile =
    files.find((file) => file.path === selectedPath) ?? files[0] ?? null

  useEffect(() => {
    if (mode === 'image') {
      if (!imageDataUrl || imageNaturalWidth <= 0) {
        setPreview(null)
        return
      }
      const ratio = imageNaturalHeight / imageNaturalWidth
      setPreview({
        dataUrl: imageDataUrl,
        widthPt: imageSize,
        heightPt: imageSize * ratio,
      })
      return
    }
    setPreview(renderWatermarkImage(text, font.family, fontSize, color))
  }, [
    mode,
    text,
    font,
    fontSize,
    color,
    imageDataUrl,
    imageNaturalWidth,
    imageNaturalHeight,
    imageSize,
  ])

  useEffect(() => window.pdfApi.onWatermarkProgress((next) => setProgress(next)), [])

  async function pickFiles() {
    const picked = await window.pdfApi.pickFiles()
    if (picked.length === 0) return
    setFiles((prev) => {
      const merged = [...prev]
      for (const file of picked) {
        if (!merged.some((item) => item.path === file.path)) merged.push(file)
      }
      return merged
    })
    setSelectedPath((prev) => prev ?? picked[0]?.path ?? null)
    setFolderPath('')
    setResult(null)
    setError('')
  }

  async function pickFolder() {
    const picked = await window.pdfApi.pickFolder()
    if (picked.canceled) return
    setFiles((prev) => {
      const merged = [...prev]
      for (const file of picked.files) {
        if (!merged.some((item) => item.path === file.path)) merged.push(file)
      }
      return merged
    })
    setSelectedPath((prev) => prev ?? picked.files[0]?.path ?? null)
    setFolderPath(picked.folderPath)
    setResult(null)
    setError('')
  }

  async function pickOutputDir() {
    const picked = await window.pdfApi.pickOutputDir()
    if (!picked) return
    setOutputDir(picked)
  }

  function clear() {
    setFiles([])
    setSelectedPath(null)
    setFolderPath('')
    setResult(null)
    setError('')
  }

  function removeFile(filePath: string) {
    setFiles((prev) => prev.filter((file) => file.path !== filePath))
    if (filePath === selectedPath) setSelectedPath(null)
  }

  function selectFile(filePath: string) {
    setSelectedPath(filePath)
  }

  function applyImage(dataUrl: string, width: number, height: number, name: string) {
    setImageDataUrl(dataUrl)
    setImageNaturalWidth(width)
    setImageNaturalHeight(height)
    setImageName(name)
    setMode('image')
  }

  function setPositionPct(nextX: number, nextY: number) {
    setXPct(Math.min(0.97, Math.max(0.03, nextX)))
    setYPct(Math.min(0.97, Math.max(0.03, nextY)))
    setLayoutMode('custom')
  }

  function adjustSize(delta: number) {
    if (mode === 'image') {
      setImageSize((prev) => Math.min(400, Math.max(20, prev + delta)))
    } else {
      setFontSize((prev) => Math.min(120, Math.max(10, prev + delta)))
    }
  }

  async function run() {
    if (files.length === 0 || running) return
    if (!preview) {
      setError('请先输入水印文字')
      return
    }
    if (outputMode === 'suffix' && !suffix.trim()) {
      setError('请填写输出后缀')
      return
    }

    setRunning(true)
    setProgress({ done: 0, total: files.length, currentName: '' })
    setResult(null)
    setError('')

    const layout: WatermarkLayout =
      layoutMode === 'tile'
        ? { mode: 'tile', rows, cols }
        : layoutMode === 'custom'
          ? { mode: 'custom', xPct, yPct }
        : position !== 'center'
          ? { mode: 'position', position }
          : { mode: 'center' }

    try {
      const response = await window.pdfApi.runWatermark(
        files.map((file) => file.path),
        {
          outputMode,
          suffix,
          outputDir,
          pageRange,
          customPages,
          editable,
          watermark: {
            ...preview,
            opacity: opacity / 100,
            rotation,
            label: mode === 'image' ? imageName : text,
          },
          layout,
        },
      )
      if (!response.ok) {
        setError(response.message)
        return
      }
      setResult(response.result)
      const failures = response.result.items.filter((item) => !item.ok)
      if (failures.length > 0) {
        setError(`${failures[0].inputName}：${failures[0].message ?? '写入失败'}`)
      }
    } catch (cause) {
      setError((cause as Error).message)
    } finally {
      setRunning(false)
      setProgress(null)
    }
  }

  return {
    mode,
    files,
    selectedFile,
    folderPath,
    text,
    fontId,
    fontSize,
    opacity,
    rotation,
    color,
    imageName,
    imageNaturalWidth,
    imageNaturalHeight,
    imageSize,
    layoutMode,
    position,
    xPct,
    yPct,
    rows,
    cols,
    pageRange,
    customPages,
    editable,
    outputMode,
    suffix,
    outputDir,
    preview,
    running,
    progress,
    result,
    error,
    setText,
    setMode,
    setImageSize,
    applyImage,
    setFontId,
    setFontSize,
    setOpacity,
    setRotation,
    setColor,
    setLayoutMode,
    setPosition,
    setPositionPct,
    adjustSize,
    setRows,
    setCols,
    setPageRange,
    setCustomPages,
    setEditable,
    setOutputMode,
    setSuffix,
    pickFiles,
    pickFolder,
    pickOutputDir,
    clear,
    removeFile,
    selectFile,
    run,
  }
}
