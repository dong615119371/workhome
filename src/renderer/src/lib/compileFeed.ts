import type { MessageKey } from '@shared/i18n'
import type { CompileMode, WorkbenchSettings } from '@shared/types'

/**
 * Normalize a filesystem path into a stable lookup key.
 * Windows separators and casing are unified so the same file always maps to
 * one key across IPC, sessionStorage and store state.
 */
export function normalizePathKey(p: string | null | undefined): string {
  if (!p) return ''
  return p.replace(/\//g, '\\').toLowerCase()
}

export interface CompileOptions {
  canvasName: string
  mode: CompileMode
  maxBodyChars: number
}

/** Single source of truth for compiler options derived from user settings. */
export function toCompileOptions(
  settings: Pick<WorkbenchSettings, 'compileMode' | 'maxBodyChars'>,
  canvasName: string
): CompileOptions {
  return {
    canvasName,
    mode: settings.compileMode,
    maxBodyChars: settings.maxBodyChars
  }
}

export interface DiffCounts {
  addedCount: number
  updatedCount: number
  removedCount: number
  edgeDeltaCount: number
}

export type TranslateFn = (
  key: MessageKey,
  params?: Record<string, string | number>
) => string

/** Localized one-line diff summary shared by quick-feed toasts and the preview. */
export function formatDiffSummary(t: TranslateFn, diff: DiffCounts): string {
  const parts = [
    t('app.diff.added', { count: diff.addedCount }),
    t('app.diff.updated', { count: diff.updatedCount }),
    t('app.diff.removed', { count: diff.removedCount })
  ]
  if (diff.edgeDeltaCount > 0) {
    parts.push(t('app.diff.edges', { count: diff.edgeDeltaCount }))
  }
  return parts.join(' · ')
}
