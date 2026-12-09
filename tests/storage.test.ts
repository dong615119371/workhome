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
import type { TerminalComposerLayout } from '../src/renderer/src/store/terminalDraftStore'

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
      rightDockWidth: 'wb-terminal-width-px'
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

describe('terminal composer layouts (per-tab isolation)', () => {
  let session: FakeStorage

  beforeEach(() => {
    session = createFakeStorage()
    vi.stubGlobal('sessionStorage', session)
    vi.resetModules()
  })

  async function loadStore() {
    const mod = await import('../src/renderer/src/store/terminalDraftStore')
    return mod
  }

  it('keeps tab A geometry completely independent from tab B', async () => {
    const { useTerminalDraftStore, DEFAULT_COMPOSER_LAYOUT } = await loadStore()
    const store = useTerminalDraftStore.getState()

    store.setLayout('tab-a', { orbRight: 300, orbBottom: 120 })
    store.setLayout('tab-b', { expanded: true, barWidth: 480 })
    store.setLayout('tab-a', { barWidth: 200, barLeft: 40, expanded: true })

    const layouts = useTerminalDraftStore.getState().layouts
    expect(layouts['tab-a']).toEqual<TerminalComposerLayout>({
      ...DEFAULT_COMPOSER_LAYOUT,
      orbRight: 300,
      orbBottom: 120,
      expanded: true,
      barWidth: 200,
      barLeft: 40
    })
    expect(layouts['tab-b']).toEqual<TerminalComposerLayout>({
      ...DEFAULT_COMPOSER_LAYOUT,
      expanded: true,
      barWidth: 480
    })
  })

  it('treats an untouched tab as defaults and does not store it', async () => {
    const { useTerminalDraftStore, DEFAULT_COMPOSER_LAYOUT } = await loadStore()
    useTerminalDraftStore.getState().setLayout('tab-a', { orbRight: 44 })

    const layouts = useTerminalDraftStore.getState().layouts
    expect(layouts['tab-b']).toBeUndefined()
    expect(layouts['tab-a']).not.toEqual(DEFAULT_COMPOSER_LAYOUT)
    expect(layouts['tab-a'].orbBottom).toBe(DEFAULT_COMPOSER_LAYOUT.orbBottom)
  })

  it('persists layouts into sessionStorage under the canonical key', async () => {
    const { useTerminalDraftStore } = await loadStore()
    useTerminalDraftStore.getState().setLayout('tab-a', { barWidth: 320 })

    const raw = session.getItem(STORAGE_KEYS.session.terminalComposerLayouts)
    expect(raw).toBeTruthy()
    expect(JSON.parse(raw as string)['tab-a'].barWidth).toBe(320)
  })

  it('falls back to defaults for a tab with a tab A style layout that was never set', async () => {
    const { useTerminalDraftStore } = await loadStore()
    useTerminalDraftStore.getState().setLayout('tab-b', { barLeft: 88 })

    expect(useTerminalDraftStore.getState().layouts['tab-a']).toBeUndefined()
    expect(useTerminalDraftStore.getState().layouts['tab-b'].barLeft).toBe(88)
  })

  it('sanitises corrupt persisted layouts instead of breaking the UI', async () => {
    session.setItem(
      STORAGE_KEYS.session.terminalComposerLayouts,
      JSON.stringify({
        'tab-a': { expanded: true, orbRight: 'nope', barWidth: 240, barLeft: null },
        'tab-b': 'garbage',
        'tab-c': null,
        'tab-d': { orbBottom: Number.NaN }
      })
    )
    const { useTerminalDraftStore, DEFAULT_COMPOSER_LAYOUT } = await loadStore()
    const layouts = useTerminalDraftStore.getState().layouts

    expect(layouts['tab-a']).toEqual<TerminalComposerLayout>({
      ...DEFAULT_COMPOSER_LAYOUT,
      expanded: true,
      barWidth: 240,
      barLeft: null
    })
    expect(layouts['tab-b']).toBeUndefined()
    expect(layouts['tab-c']).toBeUndefined()
    expect(layouts['tab-d']).toEqual(DEFAULT_COMPOSER_LAYOUT)
  })

  it('survives entirely unreadable persisted JSON', async () => {
    session.setItem(STORAGE_KEYS.session.terminalComposerLayouts, '{totally broken')
    session.setItem(STORAGE_KEYS.session.terminalDrafts, '[1,2,3]')
    const { useTerminalDraftStore } = await loadStore()

    expect(useTerminalDraftStore.getState().layouts).toEqual({})
    expect(useTerminalDraftStore.getState().drafts).toEqual({})
  })
})

