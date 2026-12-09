import {
  DEFAULT_WORKBENCH_SETTINGS,
  type ThemeMode,
  type WorkbenchSettings
} from '@shared/types'
import {
  STORAGE_KEYS,
  readLocalBool,
  readLocalJson,
  readLocalString,
  writeLocalBool,
  writeLocalJson,
  writeLocalString
} from '@/lib/storage'
import type { UiSettingsSlice, WorkbenchSliceCreator } from '../types'
import { tIn } from '../i18n'

function loadSettings(): WorkbenchSettings {
  const parsed = readLocalJson<Partial<WorkbenchSettings>>(STORAGE_KEYS.global.settings)
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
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
  return { ...DEFAULT_WORKBENCH_SETTINGS }
}

function persistSettings(next: WorkbenchSettings): void {
  writeLocalJson(STORAGE_KEYS.global.settings, next)
}

function getInitialTheme(): ThemeMode {
  const saved = readLocalString(STORAGE_KEYS.global.theme)
  if (saved === 'paper' || saved === 'graphite') return saved
  return 'paper'
}

export const createUiSettingsSlice: WorkbenchSliceCreator<UiSettingsSlice> = (set, get) => ({
  theme: getInitialTheme(),
  settings: loadSettings(),
  sidebarOpen: readLocalBool(STORAGE_KEYS.global.sidebarOpen, true),
  rightDockOpen: readLocalBool(STORAGE_KEYS.global.rightDockOpen, true),
  rightDockMaximized: readLocalBool(STORAGE_KEYS.global.rightDockMaximized, false),
  compileSheetOpen: false,
  commandPaletteOpen: false,
  settingsOpen: false,
  settingsTab: 'canvas',
  subCanvasDialogTarget: null,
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
    writeLocalString(STORAGE_KEYS.global.theme, next)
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
    writeLocalBool(STORAGE_KEYS.global.sidebarOpen, open)
    set({ sidebarOpen: open })
  },

  setRightDockOpen: (open) => {
    writeLocalBool(STORAGE_KEYS.global.rightDockOpen, open)
    set({ rightDockOpen: open })
  },

  setRightDockMaximized: (maximized) => {
    writeLocalBool(STORAGE_KEYS.global.rightDockMaximized, maximized)
    if (maximized) writeLocalBool(STORAGE_KEYS.global.rightDockOpen, true)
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

  setSubCanvasDialogTarget: (target) => set({ subCanvasDialogTarget: target }),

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
