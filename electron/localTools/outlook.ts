import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'

export interface OutlookDraftInput {
  to: string
  cc: string
  subject: string
  html: string
  attachments: string[]
}

export interface OutlookDraftResult {
  ok: boolean
  message: string
  entryId?: string
}

const PS_SCRIPT = `param(
  [Parameter(Mandatory=$true)][string]$JsonPath,
  [Parameter(Mandatory=$true)][string]$ResultPath
)
$ErrorActionPreference = "Stop"
$jobs = Get-Content -Raw -Encoding UTF8 -Path $JsonPath | ConvertFrom-Json
$outlook = New-Object -ComObject Outlook.Application
$namespace = $outlook.GetNamespace("MAPI")
$drafts = $namespace.GetDefaultFolder(16)
$results = @()
foreach ($job in $jobs) {
  $entry = [ordered]@{ ok = $false; message = ""; entryId = "" }
  try {
    $mail = $outlook.CreateItem(0)
    if ($job.to) { $mail.To = $job.to }
    if ($job.cc) { $mail.CC = $job.cc }
    $mail.Subject = $job.subject
    $mail.BodyFormat = 2
    $mail.HTMLBody = $job.html
    foreach ($attachment in $job.attachments) {
      if (Test-Path -LiteralPath $attachment) {
        $mail.Attachments.Add($attachment) | Out-Null
      } else {
        throw "附件不存在: $attachment"
      }
    }
    $mail.Save()
    try {
      $mail = $mail.Move($drafts)
    } catch {
      # Save() already places the item in Drafts on most Outlook versions.
    }
    try { $entry.entryId = [string]$mail.EntryID } catch { $entry.entryId = "" }
    $entry.ok = $true
    $entry.message = "已创建 Outlook 草稿"
  } catch {
    $entry.ok = $false
    $entry.message = "草稿创建失败: $($_.Exception.Message)"
  }
  $results += [pscustomobject]$entry
}
$encoding = New-Object System.Text.UTF8Encoding($false)
$json = $results | ConvertTo-Json -Depth 4
[System.IO.File]::WriteAllText($ResultPath, $json, $encoding)
`

export async function createOutlookDrafts(
  drafts: OutlookDraftInput[],
  log: (message: string) => void,
): Promise<OutlookDraftResult[]> {
  if (process.platform !== 'win32') {
    throw new Error('创建 Outlook 草稿仅支持 Windows + Microsoft Outlook')
  }
  if (!drafts.length) return []
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'outlook_drafts_'))
  const jsonPath = path.join(tempDir, 'jobs.json')
  const resultPath = path.join(tempDir, 'result.json')
  const scriptPath = path.join(tempDir, 'create_drafts.ps1')
  try {
    await fs.writeFile(jsonPath, JSON.stringify(drafts), 'utf8')
    await fs.writeFile(scriptPath, PS_SCRIPT, 'utf8')
    log(`调用 Outlook COM 创建 ${drafts.length} 封草稿…`)
    await new Promise<void>((resolve, reject) => {
      execFile(
        'powershell.exe',
        [
          '-NoProfile',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          scriptPath,
          '-JsonPath',
          jsonPath,
          '-ResultPath',
          resultPath,
        ],
        { windowsHide: true, timeout: 300000 },
        (error, stdout, stderr) => {
          if (stdout) log(stdout.trim())
          if (stderr) log(stderr.trim())
          if (error) reject(error)
          else resolve()
        },
      )
    })
    const raw = (await fs.readFile(resultPath, 'utf8')).replace(/^\uFEFF/, '')
    const parsed = JSON.parse(raw) as OutlookDraftResult | OutlookDraftResult[]
    return Array.isArray(parsed) ? parsed : [parsed]
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true })
  }
}
