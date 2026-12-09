import { create } from 'zustand'

/**
 * Per-terminal-tab draft & input-history store.
 *
 * Drafts survive tab switching, dock collapse/expand, canvas switching and
 * terminal session restarts because they are mirrored into `sessionStorage`
 * (best-effort, never throws — Electron may run with storage disabled).
 * History stays in memory only: it is a short-lived recall buffer for the
 * native composer, not user data that must outlive the window.
 */
export const TERMINAL_DRAFT_STORAGE_KEY = 'wb-terminal-drafts-v1'
export const TERMINAL_DRAFT_HISTORY_LIMIT = 30

export interface TerminalDraftState {
  /** Draft text keyed by terminal tab id. */
  drafts: Record<string, string>
  /** Newest-first sent/staged history keyed by terminal tab id. */
  history: Record<string, string[]>
  setDraft: (tabId: string, text: string) => void
  clearDraft: (tabId: string) => void
  pushHistory: (tabId: string, text: string) => void
  removeTab: (tabId: string) => void
  /** Drop drafts & history for tab ids that no longer exist (boot + close reconciliation). */
  reconcileTabs: (validTabIds: Iterable<string>) => void
}

function readSessionStorage(): Storage | null {
  try {
    if (typeof sessionStorage === 'undefined') return null
    return sessionStorage
  } catch {
    return null
  }
}

function loadDrafts(): Record<string, string> {
  const storage = readSessionStorage()
  if (!storage) return {}
  try {
    const raw = storage.getItem(TERMINAL_DRAFT_STORAGE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, string> = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string' && value.length > 0) out[key] = value
    }
    return out
  } catch {
    return {}
  }
}

function persistDrafts(drafts: Record<string, string>): void {
  const storage = readSessionStorage()
  if (!storage) return
  try {
    if (Object.keys(drafts).length === 0) {
      storage.removeItem(TERMINAL_DRAFT_STORAGE_KEY)
    } else {
      storage.setItem(TERMINAL_DRAFT_STORAGE_KEY, JSON.stringify(drafts))
    }
  } catch {
    // Quota / permission failures must never break typing.
  }
}

export const useTerminalDraftStore = create<TerminalDraftState>()((set) => ({
  drafts: loadDrafts(),
  history: {},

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

  removeTab: (tabId) => {
    if (!tabId) return
    set((s) => {
      const hasDraft = tabId in s.drafts
      const hasHistory = tabId in s.history
      if (!hasDraft && !hasHistory) return {}
      const drafts = { ...s.drafts }
      const history = { ...s.history }
      delete drafts[tabId]
      delete history[tabId]
      if (hasDraft) persistDrafts(drafts)
      return { drafts, history }
    })
  },

  reconcileTabs: (validTabIds) => {
    const valid = new Set(validTabIds)
    set((s) => {
      const staleIds = new Set([...Object.keys(s.drafts), ...Object.keys(s.history)])
      const drafts = { ...s.drafts }
      const history = { ...s.history }
      let draftsChanged = false
      let historyChanged = false
      for (const tabId of staleIds) {
        if (valid.has(tabId)) continue
        if (tabId in drafts) {
          delete drafts[tabId]
          draftsChanged = true
        }
        if (tabId in history) {
          delete history[tabId]
          historyChanged = true
        }
      }
      if (!draftsChanged && !historyChanged) return {}
      if (draftsChanged) persistDrafts(drafts)
      return { drafts, history }
    })
  }
}))
