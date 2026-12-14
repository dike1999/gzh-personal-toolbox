import { useState } from 'react'
import type { CiphertextPageResult } from '../../shared/types'
import { processPdf } from './lib/processor'

export interface CiphertextFileItem {
  path: string
  name: string
  status: 'pending' | 'running' | 'done' | 'error'
  pages: CiphertextPageResult[]
  outputPath: string
  error: string
}

export interface CiphertextModel {
  files: CiphertextFileItem[]
  standardColumn: boolean
  resultNumbers: boolean
  ocr: boolean
  running: boolean
  progress: string
  setStandardColumn: (value: boolean) => void
  setResultNumbers: (value: boolean) => void
  setOcr: (value: boolean) => void
  pickFiles: () => Promise<void>
  pickFolder: () => Promise<void>
  clear: () => void
  remove: (path: string) => void
  run: () => Promise<void>
  showInFolder: (path: string) => Promise<void>
}

function fileName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() ?? filePath
}

export function useCiphertext(): CiphertextModel {
  const [files, setFiles] = useState<CiphertextFileItem[]>([])
  const [standardColumn, setStandardColumn] = useState(true)
  const [resultNumbers, setResultNumbers] = useState(true)
  const [ocr, setOcr] = useState(true)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState('')

  function addPaths(paths: string[]) {
    setFiles((current) => {
      const existing = new Set(current.map((item) => item.path))
      const added = paths
        .filter((filePath) => !existing.has(filePath))
        .map((filePath) => ({
          path: filePath,
          name: fileName(filePath),
          status: 'pending' as const,
          pages: [],
          outputPath: '',
          error: '',
        }))
      return [...current, ...added]
    })
  }

  async function pickFiles() {
    const picked = await window.ciphertextApi.pickFiles()
    addPaths(picked.map((item) => item.path))
  }

  async function pickFolder() {
    const picked = await window.ciphertextApi.pickFolder()
    if (picked.canceled) return
    const paths = await window.ciphertextApi.listPdfs(picked.path)
    addPaths(paths)
  }

  function updateItem(path: string, patch: Partial<CiphertextFileItem>) {
    setFiles((current) =>
      current.map((item) => (item.path === path ? { ...item, ...patch } : item)),
    )
  }

  async function run() {
    if (running || !files.length) return
    setRunning(true)
    setProgress('')
    try {
      for (const file of files) {
        if (file.status === 'done') continue
        updateItem(file.path, { status: 'running', error: '', pages: [] })
        try {
          const data = await window.ciphertextApi.readFile(file.path)
          setProgress(`正在识别：${file.name}`)
          const processed = await processPdf(
            data,
            { standardColumn, resultNumbers, ocr },
            (page, total) =>
              setProgress(`正在处理：${file.name}（${page}/${total} 页）`),
          )
          let outputPath = ''
          if (processed.updates.length) {
            setProgress(`正在写出：${file.name}`)
            outputPath = (
              await window.ciphertextApi.assemble(file.path, processed.updates)
            ).outputPath
          }
          updateItem(file.path, {
            status: 'done',
            pages: processed.pages,
            outputPath,
          })
        } catch (error) {
          updateItem(file.path, {
            status: 'error',
            error: (error as Error).message,
          })
        }
      }
      setProgress('')
    } finally {
      setRunning(false)
    }
  }

  return {
    files,
    standardColumn,
    resultNumbers,
    ocr,
    running,
    progress,
    setStandardColumn,
    setResultNumbers,
    setOcr,
    pickFiles,
    pickFolder,
    clear: () => {
      if (!running) setFiles([])
    },
    remove: (path: string) => {
      if (!running) setFiles((current) => current.filter((item) => item.path !== path))
    },
    run,
    showInFolder: async (path: string) => {
      await window.ciphertextApi.showInFolder(path)
    },
  }
}
