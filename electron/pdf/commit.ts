import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { PDFDocument } from 'pdf-lib'

export interface WriteGuard {
  signal: Pick<AbortSignal, 'throwIfAborted'>
  backup: boolean
  source: string
  allowSigned: boolean
}

export async function fileVersion(file: string) {
  const stat = await fs.lstat(file, { bigint: true })
  if (!stat.isFile()) throw new Error('请选择普通 PDF 文件')
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':')
}

export async function commitPdf(
  input: string,
  output: string,
  bytes: Uint8Array,
  pages: number,
  check: (doc: PDFDocument) => void,
  guard?: WriteGuard,
) {
  const overwrite = input === output
  if (overwrite && !guard) throw new Error('覆盖原件前需要确认')
  guard?.signal.throwIfAborted()
  const temp = path.join(path.dirname(output), `.pdf-${randomUUID()}.tmp`)
  const handle = await fs.open(temp, 'wx', 0o600)
  let backupPath: string | undefined
  try {
    try {
      await handle.writeFile(bytes)
      await handle.sync()
    } finally {
      await handle.close()
    }
    const saved = await PDFDocument.load(await fs.readFile(temp), { updateMetadata: false })
    if (saved.getPageCount() !== pages) throw new Error('输出页数与源文件不一致')
    check(saved)
    guard?.signal.throwIfAborted()
    if (overwrite && guard) {
      if (guard.backup) {
        const target = `${input}.${randomUUID().slice(0, 8)}.bak.pdf`
        await fs.copyFile(input, target, fs.constants.COPYFILE_EXCL)
        backupPath = target
      }
      if (await fileVersion(input) !== guard.source) throw new Error('原件已发生变化，未覆盖')
      guard.signal.throwIfAborted()
      await fs.rename(temp, output)
    } else {
      // 发布完整副本时保证目标不存在，不让并行写入覆盖已有文件。
      if (guard && await fileVersion(input) !== guard.source) throw new Error('原件已发生变化')
      guard?.signal.throwIfAborted()
      await fs.link(temp, output)
    }
    return backupPath
  } finally {
    await fs.unlink(temp).catch(() => undefined)
  }
}
