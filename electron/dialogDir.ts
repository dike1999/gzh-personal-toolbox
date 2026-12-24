import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

const dirs = new Map<string, string>()
let loaded = false
let saveTail: Promise<void> = Promise.resolve()

function stateFile(): string {
  return path.join(app.getPath('userData'), 'dialog-dirs.json')
}

async function load(): Promise<void> {
  if (loaded) return
  loaded = true
  try {
    const raw = await fs.readFile(stateFile(), 'utf8')
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string' && path.isAbsolute(value)) dirs.set(key, value)
    }
  } catch {
    // Missing or invalid state uses the system dialog default directory.
  }
}

export async function dialogDefaultPath(key: string): Promise<string | undefined> {
  await load()
  const value = dirs.get(key)
  if (!value) return undefined
  try {
    if ((await fs.stat(value)).isDirectory()) return value
  } catch {
    // Ignore directories that were moved or deleted.
  }
  dirs.delete(key)
  return undefined
}

export async function rememberDialogDir(key: string, dir: string | undefined): Promise<void> {
  if (!dir || !path.isAbsolute(dir)) return
  await load()
  if (dirs.get(key) === dir) return
  dirs.set(key, dir)
  saveTail = saveTail.catch(() => {}).then(async () => {
    const file = stateFile()
    const temp = file + '.' + randomUUID()
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
    try {
      await fs.writeFile(temp, JSON.stringify(Object.fromEntries(dirs)), { mode: 0o600 })
      await fs.rename(temp, file)
    } catch {
      await fs.rm(temp, { force: true }).catch(() => {})
    }
  })
  await saveTail
}
