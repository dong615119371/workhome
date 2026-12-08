import {
  DEFAULT_WORKBENCH_SETTINGS,
  type ThemeMode,
  type WorkbenchSettings
} from '@shared/types'
import type { UiSettingsSlice, WorkbenchSliceCreator } from '../types'

function loadSettings(): WorkbenchSettings {
  try {
    const raw = localStorage.getItem('wb-settings-v1')
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WorkbenchSettings>
      const migratedGridMode =
        parsed.gridSnapMode ??
        (typeof parsed.snapToGrid === 'boolean'
          ? parsed.snapToGrid
            ? 'live'
            : 'off'
          : DEFAULT_WORKBENCH_SETTINGS.gridSnapMode)
      return {
        ...DEFAULT_WORKBENCH_SETTINGS,
        ...parsed,
        gridSnapMode: migratedGridMode,
        snapToGrid: migratedGridMode !== 'off'
      }
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_WORKBENCH_SETTINGS }
}

function persistSettings(next: WorkbenchSettings): void {
  try {
    localStorage.setItem('wb-settings-v1', JSON.stringify(next))
  } catch {
    // ignore
  }
}

function getInitialBool(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key)
    if (raw === 'true') return true
    if (raw === 'false') return false
  } catch {
    // ignore
  }
  return fallback
}

function getInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem('wb-theme')
    if (saved === 'paper' || saved === 'graphite') return saved
  } catch {
    // ignore
  }
  return 'paper'
}

export const createUiSettingsSlice: WorkbenchSliceCreator<UiSettingsSlice> = (set, get) => ({
  theme: getInitialTheme(),
  settings: loadSettings(),
  sidebarOpen: getInitialBool('wb-sidebar-open', true),
  rightDockOpen: getInitialBool('wb-rightdock-open', true),
  rightDockMaximized: getInitialBool('wb-rightdock-max', false),
  compileSheetOpen: false,
  commandPaletteOpen: false,
  settingsOpen: false,
  lastToast: null,

  toggleTheme: () => {
    const next: ThemeMode = get().theme === 'paper' ? 'graphite' : 'paper'
    get().setTheme(next)
  },

  setTheme: (next) => {
    document.documentElement.setAttribute('data-theme', next)
    try {
      localStorage.setItem('wb-theme', next)
    } catch {
      // ignore
    }
    set({ theme: next })
  },

  updateSettings: (patch) => {
    set((s) => {
      const next = { ...s.settings, ...patch }
      persistSettings(next)
      return { settings: next }
    })
  },

  resetSettings: () => {
    const fresh = { ...DEFAULT_WORKBENCH_SETTINGS }
    persistSettings(fresh)
    set({ settings: fresh })
    get().showToast('已恢复默认设置')
  },

  setSidebarOpen: (open) => {
    try {
      localStorage.setItem('wb-sidebar-open', String(open))
    } catch {
      // ignore
    }
    set({ sidebarOpen: open })
  },

  setRightDockOpen: (open) => {
    try {
      localStorage.setItem('wb-rightdock-open', String(open))
    } catch {
      // ignore
    }
    set({ rightDockOpen: open })
  },

  setRightDockMaximized: (maximized) => {
    try {
      localStorage.setItem('wb-rightdock-max', String(maximized))
      if (maximized) localStorage.setItem('wb-rightdock-open', 'true')
    } catch {
      // ignore
    }
    set((s) => ({
      rightDockMaximized: maximized,
      rightDockOpen: maximized ? true : s.rightDockOpen
    }))
  },

  toggleRightDockMaximized: () => {
    const s = get()
    if (!s.rightDockOpen) {
      get().setRightDockMaximized(true)
    } else {
      get().setRightDockMaximized(!s.rightDockMaximized)
    }
  },

  setCompileSheetOpen: (open) => {
    if (open) {
      get().openRightFeatureTab('compile')
    }
    set({ compileSheetOpen: false })
  },

  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setSettingsOpen: (open) => set({ settingsOpen: open }),

  showToast: (msg) => {
    set({ lastToast: msg })
    setTimeout(() => {
      if (get().lastToast === msg) set({ lastToast: null })
    }, 2400)
  }
})
