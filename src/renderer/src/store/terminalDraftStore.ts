import { create } from 'zustand'
import { STORAGE_KEYS, readSessionJson, writeSessionJson, removeSessionKey } from '../lib/storage'

/**
 * Per-terminal-tab draft, recall-history and floating-composer layout store.
 *
 * Drafts and layouts survive tab switching, dock collapse/expand, canvas
 * switching and terminal session restarts because they are mirrored into
 * `sessionStorage` (tier 3 of the persistence model — best-effort, never
 * throws; Electron may run with storage disabled). History stays in memory
 * only: it is a short-lived recall buffer for the native composer, not user
 * data that must outlive the window.
 */
export const TERMINAL_DRAFT_STORAGE_KEY = STORAGE_KEYS.session.terminalDrafts
export const TERMINAL_COMPOSER_LAYOUT_STORAGE_KEY = STORAGE_KEYS.session.terminalComposerLayouts
export const TERMINAL_DRAFT_HISTORY_LIMIT = 30

/**
 * Geometry of the floating terminal composer for a single tab.
 * Kept per tab so resizing tab A never moves tab B's composer.
 */
export interface TerminalComposerLayout {
  expanded: boolean
  orbRight: number
  orbBottom: number
  barBottom: number
  /** null = full-width default; number = custom resized width in px */
  barWidth: number | null
  /** null = default horizontal inset; number = custom left offset in px */
  barLeft: number | null
}

export const DEFAULT_COMPOSER_LAYOUT: TerminalComposerLayout = {
  expanded: false,
  orbRight: 16,
  orbBottom: 16,
  barBottom: 16,
  barWidth: null,
  barLeft: null
}

export interface TerminalDraftState {
  /** Draft text keyed by terminal tab id. */
  drafts: Record<string, string>
  /** Newest-first sent/staged history keyed by terminal tab id. */
  history: Record<string, string[]>
  /** Floating composer geometry keyed by terminal tab id. */
  layouts: Record<string, TerminalComposerLayout>
  setDraft: (tabId: string, text: string) => void
  clearDraft: (tabId: string) => void
  pushHistory: (tabId: string, text: string) => void
  /** Merge a geometry patch onto this tab's layout only — never touches other tabs. */
  setLayout: (tabId: string, patch: Partial<TerminalComposerLayout>) => void
  removeTab: (tabId: string) => void
  /** Drop drafts, history & layouts for tab ids that no longer exist (boot + close reconciliation). */
  reconcileTabs: (validTabIds: Iterable<string>) => void
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function toFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function toNonNegative(value: unknown): number | null {
  const parsed = toFiniteNumber(value)
  return parsed === null ? null : Math.max(0, parsed)
}

function toOptionalNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null
  return toNonNegative(value)
}

/**
 * Normalise one layout entry. Returns null when the entry is unusable so the
 * caller can drop it; individual corrupt fields fall back to the defaults
 * instead of nuking the whole tab layout.
 */
function sanitizeLayout(value: unknown): TerminalComposerLayout | null {
  if (!isRecord(value)) return null
  const expanded = typeof value.expanded === 'boolean' ? value.expanded : DEFAULT_COMPOSER_LAYOUT.expanded
  return {
    expanded,
    orbRight: toNonNegative(value.orbRight) ?? DEFAULT_COMPOSER_LAYOUT.orbRight,
    orbBottom: toNonNegative(value.orbBottom) ?? DEFAULT_COMPOSER_LAYOUT.orbBottom,
    barBottom: toNonNegative(value.barBottom) ?? DEFAULT_COMPOSER_LAYOUT.barBottom,
    barWidth: toOptionalNumber(value.barWidth),
    barLeft: toOptionalNumber(value.barLeft)
  }
}

function isSameLayout(a: TerminalComposerLayout, b: TerminalComposerLayout): boolean {
  return (
    a.expanded === b.expanded &&
    a.orbRight === b.orbRight &&
    a.orbBottom === b.orbBottom &&
    a.barBottom === b.barBottom &&
    a.barWidth === b.barWidth &&
    a.barLeft === b.barLeft
  )
}

function loadDrafts(): Record<string, string> {
  const parsed = readSessionJson<unknown>(TERMINAL_DRAFT_STORAGE_KEY)
  if (!isRecord(parsed)) return {}
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value === 'string' && value.length > 0) out[key] = value
  }
  return out
}

function persistDrafts(drafts: Record<string, string>): void {
  if (Object.keys(drafts).length === 0) {
    removeSessionKey(TERMINAL_DRAFT_STORAGE_KEY)
  } else {
    writeSessionJson(TERMINAL_DRAFT_STORAGE_KEY, drafts)
  }
}

