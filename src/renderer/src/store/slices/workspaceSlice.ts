import { flowToRawDoc, rawDocToFlow } from '../canvasCodec'
import { makeTabId } from './dockSlice'
import type {
  RightTab,
  SaveController,
  WorkbenchSliceCreator,
  WorkspaceSlice
} from '../types'
import { tIn } from '../i18n'
import { makeFedBaselineKey, normalizePathKey } from '@/lib/compileFeed'

function samePath(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  return normalizePathKey(a) === normalizePathKey(b)
}

export function createWorkspaceSlice(
  saveCtrl: SaveController
): WorkbenchSliceCreator<WorkspaceSlice> {
  return (set, get) => ({
    workspaceFolder: '',
    canvases: [],
    activeCanvasPath: null,
    activeCanvasName: '',
    saveState: 'saved',
    canvasBreadcrumbs: [],
    lastFedDocByCanvas: {},
    lastFedSubCanvasesByCanvas: {},

    initWorkspace: async () => {
      const info = await window.workbench.initDefaultWorkspace()
      set({
        workspaceFolder: info.folderPath,
        canvases: info.canvases
      })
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
      set((prev) => {
        // Close stale file-view tabs belonging to the previous workspace
        const keptTabs = prev.rightTabs.filter((t) => t.type !== 'file-view')
        const finalTabs: RightTab[] =
          keptTabs.length > 0
            ? keptTabs
            : [
                {
                  id: makeTabId('newtab'),
                  type: 'newtab',
                  title: tIn(get().settings.locale, 'dock.newTabTitle'),
                  titleKey: 'dock.newTabTitle'
                }
              ]
        const activeStillExists = finalTabs.some((t) => t.id === prev.activeRightTabId)
        return {
          workspaceFolder: info.folderPath,
          canvases: info.canvases,
          activeCanvasPath: null,
          activeCanvasName: '',
          canvasBreadcrumbs: [],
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
        await get().createCanvas(tIn(get().settings.locale, 'workspace.defaultCanvasName'))
      }
      get().showToast(tIn(get().settings.locale, 'workspace.toast.switched', { folder: info.folderPath }))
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
      const { nodes, edges, nextCid } = rawDocToFlow(doc)
      const summary = get().canvases.find((c) => samePath(c.fullPath, filePath))
      const fallbackName =
        filePath.split(/[\\/]/).pop()?.replace(/\.canvas$/i, '') ?? tIn(get().settings.locale, 'app.untitledCanvas')
      set({
        activeCanvasPath: filePath,
        activeCanvasName: summary?.name ?? fallbackName,
        ...(opts?.preserveBreadcrumbs ? {} : { canvasBreadcrumbs: [] }),
        nodes,
        edges,
        nextCid,
        past: [],
        future: [],
        activeEdgeId: null,
        editingBodyNodeId: null,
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
      get().updateCardData(nodeId, { linkedCanvasFile: undefined })
      get().showToast(tIn(get().settings.locale, 'workspace.toast.subCanvasUnlinked'))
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
        // Only hot-reload when user has no unsaved local edits in flight;
        // updating nodes/edges without changing activeCanvasPath preserves viewport zoom & pan.
        if (get().saveState === 'saved') {
          try {
            const doc = await window.workbench.readCanvas(activePath)
            const { nodes, edges, nextCid } = rawDocToFlow(doc)
            const selectedIds = new Set(get().nodes.filter((n) => n.selected).map((n) => n.id))
            set({
              nodes: nodes.map((n) => (selectedIds.has(n.id) ? { ...n, selected: true } : n)),
              edges,
              nextCid
            })
            get().showToast(tIn(get().settings.locale, 'workspace.toast.syncedExternal'))
          } catch {
            // Ignore transient read failure if external writer is mid-swap
          }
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
      const { nodes, edges, nextCid } = rawDocToFlow(doc)
      const info = await window.workbench.listCanvases(folder)
      set({
        canvases: info.canvases,
        activeCanvasPath: summary.fullPath,
        activeCanvasName: summary.name,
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
        const { nodes, edges, nextCid } = rawDocToFlow(doc)
        const info = await window.workbench.listCanvases(get().workspaceFolder)
        set({
          canvases: info.canvases,
          activeCanvasPath: summary.fullPath,
          activeCanvasName: summary.name,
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
      return flowToRawDoc(s.nodes, s.edges, s.nextCid)
    },

    flushSaveNow: async () => {
      saveCtrl.cancelPendingSave()
      const s = get()
      if (!s.activeCanvasPath) return
      const revisionAtStart = saveCtrl.getRevision()
      set({ saveState: 'saving' })
      try {
        const doc = flowToRawDoc(s.nodes, s.edges, s.nextCid)
        await window.workbench.saveCanvas(s.activeCanvasPath, doc)
        set((prev) => ({
          // Race guard: edits that landed while the IPC write was in flight
          // must keep the canvas dirty instead of marking a stale write saved.
          saveState: saveCtrl.getRevision() === revisionAtStart ? 'saved' : 'dirty',
          canvases: prev.canvases.map((c) =>
            samePath(c.fullPath, prev.activeCanvasPath)
              ? { ...c, nodeCount: prev.nodes.length, updatedAt: Date.now() }
              : c
          )
        }))
      } catch {
        set({ saveState: 'dirty' })
      }
    }
  })
}
