import type { CanvasClipboardPayload } from '@/lib/canvasSelection'
import type { AlignMode, DistributeAxis } from '@shared/canvasArrange'
import type { StateCreator } from 'zustand'
import type { Connection, Edge, EdgeChange, Node, NodeChange } from '@xyflow/react'
import type { MessageKey } from '@shared/i18n'
import type {
  AppMetaInfo,
  CanvasDoc,
  CanvasFileSummary,
  CardColorPreset,
  EdgeColorPreset,
  EdgeStrokePattern,
  SubCanvasBundle,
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
  linkedCanvasFile?: string
  /** Preserved Obsidian node kinds that are not `.canvas` sub-canvas links. */
  rawNodeType?: 'file' | 'link'
  /** Original `file` path for non-.canvas file nodes (images, PDFs, ...). */
  rawFile?: string
  /** Original `url` for JSON Canvas link nodes. */
  rawUrl?: string
  /** Whitelist authorization allowing CLI `workhome card edit` to modify this card in-place. */
  aiEditable?: boolean
  /** Human anti-misclick lock preventing drag, resize, delete, and accidental edits. */
  locked?: boolean
  /** Marks a sub-canvas portal link as read-only reference in compiled output. */
  subCanvasReadOnly?: boolean
}

export interface SemanticEdgeData extends Record<string, unknown> {
  label: string
  colorPreset?: EdgeColorPreset
  strokePattern?: EdgeStrokePattern
  isNew?: boolean
}

export type WorkbenchNode = Node<CardNodeData, 'card' | 'group'>
export type WorkbenchEdge = Edge<SemanticEdgeData, 'semantic'>

/** Static tabs store an i18n key so their titles re-localize instantly. */
export interface LocalizedTabTitle {
  titleKey?: MessageKey
  titleParams?: Record<string, string | number>
}

export type RightTab =
  | ({ id: string; type: 'newtab'; title: string } & LocalizedTabTitle)
  | ({
      id: string
      type: 'terminal'
      title: string
      customTitle?: boolean
      autoCommandNamed?: boolean
    } & LocalizedTabTitle)
  | ({ id: string; type: 'files'; title: string } & LocalizedTabTitle)
  | ({
      id: string
      type: 'file-view'
      title: string
      filePath: string
      relPath: string
      forceRaw?: boolean
    } & LocalizedTabTitle)
  | ({ id: string; type: 'browser'; title: string; url: string } & LocalizedTabTitle)
  | ({ id: string; type: 'compile'; title: string } & LocalizedTabTitle)
  | ({ id: string; type: 'review'; title: string } & LocalizedTabTitle)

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
  linkedCanvasFile?: string
}

export interface SaveController {
  scheduleSave: () => void
  cancelPendingSave: () => void
  /** Monotonic edit revision — used to detect edits racing an in-flight save. */
  getRevision: () => number
}

export interface WorkspaceSlice {
  workspaceFolder: string
  recentWorkspaces: string[]
  canvases: CanvasFileSummary[]
  activeCanvasPath: string | null
  activeCanvasName: string
  activeCanvasReadOnly: boolean
  saveState: 'saved' | 'saving' | 'dirty'
  canvasBreadcrumbs: { path: string; name: string }[]
  lastFedDocByCanvas: Record<string, CanvasDoc>
  lastFedSubCanvasesByCanvas: Record<string, SubCanvasBundle>

  initWorkspace: () => Promise<void>
  selectWorkspaceFolder: () => Promise<void>
  openWorkspaceFolder: (folderPath: string) => Promise<void>
  refreshCanvases: () => Promise<void>
  syncAfterFileSystemMutation: (removedOrMovedPath?: string) => Promise<void>
  handleExternalFsChange: (event: WorkspaceExternalChangeEvent) => Promise<void>
  openCanvas: (
    filePath: string,
    opts?: { skipSaveCurrent?: boolean; preserveBreadcrumbs?: boolean }
  ) => Promise<void>
  openLinkedCanvas: (fileRef: string) => Promise<void>
  navigateBreadcrumb: (index: number) => Promise<void>
  createSubCanvasLinkCard: (
    x: number,
    y: number,
    name: string,
    opts?: { attachToNodeId?: string }
  ) => Promise<void>
  createSubCanvasUnder: (parentCanvasPath: string, name: string) => Promise<void>
  insertSubCanvasLinkCard: (
    x: number,
    y: number,
    canvasFileName: string,
    canvasName: string
  ) => void
  linkExistingCanvasToCard: (
    nodeId: string,
    canvasFileName: string,
    canvasName?: string
  ) => void
  unlinkSubCanvasFromCard: (nodeId: string) => void
  setCanvasReadOnly: (filePath: string, readOnly: boolean) => Promise<void>
  setSubCanvasPortalReadOnly: (nodeId: string, readOnly: boolean) => Promise<void>
  extractSelectionToSubCanvas: (selectedIds: string[], name: string) => Promise<void>
  pickAndInsertLinkedFilesAt: (x: number, y: number) => Promise<void>
  pickAndLinkFileToCard: (nodeId: string) => Promise<void>
  insertLinkedFileCardsAt: (
    x: number,
    y: number,
    files: { fullPath: string; name?: string }[]
  ) => void
  pasteImageAt: (x: number, y: number, base64Data: string, mimeType: string) => Promise<void>
  unlinkFileFromCard: (nodeId: string) => void
  recordFedDoc: (
    canvasPath: string,
    doc: CanvasDoc,
    terminalTabId?: string | null,
    subCanvases?: SubCanvasBundle
  ) => void
  clearFedDoc: (canvasPath: string, terminalTabId?: string | null) => void
  clearFedDocsForTerminal: (terminalTabId: string) => void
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
  clipboardCard: CanvasClipboardPayload | null
  activeEdgeId: string | null
  editingBodyNodeId: string | null
  editingCidNodeId: string | null
  focusNodeRequest: { nodeId: string; seq: number } | null
  focusNodesRequest: { nodeIds: string[]; seq: number } | null
  recentlyMutatedIds: string[]

