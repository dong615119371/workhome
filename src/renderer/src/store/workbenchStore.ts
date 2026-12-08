import { create } from 'zustand'
import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange
} from '@xyflow/react'
import { handleIdToSide, sideToHandleId } from '@shared/edgeRouter'
import {
  DEFAULT_WORKBENCH_SETTINGS,
  LEGACY_KIND_LABEL,
  allocateNextCid,
  extractNodeTitleAndBody,
  normalizeCardCid,
  parseCardCid,
  serializeNodeMarkdownText,
  type CanvasDoc,
  type CanvasEdgeRaw,
  type CanvasFileSummary,
  type CanvasNodeRaw,
  type CardColorPreset,
  type EdgeColorPreset,
  type EdgeStrokePattern,
  type ThemeMode,
  type WorkbenchSettings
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

function makeTabId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`
}

function samePath(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  return a.replace(/\//g, '\\').toLowerCase() === b.replace(/\//g, '\\').toLowerCase()
}

interface GraphSnapshot {
  nodes: WorkbenchNode[]
  edges: WorkbenchEdge[]
}

interface CopiedCard {
  cidPrefix: string
  title: string
  body: string
  tag?: string
  colorPreset: CardColorPreset
  width: number
  height: number
}

function cloneSnapshot(nodes: WorkbenchNode[], edges: WorkbenchEdge[]): GraphSnapshot {
  return {
    nodes: nodes.map((n) => ({
      ...n,
      position: { ...n.position },
      data: { ...n.data, autoFocusTitle: false }
    })),
    edges: edges.map((e) => ({
      ...e,
      data: e.data ? { ...e.data, isNew: false } : { label: '' }
    }))
  }
}

function rawDocToFlow(doc: CanvasDoc): {
  nodes: WorkbenchNode[]
  edges: WorkbenchEdge[]
  nextCid: number
} {
  const rawNodes = (doc.nodes ?? []).filter((n) => n.type !== 'group')
  const usedCids = new Set<string>()
  let maxCNum = 0

  const nodes: WorkbenchNode[] = rawNodes.map((n) => {
    const norm = normalizeCardCid(n['x-wb']?.cid)
    let cid: string
    if (norm && !usedCids.has(norm)) {
      cid = norm
    } else {
      cid = allocateNextCid(usedCids, 'C')
    }
    usedCids.add(cid)
    const parsed = parseCardCid(cid)
    if (parsed && parsed.prefix === 'C' && parsed.num > maxCNum) {
      maxCNum = parsed.num
    }

    const { title, body } = extractNodeTitleAndBody(n)
    return {
      id: n.id,
      type: 'card',
      position: { x: Math.round(n.x ?? 0), y: Math.round(n.y ?? 0) },
      width: Math.max(180, Math.round(n.width ?? 260)),
      height: Math.max(88, Math.round(n.height ?? 130)),
      data: {
        cid,
        title,
        body,
        tag: n['x-wb']?.tag,
        colorPreset: n['x-wb']?.colorPreset ?? 'none',
        collapsed: n['x-wb']?.collapsed ?? false
      }
    }
  })

  const alloc = Math.max(doc['x-wb']?.nextCid ?? 1, maxCNum + 1)

  const nodeIds = new Set(nodes.map((n) => n.id))
  const edges: WorkbenchEdge[] = (doc.edges ?? [])
    .filter((e) => nodeIds.has(e.fromNode) && nodeIds.has(e.toNode))
    .map((e) => {
      const legacyKind = e['x-wb']?.kind
      const fallbackLabel = legacyKind ? LEGACY_KIND_LABEL[legacyKind] ?? '' : ''
      return {
        id: e.id,
        source: e.fromNode,
        target: e.toNode,
        sourceHandle: sideToHandleId(e.fromSide),
        targetHandle: sideToHandleId(e.toSide),
        type: 'semantic',
        data: {
          label: e.label ?? fallbackLabel,
          colorPreset: e['x-wb']?.colorPreset ?? 'default',
          strokePattern: e['x-wb']?.strokePattern ?? 'solid'
        }
      }
    })

  return { nodes, edges, nextCid: alloc }
}

export function flowToRawDoc(
  nodes: WorkbenchNode[],
  edges: WorkbenchEdge[],
  nextCid: number
): CanvasDoc {
  const rawNodes: CanvasNodeRaw[] = nodes.map((n) => {
    const w = Math.round(n.measured?.width ?? n.width ?? 260)
    const h = Math.round(n.measured?.height ?? n.height ?? 130)
    return {
      id: n.id,
      type: 'text',
      x: Math.round(n.position.x),
      y: Math.round(n.position.y),
      width: w,
      height: h,
      text: serializeNodeMarkdownText(n.data.title, n.data.body),
      'x-wb': {
        cid: n.data.cid,
        title: n.data.title,
        body: n.data.body,
        tag: n.data.tag,
        colorPreset: n.data.colorPreset,
        collapsed: n.data.collapsed
      }
    }
  })

  const rawEdges: CanvasEdgeRaw[] = edges.map((e) => {
    const colorPreset = e.data?.colorPreset
    const strokePattern = e.data?.strokePattern
    const hasWbExt =
      (colorPreset && colorPreset !== 'default') ||
      (strokePattern && strokePattern !== 'solid')
    return {
      id: e.id,
      fromNode: e.source,
      fromSide: handleIdToSide(e.sourceHandle),
      toNode: e.target,
      toSide: handleIdToSide(e.targetHandle),
      fromEnd: 'none',
      toEnd: 'arrow',
      label: e.data?.label || undefined,
      ...(hasWbExt
        ? {
            'x-wb': {
              colorPreset: colorPreset && colorPreset !== 'default' ? colorPreset : undefined,
              strokePattern:
                strokePattern && strokePattern !== 'solid' ? strokePattern : undefined
            }
          }
        : {})
    }
  })

  return {
    'x-wb': {
      version: 1,
      nextCid
    },
    nodes: rawNodes,
    edges: rawEdges
  }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null
let lastTextHistoryAt = 0
const MAX_HISTORY = 50

function loadSettings(): WorkbenchSettings {
  try {
    const raw = localStorage.getItem('wb-settings-v1')
    if (raw) {
      return { ...DEFAULT_WORKBENCH_SETTINGS, ...(JSON.parse(raw) as Partial<WorkbenchSettings>) }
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

interface WorkbenchState {
  workspaceFolder: string
  canvases: CanvasFileSummary[]
  activeCanvasPath: string | null
  activeCanvasName: string
  nodes: WorkbenchNode[]
  edges: WorkbenchEdge[]
  nextCid: number

  past: GraphSnapshot[]
  future: GraphSnapshot[]
  clipboardCard: CopiedCard | null

  theme: ThemeMode
  settings: WorkbenchSettings
  sidebarOpen: boolean
  rightDockOpen: boolean
  rightTabs: RightTab[]
  activeRightTabId: string
  lastActiveTerminalTabId: string | null
  compileSheetOpen: boolean
  commandPaletteOpen: boolean
  settingsOpen: boolean

  activeEdgeId: string | null
  editingBodyNodeId: string | null
  editingCidNodeId: string | null
  focusNodeRequest: { nodeId: string; seq: number } | null

  saveState: 'saved' | 'saving' | 'dirty'
  lastToast: string | null

  // Workspace Actions
  initWorkspace: () => Promise<void>
  selectWorkspaceFolder: () => Promise<void>
  refreshCanvases: () => Promise<void>
  syncAfterFileSystemMutation: (removedOrMovedPath?: string) => Promise<void>
  openCanvas: (filePath: string, opts?: { skipSaveCurrent?: boolean }) => Promise<void>
  createCanvas: (name: string) => Promise<void>
  renameCanvas: (filePath: string, newName: string) => Promise<void>
  duplicateCanvas: (filePath: string) => Promise<void>
  deleteCanvas: (filePath: string) => Promise<void>

  // Graph Actions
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

  // History Actions
  undo: () => void
  redo: () => void

  // UI & Settings Actions
  toggleTheme: () => void
  setTheme: (theme: ThemeMode) => void
  updateSettings: (patch: Partial<WorkbenchSettings>) => void
  resetSettings: () => void
  setSidebarOpen: (open: boolean) => void
  setRightDockOpen: (open: boolean) => void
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
  setCompileSheetOpen: (open: boolean) => void
  setCommandPaletteOpen: (open: boolean) => void
  setSettingsOpen: (open: boolean) => void
  showToast: (msg: string) => void
  flushSaveNow: () => Promise<void>
  getCurrentRawDoc: () => CanvasDoc
}

export const useWorkbenchStore = create<WorkbenchState>((set, get) => {
  const scheduleSave = (): void => {
    set({ saveState: 'dirty' })
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      void get().flushSaveNow()
    }, 350)
  }

  const pushHistory = (): void => {
    const s = get()
    const snap = cloneSnapshot(s.nodes, s.edges)
    set({
      past: [...s.past.slice(-(MAX_HISTORY - 1)), snap],
      future: []
    })
  }

  return {
    workspaceFolder: '',
    canvases: [],
    activeCanvasPath: null,
    activeCanvasName: '',
    nodes: [],
    edges: [],
    nextCid: 1,

    past: [],
    future: [],
    clipboardCard: null,

    theme: getInitialTheme(),
    settings: loadSettings(),
    sidebarOpen: getInitialBool('wb-sidebar-open', true),
    rightDockOpen: getInitialBool('wb-rightdock-open', true),
    rightTabs: [{ id: 'term-default', type: 'terminal', title: '终端' }],
    activeRightTabId: 'term-default',
    lastActiveTerminalTabId: 'term-default',
    compileSheetOpen: false,
    commandPaletteOpen: false,
    settingsOpen: false,

    activeEdgeId: null,
    editingBodyNodeId: null,
    editingCidNodeId: null,
    focusNodeRequest: null,

    saveState: 'saved',
    lastToast: null,

    initWorkspace: async () => {
      const info = await window.workbench.initDefaultWorkspace()
      set({
        workspaceFolder: info.folderPath,
        canvases: info.canvases
      })
      if (info.canvases.length > 0) {
        await get().openCanvas(info.canvases[0].fullPath, { skipSaveCurrent: true })
      } else {
        await get().createCanvas('未命名画布')
      }
    },

    selectWorkspaceFolder: async () => {
      await get().flushSaveNow()
      const info = await window.workbench.selectWorkspaceFolder()
      if (!info) return
      set((prev) => {
        // Close stale file-view tabs belonging to the previous workspace
        const keptTabs = prev.rightTabs.filter((t) => t.type !== 'file-view')
        const finalTabs: RightTab[] =
          keptTabs.length > 0
            ? keptTabs
            : [{ id: makeTabId('newtab'), type: 'newtab', title: '新标签页' }]
        const activeStillExists = finalTabs.some((t) => t.id === prev.activeRightTabId)
        return {
          workspaceFolder: info.folderPath,
          canvases: info.canvases,
          activeCanvasPath: null,
          activeCanvasName: '',
          nodes: [],
          edges: [],
          nextCid: 1,
          past: [],
          future: [],
          activeEdgeId: null,
          rightTabs: finalTabs,
          activeRightTabId: activeStillExists ? prev.activeRightTabId : finalTabs[0].id
        }
      })
      if (info.canvases.length > 0) {
        await get().openCanvas(info.canvases[0].fullPath, { skipSaveCurrent: true })
      } else {
        await get().createCanvas('未命名画布')
      }
      get().showToast(`已切换工作区：${info.folderPath}`)
    },

    refreshCanvases: async () => {
      await get().syncAfterFileSystemMutation()
    },

    syncAfterFileSystemMutation: async (removedOrMovedPath?: string) => {
      const folder = get().workspaceFolder
      if (!folder) return

      const currentPath = get().activeCanvasPath
      const affectedCurrent =
        Boolean(removedOrMovedPath && currentPath && samePath(currentPath, removedOrMovedPath))
      if (affectedCurrent && saveTimer) {
        clearTimeout(saveTimer)
        saveTimer = null
      }

      const info = await window.workbench.listCanvases(folder)
      set({ canvases: info.canvases })

      const stillExists =
        currentPath && info.canvases.some((c) => samePath(c.fullPath, currentPath))

      if (!stillExists) {
        // Never write back a deleted canvas
        if (saveTimer) {
          clearTimeout(saveTimer)
          saveTimer = null
        }
        set({ activeCanvasPath: null })
        if (info.canvases.length > 0) {
          await get().openCanvas(info.canvases[0].fullPath, { skipSaveCurrent: true })
        } else {
          await get().createCanvas('未命名画布')
        }
      }
    },

    openCanvas: async (filePath: string, opts?: { skipSaveCurrent?: boolean }) => {
      const curPath = get().activeCanvasPath
      if (!opts?.skipSaveCurrent && curPath && !samePath(curPath, filePath)) {
        await get().flushSaveNow()
      }
      const doc = await window.workbench.readCanvas(filePath)
      const { nodes, edges, nextCid } = rawDocToFlow(doc)
      const summary = get().canvases.find((c) => samePath(c.fullPath, filePath))
      const fallbackName = filePath.split(/[\\/]/).pop()?.replace(/\.canvas$/i, '') ?? '画布'
      set({
        activeCanvasPath: filePath,
        activeCanvasName: summary?.name ?? fallbackName,
        nodes,
        edges,
        nextCid,
        past: [],
        future: [],
        activeEdgeId: null,
        editingBodyNodeId: null,
        saveState: 'saved'
      })
    },

    createCanvas: async (name: string) => {
      const folder = get().workspaceFolder
      if (!folder) return
      await get().flushSaveNow()
      const { summary, doc } = await window.workbench.createCanvas(folder, name)
      const { nodes, edges, nextCid } = rawDocToFlow(doc)
      const info = await window.workbench.listCanvases(folder)
      set({
        canvases: info.canvases,
        activeCanvasPath: summary.fullPath,
        activeCanvasName: summary.name,
        nodes,
        edges,
        nextCid,
        past: [],
        future: [],
        activeEdgeId: null,
        editingBodyNodeId: null,
        saveState: 'saved'
      })
      get().showToast(`已新建画布「${summary.name}」`)
    },

    renameCanvas: async (filePath: string, newName: string) => {
      try {
        await get().flushSaveNow()
        const updated = await window.workbench.renameCanvas(filePath, newName)
        const folder = get().workspaceFolder
        const info = await window.workbench.listCanvases(folder)
        set((s) => ({
          canvases: info.canvases,
          activeCanvasPath: s.activeCanvasPath === filePath ? updated.fullPath : s.activeCanvasPath,
          activeCanvasName: s.activeCanvasPath === filePath ? updated.name : s.activeCanvasName
        }))
      } catch (err) {
        get().showToast(err instanceof Error ? err.message : '重命名失败')
      }
    },

    duplicateCanvas: async (filePath: string) => {
      try {
        await get().flushSaveNow()
        const { summary, doc } = await window.workbench.duplicateCanvas(filePath)
        const { nodes, edges, nextCid } = rawDocToFlow(doc)
        const info = await window.workbench.listCanvases(get().workspaceFolder)
        set({
          canvases: info.canvases,
          activeCanvasPath: summary.fullPath,
          activeCanvasName: summary.name,
          nodes,
          edges,
          nextCid,
          past: [],
          future: [],
          activeEdgeId: null,
          editingBodyNodeId: null,
          saveState: 'saved'
        })
        get().showToast(`已创建副本「${summary.name}」`)
      } catch (err) {
        get().showToast(err instanceof Error ? err.message : '复制画布失败')
      }
    },

    deleteCanvas: async (filePath: string) => {
      try {
        const list = get().canvases
        if (list.length <= 1) {
          get().showToast('至少需要保留一张画布，无法全部删除')
          return
        }

        const isCurrent = samePath(get().activeCanvasPath, filePath)
        if (isCurrent) {
          // Cancel any pending autosave and detach activeCanvasPath BEFORE trashing,
          // so openCanvas() / timers can NEVER write the deleted file back to disk.
          if (saveTimer) {
            clearTimeout(saveTimer)
            saveTimer = null
          }
          set({ activeCanvasPath: null })
        } else {
          await get().flushSaveNow()
        }

        const targetSummary = list.find((c) => samePath(c.fullPath, filePath))
        await window.workbench.trashPath(filePath)
        get().closeFileTabsUnderPath(filePath)

        const info = await window.workbench.listCanvases(get().workspaceFolder)
        set({ canvases: info.canvases })

        if (isCurrent) {
          if (info.canvases.length > 0) {
            await get().openCanvas(info.canvases[0].fullPath, { skipSaveCurrent: true })
          } else {
            await get().createCanvas('未命名画布')
          }
        }
        get().showToast(`已将「${targetSummary?.name ?? '画布'}」移至回收站`)
      } catch (err) {
        // Re-sync in case delete failed after detaching activeCanvasPath
        await get().syncAfterFileSystemMutation()
        get().showToast(err instanceof Error ? err.message : '删除画布失败')
      }
    },

    onNodesChange: (changes) => {
      const isStructural = changes.some((c) => c.type === 'remove')
      const isDragStart = changes.some((c) => c.type === 'position' && c.dragging === true)
      if (isStructural) {
        pushHistory()
      } else if (isDragStart && Date.now() - lastTextHistoryAt > 400) {
        pushHistory()
        lastTextHistoryAt = Date.now()
      }

      set((s) => ({
        nodes: applyNodeChanges(changes, s.nodes) as WorkbenchNode[]
      }))
      const shouldPersist = changes.some(
        (c) =>
          c.type === 'remove' ||
          c.type === 'add' ||
          (c.type === 'position' && c.dragging === false) ||
          (c.type === 'dimensions' && c.resizing === false)
      )
      if (shouldPersist) scheduleSave()
    },

    onEdgesChange: (changes) => {
      if (changes.some((c) => c.type === 'remove')) {
        pushHistory()
      }
      set((s) => {
        const nextEdges = applyEdgeChanges(changes, s.edges) as WorkbenchEdge[]
        const removedSelected = changes.some(
          (c) => c.type === 'remove' && c.id === s.activeEdgeId
        )
        return {
          edges: nextEdges,
          activeEdgeId: removedSelected ? null : s.activeEdgeId
        }
      })
      const shouldPersist = changes.some((c) => c.type === 'remove' || c.type === 'add')
      if (shouldPersist) scheduleSave()
    },

    onConnect: (connection) => {
      if (!connection.source || !connection.target) return
      if (connection.source === connection.target) return
      pushHistory()
      const id = `e-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
      const newEdge: WorkbenchEdge = {
        id,
        source: connection.source,
        target: connection.target,
        sourceHandle: connection.sourceHandle ?? undefined,
        targetHandle: connection.targetHandle ?? undefined,
        type: 'semantic',
        selected: true,
        data: {
          label: '',
          isNew: true
        }
      }
      set((s) => ({
        edges: addEdge(
          newEdge,
          s.edges.map((e) => ({ ...e, selected: false }))
        ) as WorkbenchEdge[],
        activeEdgeId: id
      }))
      scheduleSave()
    },

    addCardAt: (x, y, initial) => {
      pushHistory()
      const id = `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
      const usedCids = get().nodes.map((n) => n.data.cid)
      const cid = allocateNextCid(usedCids, initial?.cidPrefix ?? 'C')
      const parsed = parseCardCid(cid)
      const node: WorkbenchNode = {
        id,
        type: 'card',
        position: { x: Math.round(x), y: Math.round(y) },
        width: 260,
        height: 120,
        selected: true,
        data: {
          cid,
          title: initial?.title ?? '',
          body: initial?.body ?? '',
          colorPreset: 'none',
          collapsed: false,
          autoFocusTitle: !initial?.title
        }
      }
      set((s) => ({
        nextCid:
          parsed && parsed.prefix === 'C' ? Math.max(s.nextCid, parsed.num + 1) : s.nextCid,
        nodes: [...s.nodes.map((n) => ({ ...n, selected: false })), node],
        activeEdgeId: null
      }))
      scheduleSave()
      return id
    },

    updateCardData: (id, patch) => {
      const isDiscrete =
        patch.colorPreset !== undefined || patch.collapsed !== undefined
      if (isDiscrete || Date.now() - lastTextHistoryAt > 1200) {
        if (patch.autoFocusTitle === undefined) {
          pushHistory()
          lastTextHistoryAt = Date.now()
        }
      }
      set((s) => ({
        nodes: s.nodes.map((n) =>
          n.id === id ? { ...n, data: { ...n.data, ...patch } } : n
        )
      }))
      if (patch.autoFocusTitle === undefined) {
        scheduleSave()
      }
    },

    renameCardCid: (id, rawCid) => {
      const normalized = normalizeCardCid(rawCid)
      if (!normalized) {
        const error = '编号格式需为单字母 + 0~999（如 A0、B12、C3）'
        get().showToast(error)
        return { ok: false, error }
      }
      const nodes = get().nodes
      const target = nodes.find((n) => n.id === id)
      if (!target) return { ok: false, error: '未找到卡片' }
      if (target.data.cid === normalized) {
        return { ok: true, cid: normalized }
      }
      const conflict = nodes.find((n) => n.id !== id && n.data.cid === normalized)
      if (conflict) {
        const error = `编号 ${normalized} 已被其他卡片使用`
        get().showToast(error)
        return { ok: false, error }
      }
      pushHistory()
      const parsed = parseCardCid(normalized)
      set((s) => ({
        nextCid:
          parsed && parsed.prefix === 'C' ? Math.max(s.nextCid, parsed.num + 1) : s.nextCid,
        nodes: s.nodes.map((n) =>
          n.id === id ? { ...n, data: { ...n.data, cid: normalized } } : n
        )
      }))
      scheduleSave()
      return { ok: true, cid: normalized }
    },

    deleteNode: (id) => {
      pushHistory()
      set((s) => ({
        nodes: s.nodes.filter((n) => n.id !== id),
        edges: s.edges.filter((e) => e.source !== id && e.target !== id)
      }))
      scheduleSave()
    },

    disconnectNode: (id) => {
      const hasEdges = get().edges.some((e) => e.source === id || e.target === id)
      if (!hasEdges) return
      pushHistory()
      set((s) => ({
        edges: s.edges.filter((e) => e.source !== id && e.target !== id),
        activeEdgeId: null
      }))
      scheduleSave()
      get().showToast('已断开该卡片全部连线')
    },

    copyNode: (id) => {
      const n = get().nodes.find((item) => item.id === id)
      if (!n) return
      const parsed = parseCardCid(n.data.cid)
      set({
        clipboardCard: {
          cidPrefix: parsed?.prefix ?? 'C',
          title: n.data.title,
          body: n.data.body,
          tag: n.data.tag,
          colorPreset: n.data.colorPreset,
          width: Math.round(n.measured?.width ?? n.width ?? 260),
          height: Math.round(n.measured?.height ?? n.height ?? 130)
        }
      })
      get().showToast(`已复制卡片 [${n.data.cid}]`)
    },

    duplicateNode: (id) => {
      const n = get().nodes.find((item) => item.id === id)
      if (!n) return
      pushHistory()
      const newId = `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
      const prefix = parseCardCid(n.data.cid)?.prefix ?? 'C'
      const cid = allocateNextCid(
        get().nodes.map((item) => item.data.cid),
        prefix
      )
      const parsed = parseCardCid(cid)
      const cloned: WorkbenchNode = {
        id: newId,
        type: 'card',
        position: { x: Math.round(n.position.x + 36), y: Math.round(n.position.y + 36) },
        width: Math.round(n.measured?.width ?? n.width ?? 260),
        height: Math.round(n.measured?.height ?? n.height ?? 130),
        selected: true,
        data: {
          ...n.data,
          cid,
          autoFocusTitle: false
        }
      }
      set((s) => ({
        nextCid:
          parsed && parsed.prefix === 'C' ? Math.max(s.nextCid, parsed.num + 1) : s.nextCid,
        nodes: [...s.nodes.map((item) => ({ ...item, selected: false })), cloned],
        activeEdgeId: null
      }))
      scheduleSave()
    },

    pasteCardAt: (x, y) => {
      const clip = get().clipboardCard
      if (!clip) return
      pushHistory()
      const newId = `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
      const cid = allocateNextCid(
        get().nodes.map((item) => item.data.cid),
        clip.cidPrefix
      )
      const parsed = parseCardCid(cid)
      const node: WorkbenchNode = {
        id: newId,
        type: 'card',
        position: { x: Math.round(x), y: Math.round(y) },
        width: clip.width,
        height: clip.height,
        selected: true,
        data: {
          cid,
          title: clip.title,
          body: clip.body,
          tag: clip.tag,
          colorPreset: clip.colorPreset,
          collapsed: false
        }
      }
      set((s) => ({
        nextCid:
          parsed && parsed.prefix === 'C' ? Math.max(s.nextCid, parsed.num + 1) : s.nextCid,
        nodes: [...s.nodes.map((item) => ({ ...item, selected: false })), node],
        activeEdgeId: null
      }))
      scheduleSave()
    },

    updateEdgeData: (id, patch) => {
      const isDiscrete =
        patch.colorPreset !== undefined || patch.strokePattern !== undefined
      if (isDiscrete || Date.now() - lastTextHistoryAt > 1200) {
        pushHistory()
        lastTextHistoryAt = Date.now()
      }
      set((s) => ({
        edges: s.edges.map((e) =>
          e.id === id
            ? {
                ...e,
                data: {
                  label: e.data?.label ?? '',
                  colorPreset: e.data?.colorPreset ?? 'default',
                  strokePattern: e.data?.strokePattern ?? 'solid',
                  ...patch,
                  isNew: false
                }
              }
            : e
        )
      }))
      scheduleSave()
    },

    reverseEdge: (id) => {
      pushHistory()
      set((s) => ({
        edges: s.edges.map((e) =>
          e.id === id
            ? {
                ...e,
                source: e.target,
                target: e.source,
                sourceHandle: e.targetHandle,
                targetHandle: e.sourceHandle
              }
            : e
        )
      }))
      scheduleSave()
    },

    deleteEdge: (id) => {
      pushHistory()
      set((s) => ({
        edges: s.edges.filter((e) => e.id !== id),
        activeEdgeId: s.activeEdgeId === id ? null : s.activeEdgeId
      }))
      scheduleSave()
    },

    setActiveEdgeId: (id) => set({ activeEdgeId: id }),
    setEditingBodyNodeId: (id) => set({ editingBodyNodeId: id }),
    setEditingCidNodeId: (id) => set({ editingCidNodeId: id }),
    requestFocusNode: (nodeId) =>
      set((s) => ({
        nodes: s.nodes.map((n) => ({ ...n, selected: n.id === nodeId })),
        focusNodeRequest: { nodeId, seq: (s.focusNodeRequest?.seq ?? 0) + 1 }
      })),

    undo: () => {
      const s = get()
      if (s.past.length === 0) return
      const previous = s.past[s.past.length - 1]
      const current = cloneSnapshot(s.nodes, s.edges)
      set({
        nodes: previous.nodes,
        edges: previous.edges,
        past: s.past.slice(0, -1),
        future: [current, ...s.future.slice(0, MAX_HISTORY - 1)],
        activeEdgeId: null
      })
      scheduleSave()
    },

    redo: () => {
      const s = get()
      if (s.future.length === 0) return
      const next = s.future[0]
      const current = cloneSnapshot(s.nodes, s.edges)
      set({
        nodes: next.nodes,
        edges: next.edges,
        past: [...s.past.slice(-(MAX_HISTORY - 1)), current],
        future: s.future.slice(1),
        activeEdgeId: null
      })
      scheduleSave()
    },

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

    setActiveRightTab: (tabId) =>
      set((s) => {
        const target = s.rightTabs.find((t) => t.id === tabId)
        if (!target) return {}
        return {
          rightDockOpen: true,
          activeRightTabId: tabId,
          lastActiveTerminalTabId:
            target.type === 'terminal' ? target.id : s.lastActiveTerminalTabId
        }
      }),

    openNewRightTab: () =>
      set((s) => {
        // Reuse existing newtab if it's already active
        const active = s.rightTabs.find((t) => t.id === s.activeRightTabId)
        if (active?.type === 'newtab') {
          return { rightDockOpen: true }
        }
        const id = makeTabId('newtab')
        const tab: RightTab = { id, type: 'newtab', title: '新标签页' }
        return {
          rightDockOpen: true,
          rightTabs: [...s.rightTabs, tab],
          activeRightTabId: id
        }
      }),

    openRightFeatureTab: (kind, replaceTabId, url) => {
      const s = get()
      // Reuse singleton-ish tabs when not explicitly replacing a newtab (except terminal & browser which allow multiples)
      if (!replaceTabId && (kind === 'files' || kind === 'compile' || kind === 'review')) {
        const existing = s.rightTabs.find((t) => t.type === kind)
        if (existing) {
          set({ rightDockOpen: true, activeRightTabId: existing.id })
          return existing.id
        }
      }

      const id = replaceTabId ?? makeTabId(kind)
      let nextTab: RightTab
      if (kind === 'terminal') {
        const termCount = s.rightTabs.filter((t) => t.type === 'terminal').length
        nextTab = {
          id,
          type: 'terminal',
          title: termCount === 0 ? '终端' : `终端 ${termCount + 1}`
        }
      } else if (kind === 'files') {
        nextTab = { id, type: 'files', title: '文件' }
      } else if (kind === 'compile') {
        nextTab = { id, type: 'compile', title: '编译预览' }
      } else if (kind === 'review') {
        nextTab = { id, type: 'review', title: '审查' }
      } else {
        const cleanUrl = url?.trim() || 'https://www.google.com'
        let hostTitle = '浏览器'
        try {
          hostTitle = new URL(cleanUrl).hostname || '浏览器'
        } catch {
          hostTitle = '浏览器'
        }
        nextTab = { id, type: 'browser', title: hostTitle, url: cleanUrl }
      }

      set((prev) => {
        const hasReplace = replaceTabId && prev.rightTabs.some((t) => t.id === replaceTabId)
        const nextTabs = hasReplace
          ? prev.rightTabs.map((t) => (t.id === replaceTabId ? nextTab : t))
          : [...prev.rightTabs, nextTab]
        return {
          rightDockOpen: true,
          rightTabs: nextTabs,
          activeRightTabId: id,
          lastActiveTerminalTabId:
            nextTab.type === 'terminal' ? id : prev.lastActiveTerminalTabId
        }
      })
      return id
    },

    openFilePreviewTab: (filePath, relPath, name, options) => {
      const replaceTabId = options?.replaceTabId
      const forceRaw = options?.forceRaw ?? false
      const s = get()
      const existing = s.rightTabs.find(
        (t) => t.type === 'file-view' && t.filePath.toLowerCase() === filePath.toLowerCase()
      )
      if (existing) {
        set((prev) => ({
          rightDockOpen: true,
          rightTabs: prev.rightTabs
            .filter((t) => !(replaceTabId && replaceTabId !== existing.id && t.id === replaceTabId))
            .map((t) =>
              t.id === existing.id && t.type === 'file-view' ? { ...t, forceRaw } : t
            ),
          activeRightTabId: existing.id
        }))
        return existing.id
      }

      const id = replaceTabId ?? makeTabId('file')
      const nextTab: RightTab = {
        id,
        type: 'file-view',
        title: name,
        filePath,
        relPath,
        forceRaw
      }
      set((prev) => {
        const hasReplace = replaceTabId && prev.rightTabs.some((t) => t.id === replaceTabId)
        return {
          rightDockOpen: true,
          rightTabs: hasReplace
            ? prev.rightTabs.map((t) => (t.id === replaceTabId ? nextTab : t))
            : [...prev.rightTabs, nextTab],
          activeRightTabId: id
        }
      })
      return id
    },

    openLocalInBrowserTab: async (targetPath, title, replaceTabId) => {
      try {
        const url = await window.workbench.getLocalPreviewUrl(targetPath)
        const id = get().openRightFeatureTab('browser', replaceTabId, url)
        get().updateRightTab(id, { title })
      } catch (err) {
        get().showToast(err instanceof Error ? err.message : '无法在浏览器中打开该本地路径')
      }
    },

    updateRightTab: (tabId, patch) =>
      set((s) => ({
        rightTabs: s.rightTabs.map((t) =>
          t.id === tabId ? ({ ...t, ...patch } as RightTab) : t
        )
      })),

    closeRightTab: (tabId) =>
      set((s) => {
        const idx = s.rightTabs.findIndex((t) => t.id === tabId)
        if (idx === -1) return {}
        const remaining = s.rightTabs.filter((t) => t.id !== tabId)
        if (remaining.length === 0) {
          const fallback: RightTab = {
            id: makeTabId('newtab'),
            type: 'newtab',
            title: '新标签页'
          }
          return {
            rightTabs: [fallback],
            activeRightTabId: fallback.id,
            lastActiveTerminalTabId: null
          }
        }
        const nextActive =
          s.activeRightTabId === tabId
            ? remaining[Math.min(idx, remaining.length - 1)].id
            : s.activeRightTabId
        const nextLastTerm =
          s.lastActiveTerminalTabId === tabId
            ? remaining.find((t) => t.type === 'terminal')?.id ?? null
            : s.lastActiveTerminalTabId
        return {
          rightTabs: remaining,
          activeRightTabId: nextActive,
          lastActiveTerminalTabId: nextLastTerm
        }
      }),

    closeOtherRightTabs: (keepTabId) =>
      set((s) => {
        const keep = s.rightTabs.find((t) => t.id === keepTabId)
        if (!keep) return {}
        return {
          rightTabs: [keep],
          activeRightTabId: keep.id,
          lastActiveTerminalTabId: keep.type === 'terminal' ? keep.id : null
        }
      }),

    closeAllRightTabs: () =>
      set(() => {
        const fallback: RightTab = {
          id: makeTabId('newtab'),
          type: 'newtab',
          title: '新标签页'
        }
        return {
          rightTabs: [fallback],
          activeRightTabId: fallback.id,
          lastActiveTerminalTabId: null
        }
      }),

    closeFileTabsUnderPath: (targetPath) =>
      set((s) => {
        const normTarget = targetPath.replace(/\//g, '\\').toLowerCase()
        const remaining = s.rightTabs.filter((t) => {
          if (t.type !== 'file-view') return true
          const p = t.filePath.replace(/\//g, '\\').toLowerCase()
          return p !== normTarget && !p.startsWith(normTarget + '\\')
        })
        if (remaining.length === s.rightTabs.length) return {}
        if (remaining.length === 0) {
          const fallback: RightTab = {
            id: makeTabId('newtab'),
            type: 'newtab',
            title: '新标签页'
          }
          return {
            rightTabs: [fallback],
            activeRightTabId: fallback.id
          }
        }
        const activeOk = remaining.some((t) => t.id === s.activeRightTabId)
        return {
          rightTabs: remaining,
          activeRightTabId: activeOk ? s.activeRightTabId : remaining[0].id
        }
      }),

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
    },

    getCurrentRawDoc: () => {
      const s = get()
      return flowToRawDoc(s.nodes, s.edges, s.nextCid)
    },

    flushSaveNow: async () => {
      if (saveTimer) {
        clearTimeout(saveTimer)
        saveTimer = null
      }
      const s = get()
      if (!s.activeCanvasPath) return
      set({ saveState: 'saving' })
      try {
        const doc = flowToRawDoc(s.nodes, s.edges, s.nextCid)
        await window.workbench.saveCanvas(s.activeCanvasPath, doc)
        set((prev) => ({
          saveState: 'saved',
          canvases: prev.canvases.map((c) =>
            c.fullPath === prev.activeCanvasPath
              ? { ...c, nodeCount: prev.nodes.length, updatedAt: Date.now() }
              : c
          )
        }))
      } catch {
        set({ saveState: 'dirty' })
      }
    }
  }
})
