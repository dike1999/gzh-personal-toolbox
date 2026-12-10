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
  const measured = context.measureText(text)
  const logicalWidth = Math.ceil(measured.width) + pad * 2
  const logicalHeight = Math.ceil(fontSizePx * 1.4) + pad * 2

  canvas.width = Math.ceil(logicalWidth * scale)
  canvas.height = Math.ceil(logicalHeight * scale)
  context.scale(scale, scale)
  context.font = fontSpec
  context.textBaseline = 'middle'
  context.fillStyle = color
  context.fillText(text, pad, logicalHeight / 2)

  return {
    dataUrl: canvas.toDataURL('image/png'),
    widthPt: logicalWidth * 0.75,
    heightPt: logicalHeight * 0.75,
  }
}

export interface AutoWatermarkModel {
  mode: 'text' | 'image'
  files: PdfFileInfo[]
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
  pageRange: 'all' | 'odd' | 'even'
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
  setPageRange: (value: 'all' | 'odd' | 'even') => void
  setOutputMode: (value: 'overwrite' | 'suffix') => void
  setSuffix: (value: string) => void
  pickFiles: () => Promise<void>
  pickFolder: () => Promise<void>
  pickOutputDir: () => Promise<void>
  clear: () => void
  removeFile: (path: string) => void
  run: () => Promise<void>
}

export function useAutoWatermark(): AutoWatermarkModel {
  const [mode, setMode] = useState<'text' | 'image'>('text')
  const [files, setFiles] = useState<PdfFileInfo[]>([])
  const [folderPath, setFolderPath] = useState('')
  const [text, setText] = useState('内部资料 · 禁止外传')
  const [fontId, setFontId] = useState('cjk-sans')
  const [fontSize, setFontSize] = useState(28)
  const [opacity, setOpacity] = useState(30)
  const [rotation, setRotation] = useState(0)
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
  const [pageRange, setPageRange] = useState<'all' | 'odd' | 'even'>('all')
  const [outputMode, setOutputMode] = useState<'overwrite' | 'suffix'>('suffix')
  const [suffix, setSuffix] = useState('-水印')
  const [outputDir, setOutputDir] = useState('')
  const [preview, setPreview] = useState<WatermarkImagePayload | null>(null)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<PdfBatchProgress | null>(null)
  const [result, setResult] = useState<WatermarkResult | null>(null)
  const [error, setError] = useState('')

  const font = WATERMARK_FONTS.find((item) => item.id === fontId) ?? WATERMARK_FONTS[0]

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
    setFiles(picked)
    setFolderPath('')
    setResult(null)
    setError('')
  }

  async function pickFolder() {
    const picked = await window.pdfApi.pickFolder()
    if (picked.canceled) return
    setFiles(picked.files)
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
    setFolderPath('')
    setResult(null)
    setError('')
  }

  function removeFile(filePath: string) {
    setFiles((prev) => prev.filter((file) => file.path !== filePath))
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
        : layoutMode === 'position'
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
          watermark: {
            ...preview,
            opacity: opacity / 100,
            rotation,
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
    setOutputMode,
    setSuffix,
    pickFiles,
    pickFolder,
    pickOutputDir,
    clear,
    removeFile,
    run,
  }
}
