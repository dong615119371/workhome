import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  STORAGE_KEYS,
  readLocalBool,
  readLocalJson,
  readLocalNumber,
  readLocalString,
  readSessionJson,
  removeSessionKey,
  writeLocalBool,
  writeLocalJson,
  writeLocalNumber,
  writeLocalString,
  writeSessionJson,
  type StorageLike
} from '../src/renderer/src/lib/storage'

interface FakeStorage extends StorageLike {
  readonly entries: Map<string, string>
}

function createFakeStorage(initial?: Record<string, string>): FakeStorage {
  const entries = new Map<string, string>(Object.entries(initial ?? {}))
  return {
    entries,
    getItem: (key) => (entries.has(key) ? (entries.get(key) as string) : null),
    setItem: (key, value) => {
      entries.set(key, value)
    },
    removeItem: (key) => {
      entries.delete(key)
    }
  }
}

function createThrowingStorage(): StorageLike {
  return {
    getItem: () => {
      throw new Error('storage disabled')
    },
    setItem: () => {
      throw new Error('quota exceeded')
    },
    removeItem: () => {
      throw new Error('storage disabled')
    }
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('STORAGE_KEYS registry', () => {
  it('keeps every shipped key byte-identical (zero data loss on upgrade)', () => {
    expect(STORAGE_KEYS.global).toEqual({
      settings: 'wb-settings-v1',
      theme: 'wb-theme',
      sidebarOpen: 'wb-sidebar-open',
      rightDockOpen: 'wb-rightdock-open',
      rightDockMaximized: 'wb-rightdock-max',
      sidebarWidth: 'wb-sidebar-width-px',
      rightDockWidth: 'wb-terminal-width-px',
      recentWorkspaces: 'wb-recent-workspaces-v1'
    })
    expect(STORAGE_KEYS.session).toEqual({
      terminalDrafts: 'wb-terminal-drafts-v1',
      terminalComposerLayouts: 'wb-terminal-composer-layouts-v1'
    })
  })
})

describe('local storage helpers (tier 1)', () => {
  it('round-trips strings, booleans, numbers and JSON', () => {
    const storage = createFakeStorage()

    expect(writeLocalString('k-string', 'hello', storage)).toBe(true)
    expect(readLocalString('k-string', storage)).toBe('hello')

    expect(writeLocalBool('k-bool', false, storage)).toBe(true)
    expect(readLocalBool('k-bool', true, storage)).toBe(false)

    expect(writeLocalNumber('k-number', 42.5, storage)).toBe(true)
    expect(readLocalNumber('k-number', 0, 0, 100, storage)).toBe(42.5)

    expect(writeLocalJson('k-json', { theme: 'dark', n: 3 }, storage)).toBe(true)
    expect(readLocalJson<{ theme: string; n: number }>('k-json', storage)).toEqual({
      theme: 'dark',
      n: 3
    })
  })

  it('falls back for missing, corrupt and non-numeric values', () => {
    const storage = createFakeStorage({
      'k-bool': 'maybe',
      'k-number': 'not-a-number',
      'k-json': '{not json'
    })

    expect(readLocalString('missing', storage)).toBeNull()
    expect(readLocalBool('missing', true, storage)).toBe(true)
    expect(readLocalBool('k-bool', true, storage)).toBe(true)
    expect(readLocalNumber('k-number', 7, undefined, undefined, storage)).toBe(7)
    expect(readLocalJson('k-json', storage)).toBeNull()
  })

  it('accepts the usual boolean encodings', () => {
    const storage = createFakeStorage({ a: '1', b: 'off', c: ' YES ', d: 'TRUE' })
    expect(readLocalBool('a', false, storage)).toBe(true)
    expect(readLocalBool('b', true, storage)).toBe(false)
    expect(readLocalBool('c', false, storage)).toBe(true)
    expect(readLocalBool('d', false, storage)).toBe(true)
  })

  it('clamps numbers into the requested range', () => {
    const storage = createFakeStorage({ low: '4', high: '9001' })
    expect(readLocalNumber('low', 100, 120, 480, storage)).toBe(120)
    expect(readLocalNumber('high', 100, 120, 480, storage)).toBe(480)
    // Reversed / missing bounds never throw.
    expect(readLocalNumber('high', 0, undefined, undefined, storage)).toBe(9001)
  })

  it('refuses to persist non-finite numbers or unserialisable JSON', () => {
    const storage = createFakeStorage()
    expect(writeLocalNumber('k-nan', Number.NaN, storage)).toBe(false)
    expect(writeLocalNumber('k-inf', Number.POSITIVE_INFINITY, storage)).toBe(false)
    expect(storage.entries.size).toBe(0)

    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(writeLocalJson('k-circular', circular, storage)).toBe(false)
    expect(readLocalJson('k-circular', storage)).toBeNull()
  })

  it('never throws when storage itself throws', () => {
    const storage = createThrowingStorage()
    expect(readLocalString('k', storage)).toBeNull()
    expect(writeLocalString('k', 'v', storage)).toBe(false)
    expect(readLocalBool('k', true, storage)).toBe(true)
    expect(writeLocalBool('k', false, storage)).toBe(false)
    expect(readLocalNumber('k', 12, 0, 100, storage)).toBe(12)
    expect(writeLocalNumber('k', 12, storage)).toBe(false)
    expect(readLocalJson('k', storage)).toBeNull()
    expect(writeLocalJson('k', { a: 1 }, storage)).toBe(false)
  })

  it('degrades gracefully when an explicit null storage is passed', () => {
    expect(readLocalString('k', null)).toBeNull()
    expect(writeLocalString('k', 'v', null)).toBe(false)
    expect(readLocalNumber('k', 5, 0, 10, null)).toBe(5)
    expect(readSessionJson('k', null)).toBeNull()
    expect(writeSessionJson('k', { a: 1 }, null)).toBe(false)
    expect(removeSessionKey('k', null)).toBe(false)
  })

  it('defaults to the ambient localStorage when no override is given', () => {
    const ambient = createFakeStorage()
    vi.stubGlobal('localStorage', ambient)

    expect(writeLocalString(STORAGE_KEYS.global.theme, 'light')).toBe(true)
    expect(ambient.getItem(STORAGE_KEYS.global.theme)).toBe('light')
    expect(readLocalString(STORAGE_KEYS.global.theme)).toBe('light')
  })
})

describe('session storage helpers (tier 3)', () => {
  it('round-trips JSON and removes keys', () => {
    const storage = createFakeStorage()
    const layouts = { 'tab-1': { expanded: true } }

    expect(writeSessionJson(STORAGE_KEYS.session.terminalComposerLayouts, layouts, storage)).toBe(
      true
    )
    expect(
      readSessionJson<typeof layouts>(STORAGE_KEYS.session.terminalComposerLayouts, storage)
    ).toEqual(layouts)

    expect(removeSessionKey(STORAGE_KEYS.session.terminalComposerLayouts, storage)).toBe(true)
    expect(
      readSessionJson(STORAGE_KEYS.session.terminalComposerLayouts, storage)
    ).toBeNull()
  })

  it('defaults to the ambient sessionStorage when no override is given', () => {
    const ambient = createFakeStorage()
    vi.stubGlobal('sessionStorage', ambient)

    expect(writeSessionJson(STORAGE_KEYS.session.terminalDrafts, { 'tab-1': 'draft' })).toBe(true)
    expect(readSessionJson(STORAGE_KEYS.session.terminalDrafts)).toEqual({ 'tab-1': 'draft' })
    expect(removeSessionKey(STORAGE_KEYS.session.terminalDrafts)).toBe(true)
    expect(ambient.entries.size).toBe(0)
  })
})
