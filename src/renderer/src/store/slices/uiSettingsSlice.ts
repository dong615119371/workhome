import {
  DEFAULT_WORKBENCH_SETTINGS,
  type ThemeMode,
  type WorkbenchSettings
} from '@shared/types'
import type { UiSettingsSlice, WorkbenchSliceCreator } from '../types'
import { tIn } from '../i18n'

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
  settingsTab: 'canvas',
  lastToast: null,
  appMeta: null,
  updateCheck: null,
  updateChecking: false,
  updateDownload: null,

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
    get().showToast(tIn(get().settings.locale, 'uiSettings.toast.reset'))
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
  setSettingsOpen: (open, tab) =>
    set((s) => ({
      settingsOpen: open,
      settingsTab: tab ?? s.settingsTab
    })),
  setSettingsTab: (tab) => set({ settingsTab: tab }),

  showToast: (msg) => {
    set({ lastToast: msg })
    setTimeout(() => {
      if (get().lastToast === msg) set({ lastToast: null })
    }, 2400)
  },

  loadAppMeta: async () => {
    try {
      const meta = await window.workbench.getAppMeta()
      set({ appMeta: meta })
    } catch {
      // ignore in non-Electron environments
    }
  },

  checkForUpdates: async () => {
    if (get().updateChecking) return
    set({ updateChecking: true })
    try {
      const result = await window.workbench.checkForUpdates()
      set({ updateCheck: result, updateChecking: false })
      if (result.status === 'available' && result.release) {
        get().showToast(tIn(get().settings.locale, 'uiSettings.toast.updateAvailable', { version: result.release.version }))
      }
    } catch (err) {
      const meta = get().appMeta
      set({
        updateChecking: false,
        updateCheck: {
          status: 'error',
          currentVersion: meta?.version ?? '0.0.0',
          repoSlug: meta?.repoSlug ?? '',
          checkedAt: Date.now(),
          message: err instanceof Error ? err.message : tIn(get().settings.locale, 'uiSettings.toast.checkFailed')
        }
      })
    }
  },

  downloadAvailableUpdate: async () => {
    const release = get().updateCheck?.release
    if (!release) return
    set({
      updateDownload: {
        status: 'downloading',
        version: release.version,
        receivedBytes: 0,
        totalBytes: release.assetSize,
        percent: 0
      }
    })
    try {
      const done = await window.workbench.downloadUpdate(release)
      set({ updateDownload: done })
      if (done.status === 'downloaded') {
        get().showToast(
          tIn(get().settings.locale, 'uiSettings.toast.downloadReady', { version: release.version })
        )
      } else if (done.message) {
        get().showToast(done.message)
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : tIn(get().settings.locale, 'uiSettings.toast.downloadFailed')
      set({
        updateDownload: {
          status: 'error',
          version: release.version,
          receivedBytes: 0,
          totalBytes: release.assetSize,
          percent: 0,
          message
        }
      })
      get().showToast(message)
    }
  },

  applyDownloadedUpdate: async () => {
    const filePath = get().updateDownload?.filePath
    if (!filePath) return
    try {
      const res = await window.workbench.applyDownloadedUpdate(filePath)
      get().showToast(res.message)
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : tIn(get().settings.locale, 'uiSettings.toast.applyFailed'))
    }
  },

  setUpdateDownloadProgress: (event) => set({ updateDownload: event })
})
