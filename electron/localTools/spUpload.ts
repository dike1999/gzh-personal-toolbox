import type { Page } from 'playwright-core'

export interface ProjectUploadFile {
  row: number
  path: string
  name: string
  priorStatus?: string
}

export const SP_UPLOAD_SUCCESS = '上传成功'
const AWAITING_RECEIPT = '待核对：已提交，未在远端列表确认'
const UNKNOWN_RECEIPT = '待核对：无法确认远端上传结果'
const SAME_NAME = '待核对：远端已有同名文件，未重复提交'

export function needsSpUploadReview(status?: string): boolean {
  return status?.startsWith('待核对') ?? false
}

export async function readSpUploadNames(page: Page, names: string[]): Promise<ReadonlySet<string> | null> {
  const seen = await page.evaluate((expected) => {
    const key = (value?: string) => (value ?? '').trim().normalize('NFC').toLowerCase()
    const allowed = new Map(expected.map(name => [key(name), name]))
    const found = new Set<string>()
    const fileLists = new Set<Element>()
    const emptyLists = new Set<Element>()
    let readable = false
    for (const row of document.querySelectorAll<HTMLElement>('tr, [role="row"]')) {
      if (!row.getClientRects().length || row.closest('dialog, [role="dialog"], [aria-modal="true"], [aria-hidden="true"], .dialog-file-upload')) continue
      const list = row.closest('table, [role="table"], [role="grid"]')
      const headers = row.querySelectorAll<HTMLElement>('th, [role="columnheader"]')
      if (list && [...headers].some(cell => /^(文件名|文件名称|file name|filename)$/i.test(key(cell.innerText)))) fileLists.add(list)
      if (list && /^(暂无文件|暂无数据|no files|no data)$/i.test(key(row.innerText))) emptyLists.add(list)
      const actions = row.querySelectorAll<HTMLElement>('a, button, [data-action]')
      if (![...actions].some(action => action.getClientRects().length > 0 && (
        action.matches('[download], [data-action="download"], [title="下载"], [aria-label="下载"]') ||
        /^(下载|download)$/i.test(key(action.innerText))
      ))) continue
      readable = true
      for (const cell of row.querySelectorAll<HTMLElement>('td, [role="cell"], [role="gridcell"]')) {
        for (const value of [cell.innerText, cell.title, ...[...cell.querySelectorAll<HTMLElement>('a, [title]')]
          .filter(node => node.getClientRects().length > 0)
          .flatMap(node => [node.innerText, node.title])]) {
          const name = allowed.get(key(value))
          if (name) found.add(name)
        }
      }
    }
    if (!readable) readable = [...fileLists].some(list => emptyLists.has(list))
    return readable ? [...found] : null
  }, names)
  return seen === null ? null : new Set(seen)
}

export async function processSpUploads(
  files: ProjectUploadFile[],
  readNames: () => Promise<ReadonlySet<string> | null>,
  submit: (files: ProjectUploadFile[], onSubmit: () => void) => Promise<void>,
  signal?: AbortSignal,
): Promise<Map<number, string>> {
  const status = new Map<number, string>()
  const queue: ProjectUploadFile[] = []
  const counts = new Map<string, number>()
  const key = (name: string) => name.normalize('NFC').toLowerCase()
  for (const { name } of files) counts.set(key(name), (counts.get(key(name)) ?? 0) + 1)
  signal?.throwIfAborted()
  const before = await readNames().catch(() => null)
  signal?.throwIfAborted()

  for (const file of files) {
    const { row, name, priorStatus } = file
    const pending = priorStatus && needsSpUploadReview(priorStatus) ? priorStatus : undefined
    if (counts.get(key(name)) !== 1) {
      status.set(row, pending ?? '失败：本项目有多个同名待上传文件')
    } else if (pending) {
      // A possible prior submission is check-only, including after lookup failures.
      status.set(row, pending === AWAITING_RECEIPT && before?.has(name) ? SP_UPLOAD_SUCCESS : pending)
    } else if (before?.has(name)) {
      status.set(row, SAME_NAME)
    } else if (priorStatus && before === null) {
      status.set(row, '失败：远端文件列表无法核对，未重试上传')
    } else {
      queue.push(file)
    }
  }
  if (!queue.length) return status

  let submitted = false
  try {
    await submit(queue, () => { submitted = true })
  } catch {
    // A failure after handing files to the browser does not prove they were rejected.
  }
  signal?.throwIfAborted()
  if (!submitted) {
    for (const file of queue) status.set(file.row, '失败：未进入上传提交步骤')
    return status
  }

  const after = await readNames().catch(() => null)
  signal?.throwIfAborted()
  for (const { row, name } of queue) {
    status.set(row, before === null ? UNKNOWN_RECEIPT : after?.has(name) ? SP_UPLOAD_SUCCESS : AWAITING_RECEIPT)
  }
  return status
}
