import type { StateCreator } from 'zustand'
import type { Connection, Edge, EdgeChange, Node, NodeChange } from '@xyflow/react'
import type {
  AppMetaInfo,
  CanvasDoc,
  CanvasFileSummary,
  CardColorPreset,
  EdgeColorPreset,
  EdgeStrokePattern,
  ThemeMode,
  UpdateCheckResult,
  UpdateDownloadProgressEvent,
  WorkbenchSettings,
  WorkspaceExternalChangeEvent
} from '@shared/types'

export interface CardNodeData extends Record<string, unknown> {
  cid: string
  title: string
  body: string
  tag?: string
  colorPreset: CardColorPreset
  collapsed?: boolean
  autoFocusTitle?: boolean
}

export interface SemanticEdgeData extends Record<string, unknown> {
  label: string
  colorPreset?: EdgeColorPreset
  strokePattern?: EdgeStrokePattern
  isNew?: boolean
}

export type WorkbenchNode = Node<CardNodeData, 'card'>
export type WorkbenchEdge = Edge<SemanticEdgeData, 'semantic'>

export type RightTab =
  | { id: string; type: 'newtab'; title: string }
  | { id: string; type: 'terminal'; title: string }
  | { id: string; type: 'files'; title: string }
  | {
      id: string
      type: 'file-view'
      title: string
      filePath: string
      relPath: string
      forceRaw?: boolean
    }
  | { id: string; type: 'browser'; title: string; url: string }
  | { id: string; type: 'compile'; title: string }
  | { id: string; type: 'review'; title: string }

export interface GraphSnapshot {
  nodes: WorkbenchNode[]
  edges: WorkbenchEdge[]
}

export interface CopiedCard {
  cidPrefix: string
  title: string
  body: string
  tag?: string
  colorPreset: CardColorPreset
  width: number
  height: number
}

export interface SaveController {
  scheduleSave: () => void
  cancelPendingSave: () => void
}

export interface WorkspaceSlice {
  workspaceFolder: string
  canvases: CanvasFileSummary[]
  activeCanvasPath: string | null
  activeCanvasName: string
  saveState: 'saved' | 'saving' | 'dirty'

  initWorkspace: () => Promise<void>
  selectWorkspaceFolder: () => Promise<void>
  refreshCanvases: () => Promise<void>
  syncAfterFileSystemMutation: (removedOrMovedPath?: string) => Promise<void>
  handleExternalFsChange: (event: WorkspaceExternalChangeEvent) => Promise<void>
  openCanvas: (filePath: string, opts?: { skipSaveCurrent?: boolean }) => Promise<void>
  createCanvas: (name: string) => Promise<void>
  renameCanvas: (filePath: string, newName: string) => Promise<void>
  duplicateCanvas: (filePath: string) => Promise<void>
  deleteCanvas: (filePath: string) => Promise<void>
  flushSaveNow: () => Promise<void>
  getCurrentRawDoc: () => CanvasDoc
}

export interface CanvasSlice {
  nodes: WorkbenchNode[]
  edges: WorkbenchEdge[]
  nextCid: number
  past: GraphSnapshot[]
  future: GraphSnapshot[]
  clipboardCard: CopiedCard | null
  activeEdgeId: string | null
  editingBodyNodeId: string | null
  editingCidNodeId: string | null
  focusNodeRequest: { nodeId: string; seq: number } | null

  onNodesChange: (changes: NodeChange<WorkbenchNode>[]) => void
  onEdgesChange: (changes: EdgeChange<WorkbenchEdge>[]) => void
  onConnect: (connection: Connection) => void
  addCardAt: (
    x: number,
    y: number,
    initial?: { title?: string; body?: string; cidPrefix?: string }
  ) => string
  updateCardData: (id: string, patch: Partial<CardNodeData>) => void
  renameCardCid: (id: string, rawCid: string) => { ok: boolean; error?: string; cid?: string }
  deleteNode: (id: string) => void
  disconnectNode: (id: string) => void
  copyNode: (id: string) => void
  duplicateNode: (id: string) => void
  pasteCardAt: (x: number, y: number) => void
  updateEdgeData: (id: string, patch: Partial<SemanticEdgeData>) => void
  reverseEdge: (id: string) => void
  deleteEdge: (id: string) => void
  setActiveEdgeId: (id: string | null) => void
  setEditingBodyNodeId: (id: string | null) => void
  setEditingCidNodeId: (id: string | null) => void
  requestFocusNode: (nodeId: string) => void
  undo: () => void
  redo: () => void
}

export interface DockSlice {
  rightTabs: RightTab[]
  activeRightTabId: string
  lastActiveTerminalTabId: string | null

  setActiveRightTab: (tabId: string) => void
  openNewRightTab: () => void
  openRightFeatureTab: (
    kind: 'terminal' | 'files' | 'browser' | 'compile' | 'review',
    replaceTabId?: string,
    url?: string
  ) => string
  openFilePreviewTab: (
    filePath: string,
    relPath: string,
    name: string,
    options?: { replaceTabId?: string; forceRaw?: boolean }
  ) => string
  openLocalInBrowserTab: (
    targetPath: string,
    title: string,
    replaceTabId?: string
  ) => Promise<void>
  updateRightTab: (tabId: string, patch: Partial<RightTab>) => void
  closeRightTab: (tabId: string) => void
  closeOtherRightTabs: (keepTabId: string) => void
  closeAllRightTabs: () => void
  closeFileTabsUnderPath: (targetPath: string) => void
}

export type SettingsTabId = 'canvas' | 'files' | 'terminal' | 'compile' | 'about'

export interface UiSettingsSlice {
  theme: ThemeMode
  settings: WorkbenchSettings
  sidebarOpen: boolean
  rightDockOpen: boolean
  rightDockMaximized: boolean
  compileSheetOpen: boolean
  commandPaletteOpen: boolean
  settingsOpen: boolean
  settingsTab: SettingsTabId
  lastToast: string | null
  appMeta: AppMetaInfo | null
  updateCheck: UpdateCheckResult | null
  updateChecking: boolean
  updateDownload: UpdateDownloadProgressEvent | null

  toggleTheme: () => void
  setTheme: (theme: ThemeMode) => void
  updateSettings: (patch: Partial<WorkbenchSettings>) => void
  resetSettings: () => void
  setSidebarOpen: (open: boolean) => void
  setRightDockOpen: (open: boolean) => void
  setRightDockMaximized: (maximized: boolean) => void
  toggleRightDockMaximized: () => void
  setCompileSheetOpen: (open: boolean) => void
  setCommandPaletteOpen: (open: boolean) => void
  setSettingsOpen: (open: boolean, tab?: SettingsTabId) => void
  setSettingsTab: (tab: SettingsTabId) => void
  showToast: (msg: string) => void
  loadAppMeta: () => Promise<void>
  checkForUpdates: () => Promise<void>
  downloadAvailableUpdate: () => Promise<void>
  applyDownloadedUpdate: () => Promise<void>
  setUpdateDownloadProgress: (event: UpdateDownloadProgressEvent | null) => void
}

export type WorkbenchState = WorkspaceSlice & CanvasSlice & DockSlice & UiSettingsSlice

export type WorkbenchSliceCreator<T> = StateCreator<WorkbenchState, [], [], T>
