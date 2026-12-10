import {
  DEFAULT_WORKBENCH_SETTINGS,
  type ThemeMode,
  type WorkbenchSettings
} from '@shared/types'
import { getTerminalColorScheme } from '@shared/terminalThemes'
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

type LegacyStoredSettings = Partial<WorkbenchSettings> & {
  snapToGrid?: boolean
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback
}

function finiteNumber(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value))
    : fallback
}

function loadSettings(): WorkbenchSettings {
  const parsed = readLocalJson<LegacyStoredSettings>(STORAGE_KEYS.global.settings)
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const migratedGridMode =
      parsed.gridSnapMode === 'off' ||
      parsed.gridSnapMode === 'drop' ||
      parsed.gridSnapMode === 'live'
        ? parsed.gridSnapMode
        : typeof parsed.snapToGrid === 'boolean'
          ? parsed.snapToGrid
            ? 'live'
            : 'off'
          : DEFAULT_WORKBENCH_SETTINGS.gridSnapMode
    const migratedTemplateId = oneOf(
      parsed.injectionTemplateId,
      ['generic', 'path-only', 'custom'] as const,
      DEFAULT_WORKBENCH_SETTINGS.injectionTemplateId as 'generic' | 'path-only' | 'custom'
    )
    const next: WorkbenchSettings = {
      locale: oneOf(parsed.locale, ['auto', 'zh-CN', 'en'] as const, DEFAULT_WORKBENCH_SETTINGS.locale),
      showDotGrid:
        typeof parsed.showDotGrid === 'boolean'
          ? parsed.showDotGrid
          : DEFAULT_WORKBENCH_SETTINGS.showDotGrid,
      scrollMode: oneOf(
        parsed.scrollMode,
        ['zoom', 'pan'] as const,
        DEFAULT_WORKBENCH_SETTINGS.scrollMode
      ),
      canvasDragMode: oneOf(
        parsed.canvasDragMode,
        ['pan', 'select'] as const,
        DEFAULT_WORKBENCH_SETTINGS.canvasDragMode
      ),
      autoCollapseOnZoom:
        typeof parsed.autoCollapseOnZoom === 'boolean'
          ? parsed.autoCollapseOnZoom
          : DEFAULT_WORKBENCH_SETTINGS.autoCollapseOnZoom,
      gridSnapMode: migratedGridMode,
      smartGuides:
        typeof parsed.smartGuides === 'boolean'
          ? parsed.smartGuides
          : DEFAULT_WORKBENCH_SETTINGS.smartGuides,
      edgeStyle: oneOf(
        parsed.edgeStyle,
        ['bezier', 'smoothstep'] as const,
        DEFAULT_WORKBENCH_SETTINGS.edgeStyle
      ),
      dockSide: oneOf(
        parsed.dockSide,
        ['right', 'left'] as const,
        DEFAULT_WORKBENCH_SETTINGS.dockSide
      ),
      showHiddenFiles:
        typeof parsed.showHiddenFiles === 'boolean'
          ? parsed.showHiddenFiles
          : DEFAULT_WORKBENCH_SETTINGS.showHiddenFiles,
      terminalFontFamily:
        typeof parsed.terminalFontFamily === 'string' && parsed.terminalFontFamily.trim()
          ? parsed.terminalFontFamily
          : DEFAULT_WORKBENCH_SETTINGS.terminalFontFamily,
      terminalFontSize: finiteNumber(
        parsed.terminalFontSize,
        11,
        20,
        DEFAULT_WORKBENCH_SETTINGS.terminalFontSize
      ),
      terminalLineHeight: finiteNumber(
        parsed.terminalLineHeight,
        1.0,
        1.45,
        DEFAULT_WORKBENCH_SETTINGS.terminalLineHeight
      ),
      terminalUseWebgl:
        typeof parsed.terminalUseWebgl === 'boolean'
          ? parsed.terminalUseWebgl
          : DEFAULT_WORKBENCH_SETTINGS.terminalUseWebgl,
      terminalColorScheme: getTerminalColorScheme(
        typeof parsed.terminalColorScheme === 'string' ? parsed.terminalColorScheme : undefined
      ).id,
      terminalRightClickMode: oneOf(
        parsed.terminalRightClickMode,
        ['menu', 'copy-paste', 'passthrough'] as const,
        DEFAULT_WORKBENCH_SETTINGS.terminalRightClickMode
      ),
      terminalShell:
        typeof parsed.terminalShell === 'string'
          ? parsed.terminalShell
          : DEFAULT_WORKBENCH_SETTINGS.terminalShell,
      terminalComposerEnabled:
        typeof parsed.terminalComposerEnabled === 'boolean'
          ? parsed.terminalComposerEnabled
          : DEFAULT_WORKBENCH_SETTINGS.terminalComposerEnabled,
      terminalComposerSendKey: oneOf(
        parsed.terminalComposerSendKey,
        ['ctrl-enter', 'enter'] as const,
        DEFAULT_WORKBENCH_SETTINGS.terminalComposerSendKey
      ),
      feedScopeMode: oneOf(
        parsed.feedScopeMode,
        ['full', 'diff', 'selected'] as const,
        DEFAULT_WORKBENCH_SETTINGS.feedScopeMode
      ),
      maxBodyChars: finiteNumber(
        parsed.maxBodyChars,
        0,
        20000,
        DEFAULT_WORKBENCH_SETTINGS.maxBodyChars
      ),
      injectionTemplateId: migratedTemplateId,
      customInjectionTemplate:
        typeof parsed.customInjectionTemplate === 'string'
          ? parsed.customInjectionTemplate
          : DEFAULT_WORKBENCH_SETTINGS.customInjectionTemplate,
      autoSubmitOnFeed:
        typeof parsed.autoSubmitOnFeed === 'boolean'
          ? parsed.autoSubmitOnFeed
          : DEFAULT_WORKBENCH_SETTINGS.autoSubmitOnFeed
    }
    return next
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
