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
import { CardNode } from './CardNode'
import { SemanticEdge } from './SemanticEdge'
import { EdgeMarkerDefs } from './canvas/CanvasEdgeMarkers'
import { CanvasAlignmentGuides } from './canvas/CanvasAlignmentGuides'
import { CanvasFloatingToolbar } from './canvas/CanvasFloatingToolbar'
import { CanvasContextMenu, type CanvasContextTarget } from './canvas/CanvasContextMenu'
import { useCanvasShortcuts } from './canvas/useCanvasShortcuts'
import { computeSmartGuides, type AlignmentGuide } from '@shared/alignmentGuides'
import {
  useWorkbenchStore,
  type WorkbenchEdge,
  type WorkbenchNode
} from '@/store/workbenchStore'

const nodeTypes: NodeTypes = {
  card: CardNode
}

const edgeTypes: EdgeTypes = {
  semantic: SemanticEdge
}

interface CanvasViewProps {
  onQuickFeed: () => Promise<void>
}

export function CanvasView({ onQuickFeed }: CanvasViewProps): React.JSX.Element {
  const nodes = useWorkbenchStore((s) => s.nodes)
  const edges = useWorkbenchStore((s) => s.edges)
  const settings = useWorkbenchStore((s) => s.settings)
  const activeCanvasPath = useWorkbenchStore((s) => s.activeCanvasPath)
  const focusNodeRequest = useWorkbenchStore((s) => s.focusNodeRequest)

  const onNodesChange = useWorkbenchStore((s) => s.onNodesChange)
  const onEdgesChange = useWorkbenchStore((s) => s.onEdgesChange)
  const onConnect = useWorkbenchStore((s) => s.onConnect)
  const addCardAt = useWorkbenchStore((s) => s.addCardAt)
  const setActiveEdgeId = useWorkbenchStore((s) => s.setActiveEdgeId)

  const wrapperRef = React.useRef<HTMLDivElement>(null)
  const [ctxMenu, setCtxMenu] = React.useState<CanvasContextTarget | null>(null)
  const [guides, setGuides] = React.useState<AlignmentGuide[]>([])

  const { screenToFlowPosition, fitView, zoomIn, zoomOut, zoomTo, setCenter, getZoom } =
    useReactFlow()

  const { altPressed } = useCanvasShortcuts({
    wrapperRef,
    screenToFlowPosition,
    zoomIn,
    zoomOut,
    zoomTo
  })

  // Intercept single-card drag to apply Figma-style smart alignment guides when enabled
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
          const snap = computeSmartGuides(
            {
              id: current.id,
              x: dragChange.position.x,
              y: dragChange.position.y,
              width: w,
              height: h
            },
            others,
            6
          )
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

      if (changes.some((c) => c.type === 'position' && c.dragging === false)) {
        setGuides([])
      } else if (draggingPositions.length === 0 && guides.length > 0) {
        setGuides([])
      }

      onNodesChange(changes)
    },
    [altPressed, guides.length, onNodesChange, settings.smartGuides]
  )

  // Fly to searched node from Ctrl+K command palette
  React.useEffect(() => {
    if (!focusNodeRequest) return
    const target = useWorkbenchStore
      .getState()
      .nodes.find((n) => n.id === focusNodeRequest.nodeId)
    if (!target) return
    const w = target.measured?.width ?? target.width ?? 260
    const h = target.measured?.height ?? target.height ?? 120
    void setCenter(target.position.x + w / 2, target.position.y + h / 2, {
      zoom: Math.max(getZoom(), 0.95),
      duration: 280
    })
  }, [focusNodeRequest, getZoom, setCenter])

  // Fit view when switching canvas files
  React.useEffect(() => {
    if (!activeCanvasPath) return
    const t = setTimeout(() => {
      void fitView({ padding: 0.22, maxZoom: 1, duration: 240 })
    }, 40)
    return () => clearTimeout(t)
  }, [activeCanvasPath, fitView])

  const addCardAtCenter = React.useCallback(() => {
    const rect = wrapperRef.current?.getBoundingClientRect()
    const cx = rect ? rect.left + rect.width / 2 : window.innerWidth / 2
    const cy = rect ? rect.top + rect.height / 2 : window.innerHeight / 2
    const pos = screenToFlowPosition({ x: cx, y: cy })
    addCardAt(pos.x - 130, pos.y - 60)
  }, [addCardAt, screenToFlowPosition])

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
      setCtxMenu({
        type: 'node',
        clientX: e.clientX,
        clientY: e.clientY,
        nodeId: node.id
      })
    },
    []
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
        snapToGrid={settings.snapToGrid && !altPressed}
        snapGrid={[settings.gridSize, settings.gridSize]}
        onPaneClick={() => {
          setActiveEdgeId(null)
          setCtxMenu(null)
        }}
        onPaneContextMenu={handlePaneContextMenu}
        onNodeContextMenu={handleNodeContextMenu}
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
            gap={settings.gridSize}
            size={1}
            color="var(--canvas-dot)"
          />
        )}
      </ReactFlow>

      {/* Crisp 1px smart alignment guide overlay in viewport coordinates */}
      {guides.length > 0 && <CanvasAlignmentGuides guides={guides} />}

      {/* Quiet empty-state cue */}
      {nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="text-center text-xs leading-6 text-[var(--text-muted)]">
            <p className="text-sm font-medium text-[var(--text-secondary)]">空白画布</p>
            <p className="mt-1">
              双击空白或点击底部「新建卡片」 · 按住 Shift 拉框多选 · 滚轮直接缩放
            </p>
            <p className="mt-0.5 font-mono text-[11px] opacity-75">
              Ctrl+K 命令与搜索卡片 · Ctrl+, 设置
            </p>
          </div>
        </div>
      )}

      <CanvasFloatingToolbar
        onAddCardAtCenter={addCardAtCenter}
        onZoomOut={() => void zoomOut({ duration: 200 })}
        onZoomTo100={() => void zoomTo(1, { duration: 220 })}
        onZoomIn={() => void zoomIn({ duration: 200 })}
        onFitView={() => void fitView({ padding: 0.22, maxZoom: 1, duration: 240 })}
      />

      <CanvasContextMenu
        target={ctxMenu}
        onClose={closeCtxMenu}
        onQuickFeed={onQuickFeed}
        onFitView={() => void fitView({ padding: 0.22, maxZoom: 1, duration: 180 })}
        onZoomTo100={() => void zoomTo(1, { duration: 140 })}
      />
    </div>
  )
}
