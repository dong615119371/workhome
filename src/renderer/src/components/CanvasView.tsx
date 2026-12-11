import * as React from 'react'
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  ReactFlow,
  SelectionMode,
  useReactFlow,
  type EdgeTypes,
  type NodeChange,
  type NodeTypes
} from '@xyflow/react'
import { Crosshair, Lock, X } from 'lucide-react'
import { CardNode } from './CardNode'
import { GroupNode } from './GroupNode'
import { SemanticEdge } from './SemanticEdge'
import { EdgeMarkerDefs } from './canvas/CanvasEdgeMarkers'
import { CanvasAlignmentGuides } from './canvas/CanvasAlignmentGuides'
import { CanvasFloatingToolbar } from './canvas/CanvasFloatingToolbar'
import { CanvasContextMenu, type CanvasContextTarget } from './canvas/CanvasContextMenu'
import { SubCanvasDialog } from './canvas/SubCanvasDialog'
import { useCanvasShortcuts } from './canvas/useCanvasShortcuts'
import {
  EMPTY_SNAP_LOCK,
  applyDropGridSnap,
  computeSmartGuides,
  type AlignmentGuide,
  type SmartSnapLockState
} from '@shared/alignmentGuides'
import { computeVisibleFitViewport } from '@shared/canvasLayout'
import type { FeedScopeMode } from '@shared/types'
import {
  useWorkbenchStore,
  type WorkbenchEdge,
  type WorkbenchNode
} from '@/store/workbenchStore'
import { useT } from '@/lib/i18n'

const nodeTypes: NodeTypes = {
  card: CardNode,
  group: GroupNode
}

const edgeTypes: EdgeTypes = {
  semantic: SemanticEdge
}

const GUIDE_ATTACH_PX = 5
const GUIDE_DETACH_PX = 9
const FIXED_GRID_SIZE = 20

interface CanvasViewProps {
  onQuickFeed: (scope?: FeedScopeMode) => Promise<void>
  insetLeft?: number
  insetRight?: number
}