function loadLayouts(): Record<string, TerminalComposerLayout> {
  const parsed = readSessionJson<unknown>(TERMINAL_COMPOSER_LAYOUT_STORAGE_KEY)
  if (!isRecord(parsed)) return {}
  const out: Record<string, TerminalComposerLayout> = {}
  for (const [tabId, value] of Object.entries(parsed)) {
    if (!tabId) continue
    const layout = sanitizeLayout(value)
    if (layout) out[tabId] = layout
  }
  return out
}

function persistLayouts(layouts: Record<string, TerminalComposerLayout>): void {
  if (Object.keys(layouts).length === 0) {
    removeSessionKey(TERMINAL_COMPOSER_LAYOUT_STORAGE_KEY)
  } else {
    writeSessionJson(TERMINAL_COMPOSER_LAYOUT_STORAGE_KEY, layouts)
  }
}

export const useTerminalDraftStore = create<TerminalDraftState>()((set) => ({
  drafts: loadDrafts(),
  history: {},
  layouts: loadLayouts(),

  setDraft: (tabId, text) => {
    if (!tabId) return
    set((s) => {
      if (s.drafts[tabId] === text) return {}
      const drafts = { ...s.drafts }
      if (text) {
        drafts[tabId] = text
      } else {
        delete drafts[tabId]
      }
      persistDrafts(drafts)
      return { drafts }
    })
  },

  clearDraft: (tabId) => {
    if (!tabId) return
    set((s) => {
      if (!(tabId in s.drafts)) return {}
      const drafts = { ...s.drafts }
      delete drafts[tabId]
      persistDrafts(drafts)
      return { drafts }
    })
  },

  pushHistory: (tabId, text) => {
    const entry = text
    if (!tabId || !entry.trim()) return
    set((s) => {
      const prev = s.history[tabId] ?? []
      // Deduplicate consecutive identical entries (repeat sends / stages).
      if (prev[0] === entry) return {}
      const next = [entry, ...prev].slice(0, TERMINAL_DRAFT_HISTORY_LIMIT)
      return { history: { ...s.history, [tabId]: next } }
    })
  },

  setLayout: (tabId, patch) => {
    if (!tabId) return
    set((s) => {
      const existing = s.layouts[tabId]
      const base = existing ?? DEFAULT_COMPOSER_LAYOUT
      const merged = sanitizeLayout({ ...base, ...patch })
      if (!merged) return {}
      const layouts = { ...s.layouts }
      // Default geometry needs no storage entry — keeps sessionStorage small.
      if (isSameLayout(merged, DEFAULT_COMPOSER_LAYOUT)) {
        if (!existing) return {}
        delete layouts[tabId]
      } else {
        if (existing && isSameLayout(existing, merged)) return {}
        layouts[tabId] = merged
      }
      persistLayouts(layouts)
      return { layouts }
    })
  },

  removeTab: (tabId) => {
    if (!tabId) return
    set((s) => {
      const hasDraft = tabId in s.drafts
      const hasHistory = tabId in s.history
      const hasLayout = tabId in s.layouts
      if (!hasDraft && !hasHistory && !hasLayout) return {}
      const drafts = { ...s.drafts }
      const history = { ...s.history }
      const layouts = { ...s.layouts }
      delete drafts[tabId]
      delete history[tabId]
      delete layouts[tabId]
      if (hasDraft) persistDrafts(drafts)
      if (hasLayout) persistLayouts(layouts)
      return { drafts, history, layouts }
    })
  },

  reconcileTabs: (validTabIds) => {
    const valid = new Set(validTabIds)
    set((s) => {
      const knownIds = new Set([
        ...Object.keys(s.drafts),
        ...Object.keys(s.history),
        ...Object.keys(s.layouts)
      ])
      const drafts = { ...s.drafts }
      const history = { ...s.history }
      const layouts = { ...s.layouts }
      let draftsChanged = false
      let historyChanged = false
      let layoutsChanged = false
      for (const tabId of knownIds) {
        if (valid.has(tabId)) continue
        if (tabId in drafts) {
          delete drafts[tabId]
          draftsChanged = true
        }
        if (tabId in history) {
          delete history[tabId]
          historyChanged = true
        }
        if (tabId in layouts) {
          delete layouts[tabId]
          layoutsChanged = true
        }
      }
      if (!draftsChanged && !historyChanged && !layoutsChanged) return {}
      if (draftsChanged) persistDrafts(drafts)
      if (layoutsChanged) persistLayouts(layouts)
      return { drafts, history, layouts }
    })
  }
}))
