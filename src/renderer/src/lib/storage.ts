/**
 * Canonical persistence registry & safe browser-storage helpers for Workhome.
 *
 * Workhome persists data in **three distinct tiers**. Keeping them apart is what
 * keeps upgrades loss-free and keeps renderer state predictable:
 *
 * 1. **Global UI preferences — `localStorage`** (`STORAGE_KEYS.global`)
 *    Machine-wide, workspace-independent preferences (settings blob, theme,
 *    sidebar / right-dock open state, dock widths). These outlive every
 *    workspace and every window; they are read at boot before any workspace
 *    file is touched.
 *
 * 2. **Workspace files & state — main-process file system**
 *    The `.canvas` documents and `.workbench/state.json` live next to the
 *    user's project and are read/written by the main process (`src/main/fs`).
 *    They are *never* stored in `localStorage` / `sessionStorage`; the renderer
 *    only talks to them through IPC. This tier is therefore intentionally
 *    absent from `STORAGE_KEYS`.
 *
 * 3. **Session / per-tab UI transient state — `sessionStorage`**
 *    (`STORAGE_KEYS.session`) Per-tab composer drafts, recall history and
 *    floating-composer layouts. They must survive tab switches, dock
 *    collapse/expand and canvas switches, but they must *not* leak into the
 *    next window session, so they belong to `sessionStorage`.
 *
 * Every helper in this module is **best-effort and never throws**: Electron may
 * run with storage disabled, users may be in private mode, and the quota may be
 * exhausted. A persistence failure must never break typing, dragging or boot.
 * An optional `storage` override is accepted for unit testing (any object with
 * the three Web Storage methods works — a real DOM `Storage` satisfies it), and
 * defaults to the ambient `localStorage` / `sessionStorage`.
 */

/**
 * Canonical storage key registry. Values are the *existing* shipped keys and
 * must never be renamed casually: a rename silently drops user preferences on
 * upgrade (zero data loss is a hard requirement). Add new keys instead.
 */
export const STORAGE_KEYS = {
  /** Tier 1 — global UI preferences (`localStorage`). */
  global: {
    settings: 'wb-settings-v1',
    theme: 'wb-theme',
    sidebarOpen: 'wb-sidebar-open',
    rightDockOpen: 'wb-rightdock-open',
    rightDockMaximized: 'wb-rightdock-max',
    sidebarWidth: 'wb-sidebar-width-px',
    rightDockWidth: 'wb-terminal-width-px',
    recentWorkspaces: 'wb-recent-workspaces-v1'
  },
  /** Tier 3 — session / per-tab UI transient state (`sessionStorage`). */
  session: {
    terminalDrafts: 'wb-terminal-drafts-v1',
    terminalComposerLayouts: 'wb-terminal-composer-layouts-v1'
  }
} as const

/**
 * Minimal structural contract of the Web Storage API.
 * A DOM `Storage` instance (and any fake used in tests) satisfies it.
 */
export interface StorageLike {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
}

type StorageKind = 'localStorage' | 'sessionStorage'

function resolveStorage(kind: StorageKind, override?: StorageLike | null): StorageLike | null {
  if (override !== undefined) return override
  try {
    // Accessing the property itself can throw (disabled storage / sandbox).
    const bag = globalThis as unknown as Record<string, StorageLike | undefined>
    return bag[kind] ?? null
  } catch {
    return null
  }
}

function resolveLocalStorage(storage?: StorageLike | null): StorageLike | null {
  return resolveStorage('localStorage', storage)
}

function resolveSessionStorage(storage?: StorageLike | null): StorageLike | null {
  return resolveStorage('sessionStorage', storage)
}

function readRaw(storage: StorageLike | null, key: string): string | null {
  if (!storage || !key) return null
  try {
    return storage.getItem(key)
  } catch {
    return null
  }
}

function writeRaw(storage: StorageLike | null, key: string, value: string): boolean {
  if (!storage || !key) return false
  try {
    storage.setItem(key, value)
    return true
  } catch {
    return false
  }
}

function removeRaw(storage: StorageLike | null, key: string): boolean {
  if (!storage || !key) return false
  try {
    storage.removeItem(key)
    return true
  } catch {
    return false
  }
}

function parseBool(raw: string | null, fallback: boolean): boolean {
  if (raw === null) return fallback
  const normalized = raw.trim().toLowerCase()
  if (normalized === 'true' || normalized === '1' || normalized === 'on' || normalized === 'yes') return true
  if (normalized === 'false' || normalized === '0' || normalized === 'off' || normalized === 'no') return false
  return fallback
}

function clampNumber(value: number, min?: number, max?: number): number {
  let next = value
  if (typeof min === 'number' && Number.isFinite(min)) next = Math.max(min, next)
  if (typeof max === 'number' && Number.isFinite(max)) next = Math.min(max, next)
  return next
}

function readJson<T>(storage: StorageLike | null, key: string): T | null {
  const raw = readRaw(storage, key)
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed as T
  } catch {
    return null
  }
}

function writeJson(storage: StorageLike | null, key: string, value: unknown): boolean {
  let serialized: string
  try {
    serialized = JSON.stringify(value)
  } catch {
    // Circular structures etc. — silently skip, UI must keep running.
    return false
  }
  if (serialized === undefined) return false
  return writeRaw(storage, key, serialized)
}

/* ------------------------------------------------------------------ *
 * Tier 1 — global UI preferences (`localStorage`)
 * ------------------------------------------------------------------ */

export function readLocalString(key: string, storage?: StorageLike | null): string | null {
  return readRaw(resolveLocalStorage(storage), key)
}

export function writeLocalString(key: string, value: string, storage?: StorageLike | null): boolean {
  return writeRaw(resolveLocalStorage(storage), key, value)
}

export function readLocalBool(
  key: string,
  fallback: boolean,
  storage?: StorageLike | null
): boolean {
  return parseBool(readLocalString(key, storage), fallback)
}

export function writeLocalBool(key: string, value: boolean, storage?: StorageLike | null): boolean {
  return writeLocalString(key, value ? 'true' : 'false', storage)
}

export function readLocalNumber(
  key: string,
  fallback: number,
  min?: number,
  max?: number,
  storage?: StorageLike | null
): number {
  const raw = readLocalString(key, storage)
  if (raw === null) return fallback
  const parsed = Number(raw.trim())
  if (!Number.isFinite(parsed)) return fallback
  return clampNumber(parsed, min, max)
}

export function writeLocalNumber(
  key: string,
  value: number,
  storage?: StorageLike | null
): boolean {
  if (!Number.isFinite(value)) return false
  return writeLocalString(key, String(value), storage)
}

export function readLocalJson<T = unknown>(key: string, storage?: StorageLike | null): T | null {
  return readJson<T>(resolveLocalStorage(storage), key)
}

export function writeLocalJson(key: string, value: unknown, storage?: StorageLike | null): boolean {
  return writeJson(resolveLocalStorage(storage), key, value)
}

/* ------------------------------------------------------------------ *
 * Tier 3 — session / per-tab UI transient state (`sessionStorage`)
 * ------------------------------------------------------------------ */

export function readSessionJson<T = unknown>(key: string, storage?: StorageLike | null): T | null {
  return readJson<T>(resolveSessionStorage(storage), key)
}

export function writeSessionJson(
  key: string,
  value: unknown,
  storage?: StorageLike | null
): boolean {
  return writeJson(resolveSessionStorage(storage), key, value)
}

export function removeSessionKey(key: string, storage?: StorageLike | null): boolean {
  return removeRaw(resolveSessionStorage(storage), key)
}
