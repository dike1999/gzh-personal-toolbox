import path from 'node:path'
import { promises as fs, constants } from 'node:fs'
import { randomUUID } from 'node:crypto'

export function localTarget(root: string, ...segments: string[]) {
  const target = path.resolve(root, ...segments)
  const relative = path.relative(path.resolve(root), target)
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error('目标路径超出所选目录')
  }
  return target
}

export async function atomicSave(
  target: string, write: (file: string) => Promise<unknown>, backup = false,
) {
  const temp = target + '.' + randomUUID() + '.tmp'
  try {
    await write(temp)
    if (backup) {
      const ext = path.extname(target)
      await fs.copyFile(target, target.slice(0, -ext.length) + '_备份_' + Date.now() + ext, constants.COPYFILE_EXCL)
    }
    await fs.rename(temp, target)
  } finally {
    await fs.rm(temp, { force: true }).catch(() => {})
  }
}

export async function findSummary(folder: string, pattern: string, now = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0')
  const today = String(now.getFullYear()) + pad(now.getMonth() + 1) + pad(now.getDate())
  if (!pattern.includes('{date}')) throw new Error('当天汇总文件名必须包含 {date}')
  const file = localTarget(folder, pattern.replace('{date}', today))
  try {
    const stat = await fs.lstat(file)
    if (stat.isFile()) return { canceled: false, path: file }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('无法访问当天汇总目录')
  }
  return { canceled: true, path: '' }
}
