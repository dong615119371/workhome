import { addEdge, applyEdgeChanges, applyNodeChanges } from '@xyflow/react'
import { allocateNextCid, normalizeCardCid, parseCardCid } from '@shared/types'
import { cloneSnapshot } from '../canvasCodec'
import type {
  CanvasSlice,
  SaveController,
  WorkbenchEdge,
  WorkbenchNode,
  WorkbenchSliceCreator
} from '../types'
import { tIn } from '../i18n'

const MAX_HISTORY = 50

export function createCanvasSlice(
  saveCtrl: SaveController
): WorkbenchSliceCreator<CanvasSlice> {
  let lastTextHistoryAt = 0

  return (set, get) => {
    const pushHistory = (): void => {
      const s = get()
      const snap = cloneSnapshot(s.nodes, s.edges)
      set({
        past: [...s.past.slice(-(MAX_HISTORY - 1)), snap],
        future: []
      })
    }

    return {
      nodes: [],
      edges: [],
      nextCid: 1,
      past: [],
      future: [],
      clipboardCard: null,
      activeEdgeId: null,
      editingBodyNodeId: null,
      editingCidNodeId: null,
      focusNodeRequest: null,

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
        if (shouldPersist) saveCtrl.scheduleSave()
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
        if (shouldPersist) saveCtrl.scheduleSave()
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
        saveCtrl.scheduleSave()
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
            colorPreset: initial?.colorPreset ?? 'none',
            collapsed: false,
            autoFocusTitle: !initial?.title,
            ...(initial?.linkedCanvasFile ? { linkedCanvasFile: initial.linkedCanvasFile } : {})
          }
        }
        set((s) => ({
          nextCid:
            parsed && parsed.prefix === 'C' ? Math.max(s.nextCid, parsed.num + 1) : s.nextCid,
          nodes: [...s.nodes.map((n) => ({ ...n, selected: false })), node],
          activeEdgeId: null
        }))
        saveCtrl.scheduleSave()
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
          saveCtrl.scheduleSave()
        }
      },

      renameCardCid: (id, rawCid) => {
        const normalized = normalizeCardCid(rawCid)
        if (!normalized) {
          const error = tIn(get().settings.locale, 'canvasStore.cidInvalid')
          get().showToast(error)
          return { ok: false, error }
        }
        const nodes = get().nodes
        const target = nodes.find((n) => n.id === id)
        if (!target) return { ok: false, error: tIn(get().settings.locale, 'canvasStore.cardMissing') }
        if (target.data.cid === normalized) {
          return { ok: true, cid: normalized }
        }
        const conflict = nodes.find((n) => n.id !== id && n.data.cid === normalized)
        if (conflict) {
          const error = tIn(get().settings.locale, 'canvasStore.cidTaken', { cid: normalized })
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
        saveCtrl.scheduleSave()
        return { ok: true, cid: normalized }
      },

      deleteNode: (id) => {
        pushHistory()
        set((s) => ({
          nodes: s.nodes.filter((n) => n.id !== id),
          edges: s.edges.filter((e) => e.source !== id && e.target !== id)
        }))
        saveCtrl.scheduleSave()
      },

      disconnectNode: (id) => {
        const hasEdges = get().edges.some((e) => e.source === id || e.target === id)
        if (!hasEdges) return
        pushHistory()
        set((s) => ({
          edges: s.edges.filter((e) => e.source !== id && e.target !== id),
          activeEdgeId: null
        }))
        saveCtrl.scheduleSave()
        get().showToast(tIn(get().settings.locale, 'canvasStore.disconnected'))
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
            height: Math.round(n.measured?.height ?? n.height ?? 130),
            ...(n.data.linkedCanvasFile
              ? { linkedCanvasFile: n.data.linkedCanvasFile }
              : {})
          }
        })
        get().showToast(tIn(get().settings.locale, 'canvasStore.copied', { cid: n.data.cid }))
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
        saveCtrl.scheduleSave()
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
            collapsed: false,
            ...(clip.linkedCanvasFile ? { linkedCanvasFile: clip.linkedCanvasFile } : {})
          }
        }
        set((s) => ({
          nextCid:
            parsed && parsed.prefix === 'C' ? Math.max(s.nextCid, parsed.num + 1) : s.nextCid,
          nodes: [...s.nodes.map((item) => ({ ...item, selected: false })), node],
          activeEdgeId: null
        }))
        saveCtrl.scheduleSave()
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
        saveCtrl.scheduleSave()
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
        saveCtrl.scheduleSave()
      },

      deleteEdge: (id) => {
        pushHistory()
        set((s) => ({
          edges: s.edges.filter((e) => e.id !== id),
          activeEdgeId: s.activeEdgeId === id ? null : s.activeEdgeId
        }))
        saveCtrl.scheduleSave()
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
        saveCtrl.scheduleSave()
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
        saveCtrl.scheduleSave()
      }
    }
  }
}