  onNodesChange: (changes: NodeChange<WorkbenchNode>[]) => void
  onEdgesChange: (changes: EdgeChange<WorkbenchEdge>[]) => void
  onConnect: (connection: Connection) => void
  addCardAt: (
    x: number,
    y: number,
    initial?: {
      title?: string
      body?: string
      cidPrefix?: string
      linkedCanvasFile?: string
      rawNodeType?: 'file' | 'link'
      rawFile?: string
      width?: number
      height?: number
      colorPreset?: CardColorPreset
    }
  ) => string
  addGroupAt: (
    x: number,
    y: number,
    initial?: {
      title?: string
      width?: number
      height?: number
      colorPreset?: CardColorPreset
    }
  ) => string
  wrapSelectionInGroup: (ids: string[], title?: string) => string | null
  arrangeSelectedNodes: (
    action:
      | { kind: 'align'; mode: AlignMode }
      | { kind: 'distribute'; axis: DistributeAxis }
      | { kind: 'tidy' },
    ids?: string[]
  ) => void
  updateCardData: (id: string, patch: Partial<CardNodeData>) => void
  updateNodesData: (ids: string[], patch: Partial<CardNodeData>) => void
  renameCardCid: (id: string, rawCid: string) => { ok: boolean; error?: string; cid?: string }
  deleteNode: (id: string) => void
  deleteNodes: (ids: string[]) => void
  disconnectNode: (id: string) => void
  disconnectNodes: (ids: string[]) => void
  copyNode: (id: string) => void
  copyNodes: (ids: string[]) => void
  duplicateNode: (id: string) => void
  duplicateNodes: (ids: string[]) => void
  pasteCardAt: (x: number, y: number) => void
  replaceGraphWithHistory: (
    nodes: WorkbenchNode[],
    edges: WorkbenchEdge[],
    nextCCid?: number
  ) => void
  updateEdgeData: (id: string, patch: Partial<SemanticEdgeData>) => void
  reverseEdge: (id: string) => void
  deleteEdge: (id: string) => void
  setActiveEdgeId: (id: string | null) => void
  setEditingBodyNodeId: (id: string | null) => void
  setEditingCidNodeId: (id: string | null) => void
  requestFocusNode: (nodeId: string) => void
  requestFocusNodes: (nodeIds: string[]) => void
  clearRecentlyMutated: () => void
  undo: () => void
  redo: () => void
}

export interface DockSlice {
  rightTabs: RightTab[]
  activeRightTabId: string
  lastActiveTerminalTabId: string | null
  feedTargetTerminalTabId: string | null

  setActiveRightTab: (tabId: string) => void
  setFeedTargetTerminalTabId: (tabId: string | null) => void
  renameRightTab: (tabId: string, newTitle: string) => void
  setTerminalAutoTitle: (tabId: string, baseTitle: string, markCommandNamed?: boolean) => void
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
  closeFileViewTabs: () => void
}

export type SettingsTabId = 'canvas' | 'terminal' | 'compile' | 'about'

export type SubCanvasDialogTarget =
  | { mode: 'create-at'; x: number; y: number }
  | { mode: 'attach-card'; nodeId: string }
  | { mode: 'extract-selection'; selectedIds: string[] }

export interface UiSettingsSlice {
  theme: ThemeMode
  settings: WorkbenchSettings
  sidebarOpen: boolean
  rightDockOpen: boolean
  rightDockMaximized: boolean
  commandPaletteOpen: boolean
  settingsOpen: boolean
  settingsTab: SettingsTabId
  subCanvasDialogTarget: SubCanvasDialogTarget | null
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
  setSubCanvasDialogTarget: (target: SubCanvasDialogTarget | null) => void
  showToast: (msg: string) => void
  loadAppMeta: () => Promise<void>
  checkForUpdates: () => Promise<void>
  downloadAvailableUpdate: () => Promise<void>
  applyDownloadedUpdate: () => Promise<void>
  setUpdateDownloadProgress: (event: UpdateDownloadProgressEvent | null) => void
}

export type WorkbenchState = WorkspaceSlice & CanvasSlice & DockSlice & UiSettingsSlice

export type WorkbenchSliceCreator<T> = StateCreator<WorkbenchState, [], [], T>