describe('terminalDraftStore tab teardown', () => {
  let session: FakeStorage

  beforeEach(() => {
    session = createFakeStorage()
    vi.stubGlobal('sessionStorage', session)
    vi.resetModules()
  })

  async function loadStore() {
    return await import('../src/renderer/src/store/terminalDraftStore')
  }

  function seedTwoTabs(
    store: ReturnType<(typeof import('../src/renderer/src/store/terminalDraftStore'))['useTerminalDraftStore']['getState']>
  ): void {
    store.setDraft('tab-a', 'draft a')
    store.setDraft('tab-b', 'draft b')
    store.pushHistory('tab-a', 'sent a')
    store.pushHistory('tab-b', 'sent b')
    store.setLayout('tab-a', { orbRight: 220, barWidth: 200 })
    store.setLayout('tab-b', { expanded: true, barLeft: 30 })
  }

  it('removeTab drops the draft, history and layout of that tab only', async () => {
    const { useTerminalDraftStore } = await loadStore()
    seedTwoTabs(useTerminalDraftStore.getState())
    useTerminalDraftStore.getState().removeTab('tab-a')

    const state = useTerminalDraftStore.getState()
    expect(state.drafts['tab-a']).toBeUndefined()
    expect(state.history['tab-a']).toBeUndefined()
    expect(state.layouts['tab-a']).toBeUndefined()

    expect(state.drafts['tab-b']).toBe('draft b')
    expect(state.history['tab-b']).toEqual(['sent b'])
    expect(state.layouts['tab-b']).toEqual<TerminalComposerLayout>({
      expanded: true,
      orbRight: 16,
      orbBottom: 16,
      barBottom: 16,
      barWidth: null,
      barLeft: 30
    })

    // sessionStorage mirror is clean too: only tab B survives.
    const persistedLayouts = JSON.parse(
      session.getItem(STORAGE_KEYS.session.terminalComposerLayouts) as string
    )
    expect(Object.keys(persistedLayouts)).toEqual(['tab-b'])
    const persistedDrafts = JSON.parse(
      session.getItem(STORAGE_KEYS.session.terminalDrafts) as string
    )
    expect(Object.keys(persistedDrafts)).toEqual(['tab-b'])
  })

  it('reconcileTabs drops stale layouts while preserving live tabs', async () => {
    const { useTerminalDraftStore } = await loadStore()
    seedTwoTabs(useTerminalDraftStore.getState())

    useTerminalDraftStore.getState().reconcileTabs(['tab-b'])

    const state = useTerminalDraftStore.getState()
    expect(state.layouts['tab-a']).toBeUndefined()
    expect(state.drafts['tab-a']).toBeUndefined()
    expect(state.history['tab-a']).toBeUndefined()
    expect(state.layouts['tab-b']?.barLeft).toBe(30)

    const persistedLayouts = JSON.parse(
      session.getItem(STORAGE_KEYS.session.terminalComposerLayouts) as string
    )
    expect(Object.keys(persistedLayouts)).toEqual(['tab-b'])
  })

  it('reconcileTabs with no live tabs clears the layout key entirely', async () => {
    const { useTerminalDraftStore } = await loadStore()
    seedTwoTabs(useTerminalDraftStore.getState())

    useTerminalDraftStore.getState().reconcileTabs([])

    expect(useTerminalDraftStore.getState().layouts).toEqual({})
    expect(session.getItem(STORAGE_KEYS.session.terminalComposerLayouts)).toBeNull()
    expect(session.getItem(STORAGE_KEYS.session.terminalDrafts)).toBeNull()
  })
})
