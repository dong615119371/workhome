import { addEdge, applyEdgeChanges, applyNodeChanges } from '@xyflow/react'
import { allocateNextCid, normalizeCardCid, parseCardCid } from '@shared/types'
import { alignNodes, distributeNodes, tidyNodes, type ArrangeBox } from '@shared/canvasArrange'
import {
  buildClipboardFromSelection,
  instantiateClipboard
} from '@/lib/canvasSelection'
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
const LOCKED_META_ONLY_KEYS = new Set([
  'locked',
  'aiEditable',
  'subCanvasReadOnly',
  'autoFocusTitle'
])

function isLockedMetaOnlyPatch(patch: Record<string, unknown>): boolean {
  const keys = Object.keys(patch)
  return keys.length > 0 && keys.every((k) => LOCKED_META_ONLY_KEYS.has(k))
}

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
      focusNodesRequest: null,
      recentlyMutatedIds: [],

      onNodesChange: (changes) => {
        const currentNodes = get().nodes
        const lockedIds = new Set(
          currentNodes.filter((n) => n.data.locked).map((n) => n.id)
        )
        const filteredChanges =
          lockedIds.size > 0
            ? changes.filter((c) => {
                if (!('id' in c) || !lockedIds.has(c.id)) return true
                return c.type !== 'remove' && c.type !== 'position' && c.type !== 'dimensions'
              })
            : changes
        if (filteredChanges.length === 0) return

        // When dragging a group frame, carry unlocked cards whose centers sit inside
        // the group (unless those cards already have their own position change in this batch).
        const movingIds = new Set(
          filteredChanges
            .filter((c) => c.type === 'position' && c.position !== undefined)
            .map((c) => ('id' in c ? c.id : ''))
        )
        const groupShifts: { dx: number; dy: number; x: number; y: number; w: number; h: number }[] = []
        for (const c of filteredChanges) {
          if (c.type !== 'position' || !c.position) continue
          const prev = currentNodes.find((n) => n.id === c.id)
          if (!prev || prev.type !== 'group') continue
          const dx = c.position.x - prev.position.x
          const dy = c.position.y - prev.position.y
          if (dx === 0 && dy === 0) continue
          groupShifts.push({
            dx,
            dy,
            x: prev.position.x,
            y: prev.position.y,
            w: prev.measured?.width ?? prev.width ?? 420,
            h: prev.measured?.height ?? prev.height ?? 280
          })
        }

        const isStructural = filteredChanges.some((c) => c.type === 'remove')
        const isDragStart = filteredChanges.some((c) => c.type === 'position' && c.dragging === true)
        if (isStructural) {
          pushHistory()
        } else if (isDragStart && Date.now() - lastTextHistoryAt > 400) {
          pushHistory()
          lastTextHistoryAt = Date.now()
        }

        set((s) => {
          let nextNodes = applyNodeChanges(filteredChanges, s.nodes) as WorkbenchNode[]
          if (groupShifts.length > 0) {
            nextNodes = nextNodes.map((n) => {
              if (n.data.locked || movingIds.has(n.id)) return n
              const nw = n.measured?.width ?? n.width ?? (n.type === 'group' ? 420 : 260)
              const nh = n.measured?.height ?? n.height ?? (n.type === 'group' ? 280 : 120)
              const cx = n.position.x + nw / 2
              const cy = n.position.y + nh / 2
              // Pick the smallest enclosing dragged group (consistent with compiler containment;
              // prevents double-shifting when two groups overlap and carries nested inner groups).
              let bestShift: { dx: number; dy: number; area: number } | null = null
              for (const g of groupShifts) {
                const area = g.w * g.h
                if (n.type === 'group' && nw * nh >= area) continue
                if (cx >= g.x && cx <= g.x + g.w && cy >= g.y && cy <= g.y + g.h) {
                  if (!bestShift || area < bestShift.area) {
                    bestShift = { dx: g.dx, dy: g.dy, area }
                  }
                }
              }
              if (!bestShift) return n
              return {
                ...n,
                position: {
                  x: Math.round(n.position.x + bestShift.dx),
                  y: Math.round(n.position.y + bestShift.dy)
                }
              }
            })
          }
          return { nodes: nextNodes }
        })
        const shouldPersist = filteredChanges.some(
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
        const usedCids = get()
          .nodes.filter((n) => n.type !== 'group' && Boolean(n.data.cid))
          .map((n) => n.data.cid)
        const cid = allocateNextCid(usedCids, initial?.cidPrefix ?? 'C')
        const parsed = parseCardCid(cid)
        const node: WorkbenchNode = {
          id,
          type: 'card',
          position: { x: Math.round(x), y: Math.round(y) },
          width: initial?.width ?? 260,
          height: initial?.height ?? 120,
          selected: true,
          data: {
            cid,
            title: initial?.title ?? '',
            body: initial?.body ?? '',
            colorPreset: initial?.colorPreset ?? 'none',
            collapsed: false,
            autoFocusTitle: !initial?.title && !initial?.rawFile,
            ...(initial?.linkedCanvasFile ? { linkedCanvasFile: initial.linkedCanvasFile } : {}),
            ...(initial?.rawNodeType ? { rawNodeType: initial.rawNodeType } : {}),
            ...(initial?.rawFile ? { rawFile: initial.rawFile } : {})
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

      addGroupAt: (x, y, initial) => {
        pushHistory()
        const id = `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
        const defaultTitle = tIn(get().settings.locale, 'canvas.group.defaultTitle')
        const groupNode: WorkbenchNode = {
          id,
          type: 'group',
          zIndex: -1,
          position: { x: Math.round(x), y: Math.round(y) },
          width: Math.max(200, Math.round(initial?.width ?? 440)),
          height: Math.max(140, Math.round(initial?.height ?? 280)),
          selected: true,
          data: {
            cid: '',
            title: initial?.title ?? defaultTitle,
            body: '',
            colorPreset: initial?.colorPreset ?? 'stone',
            autoFocusTitle: initial?.title === undefined
          }
        }
        set((s) => ({
          // Keep groups at the front of the nodes list so they render behind cards
          nodes: [groupNode, ...s.nodes.map((n) => ({ ...n, selected: false }))],
          activeEdgeId: null
        }))
        saveCtrl.scheduleSave()
        return id
      },

      wrapSelectionInGroup: (ids, title) => {
        const idSet = new Set(ids)
        const targets = get().nodes.filter((n) => idSet.has(n.id) && n.type !== 'group')
        if (targets.length === 0) return null
        let minX = Infinity
        let minY = Infinity
        let maxX = -Infinity
        let maxY = -Infinity
        for (const n of targets) {
          const w = n.measured?.width ?? n.width ?? 260
          const h = n.measured?.height ?? n.height ?? 120
          minX = Math.min(minX, n.position.x)
          minY = Math.min(minY, n.position.y)
          maxX = Math.max(maxX, n.position.x + w)
          maxY = Math.max(maxY, n.position.y + h)
        }
        const padX = 28
        const padTop = 44
        const padBottom = 26
        return get().addGroupAt(minX - padX, minY - padTop, {
          title,
          width: Math.max(260, maxX - minX + padX * 2),
          height: Math.max(160, maxY - minY + padTop + padBottom),
          colorPreset: 'stone'
        })
      },

      arrangeSelectedNodes: (action, ids) => {
        const s = get()
        const targetIds = ids
          ? new Set(ids)
          : new Set(s.nodes.filter((n) => n.selected).map((n) => n.id))
        const targets = s.nodes.filter(
          (n) => targetIds.has(n.id) && n.type !== 'group' && !n.data.locked
        )
        if (targets.length < 2) return
        const boxes: ArrangeBox[] = targets.map((n) => ({
          id: n.id,
          x: n.position.x,
          y: n.position.y,
          width: n.measured?.width ?? n.width ?? 260,
          height: n.measured?.height ?? n.height ?? 120
        }))
        let moved: Map<string, { x: number; y: number }>
        if (action.kind === 'align') {
          moved = alignNodes(boxes, action.mode)
        } else if (action.kind === 'distribute') {
          if (boxes.length < 3) return
          moved = distributeNodes(boxes, action.axis)
        } else {
          moved = tidyNodes(
            boxes,
            s.edges.map((e) => ({ source: e.source, target: e.target }))
          )
        }
        if (moved.size === 0) return
        pushHistory()
        set((prev) => ({
          nodes: prev.nodes.map((n) => {
            const pos = moved.get(n.id)
            return pos ? { ...n, position: { x: pos.x, y: pos.y } } : n
          })
        }))
        saveCtrl.scheduleSave()
      },

      updateCardData: (id, patch) => {
        const current = get().nodes.find((n) => n.id === id)
        if (!current) return
        if (current.data.locked && !isLockedMetaOnlyPatch(patch)) {
          return
        }
        const isDiscrete =
          patch.colorPreset !== undefined ||
          patch.collapsed !== undefined ||
          patch.aiEditable !== undefined ||
          patch.locked !== undefined ||
          patch.subCanvasReadOnly !== undefined
        if (isDiscrete || Date.now() - lastTextHistoryAt > 1200) {
          if (patch.autoFocusTitle === undefined) {
            pushHistory()
            lastTextHistoryAt = Date.now()
          }
        }
        set((s) => ({
          nodes: s.nodes.map((n) => {
            if (n.id !== id) return n
            const nextData = { ...n.data, ...patch }
            const nextLocked = Boolean(nextData.locked)
            return {
              ...n,
              draggable: !nextLocked,
              deletable: !nextLocked,
              data: nextData
            }
          })
        }))
        if (patch.autoFocusTitle === undefined) {
          saveCtrl.scheduleSave()
        }
      },

      updateNodesData: (ids, patch) => {
        const idSet = new Set(ids)
        if (idSet.size === 0) return
        const metaOnly = isLockedMetaOnlyPatch(patch)
        const eligibleIds = new Set(
          get()
            .nodes.filter((n) => idSet.has(n.id) && (!n.data.locked || metaOnly))
            .map((n) => n.id)
        )
        if (eligibleIds.size === 0) return
        pushHistory()
        set((s) => ({
          nodes: s.nodes.map((n) => {
            if (!eligibleIds.has(n.id)) return n
            const nextData = { ...n.data, ...patch }
            const nextLocked = Boolean(nextData.locked)
            return {
              ...n,
              draggable: !nextLocked,
              deletable: !nextLocked,
              data: nextData
            }
          })
        }))
        saveCtrl.scheduleSave()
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
        if (target.data.locked) {
          const error = tIn(get().settings.locale, 'card.tip.locked')
          get().showToast(error)
          return { ok: false, error }
        }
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
        get().deleteNodes([id])
      },

      deleteNodes: (ids) => {
        const s = get()
        const unlockedIds = ids.filter((id) => {
          const node = s.nodes.find((n) => n.id === id)
          return node && !node.data.locked
        })
        if (unlockedIds.length === 0) {
          if (ids.length > 0) {
            get().showToast(tIn(s.settings.locale, 'canvasStore.lockedSkipDelete'))
          }
          return
        }
        const idSet = new Set(unlockedIds)
        pushHistory()
        set((prev) => ({
          nodes: prev.nodes.filter((n) => !idSet.has(n.id)),
          edges: prev.edges.filter((e) => !idSet.has(e.source) && !idSet.has(e.target)),
          activeEdgeId: null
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

      disconnectNodes: (ids) => {
        const idSet = new Set(ids)
        if (idSet.size === 0) return
        if (idSet.size === 1) {
          get().disconnectNode(ids[0])
          return
        }
        const isOuterEdge = (e: WorkbenchEdge): boolean =>
          (idSet.has(e.source) && !idSet.has(e.target)) ||
          (!idSet.has(e.source) && idSet.has(e.target))
        if (!get().edges.some(isOuterEdge)) return
        pushHistory()
        set((s) => ({
          edges: s.edges.filter((e) => !isOuterEdge(e)),
          activeEdgeId: null
        }))
        saveCtrl.scheduleSave()
        get().showToast(tIn(get().settings.locale, 'canvasStore.disconnectedMany'))
      },

      copyNode: (id) => {
        get().copyNodes([id])
      },

      copyNodes: (ids) => {
        const s = get()
        const payload = buildClipboardFromSelection(s.nodes, s.edges, ids)
        if (!payload) return
        set({ clipboardCard: payload })
        const locale = s.settings.locale
        if (payload.cards.length === 1) {
          const single = s.nodes.find((n) => n.id === payload.cards[0].sourceId)
          get().showToast(
            tIn(locale, 'canvasStore.copied', { cid: single?.data.cid ?? payload.cards[0].cidPrefix })
          )
        } else if (payload.edges.length > 0) {
          get().showToast(
            tIn(locale, 'canvasStore.copiedManyWithEdges', {
              count: payload.cards.length,
              edges: payload.edges.length
            })
          )
        } else {
          get().showToast(
            tIn(locale, 'canvasStore.copiedMany', { count: payload.cards.length })
          )
        }
      },

      duplicateNode: (id) => {
        get().duplicateNodes([id])
      },

      duplicateNodes: (ids) => {
        const s = get()
        const idSet = new Set(ids)
        const selected = s.nodes.filter((n) => idSet.has(n.id))
        if (selected.length === 0) return
        const payload = buildClipboardFromSelection(s.nodes, s.edges, ids)
        if (!payload) return
        const minX = Math.min(...selected.map((n) => n.position.x))
        const minY = Math.min(...selected.map((n) => n.position.y))
        pushHistory()
        const inst = instantiateClipboard(payload, s.nodes, {
          x: Math.round(minX + 36),
          y: Math.round(minY + 36)
        })
        set((prev) => ({
          nextCid: Math.max(prev.nextCid, inst.nextCCid),
          nodes: [
            ...prev.nodes.map((item) => ({ ...item, selected: false })),
            ...inst.nodes
          ],
          edges: [
            ...prev.edges.map((e) => ({ ...e, selected: false })),
            ...inst.edges
          ],
          activeEdgeId: null
        }))
        saveCtrl.scheduleSave()
      },

      pasteCardAt: (x, y) => {
        const s = get()
        const clip = s.clipboardCard
        if (!clip || clip.cards.length === 0) return
        pushHistory()
        const anchor =
          clip.cards.length === 1
            ? { x: Math.round(x), y: Math.round(y) }
            : {
                x: Math.round(x - clip.width / 2),
                y: Math.round(y - clip.height / 2)
              }
        const inst = instantiateClipboard(clip, s.nodes, anchor)
        set((prev) => ({
          nextCid: Math.max(prev.nextCid, inst.nextCCid),
          nodes: [
            ...prev.nodes.map((item) => ({ ...item, selected: false })),
            ...inst.nodes
          ],
          edges: [
            ...prev.edges.map((e) => ({ ...e, selected: false })),
            ...inst.edges
          ],
          activeEdgeId: null
        }))
        saveCtrl.scheduleSave()
      },

      replaceGraphWithHistory: (nodes, edges, nextCCid) => {
        pushHistory()
        set((s) => ({
          nodes,
          edges,
          nextCid: nextCCid ? Math.max(s.nextCid, nextCCid) : s.nextCid,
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
      requestFocusNodes: (nodeIds) =>
        set((s) => {
          const validIds = nodeIds.filter((id) => s.nodes.some((n) => n.id === id))
          if (validIds.length === 0) return s
          const idSet = new Set(validIds)
          return {
            nodes: s.nodes.map((n) => ({ ...n, selected: idSet.has(n.id) })),
            focusNodesRequest: { nodeIds: validIds, seq: (s.focusNodesRequest?.seq ?? 0) + 1 }
          }
        }),
      clearRecentlyMutated: () => set({ recentlyMutatedIds: [] }),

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
