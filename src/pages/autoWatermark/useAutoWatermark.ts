import { usePdfHistory, usePdfJob, useSelection } from '../../hooks/usePdfJob'
import { useFileDrop, mergeFiles } from '../../hooks/useFileQueue'
import { usePreference } from '../../hooks/usePreference'
import { useUndoRedo } from '../../hooks/useUndoRedo'
import { sanitizeSuffix } from '../../shared/pdfOutput'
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

export interface WatermarkPreset {
  mode: 'text' | 'image'
  text: string
  fontId: string
  fontSize: number
  opacity: number
  rotation: number
  color: string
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
}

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
  if (text.length > 4096) return null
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

  if (logicalWidth * logicalHeight * scale * scale > 16000000 || Math.max(logicalWidth, logicalHeight) * scale > 16384) return null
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
  setRows: (value: number) => void
  setCols: (value: number) => void
  setPageRange: (value: 'all' | 'odd' | 'even' | 'custom') => void
  setCustomPages: (value: string) => void
  setEditable: (value: boolean) => void
  setOutputMode: (value: 'overwrite' | 'suffix') => void
  setSuffix: (value: string) => void
  applyPreset: (value: WatermarkPreset) => void
  pickFiles: () => Promise<void>
  pickFolder: () => Promise<void>
  pickOutputDir: () => Promise<void>
  clear: () => void
  removeFiles: (paths: string[]) => void
  history: { id: string; batch: WatermarkResult }[]
  openRecord: (batch: WatermarkResult) => void
  clearHistory: () => void
  retry: () => void
  job: ReturnType<typeof usePdfJob>
  targetCount: number
  resume: () => Promise<void>
  cancel: () => void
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
  const [fontSize, setFontSize] = usePreference('autoWatermark.fontSize', 28, n => n >= 10 && n <= 120)
  const [opacity, setOpacity] = usePreference('autoWatermark.opacity', 30, n => n >= 5 && n <= 100)
  const [rotation, setRotation] = usePreference('autoWatermark.rotation', 45, n => n >= -180 && n <= 180)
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
  const [suffix, setSuffix] = usePreference('autoWatermark.suffix', '-水印')
  const [outputDir, setOutputDir] = useState('')
  const [preview, setPreview] = useState<WatermarkImagePayload | null>(null)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<PdfBatchProgress | null>(null)
  const [history, setHistory] = usePdfHistory<{ id: string; batch: WatermarkResult }>('watermark')
  const [result, setResult] = useState<WatermarkResult | null>(null)
  const [error, setError] = useState('')
  const undo = useUndoRedo('auto-watermark')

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
    setFiles(prev => mergeFiles(prev, picked))
    setSelectedPath((prev) => prev ?? picked[0]?.path ?? null)
    setFolderPath('')
    setResult(null)
    setError('')
  }

  async function pickFolder() {
    const picked = await window.pdfApi.pickFolder()
    if (picked.canceled) return
    setFiles(prev => mergeFiles(prev, picked.files))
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
    const previousFiles = files
    const previousSelected = selectedPath
    if (previousFiles.length) {
      undo.push({
        label: '清空水印文件队列',
        undo: () => { setFiles(previousFiles); setSelectedPath(previousSelected) },
        redo: () => { setFiles([]); setSelectedPath(null) },
      })
    }
    setFiles([])
    setSelectedPath(null)
    setFolderPath('')
    setResult(null)
    setError('')
  }

  useFileDrop('auto-watermark', running, files => {
    setFiles(prev => mergeFiles(prev, files))
    setError('')
  }, () => files.map((file) => file.path))

  function applyPreset(value: WatermarkPreset) {
    const previous: WatermarkPreset = {
      mode, text, fontId, fontSize, opacity, rotation, color, imageSize,
      layoutMode, position, xPct, yPct, rows, cols, pageRange, customPages,
      editable, outputMode, suffix, outputDir,
    }
    const apply = (next: WatermarkPreset) => {
      setMode(next.mode); setText(next.text); setFontId(next.fontId); setFontSize(next.fontSize)
      setOpacity(next.opacity); setRotation(next.rotation); setColor(next.color); setImageSize(next.imageSize)
      setLayoutMode(next.layoutMode); setPosition(next.position); setXPct(next.xPct); setYPct(next.yPct)
      setRows(next.rows); setCols(next.cols); setPageRange(next.pageRange); setCustomPages(next.customPages)
      setEditable(next.editable); setOutputMode(next.outputMode); setSuffix(next.suffix); setOutputDir(next.outputDir)
    }
    apply(value)
    undo.push({ label: '应用水印预设', undo: () => apply(previous), redo: () => apply(value) })
  }

  function removeFiles(paths: string[]) {
    const removed = new Set(paths)
    const previousFiles = files
    const previousSelected = selectedPath
    const next = files.filter(file => !removed.has(file.path))
    setFiles(next)
    if (selectedPath && removed.has(selectedPath)) setSelectedPath(next[0]?.path ?? null)
    undo.push({
      label: `移除 ${paths.length} 个水印文件`,
      undo: () => { setFiles(previousFiles); setSelectedPath(previousSelected) },
      redo: () => { setFiles(next); setSelectedPath(next.some(file => file.path === selectedPath) ? selectedPath : next[0]?.path ?? null) },
    })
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

  function retry() {
    const failed = new Set(result?.items.filter(i => !i.ok && !i.cancelled).map(i => i.inputPath))
    const targets = files.filter(file => failed.has(file.path))
    if (targets.length) void run(targets)
    else setError('失败项已不在当前队列中')
  }
  const job = usePdfJob('watermark', running, progress, result, retry)

  const targets = useSelection(files, job)
  async function run(targets: PdfFileInfo[], resume = false) {
    if (running || (!resume && !targets.length)) return
    if (!resume && !preview) {
      setError('请选择图片或检查水印文字长度')
      return
    }
    if (!resume && outputMode === 'suffix' && !sanitizeSuffix(suffix)) {
      setError('请填写输出后缀')
      return
    }

    setRunning(true)
    setProgress({ done: 0, total: targets.length, currentName: '' })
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
      if (!await job.slot.enter()) return
      const response = resume ? await window.pdfApi.resume('watermark') : await window.pdfApi.runWatermark(
        targets.map((file) => file.path),
        {
          outputMode,
          suffix,
          outputDir,
          pageRange,
          customPages,
          editable,
          watermark: {
            ...preview!,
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
      setHistory(prev => [{ id: String(Date.now()), batch: response.result }, ...prev.slice(0, 19)])
      const failures = response.result.items.filter((item) => !item.ok && !item.cancelled)
      if (failures.length > 0) {
        setError(`${failures[0].inputName}：${failures[0].message ?? '写入失败'}`)
      }
    } catch (cause) {
      setError((cause as Error).message)
    } finally {
      job.slot.finish()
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
    setRows,
    setCols,
    setPageRange,
    setCustomPages,
    setEditable,
    setOutputMode,
    setSuffix,
    applyPreset,
    pickFiles,
    pickFolder,
    pickOutputDir,
    clear,
    removeFiles,
    job, cancel: job.cancel, targetCount: targets.length,
    resume: () => run([], true),
    retry,
    history,
    clearHistory: () => setHistory([]),
    openRecord: setResult,
    selectFile,
    run: () => run(targets),
  }
}
