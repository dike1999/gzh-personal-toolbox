import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { RenameItemResult, RenamePair, RenameResponse } from '../../src/shared/types'

const certFolder = /^.+-\d{8}-[\u4e00-\u9fa5]{4}\d{11}-.+$/
const invalidName = /[<>:"/\\|?*]|[ .]$|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i

function validPair(value: unknown): value is RenamePair {
  if (!value || typeof value !== 'object') return false
  const pair = value as Partial<RenamePair>
  return typeof pair.from === 'string' && typeof pair.to === 'string' &&
    [pair.from, pair.to].every(p => path.isAbsolute(p) && path.resolve(p) === p && !p.includes('\0')) &&
    (pair.stamp === undefined || typeof pair.stamp === 'string') &&
    (pair.folder === undefined || typeof pair.folder === 'boolean')
}

async function identity(file: string, folder: boolean) {
  const stat = await fs.lstat(file, { bigint: true })
  if (folder ? !stat.isDirectory() : !stat.isFile()) return ''
  const parts = [stat.dev, stat.ino, stat.birthtimeNs]
  // A child rename legitimately changes the parent directory's mtime.
  if (!folder) parts.push(stat.size, stat.mtimeNs)
  return parts.join(':')
}

async function exists(file: string) {
  try {
    await fs.lstat(file)
    return true
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw e
  }
}

export async function moveDocument(pair: RenamePair, preview = false, internalFolder = false): Promise<RenameItemResult> {
  const { from, to, folder = false } = pair
  const fail = (message: string): RenameItemResult => ({ from, to, folder, ok: false, message })
  if (!validPair(pair) || path.dirname(from) !== path.dirname(to)) return fail('仅支持同一目录内改名')
  const name = path.basename(to)
  if (!name || name.startsWith('.') || invalidName.test(name) ||
    Array.from(name).some(ch => ch.charCodeAt(0) < 32) || Buffer.byteLength(name) > 255) {
    return fail('文件名无效或过长')
  }
  if (folder) {
    if (internalFolder ? !certFolder.test(name) : !pair.stamp || !certFolder.test(path.basename(from))) {
      return fail('目录记录无效')
    }
  } else if (!/\.(pdf|docx)$/i.test(from) || path.extname(from) !== path.extname(to)) {
    return fail('仅支持保留 PDF 或 DOCX 扩展名')
  }
  try {
    const stamp = await identity(from, folder)
    if (!stamp || (pair.stamp !== undefined && stamp !== pair.stamp)) return fail('源文件已变化，请重新选择')
    if (from === to) return { from, to, ok: true, stamp, folder }
    if (await exists(to)) return fail('目标名称已存在')
    if (!preview) {
      if (folder) {
        await fs.rename(from, to)
      } else {
        // link is exclusive even if a second task creates the target after preflight.
        await fs.link(from, to)
        if (await identity(to, false) !== stamp || await identity(from, false) !== stamp) {
          return fail('源文件发生变化，已保留两个名称，请核对')
        }
        try {
          await fs.unlink(from)
        } catch {
          if (await identity(to, false) === stamp && await identity(from, false) === stamp) await fs.unlink(to)
          return fail('原文件无法改名，请检查权限')
        }
      }
    }
    return { from, to, ok: true, stamp, folder }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT') return fail('源文件不存在或已移动')
    if (code === 'EEXIST') return fail('目标名称已存在')
    return fail('无法改名，请检查权限、文件占用及磁盘硬链接支持')
  }
}

export async function renameBatch(input: unknown, preview = false): Promise<RenameResponse> {
  if (!Array.isArray(input) || !input.length || input.length > 10000 || !input.every(validPair)) {
    return { ok: false, code: 'invalid', message: '重命名参数无效，单次最多 10000 项' }
  }
  const items: RenameItemResult[] = []
  const seen = new Set<string>()
  for (const pair of input) {
    const key = pair.to.normalize('NFC').toLowerCase()
    if (seen.has(key)) {
      items.push({ from: pair.from, to: pair.to, ok: false, message: '目标重复' })
    } else {
      seen.add(key)
      items.push(await moveDocument(pair, preview))
    }
  }
  const failed = items.filter(item => !item.ok).length
  return { ok: true, result: { total: items.length, renamed: preview ? 0 : items.length - failed, failed, items } }
}
