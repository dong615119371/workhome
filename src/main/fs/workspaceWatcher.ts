import fs from 'fs'
import path from 'path'
import type { WorkspaceExternalChangeEvent } from '@shared/types'
import { getWorkspaceCanvasesDir, listWorkspaceCanvases } from './canvasFiles'
import { ensureWorkbenchGitignore } from './sessionState'

const INTERNAL_WRITE_SUPPRESS_MS = 900
const DEBOUNCE_MS = 180

function normalizePathKey(p: string): string {
  return path.resolve(p).toLowerCase()
}

export class WorkspaceWatcher {
  private watcher: fs.FSWatcher | null = null
  private watchedFolder = ''
  private debounceTimer: NodeJS.Timeout | null = null
  private pendingFiles = new Set<string>()
  private recentInternalWrites = new Map<string, number>()
  private onChange: (event: WorkspaceExternalChangeEvent) => void

  constructor(onChange: (event: WorkspaceExternalChangeEvent) => void) {
    this.onChange = onChange
  }

  markInternalWrite(filePath: string): void {
    const key = normalizePathKey(filePath)
    this.recentInternalWrites.set(key, Date.now())
  }

  watch(folderPath: string): void {
    const resolved = path.resolve(folderPath)
    if (this.watcher && normalizePathKey(this.watchedFolder) === normalizePathKey(resolved)) {
      return
    }
    this.close()
    this.watchedFolder = resolved
    const canvasesDir = getWorkspaceCanvasesDir(resolved)
    fs.mkdirSync(canvasesDir, { recursive: true })
    ensureWorkbenchGitignore(resolved)

    try {
      this.watcher = fs.watch(canvasesDir, { persistent: false }, (_eventType, filename) => {
        if (!filename) return
        const name = String(filename)
        // Ignore atomic temp files (*.tmp) and non-.canvas files
        if (!name.toLowerCase().endsWith('.canvas')) return
        const fullPath = path.resolve(canvasesDir, name)
        const key = normalizePathKey(fullPath)
        const markedAt = this.recentInternalWrites.get(key)
        if (markedAt && Date.now() - markedAt < INTERNAL_WRITE_SUPPRESS_MS) {
          return
        }
        this.pendingFiles.add(fullPath)
        this.scheduleFlush()
      })
      this.watcher.on('error', () => {
        // Non-fatal watch error on transient OS handles
      })
    } catch {
      this.watcher = null
    }
  }

  private scheduleFlush(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer)
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null
      if (!this.watchedFolder || this.pendingFiles.size === 0) return

      const now = Date.now()
      // Prune expired suppression markers
      for (const [k, ts] of this.recentInternalWrites.entries()) {
        if (now - ts >= INTERNAL_WRITE_SUPPRESS_MS) {
          this.recentInternalWrites.delete(k)
        }
      }

      const changedFiles = [...this.pendingFiles].filter((f) => {
        const ts = this.recentInternalWrites.get(normalizePathKey(f))
        return !ts || now - ts >= INTERNAL_WRITE_SUPPRESS_MS
      })
      this.pendingFiles.clear()
      if (changedFiles.length === 0) return

      try {
        const info = listWorkspaceCanvases(this.watchedFolder)
        this.onChange({
          folderPath: this.watchedFolder,
          changedFiles,
          canvases: info.canvases
        })
      } catch {
        // Ignore transient read errors while external process swaps files
      }
    }, DEBOUNCE_MS)
  }

  close(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer)
      this.debounceTimer = null
    }
    this.pendingFiles.clear()
    if (this.watcher) {
      try {
        this.watcher.close()
      } catch {
        // Ignore
      }
      this.watcher = null
    }
    this.watchedFolder = ''
  }
}
