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

/**
 * Composite diff-baseline key scoped per `(canvasPath, terminalTabId)` so
 * feeding Agent A never hides pending canvas diffs from Agent B.
 */
export function makeFedBaselineKey(
  canvasPath: string | null | undefined,
  terminalTabId?: string | null
): string {
  const pathKey = normalizePathKey(canvasPath)
  if (!pathKey) return ''
  const termKey = terminalTabId?.trim() || 'default'
  return `${pathKey}::${termKey}`
}

/**
 * Format an absolute path for terminal prompt injection: wrap in double quotes
 * only when it contains whitespace so CLI Agents never split the path argument.
 */
export function formatPathForPrompt(filePath: string): string {
  return /\s/.test(filePath) ? `"${filePath}"` : filePath
}

/**
 * Resolve which open terminal tab should receive the next feed:
 * explicit target > active terminal tab > last active terminal tab > first terminal tab.
 */
export function resolveEffectiveFeedTerminalId(state: {
  rightTabs: { id: string; type: string }[]
  activeRightTabId: string
  lastActiveTerminalTabId: string | null
  feedTargetTerminalTabId: string | null
}): string | null {
  const termIds = state.rightTabs.filter((t) => t.type === 'terminal').map((t) => t.id)
  if (termIds.length === 0) return null
  if (state.feedTargetTerminalTabId && termIds.includes(state.feedTargetTerminalTabId)) {
    return state.feedTargetTerminalTabId
  }
  if (termIds.includes(state.activeRightTabId)) {
    return state.activeRightTabId
  }
  if (state.lastActiveTerminalTabId && termIds.includes(state.lastActiveTerminalTabId)) {
    return state.lastActiveTerminalTabId
  }
  return termIds[0]
}

export interface CompileOptions {
  canvasName: string
  mode: CompileMode
  maxBodyChars: number
}

/** Single source of truth for compiler options derived from user settings. */
export function toCompileOptions(
  settings: Pick<WorkbenchSettings, 'maxBodyChars'> & { compileMode?: CompileMode },
  canvasName: string
): CompileOptions {
  return {
    canvasName,
    mode: settings.compileMode ?? 'concise',
    maxBodyChars: settings.maxBodyChars
  }
}

export interface DiffCounts {
  addedCount: number
  updatedCount: number
  removedCount: number
  edgeDeltaCount: number
  /** Changed canvases outside the root document (optional for backward compatibility). */
  subCanvasChangedCount?: number
}

export type TranslateFn = (
  key: MessageKey,
  params?: Record<string, string | number>
) => string

/** Pending i18n key for sub-canvas change counts (falls back when not yet translated). */
const SUB_DIFF_KEY = 'app.diff.subs' as MessageKey

/** Detect Simplified Chinese output without needing the caller to pass a locale. */
function isChineseLocale(t: TranslateFn): boolean {
  return /[\u4e00-\u9fff]/.test(t('app.diff.added', { count: 1 }))
}

/**
 * Localized sub-canvas change counter. Uses `app.diff.subs` when the dictionary
 * provides it and otherwise falls back to inline zh-CN / en wording.
 */
export function formatSubCanvasDelta(t: TranslateFn, count: number): string {
  const translated = t(SUB_DIFF_KEY, { count })
  if (translated && translated !== SUB_DIFF_KEY) return translated
  return isChineseLocale(t) ? `子图 ${count}` : `subs ${count}`
}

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
  const subCanvasChangedCount = diff.subCanvasChangedCount ?? 0
  if (subCanvasChangedCount > 0) {
    parts.push(formatSubCanvasDelta(t, subCanvasChangedCount))
  }
  return parts.join(' · ')
}
