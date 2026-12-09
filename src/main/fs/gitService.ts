import fs from 'fs'
import path from 'path'
import { execFile } from 'child_process'
import { promisify } from 'util'
import type { GitChangedFile, GitStatusSummary } from '@shared/types'
import { assertInsideWorkspace } from './pathGuard'
import { readWorkspaceFile } from './workspaceFiles'

const execFileAsync = promisify(execFile)

export async function getGitSummary(workspaceFolder: string): Promise<GitStatusSummary> {
  try {
    await execFileAsync('git', ['rev-parse', '--is-inside-work-tree'], {
      cwd: workspaceFolder,
      timeout: 2500
    })
  } catch {
    return { isRepo: false, branch: '', changedFiles: [] }
  }

  let branch = ''
  try {
    const { stdout } = await execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: workspaceFolder,
      timeout: 2500
    })
    branch = stdout.trim()
  } catch {
    branch = ''
  }

  const changedFiles: GitChangedFile[] = []
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['-c', 'core.quotePath=false', 'status', '--porcelain=v1', '-uall'],
      {
        cwd: workspaceFolder,
        timeout: 3500,
        maxBuffer: 2 * 1024 * 1024
      }
    )
    for (const rawLine of stdout.split(/\r?\n/)) {
      if (!rawLine.trim()) continue
      const status = rawLine.slice(0, 2).trim() || 'M'
      let filePath = rawLine.slice(3).trim()
      if (filePath.includes(' -> ')) {
        filePath = filePath.split(' -> ').pop()!.trim()
      }
      if (filePath.startsWith('"') && filePath.endsWith('"')) {
        filePath = filePath.slice(1, -1)
      }
      changedFiles.push({ status, path: filePath })
    }
  } catch {
    // ignore
  }

  return { isRepo: true, branch, changedFiles }
}

export async function getGitFileDiff(
  workspaceFolder: string,
  relPath: string
): Promise<string> {
  // Validate path stays inside workspace
  const fullPath = assertInsideWorkspace(workspaceFolder, path.join(workspaceFolder, relPath))
  const safeRel = path.relative(workspaceFolder, fullPath).replace(/\\/g, '/')

  try {
    const { stdout } = await execFileAsync(
      'git',
      ['-c', 'core.quotePath=false', 'diff', '--', safeRel],
      {
        cwd: workspaceFolder,
        timeout: 3500,
        maxBuffer: 2 * 1024 * 1024
      }
    )
    if (stdout.trim()) return stdout

    const { stdout: staged } = await execFileAsync(
      'git',
      ['-c', 'core.quotePath=false', 'diff', '--cached', '--', safeRel],
      {
        cwd: workspaceFolder,
        timeout: 3500,
        maxBuffer: 2 * 1024 * 1024
      }
    )
    if (staged.trim()) return staged

    // For untracked file, preview its content as added lines
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      const read = readWorkspaceFile(workspaceFolder, fullPath)
      if (read.kind === 'markdown' || read.kind === 'text') {
        const lines = (read.content ?? '').split('\n').slice(0, 400)
        return `--- /dev/null\n+++ b/${safeRel}\n@@ -0,0 +1,${lines.length} @@\n${lines
          .map((l) => `+${l}`)
          .join('\n')}`
      }
      return `(Untracked non-text file: ${safeRel})`
    }
    return '(No textual diff for this file)'
  } catch (err) {
    return err instanceof Error ? err.message : 'Failed to read diff'
  }
}