export function CanvasView({
  onQuickFeed,
  insetLeft = 0,
  insetRight = 0
}: CanvasViewProps): React.JSX.Element {
  const { t } = useT()
  const nodes = useWorkbenchStore((s) => s.nodes)
  const edges = useWorkbenchStore((s) => s.edges)
  const settings = useWorkbenchStore((s) => s.settings)
  const activeCanvasPath = useWorkbenchStore((s) => s.activeCanvasPath)
  const activeCanvasName = useWorkbenchStore((s) => s.activeCanvasName)
  const activeCanvasReadOnly = useWorkbenchStore((s) => s.activeCanvasReadOnly)
  const setCanvasReadOnly = useWorkbenchStore((s) => s.setCanvasReadOnly)
  const canvasBreadcrumbs = useWorkbenchStore((s) => s.canvasBreadcrumbs)
  const navigateBreadcrumb = useWorkbenchStore((s) => s.navigateBreadcrumb)
  const focusNodeRequest = useWorkbenchStore((s) => s.focusNodeRequest)
  const focusNodesRequest = useWorkbenchStore((s) => s.focusNodesRequest)
  const recentlyMutatedIds = useWorkbenchStore((s) => s.recentlyMutatedIds)
  const requestFocusNodes = useWorkbenchStore((s) => s.requestFocusNodes)
  const clearRecentlyMutated = useWorkbenchStore((s) => s.clearRecentlyMutated)

  const onNodesChange = useWorkbenchStore((s) => s.onNodesChange)
  const onEdgesChange = useWorkbenchStore((s) => s.onEdgesChange)
  const onConnect = useWorkbenchStore((s) => s.onConnect)
  const addCardAt = useWorkbenchStore((s) => s.addCardAt)
  const insertLinkedFileCardsAt = useWorkbenchStore((s) => s.insertLinkedFileCardsAt)
  const setActiveEdgeId = useWorkbenchStore((s) => s.setActiveEdgeId)
  const setSubCanvasDialogTarget = useWorkbenchStore((s) => s.setSubCanvasDialogTarget)

  const wrapperRef = React.useRef<HTMLDivElement>(null)
  const snapLockRef = React.useRef<{ nodeId: string | null; lock: SmartSnapLockState }>({
    nodeId: null,
    lock: EMPTY_SNAP_LOCK
  })
  const [ctxMenu, setCtxMenu] = React.useState<CanvasContextTarget | null>(null)
  const [guides, setGuides] = React.useState<AlignmentGuide[]>([])

  const {
    screenToFlowPosition,
    fitView,
    setViewport,
    zoomIn,
    zoomOut,
    zoomTo,
    getZoom
  } = useReactFlow()

  const insetsRef = React.useRef({ insetLeft, insetRight })
  insetsRef.current = { insetLeft, insetRight }

  const fitVisibleArea = React.useCallback(
    (duration = 240) => {
      const rect = wrapperRef.current?.getBoundingClientRect()
      const allNodes = useWorkbenchStore.getState().nodes
      if (rect && allNodes.length > 0) {
        const boxes = allNodes.map((n) => ({
          x: n.position.x,
          y: n.position.y,
          width: n.measured?.width ?? n.width ?? 260,
          height: n.measured?.height ?? n.height ?? 120
        }))
        const vp = computeVisibleFitViewport(boxes, rect.width, rect.height, {
          insetLeft: insetsRef.current.insetLeft,
          insetRight: insetsRef.current.insetRight,
          padding: 0.22,
          minZoom: 0.2,
          maxZoom: 1
        })
        if (vp) {
          void setViewport(vp, { duration })
          return
        }
      }
      void fitView({ padding: 0.22, maxZoom: 1, duration })
    },
    [fitView, setViewport]
  )

  const { altPressed } = useCanvasShortcuts({
    wrapperRef,
    insetLeft,
    insetRight,
    screenToFlowPosition,
    zoomIn,
    zoomOut,
    zoomTo
  })

  // Intercept card drag for hysteresis smart alignment guides & snap-on-drop grid alignment
  const handleNodesChange = React.useCallback(
    (changes: NodeChange<WorkbenchNode>[]) => {
      const draggingPositions = changes.filter(
        (c): c is Extract<NodeChange<WorkbenchNode>, { type: 'position' }> =>
          c.type === 'position' && c.dragging === true && Boolean(c.position)
      )

      if (settings.smartGuides && !altPressed && draggingPositions.length === 1) {
        const dragChange = draggingPositions[0]
        const allNodes = useWorkbenchStore.getState().nodes
        const current = allNodes.find((n) => n.id === dragChange.id)
        if (current && dragChange.position) {
          const w = current.measured?.width ?? current.width ?? 260
          const h = current.measured?.height ?? current.height ?? 120
          const others = allNodes
            .filter((n) => n.id !== dragChange.id)
            .map((n) => ({
              id: n.id,
              x: n.position.x,
              y: n.position.y,
              width: n.measured?.width ?? n.width ?? 260,
              height: n.measured?.height ?? n.height ?? 120
            }))
          const prevLock =
            snapLockRef.current.nodeId === dragChange.id
              ? snapLockRef.current.lock
              : EMPTY_SNAP_LOCK
          const snap = computeSmartGuides(
            {
              id: current.id,
              x: dragChange.position.x,
              y: dragChange.position.y,
              width: w,
              height: h
            },
            others,
            GUIDE_ATTACH_PX,
            { detachThreshold: GUIDE_DETACH_PX, prevLock }
          )
          snapLockRef.current = { nodeId: dragChange.id, lock: snap.lock }
          setGuides(snap.guides)
          const patched = changes.map((c) =>
            c === dragChange
              ? { ...c, position: { x: snap.snappedX, y: snap.snappedY } }
              : c
          )
          onNodesChange(patched)
          return
        }
      }

      if (altPressed && (snapLockRef.current.nodeId !== null || guides.length > 0)) {
        snapLockRef.current = { nodeId: null, lock: EMPTY_SNAP_LOCK }
        setGuides([])
      }

      const dropChanges = changes.filter(
        (c): c is Extract<NodeChange<WorkbenchNode>, { type: 'position' }> =>
          c.type === 'position' && c.dragging === false
      )

      if (dropChanges.length > 0) {
        const allNodes = useWorkbenchStore.getState().nodes
        const activeLockSnapshot = snapLockRef.current
        snapLockRef.current = { nodeId: null, lock: EMPTY_SNAP_LOCK }
        setGuides([])

        if (!altPressed) {
          const patched = changes.map((c) => {
            if (c.type !== 'position' || c.dragging !== false) return c
            const node = allNodes.find((n) => n.id === c.id)
            const basePos = c.position ?? node?.position
            if (!basePos) return c

            const nodeLock =
              activeLockSnapshot.nodeId === c.id ? activeLockSnapshot.lock : null
            const protectedPos = {
              x:
                nodeLock?.x && Math.abs(basePos.x - nodeLock.x.snappedCoord) <= GUIDE_DETACH_PX
                  ? nodeLock.x.snappedCoord
                  : basePos.x,
              y:
                nodeLock?.y && Math.abs(basePos.y - nodeLock.y.snappedCoord) <= GUIDE_DETACH_PX
                  ? nodeLock.y.snappedCoord
                  : basePos.y
            }

            if (settings.gridSnapMode === 'drop') {
              const effectiveLock: SmartSnapLockState = {
                x:
                  nodeLock?.x && Math.abs(basePos.x - nodeLock.x.snappedCoord) <= GUIDE_DETACH_PX
                    ? nodeLock.x
                    : null,
                y:
                  nodeLock?.y && Math.abs(basePos.y - nodeLock.y.snappedCoord) <= GUIDE_DETACH_PX
                    ? nodeLock.y
                    : null
              }
              return {
                ...c,
                position: applyDropGridSnap(protectedPos, FIXED_GRID_SIZE, effectiveLock)
              }
            }

            if (protectedPos.x !== basePos.x || protectedPos.y !== basePos.y) {
              return { ...c, position: protectedPos }
            }
            return c
          })
          onNodesChange(patched)
          return
        }
      } else if (draggingPositions.length === 0 && guides.length > 0) {
        snapLockRef.current = { nodeId: null, lock: EMPTY_SNAP_LOCK }
        setGuides([])
      }

      onNodesChange(changes)
    },
    [
      altPressed,
      guides.length,
      onNodesChange,
      settings.gridSnapMode,
      settings.smartGuides
    ]
  )

  // Fly to searched node from Ctrl+K command palette (centered in unobscured visible strip)
  React.useEffect(() => {
    if (!focusNodeRequest) return
    const target = useWorkbenchStore
      .getState()
      .nodes.find((n) => n.id === focusNodeRequest.nodeId)
    if (!target) return
    const rect = wrapperRef.current?.getBoundingClientRect()
    const w = target.measured?.width ?? target.width ?? 260
    const h = target.measured?.height ?? target.height ?? 120
    const zoom = Math.max(getZoom(), 0.95)
    const cx = target.position.x + w / 2
    const cy = target.position.y + h / 2
    const visCenterX = rect
      ? insetsRef.current.insetLeft +
        Math.max(80, rect.width - insetsRef.current.insetLeft - insetsRef.current.insetRight) / 2
      : window.innerWidth / 2
    const visCenterY = rect ? rect.height / 2 : window.innerHeight / 2
    void setViewport(
      { x: visCenterX - cx * zoom, y: visCenterY - cy * zoom, zoom },
      { duration: 280 }
    )
  }, [focusNodeRequest, getZoom, setViewport])

  // Fly to a set of nodes (e.g. "Locate" on AI external update banner)
  React.useEffect(() => {
    if (!focusNodesRequest || focusNodesRequest.nodeIds.length === 0) return
    const idSet = new Set(focusNodesRequest.nodeIds)
    const targets = useWorkbenchStore.getState().nodes.filter((n) => idSet.has(n.id))
    if (targets.length === 0) return
    const rect = wrapperRef.current?.getBoundingClientRect()
    if (rect) {
      const boxes = targets.map((n) => ({
        x: n.position.x,
        y: n.position.y,
        width: n.measured?.width ?? n.width ?? 260,
        height: n.measured?.height ?? n.height ?? 120
      }))
      const vp = computeVisibleFitViewport(boxes, rect.width, rect.height, {
        insetLeft: insetsRef.current.insetLeft,
        insetRight: insetsRef.current.insetRight,
        padding: 0.28,
        minZoom: 0.25,
        maxZoom: 1.05
      })
      if (vp) {
        void setViewport(vp, { duration: 300 })
        return
      }
    }
    void fitView({
      nodes: targets.map((n) => ({ id: n.id })),
      padding: 0.28,
      maxZoom: 1.05,
      duration: 300
    })
  }, [fitView, focusNodesRequest, setViewport])

  // Auto-fade AI external update highlight after 12 seconds
  React.useEffect(() => {
    if (recentlyMutatedIds.length === 0) return
    const timer = window.setTimeout(() => {
      clearRecentlyMutated()
    }, 12000)
    return () => window.clearTimeout(timer)
  }, [clearRecentlyMutated, recentlyMutatedIds])

  // Fit view inside visible unobscured region when switching canvas files
  React.useEffect(() => {
    if (!activeCanvasPath) return
    const t = setTimeout(() => {
      fitVisibleArea(240)
    }, 40)
    return () => clearTimeout(t)
  }, [activeCanvasPath, fitVisibleArea])

  const getVisibleCenterFlowPos = React.useCallback(() => {
    const rect = wrapperRef.current?.getBoundingClientRect()
    const totalW = rect ? rect.width : window.innerWidth
    const leftEdge = rect ? rect.left : 0
    const visW = Math.max(120, totalW - insetLeft - insetRight)
    const cx = leftEdge + insetLeft + visW / 2
    const cy = rect ? rect.top + rect.height / 2 : window.innerHeight / 2
    return screenToFlowPosition({ x: cx, y: cy })
  }, [insetLeft, insetRight, screenToFlowPosition])

  const addCardAtCenter = React.useCallback(() => {
    const pos = getVisibleCenterFlowPos()
    addCardAt(pos.x - 130, pos.y - 60)
  }, [addCardAt, getVisibleCenterFlowPos])

  const openSubCanvasDialogAtCenter = React.useCallback(() => {
    const pos = getVisibleCenterFlowPos()
    setSubCanvasDialogTarget({ mode: 'create-at', x: pos.x - 130, y: pos.y - 60 })
  }, [getVisibleCenterFlowPos, setSubCanvasDialogTarget])

  const handlePaneDoubleClick = React.useCallback(
    (e: React.MouseEvent) => {
      const target = e.target as HTMLElement | null
      if (!target?.classList.contains('react-flow__pane')) return
      const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY })
      addCardAt(pos.x - 130, pos.y - 44)
    },
    [addCardAt, screenToFlowPosition]
  )

  const handlePaneContextMenu = React.useCallback(
    (e: MouseEvent | React.MouseEvent) => {
      e.preventDefault()
      const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY })
      setCtxMenu({
        type: 'pane',
        clientX: e.clientX,
        clientY: e.clientY,
        flowX: pos.x,
        flowY: pos.y
      })
    },
    [screenToFlowPosition]
  )

  const handleNodeContextMenu = React.useCallback(
    (e: React.MouseEvent, node: WorkbenchNode) => {
      e.preventDefault()
      const selectedIds = useWorkbenchStore
        .getState()
        .nodes.filter((n) => n.selected)
        .map((n) => n.id)
      if (selectedIds.length >= 2 && selectedIds.includes(node.id)) {
        setCtxMenu({
          type: 'selection',
          clientX: e.clientX,
          clientY: e.clientY,
          nodeIds: selectedIds
        })
        return
      }
      setCtxMenu({
        type: 'node',
        clientX: e.clientX,
        clientY: e.clientY,
        nodeId: node.id
      })
    },
    []
  )

  const handleSelectionContextMenu = React.useCallback(
    (e: React.MouseEvent, selectedNodes: WorkbenchNode[]) => {
      e.preventDefault()
      const nodeIds = selectedNodes.map((n) => n.id)
      if (nodeIds.length === 0) return
      if (nodeIds.length === 1) {
        setCtxMenu({
          type: 'node',
          clientX: e.clientX,
          clientY: e.clientY,
          nodeId: nodeIds[0]
        })
        return
      }
      setCtxMenu({
        type: 'selection',
        clientX: e.clientX,
        clientY: e.clientY,
        nodeIds
      })
    },
    []
  )

  const handleCanvasDragOver = React.useCallback((e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
    }
  }, [])

  const handleCanvasDrop = React.useCallback(
    (e: React.DragEvent) => {
      const fileList = Array.from(e.dataTransfer.files ?? [])
      if (fileList.length === 0) return
      e.preventDefault()
      const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY })
      const resolved = fileList
        .map((file) => {
          const fullPath =
            typeof window.workbench.getPathForFile === 'function'
              ? window.workbench.getPathForFile(file)
              : ''
          return fullPath ? { fullPath, name: file.name } : null
        })
        .filter((item): item is { fullPath: string; name: string } => Boolean(item))
      if (resolved.length > 0) {
        insertLinkedFileCardsAt(pos.x - 130, pos.y - 60, resolved)
      }
    },
    [insertLinkedFileCardsAt, screenToFlowPosition]
  )

  const handleEdgeContextMenu = React.useCallback(
    (e: React.MouseEvent, edge: WorkbenchEdge) => {
      e.preventDefault()
      setCtxMenu({
        type: 'edge',
        clientX: e.clientX,
        clientY: e.clientY,
        edgeId: edge.id
      })
    },
    []
  )

  const closeCtxMenu = React.useCallback(() => setCtxMenu(null), [])

  return (
    <div
      ref={wrapperRef}
      className="relative h-full w-full bg-[var(--bg-app)]"
      onDoubleClick={handlePaneDoubleClick}
      onDragOver={handleCanvasDragOver}
      onDrop={handleCanvasDrop}
    >
      <EdgeMarkerDefs />

      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={handleNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        snapToGrid={settings.gridSnapMode === 'live' && !altPressed}
        snapGrid={[FIXED_GRID_SIZE, FIXED_GRID_SIZE]}
        onPaneClick={() => {
          setActiveEdgeId(null)
          setCtxMenu(null)
        }}
        onPaneContextMenu={handlePaneContextMenu}
        onNodeContextMenu={handleNodeContextMenu}
        onSelectionContextMenu={handleSelectionContextMenu}
        onEdgeContextMenu={handleEdgeContextMenu}
        connectionMode={ConnectionMode.Loose}
        connectionRadius={44}
        connectionLineStyle={{
          stroke: 'var(--border-focus)',
          strokeWidth: 1.75,
          strokeDasharray: '4 3'
        }}
        zoomOnDoubleClick={false}
        zoomOnScroll={settings.scrollMode === 'zoom'}
        panOnScroll={settings.scrollMode === 'pan'}
        panOnDrag={settings.canvasDragMode === 'select' ? [1, 2] : [0, 1]}
        selectionOnDrag={settings.canvasDragMode === 'select'}
        selectionKeyCode="Shift"
        selectionMode={SelectionMode.Partial}
        multiSelectionKeyCode={['Shift', 'Control']}
        deleteKeyCode={['Delete', 'Backspace']}
        minZoom={0.2}
        maxZoom={2.4}
        proOptions={{ hideAttribution: true }}
        defaultEdgeOptions={{ type: 'semantic' }}
      >
        {settings.showDotGrid && (
          <Background
            variant={BackgroundVariant.Dots}
            gap={FIXED_GRID_SIZE}
            size={1}
            color="var(--canvas-dot)"
          />
        )}
      </ReactFlow>

      {/* Floating breadcrumb pill, read-only cue, & AI external update locate pill */}
      {(canvasBreadcrumbs.length > 0 || activeCanvasReadOnly || recentlyMutatedIds.length > 0) && (
        <div
          style={{ left: insetLeft + 12 }}
          className="pointer-events-auto absolute top-3 z-15 flex max-w-[70%] flex-wrap items-center gap-1.5 transition-[left] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
        >
          {(canvasBreadcrumbs.length > 0 || activeCanvasReadOnly) && (
            <div className="flex h-8 max-w-full items-center gap-1 overflow-x-auto whitespace-nowrap rounded-full border border-[var(--border-strong)]/85 bg-[var(--bg-card)]/95 px-2.5 text-[11px] text-[var(--text-secondary)] shadow-sm backdrop-blur-xs">
              {canvasBreadcrumbs.length > 0 && (
                <>
                  {canvasBreadcrumbs.map((crumb, index) => (
                    <React.Fragment key={`${crumb.path}-${index}`}>
                      <button
                        type="button"
                        title={t('canvas.breadcrumbBack', { name: crumb.name })}
                        onClick={() => void navigateBreadcrumb(index)}
                        className="max-w-[140px] shrink-0 cursor-pointer truncate rounded-full px-1.5 py-0.5 transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      >
                        {crumb.name}
                      </button>
                      <span className="shrink-0 text-[var(--text-muted)]/70">/</span>
                    </React.Fragment>
                  ))}
                  <span className="max-w-[160px] shrink-0 truncate rounded-full bg-[var(--bg-muted)]/85 px-2 py-0.5 font-medium text-[var(--text-primary)]">
                    {activeCanvasName || t('canvas.current')}
                  </span>
                </>
              )}
              {activeCanvasReadOnly && activeCanvasPath && (
                <button
                  type="button"
                  title={t('canvas.readOnlyBadgeTip')}
                  onClick={() => void setCanvasReadOnly(activeCanvasPath, false)}
                  className="flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[var(--bg-muted)]/85 px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <Lock className="h-3 w-3 opacity-80" />
                  <span>{t('canvas.readOnlyBadge')}</span>
                </button>
              )}
            </div>
          )}

          {recentlyMutatedIds.length > 0 && (
            <div className="wb-toast-in flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--accent)]/45 bg-[var(--bg-card)]/95 pl-2.5 pr-1.5 text-[11px] text-[var(--text-primary)] shadow-sm backdrop-blur-xs">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
              <span>{t('canvas.aiUpdateBanner', { count: recentlyMutatedIds.length })}</span>
              <button
                type="button"
                onClick={() => {
                  requestFocusNodes(recentlyMutatedIds)
                }}
                className="flex cursor-pointer items-center gap-1 rounded-full bg-[var(--bg-muted)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
              >
                <Crosshair className="h-3 w-3" />
                <span>{t('canvas.aiUpdateLocate')}</span>
              </button>
              <button
                type="button"
                title={t('canvas.aiUpdateDismiss')}
                onClick={clearRecentlyMutated}
                className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Crisp 1px smart alignment guide overlay in viewport coordinates */}
      {guides.length > 0 && <CanvasAlignmentGuides guides={guides} />}

      {/* Quiet empty-state cue centered in unobscured canvas strip */}
      {nodes.length === 0 && (
        <div
          style={{ paddingLeft: insetLeft, paddingRight: insetRight }}
          className="pointer-events-none absolute inset-0 flex items-center justify-center transition-[padding] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
        >
          <div className="text-center text-xs leading-6 text-[var(--text-muted)]">
            <p className="text-sm font-medium text-[var(--text-secondary)]">
              {t('canvas.emptyTitle')}
            </p>
            <p className="mt-1">{t('canvas.emptyHint')}</p>
            <p className="mt-0.5 font-mono text-[11px] opacity-75">
              {t('canvas.emptyShortcuts')}
            </p>
          </div>
        </div>
      )}

      <CanvasFloatingToolbar
        insetLeft={insetLeft}
        insetRight={insetRight}
        onAddCardAtCenter={addCardAtCenter}
        onOpenSubCanvasDialog={openSubCanvasDialogAtCenter}
        onQuickFeed={onQuickFeed}
        onZoomOut={() => void zoomOut({ duration: 200 })}
        onZoomTo100={() => void zoomTo(1, { duration: 220 })}
        onZoomIn={() => void zoomIn({ duration: 200 })}
        onFitView={() => fitVisibleArea(240)}
      />

      <CanvasContextMenu
        target={ctxMenu}
        onClose={closeCtxMenu}
        onQuickFeed={onQuickFeed}
        onFitView={() => fitVisibleArea(180)}
        onZoomTo100={() => void zoomTo(1, { duration: 140 })}
      />

      <SubCanvasDialog />
    </div>
  )
}
