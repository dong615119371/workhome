import { allocateNextCid, isImageFilePath, type CanvasNodeRaw } from '@shared/types'
import { computeCanvasBounds } from '@shared/canvasLayout'
import { STORAGE_KEYS, readLocalJson, writeLocalJson } from '@/lib/storage'
import { flowToRawDoc, rawDocToFlow } from '../canvasCodec'
import type {
  SaveController,
  WorkbenchSliceCreator,
  WorkspaceSlice
} from '../types'
import { tIn } from '../i18n'
import { analyzeSelectionExtraction, buildExtractedSubCanvas } from '@/lib/canvasSelection'
import { makeFedBaselineKey, normalizePathKey } from '@/lib/compileFeed'

function toWorkspaceRelIfInside(fullPath: string, workspaceFolder: string): string | null {
  const ws = workspaceFolder.trim().replace(/[\\/]+$/, '')
  const target = fullPath.trim()
  if (!ws || !target) return null
  const wsNorm = ws.replace(/\//g, '\\').toLowerCase()
  const targetSlash = target.replace(/\//g, '\\')
  const targetLower = targetSlash.toLowerCase()
  if (targetLower.startsWith(`${wsNorm}\\`)) {
    return targetSlash.slice(ws.length + 1).replace(/\\/g, '/')
  }
  return null
}

function toLinkedCanvasRef(fullPath: string, workspaceFolder: string): string | null {
  const rel = toWorkspaceRelIfInside(fullPath, workspaceFolder)
  if (!rel) return null
  // Canvases stored inside `.workbench/canvases/` are referenced cleanly relative to that folder
  const canvasesPrefix = '.workbench/canvases/'
  if (rel.toLowerCase().startsWith(canvasesPrefix)) {
    return rel.slice(canvasesPrefix.length)
  }
  return rel
}

function samePath(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  return normalizePathKey(a) === normalizePathKey(b)
}

const MAX_RECENT_WORKSPACES = 8

function loadRecentWorkspaces(): string[] {
  const raw = readLocalJson<unknown>(STORAGE_KEYS.global.recentWorkspaces)
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim()
    if (!trimmed) continue
    const key = normalizePathKey(trimmed)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(trimmed)
    if (result.length >= MAX_RECENT_WORKSPACES) break
  }
  return result
}

function recordRecentWorkspace(prev: string[], folder: string): string[] {
  const trimmed = folder.trim()
  if (!trimmed) return prev
  const targetKey = normalizePathKey(trimmed)
  const next = [trimmed, ...prev.filter((p) => normalizePathKey(p) !== targetKey)].slice(
    0,
    MAX_RECENT_WORKSPACES
  )
  writeLocalJson(STORAGE_KEYS.global.recentWorkspaces, next)
  return next
}

function removeRecentWorkspace(prev: string[], folder: string): string[] {
  const targetKey = normalizePathKey(folder)
  const next = prev.filter((p) => normalizePathKey(p) !== targetKey)
  writeLocalJson(STORAGE_KEYS.global.recentWorkspaces, next)
  return next
}

function nodeContentFingerprint(node: {
  type?: string
  data: {
    cid?: string
    title?: string
    body?: string
    linkedCanvasFile?: string
    rawFile?: string
    colorPreset?: string
    aiEditable?: boolean
    locked?: boolean
    subCanvasReadOnly?: boolean
  }
}): string {
  return JSON.stringify([
    node.type ?? 'card',
    node.data.cid ?? '',
    node.data.title ?? '',
    node.data.body ?? '',
    node.data.linkedCanvasFile ?? '',
    node.data.rawFile ?? '',
    node.data.colorPreset ?? '',
    Boolean(node.data.aiEditable),
    Boolean(node.data.locked),
    Boolean(node.data.subCanvasReadOnly)
  ])
}

export function createWorkspaceSlice(
  saveCtrl: SaveController
): WorkbenchSliceCreator<WorkspaceSlice> {
  // Tracks node IDs known from the last disk read/write of the active canvas so
  // external CLI additions arriving during a dirty debounce window are merged
  // non-destructively rather than overwritten by the next autosave.
  let lastDiskNodeIds = new Set<string>()

  return (set, get) => ({
    workspaceFolder: '',
    recentWorkspaces: loadRecentWorkspaces(),
    canvases: [],
    activeCanvasPath: null,
    activeCanvasName: '',
    activeCanvasReadOnly: false,
    saveState: 'saved',
    canvasBreadcrumbs: [],
    lastFedDocByCanvas: {},
    lastFedSubCanvasesByCanvas: {},

    initWorkspace: async () => {
      const info = await window.workbench.initDefaultWorkspace()
      set((prev) => ({
        workspaceFolder: info.folderPath,
        recentWorkspaces: recordRecentWorkspace(prev.recentWorkspaces, info.folderPath),
        canvases: info.canvases
      }))
      if (info.canvases.length > 0) {
        await get().openCanvas(info.canvases[0].fullPath, { skipSaveCurrent: true })
      } else {
        await get().createCanvas(tIn(get().settings.locale, 'workspace.defaultCanvasName'))
      }
    },

    selectWorkspaceFolder: async () => {
      await get().flushSaveNow()
      const info = await window.workbench.selectWorkspaceFolder()
      if (!info) return
      lastDiskNodeIds = new Set()
      get().closeFileViewTabs()
      set((prev) => ({
        workspaceFolder: info.folderPath,
        recentWorkspaces: recordRecentWorkspace(prev.recentWorkspaces, info.folderPath),
        canvases: info.canvases,
        activeCanvasPath: null,
        activeCanvasName: '',
        activeCanvasReadOnly: false,
        canvasBreadcrumbs: [],
        nodes: [],
        edges: [],
        nextCid: 1,
        past: [],
        future: [],
        activeEdgeId: null,
        recentlyMutatedIds: []
      }))
      if (info.canvases.length > 0) {
        await get().openCanvas(info.canvases[0].fullPath, { skipSaveCurrent: true })
      } else {
        await get().createCanvas(tIn(get().settings.locale, 'workspace.defaultCanvasName'))
      }
      get().showToast(tIn(get().settings.locale, 'workspace.toast.switched', { folder: info.folderPath }))
    },

    openWorkspaceFolder: async (folderPath: string) => {
      const target = folderPath.trim()
      if (!target) return
      if (samePath(target, get().workspaceFolder)) return
      await get().flushSaveNow()
      try {
        const info = await window.workbench.openWorkspaceFolder(target)
        lastDiskNodeIds = new Set()
        get().closeFileViewTabs()
        set((prev) => ({
          workspaceFolder: info.folderPath,
          recentWorkspaces: recordRecentWorkspace(prev.recentWorkspaces, info.folderPath),
          canvases: info.canvases,
          activeCanvasPath: null,
          activeCanvasName: '',
          activeCanvasReadOnly: false,
          canvasBreadcrumbs: [],
          nodes: [],
          edges: [],
          nextCid: 1,
          past: [],
          future: [],
          activeEdgeId: null,
          recentlyMutatedIds: []
        }))
        if (info.canvases.length > 0) {
          await get().openCanvas(info.canvases[0].fullPath, { skipSaveCurrent: true })
        } else {
          await get().createCanvas(tIn(get().settings.locale, 'workspace.defaultCanvasName'))
        }
        get().showToast(
          tIn(get().settings.locale, 'workspace.toast.switched', { folder: info.folderPath })
        )
      } catch {
        set((prev) => ({
          recentWorkspaces: removeRecentWorkspace(prev.recentWorkspaces, target)
        }))
        get().showToast(tIn(get().settings.locale, 'workspace.toast.openFolderFailed'))
      }
    },

    refreshCanvases: async () => {
      await get().syncAfterFileSystemMutation()
    },

    syncAfterFileSystemMutation: async (removedOrMovedPath?: string) => {
      const folder = get().workspaceFolder
      if (!folder) return

      const currentPath = get().activeCanvasPath
      const affectedCurrent = Boolean(
        removedOrMovedPath && currentPath && samePath(currentPath, removedOrMovedPath)
      )
      if (affectedCurrent) {
        saveCtrl.cancelPendingSave()
      }

      const info = await window.workbench.listCanvases(folder)
      set({ canvases: info.canvases })

      const stillExists =
        currentPath && info.canvases.some((c) => samePath(c.fullPath, currentPath))

      if (!stillExists) {
        // Never write back a deleted canvas
        saveCtrl.cancelPendingSave()
        set({ activeCanvasPath: null })
        if (info.canvases.length > 0) {
          await get().openCanvas(info.canvases[0].fullPath, { skipSaveCurrent: true })
        } else {
          await get().createCanvas(tIn(get().settings.locale, 'workspace.defaultCanvasName'))
        }
      }
    },

    openCanvas: async (
      filePath: string,
      opts?: { skipSaveCurrent?: boolean; preserveBreadcrumbs?: boolean }
    ) => {
      const curPath = get().activeCanvasPath
      if (!opts?.skipSaveCurrent && curPath && !samePath(curPath, filePath)) {
        await get().flushSaveNow()
      }
      const doc = await window.workbench.readCanvas(filePath)
      const { nodes, edges, nextCid, readOnly } = rawDocToFlow(doc)
      lastDiskNodeIds = new Set(nodes.map((n) => n.id))
      const summary = get().canvases.find((c) => samePath(c.fullPath, filePath))
      const fallbackName =
        filePath.split(/[\\/]/).pop()?.replace(/\.canvas$/i, '') ?? tIn(get().settings.locale, 'app.untitledCanvas')
      set({
        activeCanvasPath: filePath,
        activeCanvasName: summary?.name ?? fallbackName,
        activeCanvasReadOnly: readOnly,
        ...(opts?.preserveBreadcrumbs ? {} : { canvasBreadcrumbs: [] }),
        nodes,
        edges,
        nextCid,
        past: [],
        future: [],
        activeEdgeId: null,
        editingBodyNodeId: null,
        recentlyMutatedIds: [],
        saveState: 'saved'
      })
      void window.workbench.setActiveCanvas(filePath, summary?.name ?? fallbackName)
    },

    openLinkedCanvas: async (fileRef: string) => {
      const folder = get().workspaceFolder
      if (!folder) {
        get().showToast(tIn(get().settings.locale, 'workspace.toast.openFirst'))
        return
      }
      const ref = fileRef.trim()
      if (!ref) return

      let list = get().canvases
      if (list.length === 0) {
        const info = await window.workbench.listCanvases(folder)
        list = info.canvases
        set({ canvases: list })
      }

      const wanted = ref.replace(/\\/g, '/').toLowerCase()
      const target = list.find((c) => {
        const fileName = c.fileName.replace(/\\/g, '/').toLowerCase()
        const named = `${c.name}.canvas`.toLowerCase()
        const full = c.fullPath.replace(/\\/g, '/').toLowerCase()
        return fileName === wanted || named === wanted || full === wanted || full.endsWith(`/${wanted}`)
      })

      if (!target) {
        get().showToast(tIn(get().settings.locale, 'workspace.toast.subCanvasMissing', { name: ref }))
        return
      }

      const curPath = get().activeCanvasPath
      if (curPath && samePath(curPath, target.fullPath)) {
        get().showToast(tIn(get().settings.locale, 'workspace.toast.alreadyInSubCanvas'))
        return
      }

      if (curPath) {
        const crumbs = get().canvasBreadcrumbs
        // Cycle guard: navigating back to an existing ancestor truncates the
        // breadcrumb trail instead of growing A -> B -> A -> B forever.
        const existingIndex = crumbs.findIndex((c) => samePath(c.path, target.fullPath))
        if (existingIndex !== -1) {
          set({ canvasBreadcrumbs: crumbs.slice(0, existingIndex) })
        } else {
          const last = crumbs[crumbs.length - 1]
          if (!(last && samePath(last.path, curPath))) {
            const curName =
              get().activeCanvasName ||
              curPath.split(/[\\/]/).pop()?.replace(/\.canvas$/i, '') ||
              tIn(get().settings.locale, 'app.untitledCanvas')
            set({ canvasBreadcrumbs: [...crumbs, { path: curPath, name: curName }] })
          }
        }
      }

      await get().openCanvas(target.fullPath, { preserveBreadcrumbs: true })
      get().showToast(tIn(get().settings.locale, 'workspace.toast.openedSubCanvas', { name: target.name }))
    },

    navigateBreadcrumb: async (index: number) => {
      const crumbs = get().canvasBreadcrumbs
      const target = crumbs[index]
      if (!target) return
      set({ canvasBreadcrumbs: crumbs.slice(0, index) })
      await get().openCanvas(target.path, { preserveBreadcrumbs: true })
      get().showToast(tIn(get().settings.locale, 'workspace.toast.backTo', { name: target.name }))
    },

    createSubCanvasLinkCard: async (
      x: number,
      y: number,
      name: string,
      opts?: { attachToNodeId?: string }
    ) => {
      const folder = get().workspaceFolder
      if (!folder) {
        get().showToast(tIn(get().settings.locale, 'workspace.toast.openFirst'))
        return
      }
      try {
        await get().flushSaveNow()
        const { summary } = await window.workbench.createCanvas(
          folder,
          name || tIn(get().settings.locale, 'workspace.defaultSubCanvasName')
        )
        const info = await window.workbench.listCanvases(folder)
        set({ canvases: info.canvases })
        if (opts?.attachToNodeId) {
          get().updateCardData(opts.attachToNodeId, {
            linkedCanvasFile: summary.fileName
          })
          get().showToast(
            tIn(get().settings.locale, 'workspace.toast.subCanvasLinked', { name: summary.name })
          )
        } else {
          get().addCardAt(Math.round(x), Math.round(y), {
            title: summary.name,
            linkedCanvasFile: summary.fileName,
            colorPreset: 'slate'
          })
          get().showToast(
            tIn(get().settings.locale, 'workspace.toast.subCanvasCreated', { name: summary.name })
          )
        }
      } catch (err) {
        get().showToast(
          err instanceof Error
            ? err.message
            : tIn(get().settings.locale, 'workspace.toast.subCanvasFailed')
        )
      }
    },

    createSubCanvasUnder: async (parentCanvasPath: string, name: string) => {
      const folder = get().workspaceFolder
      if (!folder) {
        get().showToast(tIn(get().settings.locale, 'workspace.toast.openFirst'))
        return
      }
      const trimmed = name.trim() || tIn(get().settings.locale, 'workspace.defaultSubCanvasName')
      let createdPath: string | null = null
      try {
        await get().flushSaveNow()
        const { summary } = await window.workbench.createCanvas(folder, trimmed)
        createdPath = summary.fullPath

        const curPath = get().activeCanvasPath
        const parentSummary = get().canvases.find((c) => samePath(c.fullPath, parentCanvasPath))
        const parentName =
          parentSummary?.name ||
          parentCanvasPath.split(/[\\/]/).pop()?.replace(/\.canvas$/i, '') ||
          tIn(get().settings.locale, 'app.untitledCanvas')

        const isParentActive = Boolean(curPath && samePath(curPath, parentCanvasPath))
        if (isParentActive) {
          const curDoc = get().getCurrentRawDoc()
          const bounds = computeCanvasBounds(curDoc.nodes)
          const x = bounds.empty ? 80 : Math.round(bounds.maxX + 80)
          const y = bounds.empty ? 80 : Math.round(bounds.minY)
          get().addCardAt(x, y, {
            title: summary.name,
            linkedCanvasFile: summary.fileName,
            colorPreset: 'slate'
          })
          // Portal card is now linked in the active graph; do not trash the new file if flush fails.
          createdPath = null
          await get().flushSaveNow()
        } else {
          const parentDoc = await window.workbench.readCanvas(parentCanvasPath)
          const bounds = computeCanvasBounds(parentDoc.nodes)
          const x = bounds.empty ? 80 : Math.round(bounds.maxX + 80)
          const y = bounds.empty ? 80 : Math.round(bounds.minY)
          const existingCids = parentDoc.nodes
            .map((n) => n['x-wb']?.cid)
            .filter((cid): cid is string => typeof cid === 'string' && cid.length > 0)
          const nextCid = allocateNextCid(existingCids, 'C')
          const portalNode: CanvasNodeRaw = {
            id: `card-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            type: 'file',
            file: summary.fileName,
            x,
            y,
            width: 240,
            height: 112,
            color: '6',
            'x-wb': {
              cid: nextCid,
              title: summary.name,
              colorPreset: 'slate'
            }
          }
          await window.workbench.saveCanvas(parentCanvasPath, {
            ...parentDoc,
            nodes: [...parentDoc.nodes, portalNode]
          })
          createdPath = null
        }

        const info = await window.workbench.listCanvases(folder)
        const existingCrumbs = isParentActive ? get().canvasBreadcrumbs : []
        const lastCrumb = existingCrumbs[existingCrumbs.length - 1]
        const nextBreadcrumbs =
          lastCrumb && samePath(lastCrumb.path, parentCanvasPath)
            ? existingCrumbs
            : [...existingCrumbs, { path: parentCanvasPath, name: parentName }]
        set({
          canvases: info.canvases,
          canvasBreadcrumbs: nextBreadcrumbs
        })
        await get().openCanvas(summary.fullPath, {
          skipSaveCurrent: true,
          preserveBreadcrumbs: true
        })
        get().showToast(
          tIn(get().settings.locale, 'workspace.toast.subCanvasCreated', { name: summary.name })
        )
      } catch (err) {
        if (createdPath) {
          await window.workbench.trashPath(createdPath).catch(() => {})
        }
        get().showToast(
          err instanceof Error
            ? err.message
            : tIn(get().settings.locale, 'workspace.toast.subCanvasFailed')
        )
      } finally {
        try {
          const info = await window.workbench.listCanvases(folder)
          set({ canvases: info.canvases })
        } catch {
          // ignore refresh failure
        }
      }
    },

    insertSubCanvasLinkCard: (x, y, canvasFileName, canvasName) => {
      get().addCardAt(Math.round(x), Math.round(y), {
        title: canvasName,
        linkedCanvasFile: canvasFileName,
        colorPreset: 'slate'
      })
      get().showToast(
        tIn(get().settings.locale, 'workspace.toast.subCanvasInserted', { name: canvasName })
      )
    },

    linkExistingCanvasToCard: (nodeId, canvasFileName, canvasName) => {
      get().updateCardData(nodeId, { linkedCanvasFile: canvasFileName })
      get().showToast(
        tIn(get().settings.locale, 'workspace.toast.subCanvasLinked', {
          name: canvasName || canvasFileName.replace(/\.canvas$/i, '')
        })
      )
    },

    unlinkSubCanvasFromCard: (nodeId) => {
      get().updateCardData(nodeId, { linkedCanvasFile: undefined, subCanvasReadOnly: undefined })
      get().showToast(tIn(get().settings.locale, 'workspace.toast.subCanvasUnlinked'))
    },

    setCanvasReadOnly: async (filePath: string, readOnly: boolean) => {
      const folder = get().workspaceFolder
      if (!folder) return
      try {
        const isCurrent = samePath(get().activeCanvasPath, filePath)
        const summary = get().canvases.find((c) => samePath(c.fullPath, filePath))
        const displayName =
          summary?.name ??
          filePath.split(/[\\/]/).pop()?.replace(/\.canvas$/i, '') ??
          tIn(get().settings.locale, 'app.untitledCanvas')

        if (isCurrent) {
          set({ activeCanvasReadOnly: readOnly })
          await get().flushSaveNow()
        } else {
          const doc = await window.workbench.readCanvas(filePath)
          const prevWb = doc['x-wb']
          const nextWb = {
            ...prevWb,
            version: 1 as const,
            nextCid: prevWb?.nextCid ?? 1
          }
          if (readOnly) {
            nextWb.readOnly = true
          } else {
            delete nextWb.readOnly
          }
          await window.workbench.saveCanvas(filePath, {
            ...doc,
            'x-wb': nextWb
          })
        }
        const info = await window.workbench.listCanvases(folder)
        set({ canvases: info.canvases })
        get().showToast(
          tIn(
            get().settings.locale,
            readOnly ? 'workspace.toast.canvasReadOnlyOn' : 'workspace.toast.canvasReadOnlyOff',
            { name: displayName }
          )
        )
      } catch (err) {
        get().showToast(err instanceof Error ? err.message : String(err))
      }
    },

    setSubCanvasPortalReadOnly: async (nodeId: string, readOnly: boolean) => {
      const node = get().nodes.find((n) => n.id === nodeId)
      const ref = node?.data.linkedCanvasFile?.trim()
      if (!node || !ref) return
      // Non-inheriting explicit scope: toggling read-only on a portal card annotates
      // ONLY this reference card and never silently mutates a shared target sub-canvas.
      // To block direct CLI writes on the sub-canvas itself, toggle read-only on that
      // canvas in the sidebar.
      get().updateCardData(nodeId, { subCanvasReadOnly: readOnly ? true : undefined })
      get().showToast(
        tIn(
          get().settings.locale,
          readOnly ? 'workspace.toast.canvasReadOnlyOn' : 'workspace.toast.canvasReadOnlyOff',
          { name: node.data.title || ref.replace(/\.canvas$/i, '') }
        )
      )
    },

    extractSelectionToSubCanvas: async (selectedIds, name) => {
      const folder = get().workspaceFolder
      if (!folder) {
        get().showToast(tIn(get().settings.locale, 'workspace.toast.openFirst'))
        return
      }
      const s = get()
      const validIds = selectedIds.filter((id) => s.nodes.some((n) => n.id === id))
      if (validIds.length === 0) return
      // Pre-validate before creating any file on disk
      if (!analyzeSelectionExtraction(s.nodes, s.edges, validIds)) return
      let createdPath: string | null = null
      try {
        await get().flushSaveNow()
        const { summary } = await window.workbench.createCanvas(
          folder,
          name.trim() || tIn(get().settings.locale, 'workspace.defaultSubCanvasName')
        )
        createdPath = summary.fullPath
        const latest = get()
        const built = buildExtractedSubCanvas({
          nodes: latest.nodes,
          edges: latest.edges,
          selectedIds: validIds,
          subCanvasFileName: summary.fileName,
          subCanvasTitle: summary.name
        })
        if (!built) {
          await window.workbench.trashPath(summary.fullPath).catch(() => {})
          return
        }
        await window.workbench.saveCanvas(summary.fullPath, built.subDoc)
        createdPath = null
        get().replaceGraphWithHistory(
          built.remainingNodes,
          built.remainingEdges,
          built.nextCCid
        )
        await get().flushSaveNow()
        get().showToast(
          tIn(get().settings.locale, 'workspace.toast.extractedSubCanvas', {
            count: validIds.length,
            name: summary.name
          })
        )
      } catch (err) {
        if (createdPath) {
          await window.workbench.trashPath(createdPath).catch(() => {})
        }
        get().showToast(
          err instanceof Error
            ? err.message
            : tIn(get().settings.locale, 'workspace.toast.subCanvasFailed')
        )
      } finally {
        try {
          const info = await window.workbench.listCanvases(folder)
          set({ canvases: info.canvases })
        } catch {
          // ignore refresh failure
        }
      }
    },

    insertLinkedFileCardsAt: (x, y, files) => {
      if (files.length === 0) return
      const wsFolder = get().workspaceFolder
      let lastTitle = ''
      let insertedCount = 0
      files.forEach((f, idx) => {
        const trimmedPath = f.fullPath.trim()
        if (!trimmedPath) return
        const baseName =
          f.name?.trim() || trimmedPath.split(/[\\/]/).pop() || trimmedPath
        const relInsideWs = toWorkspaceRelIfInside(trimmedPath, wsFolder)
        const linkedCanvasRef = toLinkedCanvasRef(trimmedPath, wsFolder)
        const storedRef = relInsideWs ?? trimmedPath
        const isCanvas = /\.canvas$/i.test(trimmedPath)
        const isImg = isImageFilePath(trimmedPath)
        const offsetX = (idx % 3) * 32
        const offsetY = Math.floor(idx / 3) * 32
        if (isCanvas && linkedCanvasRef) {
          get().addCardAt(Math.round(x + offsetX), Math.round(y + offsetY), {
            title: baseName.replace(/\.canvas$/i, ''),
            linkedCanvasFile: linkedCanvasRef,
            colorPreset: 'slate'
          })
        } else {
          get().addCardAt(Math.round(x + offsetX), Math.round(y + offsetY), {
            title: baseName,
            rawNodeType: 'file',
            rawFile: storedRef,
            width: isImg ? 280 : 260,
            height: isImg ? 230 : 124
          })
        }
        lastTitle = baseName
        insertedCount += 1
      })
      if (insertedCount === 1) {
        get().showToast(
          tIn(get().settings.locale, 'workspace.toast.linkedFileAdded', { name: lastTitle })
        )
      } else if (insertedCount > 1) {
        get().showToast(
          tIn(get().settings.locale, 'workspace.toast.linkedFilesAdded', { count: insertedCount })
        )
      }
    },

    pasteImageAt: async (x, y, base64Data, mimeType) => {
      if (!get().workspaceFolder) {
        get().showToast(tIn(get().settings.locale, 'workspace.toast.openFirst'))
        return
      }
      try {
        const saved = await window.workbench.savePastedImage(base64Data, mimeType)
        const baseName = saved.relPath.split(/[\\/]/).pop() || saved.relPath
        get().addCardAt(Math.round(x), Math.round(y), {
          title: baseName,
          rawNodeType: 'file',
          rawFile: saved.relPath,
          width: 300,
          height: 230
        })
        get().showToast(
          tIn(get().settings.locale, 'workspace.toast.pastedImageAdded', { name: baseName })
        )
      } catch (err) {
        get().showToast(
          err instanceof Error
            ? err.message
            : tIn(get().settings.locale, 'workspace.toast.pastedImageFailed')
        )
      }
    },

    pickAndInsertLinkedFilesAt: async (x, y) => {
      try {
        const picked = await window.workbench.pickCanvasFiles()
        if (!picked || picked.length === 0) return
        get().insertLinkedFileCardsAt(x, y, picked)
      } catch (err) {
        get().showToast(err instanceof Error ? err.message : String(err))
      }
    },

    pickAndLinkFileToCard: async (nodeId) => {
      try {
        const picked = await window.workbench.pickCanvasFiles()
        const first = picked?.[0]
        if (!first) return
        const wsFolder = get().workspaceFolder
        const relInsideWs = toWorkspaceRelIfInside(first.fullPath, wsFolder)
        const linkedCanvasRef = toLinkedCanvasRef(first.fullPath, wsFolder)
        const isCanvas = /\.canvas$/i.test(first.fullPath)
        if (isCanvas && linkedCanvasRef) {
          get().linkExistingCanvasToCard(
            nodeId,
            linkedCanvasRef,
            first.name.replace(/\.canvas$/i, '')
          )
          return
        }
        const curNode = get().nodes.find((n) => n.id === nodeId)
        get().updateCardData(nodeId, {
          linkedCanvasFile: undefined,
          rawNodeType: 'file',
          rawFile: relInsideWs ?? first.fullPath,
          ...(curNode && !curNode.data.title.trim() ? { title: first.name } : {})
        })
        get().showToast(
          tIn(get().settings.locale, 'workspace.toast.fileLinked', { name: first.name })
        )
      } catch (err) {
        get().showToast(err instanceof Error ? err.message : String(err))
      }
    },

    unlinkFileFromCard: (nodeId) => {
      get().updateCardData(nodeId, { rawNodeType: undefined, rawFile: undefined })
      get().showToast(tIn(get().settings.locale, 'workspace.toast.fileUnlinked'))
    },

    recordFedDoc: (canvasPath, doc, terminalTabId, subCanvases) => {
      const key = makeFedBaselineKey(canvasPath, terminalTabId)
      if (!key) return
      set((s) => {
        const nextSubs = { ...s.lastFedSubCanvasesByCanvas }
        if (subCanvases) {
          nextSubs[key] = subCanvases
        } else {
          delete nextSubs[key]
        }
        return {
          lastFedDocByCanvas: { ...s.lastFedDocByCanvas, [key]: doc },
          lastFedSubCanvasesByCanvas: nextSubs
        }
      })
    },

    clearFedDoc: (canvasPath, terminalTabId) => {
      const key = makeFedBaselineKey(canvasPath, terminalTabId)
      if (!key) return
      set((s) => {
        if (!(key in s.lastFedDocByCanvas) && !(key in s.lastFedSubCanvasesByCanvas)) return {}
        const next = { ...s.lastFedDocByCanvas }
        const nextSubs = { ...s.lastFedSubCanvasesByCanvas }
        delete next[key]
        delete nextSubs[key]
        return { lastFedDocByCanvas: next, lastFedSubCanvasesByCanvas: nextSubs }
      })
    },

    clearFedDocsForTerminal: (terminalTabId) => {
      const suffix = `::${terminalTabId}`
      set((s) => {
        const docKeys = Object.keys(s.lastFedDocByCanvas)
        const subKeys = Object.keys(s.lastFedSubCanvasesByCanvas)
        if (!docKeys.some((k) => k.endsWith(suffix)) && !subKeys.some((k) => k.endsWith(suffix))) {
          return {}
        }
        const next = { ...s.lastFedDocByCanvas }
        const nextSubs = { ...s.lastFedSubCanvasesByCanvas }
        for (const k of docKeys) {
          if (k.endsWith(suffix)) delete next[k]
        }
        for (const k of subKeys) {
          if (k.endsWith(suffix)) delete nextSubs[k]
        }
        return { lastFedDocByCanvas: next, lastFedSubCanvasesByCanvas: nextSubs }
      })
    },

    handleExternalFsChange: async (event) => {
      const state = get()
      if (!state.workspaceFolder || !samePath(state.workspaceFolder, event.folderPath)) return

      const prevPaths = new Set(state.canvases.map((c) => c.fullPath.replace(/\//g, '\\').toLowerCase()))
      const addedCanvases = event.canvases.filter(
        (c) => !prevPaths.has(c.fullPath.replace(/\//g, '\\').toLowerCase())
      )

      set({ canvases: event.canvases })

      const activePath = state.activeCanvasPath
      const activeChanged =
        Boolean(activePath) && event.changedFiles.some((f) => samePath(f, activePath))

      if (activePath && activeChanged) {
        const stillExists = event.canvases.some((c) => samePath(c.fullPath, activePath))
        if (!stillExists) {
          await get().syncAfterFileSystemMutation(activePath)
          return
        }
        // When clean, hot-reload full disk state while preserving viewport & selection.
        // When local edits are in-flight (dirty/saving), non-destructively merge any
        // newly appended external nodes/edges (e.g. CLI `propose` / `card add`) so the
        // upcoming autosave persists BOTH human edits and AI additions without data loss.
        try {
          const doc = await window.workbench.readCanvas(activePath)
          const { nodes, edges, nextCid, readOnly } = rawDocToFlow(doc)
          const prevNodes = get().nodes
          const prevEdges = get().edges

          if (get().saveState === 'saved') {
            const prevById = new Map(prevNodes.map((n) => [n.id, nodeContentFingerprint(n)]))
            const mutatedIds = nodes
              .filter((n) => {
                if (n.type === 'group') return false
                const prevFp = prevById.get(n.id)
                return prevFp === undefined || prevFp !== nodeContentFingerprint(n)
              })
              .map((n) => n.id)
            const selectedIds = new Set(prevNodes.filter((n) => n.selected).map((n) => n.id))
            lastDiskNodeIds = new Set(nodes.map((n) => n.id))
            set({
              nodes: nodes.map((n) => (selectedIds.has(n.id) ? { ...n, selected: true } : n)),
              edges,
              nextCid,
              activeCanvasReadOnly: readOnly,
              ...(mutatedIds.length > 0 ? { recentlyMutatedIds: mutatedIds } : {})
            })
            if (mutatedIds.length === 0) {
              get().showToast(tIn(get().settings.locale, 'workspace.toast.syncedExternal'))
            }
          } else {
            const currentNodeIds = new Set(prevNodes.map((n) => n.id))
            const addedNodes = nodes.filter(
              (n) => !lastDiskNodeIds.has(n.id) && !currentNodeIds.has(n.id)
            )
            const mergedNodeIds = new Set([
              ...currentNodeIds,
              ...addedNodes.map((n) => n.id)
            ])
            const currentEdgeIds = new Set(prevEdges.map((e) => e.id))
            const addedEdges = edges.filter(
              (e) =>
                !currentEdgeIds.has(e.id) &&
                mergedNodeIds.has(e.source) &&
                mergedNodeIds.has(e.target)
            )
            if (addedNodes.length > 0 || addedEdges.length > 0) {
              for (const n of addedNodes) lastDiskNodeIds.add(n.id)
              const addedCardIds = addedNodes.filter((n) => n.type !== 'group').map((n) => n.id)
              set((prev) => ({
                nodes: [...prev.nodes, ...addedNodes],
                edges: [...prev.edges, ...addedEdges],
                nextCid: Math.max(prev.nextCid, nextCid),
                ...(addedCardIds.length > 0 ? { recentlyMutatedIds: addedCardIds } : {})
              }))
              saveCtrl.scheduleSave()
            }
          }
        } catch {
          // Ignore transient read failure if external writer is mid-swap
        }
        return
      }

      if (addedCanvases.length === 1) {
        get().showToast(tIn(get().settings.locale, 'workspace.toast.newCanvasDetected', { name: addedCanvases[0].name }))
      } else if (addedCanvases.length > 1) {
        get().showToast(
          tIn(get().settings.locale, 'workspace.toast.newCanvasesDetected', { count: addedCanvases.length })
        )
      }
    },

    createCanvas: async (name: string) => {
      const folder = get().workspaceFolder
      if (!folder) return
      await get().flushSaveNow()
      const { summary, doc } = await window.workbench.createCanvas(folder, name)
      const { nodes, edges, nextCid, readOnly } = rawDocToFlow(doc)
      const info = await window.workbench.listCanvases(folder)
      set({
        canvases: info.canvases,
        activeCanvasPath: summary.fullPath,
        activeCanvasName: summary.name,
        activeCanvasReadOnly: readOnly,
        canvasBreadcrumbs: [],
        nodes,
        edges,
        nextCid,
        past: [],
        future: [],
        activeEdgeId: null,
        editingBodyNodeId: null,
        recentlyMutatedIds: [],
        saveState: 'saved'
      })
      void window.workbench.setActiveCanvas(summary.fullPath, summary.name)
      get().showToast(tIn(get().settings.locale, 'workspace.toast.canvasCreated', { name: summary.name }))
    },

    renameCanvas: async (filePath: string, newName: string) => {
      try {
        await get().flushSaveNow()
        saveCtrl.cancelPendingSave()
        const normOldFull = normalizePathKey(filePath)
        const oldFileName = filePath.split(/[\\/]/).pop() ?? ''
        const oldFileLower = oldFileName.toLowerCase()
        const updated = await window.workbench.renameCanvas(filePath, newName)
        const folder = get().workspaceFolder
        const info = await window.workbench.listCanvases(folder)
        set((s) => {
          const wasActive = samePath(s.activeCanvasPath, filePath)
          const oldKey = normalizePathKey(filePath)
          const newKey = normalizePathKey(updated.fullPath)
          const fedDocs = { ...s.lastFedDocByCanvas }
          const fedSubs = { ...s.lastFedSubCanvasesByCanvas }
          if (oldKey && oldKey !== newKey) {
            const oldPrefix = `${oldKey}::`
            for (const key of Object.keys(fedDocs)) {
              if (key === oldKey) {
                fedDocs[newKey] = fedDocs[key]
                delete fedDocs[key]
              } else if (key.startsWith(oldPrefix)) {
                fedDocs[`${newKey}::${key.slice(oldPrefix.length)}`] = fedDocs[key]
                delete fedDocs[key]
              }
            }
            for (const key of Object.keys(fedSubs)) {
              if (key === oldKey) {
                fedSubs[newKey] = fedSubs[key]
                delete fedSubs[key]
              } else if (key.startsWith(oldPrefix)) {
                fedSubs[`${newKey}::${key.slice(oldPrefix.length)}`] = fedSubs[key]
                delete fedSubs[key]
              }
            }
          }
          // Sync in-memory sub-canvas links in the active canvas only when the
          // relative ref resolves to the exact renamed canvas file path.
          const activeDir = (s.activeCanvasPath ?? folder)
            .replace(/\\/g, '/')
            .replace(/\/[^/]*$/, '')
            .toLowerCase()
          const rootDir = folder.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
          const normOldSlash = normOldFull.replace(/\\/g, '/')
          const nextNodes =
            oldFileLower && oldFileLower !== updated.fileName.toLowerCase()
              ? s.nodes.map((node) => {
                  const ref = node.data.linkedCanvasFile
                  if (!ref) return node
                  const normRef = ref.replace(/\\/g, '/')
                  const cleanRel = normRef.replace(/^\.\//, '')
                  const refBase = cleanRel.split('/').pop()?.toLowerCase() ?? ''
                  if (refBase !== oldFileLower) return node
                  const fromActive = activeDir ? `${activeDir}/${cleanRel}`.toLowerCase() : ''
                  const fromRoot = rootDir ? `${rootDir}/${cleanRel}`.toLowerCase() : ''
                  if (
                    fromActive !== normOldSlash &&
                    fromRoot !== normOldSlash &&
                    normRef.toLowerCase() !== normOldSlash
                  ) {
                    return node
                  }
                  const slashIdx = normRef.lastIndexOf('/')
                  const nextRef =
                    slashIdx >= 0
                      ? `${normRef.slice(0, slashIdx + 1)}${updated.fileName}`
                      : updated.fileName
                  return {
                    ...node,
                    data: { ...node.data, linkedCanvasFile: nextRef }
                  }
                })
              : s.nodes
          const nextBreadcrumbs = s.canvasBreadcrumbs.map((crumb) =>
            samePath(crumb.path, filePath)
              ? { path: updated.fullPath, name: updated.name }
              : crumb
          )
          return {
            canvases: info.canvases,
            activeCanvasPath: wasActive ? updated.fullPath : s.activeCanvasPath,
            activeCanvasName: wasActive ? updated.name : s.activeCanvasName,
            nodes: nextNodes,
            canvasBreadcrumbs: nextBreadcrumbs,
            lastFedDocByCanvas: fedDocs,
            lastFedSubCanvasesByCanvas: fedSubs
          }
        })
        if (samePath(get().activeCanvasPath, updated.fullPath)) {
          void window.workbench.setActiveCanvas(updated.fullPath, updated.name)
        }
      } catch (err) {
        get().showToast(
          err instanceof Error ? err.message : tIn(get().settings.locale, 'workspace.toast.renameFailed')
        )
      }
    },

    duplicateCanvas: async (filePath: string) => {
      try {
        await get().flushSaveNow()
        const { summary, doc } = await window.workbench.duplicateCanvas(filePath)
        const { nodes, edges, nextCid, readOnly } = rawDocToFlow(doc)
        const info = await window.workbench.listCanvases(get().workspaceFolder)
        set({
          canvases: info.canvases,
          activeCanvasPath: summary.fullPath,
          activeCanvasName: summary.name,
          activeCanvasReadOnly: readOnly,
          canvasBreadcrumbs: [],
          nodes,
          edges,
          nextCid,
          past: [],
          future: [],
          activeEdgeId: null,
          editingBodyNodeId: null,
          saveState: 'saved'
        })
        void window.workbench.setActiveCanvas(summary.fullPath, summary.name)
        get().showToast(tIn(get().settings.locale, 'workspace.toast.duplicated', { name: summary.name }))
      } catch (err) {
        get().showToast(err instanceof Error ? err.message : tIn(get().settings.locale, 'workspace.toast.duplicateFailed'))
      }
    },

    deleteCanvas: async (filePath: string) => {
      try {
        const list = get().canvases
        if (list.length <= 1) {
          get().showToast(tIn(get().settings.locale, 'workspace.toast.keepOneCanvas'))
          return
        }

        const isCurrent = samePath(get().activeCanvasPath, filePath)
        if (isCurrent) {
          // Cancel any pending autosave and detach activeCanvasPath BEFORE trashing,
          // so openCanvas() / timers can NEVER write the deleted file back to disk.
          saveCtrl.cancelPendingSave()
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
            await get().createCanvas(tIn(get().settings.locale, 'workspace.defaultCanvasName'))
          }
        }
        get().showToast(
          tIn(get().settings.locale, 'workspace.toast.trashed', {
            name: targetSummary?.name ?? tIn(get().settings.locale, 'app.untitledCanvas')
          })
        )
      } catch (err) {
        // Re-sync in case delete failed after detaching activeCanvasPath
        await get().syncAfterFileSystemMutation()
        get().showToast(err instanceof Error ? err.message : tIn(get().settings.locale, 'workspace.toast.deleteFailed'))
      }
    },

    getCurrentRawDoc: () => {
      const s = get()
      return flowToRawDoc(s.nodes, s.edges, s.nextCid, { readOnly: s.activeCanvasReadOnly })
    },

    flushSaveNow: async () => {
      saveCtrl.cancelPendingSave()
      const s = get()
      if (!s.activeCanvasPath) return
      const revisionAtStart = saveCtrl.getRevision()
      set({ saveState: 'saving' })
      try {
        const doc = flowToRawDoc(s.nodes, s.edges, s.nextCid, { readOnly: s.activeCanvasReadOnly })
        await window.workbench.saveCanvas(s.activeCanvasPath, doc)
        lastDiskNodeIds = new Set(s.nodes.map((n) => n.id))
        set((prev) => ({
          // Race guard: edits that landed while the IPC write was in flight
          // must keep the canvas dirty instead of marking a stale write saved.
          saveState: saveCtrl.getRevision() === revisionAtStart ? 'saved' : 'dirty',
          canvases: prev.canvases.map((c) =>
            samePath(c.fullPath, prev.activeCanvasPath)
              ? {
                  ...c,
                  nodeCount: prev.nodes.length,
                  updatedAt: Date.now(),
                  readOnly: prev.activeCanvasReadOnly || undefined
                }
              : c
          )
        }))
      } catch {
        set({ saveState: 'dirty' })
      }
    }
  })
}
