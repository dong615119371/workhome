import * as React from 'react'
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  ReactFlow,
  SelectionMode,
  useReactFlow,
  useStore,
  type EdgeTypes,
  type NodeChange,
  type NodeTypes
} from '@xyflow/react'
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Eye,
  Hash,
  Maximize2,
  Minus,
  Pencil,
  Plus,
  Redo2,
  Send,
  Trash2,
  Undo2,
  Unlink
} from 'lucide-react'
import { CARD_COLOR_PRESETS, CardNode } from './CardNode'
import {
  EDGE_COLOR_PRESETS,
  EDGE_STROKE_PATTERNS,
  EdgeMarkerDefs,
  SemanticEdge
} from './SemanticEdge'
import { computeSmartGuides, type AlignmentGuide } from '@shared/alignmentGuides'
import { Tooltip } from './ui/primitives'
import {
  useWorkbenchStore,
  type WorkbenchEdge,
  type WorkbenchNode
} from '@/store/workbenchStore'
import { cn } from '@/lib/utils'

const nodeTypes: NodeTypes = {
  card: CardNode
}

const edgeTypes: EdgeTypes = {
  semantic: SemanticEdge
}

const zoomPercentSelector = (s: { transform: [number, number, number] }): number =>
  Math.round(s.transform[2] * 100)

const transformSelector = (s: { transform: [number, number, number] }): [number, number, number] =>
  s.transform

type CanvasContextTarget =
  | { type: 'pane'; clientX: number; clientY: number; flowX: number; flowY: number }
  | { type: 'node'; clientX: number; clientY: number; nodeId: string }
  | { type: 'edge'; clientX: number; clientY: number; edgeId: string }

interface CanvasViewProps {
  onQuickFeed: () => Promise<void>
}

export function CanvasView({ onQuickFeed }: CanvasViewProps): React.JSX.Element {
  const nodes = useWorkbenchStore((s) => s.nodes)
  const edges = useWorkbenchStore((s) => s.edges)
  const settings = useWorkbenchStore((s) => s.settings)
  const canUndo = useWorkbenchStore((s) => s.past.length > 0)
  const canRedo = useWorkbenchStore((s) => s.future.length > 0)
  const hasClipboard = useWorkbenchStore((s) => s.clipboardCard !== null)
  const activeCanvasPath = useWorkbenchStore((s) => s.activeCanvasPath)
  const focusNodeRequest = useWorkbenchStore((s) => s.focusNodeRequest)

  const onNodesChange = useWorkbenchStore((s) => s.onNodesChange)
  const onEdgesChange = useWorkbenchStore((s) => s.onEdgesChange)
  const onConnect = useWorkbenchStore((s) => s.onConnect)
  const addCardAt = useWorkbenchStore((s) => s.addCardAt)
  const updateCardData = useWorkbenchStore((s) => s.updateCardData)
  const deleteNode = useWorkbenchStore((s) => s.deleteNode)
  const disconnectNode = useWorkbenchStore((s) => s.disconnectNode)
  const copyNode = useWorkbenchStore((s) => s.copyNode)
  const duplicateNode = useWorkbenchStore((s) => s.duplicateNode)
  const pasteCardAt = useWorkbenchStore((s) => s.pasteCardAt)
  const updateEdgeData = useWorkbenchStore((s) => s.updateEdgeData)
  const reverseEdge = useWorkbenchStore((s) => s.reverseEdge)
  const deleteEdge = useWorkbenchStore((s) => s.deleteEdge)
  const setActiveEdgeId = useWorkbenchStore((s) => s.setActiveEdgeId)
  const setEditingBodyNodeId = useWorkbenchStore((s) => s.setEditingBodyNodeId)
  const setEditingCidNodeId = useWorkbenchStore((s) => s.setEditingCidNodeId)
  const setCompileSheetOpen = useWorkbenchStore((s) => s.setCompileSheetOpen)
  const undo = useWorkbenchStore((s) => s.undo)
  const redo = useWorkbenchStore((s) => s.redo)

  const wrapperRef = React.useRef<HTMLDivElement>(null)
  const menuRef = React.useRef<HTMLDivElement>(null)
  const [ctxMenu, setCtxMenu] = React.useState<CanvasContextTarget | null>(null)
  const [guides, setGuides] = React.useState<AlignmentGuide[]>([])
  const [altPressed, setAltPressed] = React.useState(false)

  const { screenToFlowPosition, fitView, zoomIn, zoomOut, zoomTo, setCenter, getZoom } =
    useReactFlow()
  const zoomPercent = useStore(zoomPercentSelector)
  const [tx, ty, zoom] = useStore(transformSelector)

  // Hold Alt while dragging to temporarily bypass snap-to-grid and smart guides
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Alt') setAltPressed(true)
    }
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.key === 'Alt') setAltPressed(false)
    }
    const onBlur = (): void => setAltPressed(false)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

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
            { id: current.id, x: dragChange.position.x, y: dragChange.position.y, width: w, height: h },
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

  // Close context menu on outside click or Esc
  React.useEffect(() => {
    if (!ctxMenu) return
    const close = (): void => setCtxMenu(null)
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setCtxMenu(null)
    }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [ctxMenu])

  // Keyboard zoom & card clipboard shortcuts when focus is not in terminal/input
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const mod = e.ctrlKey || e.metaKey
      if (!mod) return
      const target = e.target as HTMLElement | null
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.closest('.wb-xterm-host')
      ) {
        return
      }
      const key = e.key.toLowerCase()
      if (e.key === '=' || e.key === '+') {
        e.preventDefault()
        void zoomIn({ duration: 200 })
      } else if (e.key === '-') {
        e.preventDefault()
        void zoomOut({ duration: 200 })
      } else if (e.key === '0') {
        e.preventDefault()
        void zoomTo(1, { duration: 220 })
      } else if (key === 'c') {
        const selected = useWorkbenchStore.getState().nodes.find((n) => n.selected)
        if (selected && !window.getSelection()?.toString()) {
          e.preventDefault()
          copyNode(selected.id)
        }
      } else if (key === 'v') {
        if (useWorkbenchStore.getState().clipboardCard) {
          e.preventDefault()
          const rect = wrapperRef.current?.getBoundingClientRect()
          const cx = rect ? rect.left + rect.width / 2 : window.innerWidth / 2
          const cy = rect ? rect.top + rect.height / 2 : window.innerHeight / 2
          const pos = screenToFlowPosition({ x: cx, y: cy })
          pasteCardAt(pos.x - 110 + Math.random() * 24, pos.y - 50 + Math.random() * 24)
        }
      } else if (key === 'd') {
        const selected = useWorkbenchStore.getState().nodes.find((n) => n.selected)
        if (selected) {
          e.preventDefault()
          duplicateNode(selected.id)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [copyNode, duplicateNode, pasteCardAt, screenToFlowPosition, zoomIn, zoomOut, zoomTo])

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

  const menuPosition = React.useMemo(() => {
    if (!ctxMenu) return { left: 0, top: 0 }
    const menuW = 224
    const menuH = ctxMenu.type === 'node' ? 310 : ctxMenu.type === 'edge' ? 240 : 220
    const left = Math.min(ctxMenu.clientX, window.innerWidth - menuW - 8)
    const top = Math.min(ctxMenu.clientY, window.innerHeight - menuH - 8)
    return { left: Math.max(8, left), top: Math.max(8, top) }
  }, [ctxMenu])

  const targetNode =
    ctxMenu?.type === 'node' ? nodes.find((n) => n.id === ctxMenu.nodeId) : undefined
  const targetEdge =
    ctxMenu?.type === 'edge' ? edges.find((e) => e.id === ctxMenu.edgeId) : undefined

  const runMenuAction = (fn: () => unknown): void => {
    setCtxMenu(null)
    void fn()
  }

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
      {guides.length > 0 && (
        <svg className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-visible">
          <g transform={`translate(${tx}, ${ty}) scale(${zoom})`}>
            {guides.map((g, i) =>
              g.orientation === 'vertical' ? (
                <line
                  key={`v-${i}`}
                  x1={g.pos}
                  y1={g.start}
                  x2={g.pos}
                  y2={g.end}
                  stroke="var(--guide-line)"
                  strokeWidth={1}
                  strokeDasharray="4 3"
                  vectorEffect="non-scaling-stroke"
                  opacity={0.85}
                />
              ) : (
                <line
                  key={`h-${i}`}
                  x1={g.start}
                  y1={g.pos}
                  x2={g.end}
                  y2={g.pos}
                  stroke="var(--guide-line)"
                  strokeWidth={1}
                  strokeDasharray="4 3"
                  vectorEffect="non-scaling-stroke"
                  opacity={0.85}
                />
              )
            )}
          </g>
        </svg>
      )}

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

      {/* Compact single-row floating bottom dock toolbar (strictly single-line) */}
      <div className="pointer-events-auto absolute bottom-3 left-1/2 z-20 flex h-9 -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full border border-[var(--border-strong)] bg-[var(--bg-card)]/95 px-2 shadow-sm">
        <Tooltip content="在视口中心新建卡片（也可双击空白）" side="top">
          <button
            type="button"
            onClick={addCardAtCenter}
            className="flex h-6.5 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full bg-[var(--accent)] px-2.5 text-[11.5px] font-medium text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)]"
          >
            <Plus className="h-3 w-3 shrink-0" />
            <span>新建卡片</span>
          </button>
        </Tooltip>

        <div className="mx-0.5 h-4 w-px shrink-0 bg-[var(--border-subtle)]" />

        {/* Undo / Redo */}
        <Tooltip content="撤销 (Ctrl+Z)" side="top">
          <button
            type="button"
            disabled={!canUndo}
            onClick={undo}
            className="flex h-6.5 w-6.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:pointer-events-none disabled:opacity-35"
            aria-label="撤销"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
        <Tooltip content="重做 (Ctrl+Y)" side="top">
          <button
            type="button"
            disabled={!canRedo}
            onClick={redo}
            className="flex h-6.5 w-6.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:pointer-events-none disabled:opacity-35"
            aria-label="重做"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </Tooltip>

        <div className="mx-0.5 h-4 w-px shrink-0 bg-[var(--border-subtle)]" />

        {/* Explicit zoom controls */}
        <Tooltip content="缩小 (Ctrl+-)" side="top">
          <button
            type="button"
            onClick={() => void zoomOut({ duration: 200 })}
            className="flex h-6.5 w-6.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            aria-label="缩小"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
        </Tooltip>

        <Tooltip content="重置为 100% (Ctrl+0)" side="top">
          <button
            type="button"
            onClick={() => void zoomTo(1, { duration: 220 })}
            className="h-6.5 min-w-[44px] shrink-0 cursor-pointer whitespace-nowrap rounded-full px-1 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            {zoomPercent}%
          </button>
        </Tooltip>

        <Tooltip content="放大 (Ctrl+=)" side="top">
          <button
            type="button"
            onClick={() => void zoomIn({ duration: 200 })}
            className="flex h-6.5 w-6.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            aria-label="放大"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </Tooltip>

        <Tooltip content="适应全部卡片" side="top">
          <button
            type="button"
            onClick={() => void fitView({ padding: 0.22, maxZoom: 1, duration: 240 })}
            className="flex h-6.5 w-6.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            aria-label="适应全图"
          >
            <Maximize2 className="h-3 w-3" />
          </button>
        </Tooltip>
      </div>

      {/* Three-context canvas right-click menu (strictly single-line items) */}
      {ctxMenu && (
        <div
          ref={menuRef}
          style={{ left: menuPosition.left, top: menuPosition.top }}
          onPointerDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
          className="wb-popover-in fixed z-50 w-max min-w-[196px] rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1 text-xs text-[var(--text-primary)] shadow-xl"
        >
          {ctxMenu.type === 'pane' && (
            <>
              <MenuItem
                icon={<Plus className="h-3.5 w-3.5" />}
                label="在此新建卡片"
                onClick={() => runMenuAction(() => addCardAt(ctxMenu.flowX - 130, ctxMenu.flowY - 44))}
              />
              {hasClipboard && (
                <MenuItem
                  icon={<ClipboardPaste className="h-3.5 w-3.5" />}
                  label="在此粘贴卡片"
                  onClick={() =>
                    runMenuAction(() => pasteCardAt(ctxMenu.flowX - 130, ctxMenu.flowY - 44))
                  }
                />
              )}
              <MenuDivider />
              <MenuItem
                icon={<Maximize2 className="h-3.5 w-3.5" />}
                label="适应全部卡片"
                onClick={() =>
                  runMenuAction(() => fitView({ padding: 0.22, maxZoom: 1, duration: 180 }))
                }
              />
              <MenuItem
                icon={<span className="w-3.5 text-center font-mono text-[10px]">1:1</span>}
                label="重置缩放 100%"
                shortcut="Ctrl+0"
                onClick={() => runMenuAction(() => zoomTo(1, { duration: 140 }))}
              />
              <MenuDivider />
              <MenuItem
                icon={<Eye className="h-3.5 w-3.5" />}
                label="预览编译 Markdown"
                onClick={() => runMenuAction(() => setCompileSheetOpen(true))}
              />
              <MenuItem
                icon={<Send className="h-3.5 w-3.5" />}
                label="一键投喂终端"
                shortcut="Ctrl+↵"
                onClick={() => runMenuAction(onQuickFeed)}
              />
            </>
          )}

          {ctxMenu.type === 'node' && targetNode && (
            <>
              <div className="whitespace-nowrap px-2.5 py-1 font-mono text-[10.5px] text-[var(--text-muted)]">
                卡片 [{targetNode.data.cid}]
              </div>
              <MenuItem
                icon={<Pencil className="h-3.5 w-3.5" />}
                label="编辑正文"
                onClick={() => runMenuAction(() => setEditingBodyNodeId(targetNode.id))}
              />
              <MenuItem
                icon={<Hash className="h-3.5 w-3.5" />}
                label="修改编号 (A0–Z999)"
                onClick={() => runMenuAction(() => setEditingCidNodeId(targetNode.id))}
              />
              <MenuItem
                icon={
                  targetNode.data.collapsed ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronUp className="h-3.5 w-3.5" />
                  )
                }
                label={targetNode.data.collapsed ? '展开卡片' : '折叠为标题'}
                onClick={() =>
                  runMenuAction(() =>
                    updateCardData(targetNode.id, { collapsed: !targetNode.data.collapsed })
                  )
                }
              />
              <MenuItem
                icon={<Copy className="h-3.5 w-3.5" />}
                label="复制卡片"
                onClick={() => runMenuAction(() => copyNode(targetNode.id))}
              />
              <MenuItem
                icon={<CopyPlus className="h-3.5 w-3.5" />}
                label="就地克隆"
                onClick={() => runMenuAction(() => duplicateNode(targetNode.id))}
              />
              <MenuDivider />
              <div className="flex items-center justify-between gap-3 whitespace-nowrap px-2.5 py-1.5">
                <span className="text-[11px] text-[var(--text-muted)]">色标</span>
                <div className="flex items-center gap-1.5">
                  {CARD_COLOR_PRESETS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      title={c.label}
                      onClick={() =>
                        runMenuAction(() => updateCardData(targetNode.id, { colorPreset: c.id }))
                      }
                      className={cn(
                        'h-3.5 w-3.5 shrink-0 cursor-pointer rounded-full border transition-transform hover:scale-115',
                        targetNode.data.colorPreset === c.id
                          ? 'border-[var(--border-focus)] ring-1 ring-[var(--border-focus)]/40'
                          : 'border-black/15'
                      )}
                      style={{
                        backgroundColor: c.dot,
                        boxShadow: c.glow ? '0 0 7px 1px var(--card-glow-outer)' : undefined
                      }}
                    />
                  ))}
                </div>
              </div>
              <MenuDivider />
              <MenuItem
                icon={<Unlink className="h-3.5 w-3.5" />}
                label="断开全部连线"
                onClick={() => runMenuAction(() => disconnectNode(targetNode.id))}
              />
              <MenuItem
                icon={<Trash2 className="h-3.5 w-3.5" />}
                label="删除卡片"
                danger
                onClick={() => runMenuAction(() => deleteNode(targetNode.id))}
              />
            </>
          )}

          {ctxMenu.type === 'edge' && targetEdge && (
            <>
              <MenuItem
                icon={<Pencil className="h-3.5 w-3.5" />}
                label="编辑关系说明"
                onClick={() => runMenuAction(() => setActiveEdgeId(targetEdge.id))}
              />
              <MenuItem
                icon={<ArrowLeftRight className="h-3.5 w-3.5" />}
                label="反转箭头方向"
                onClick={() => runMenuAction(() => reverseEdge(targetEdge.id))}
              />
              <MenuDivider />
              <div className="flex items-center justify-between gap-3 whitespace-nowrap px-2.5 py-1.5">
                <span className="text-[11px] text-[var(--text-muted)]">线色</span>
                <div className="flex items-center gap-1.5">
                  {EDGE_COLOR_PRESETS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      title={c.label}
                      onClick={() =>
                        runMenuAction(() => updateEdgeData(targetEdge.id, { colorPreset: c.id }))
                      }
                      className={cn(
                        'h-3.5 w-3.5 shrink-0 cursor-pointer rounded-full border transition-transform hover:scale-115',
                        (targetEdge.data?.colorPreset ?? 'default') === c.id
                          ? 'border-[var(--border-focus)] ring-1 ring-[var(--border-focus)]/40'
                          : 'border-black/15'
                      )}
                      style={{
                        backgroundColor: c.color,
                        boxShadow: c.glow ? '0 0 7px 1px var(--card-glow-outer)' : undefined
                      }}
                    />
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-3 whitespace-nowrap px-2.5 py-1">
                <span className="text-[11px] text-[var(--text-muted)]">线型</span>
                <div className="flex items-center gap-1">
                  {EDGE_STROKE_PATTERNS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        runMenuAction(() => updateEdgeData(targetEdge.id, { strokePattern: p.id }))
                      }
                      className={cn(
                        'cursor-pointer whitespace-nowrap rounded px-1.5 py-0.5 text-[10.5px] transition-colors',
                        (targetEdge.data?.strokePattern ?? 'solid') === p.id
                          ? 'bg-[var(--bg-muted)] font-medium text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                      )}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
              <MenuDivider />
              <MenuItem
                icon={<Trash2 className="h-3.5 w-3.5" />}
                label="删除连线"
                danger
                onClick={() => runMenuAction(() => deleteEdge(targetEdge.id))}
              />
            </>
          )}
        </div>
      )}
    </div>
  )
}

function MenuItem({
  icon,
  label,
  shortcut,
  danger,
  onClick
}: {
  icon: React.ReactNode
  label: string
  shortcut?: string
  danger?: boolean
  onClick: () => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex w-full cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]',
        danger ? 'text-[var(--edge-constrain)]' : 'text-[var(--text-primary)]'
      )}
    >
      <span className="shrink-0 opacity-75">{icon}</span>
      <span className="whitespace-nowrap">{label}</span>
      {shortcut && (
        <span className="ml-auto shrink-0 pl-3 font-mono text-[10px] text-[var(--text-muted)]">
          {shortcut}
        </span>
      )}
    </button>
  )
}

function MenuDivider(): React.JSX.Element {
  return <div className="my-1 h-px bg-[var(--border-subtle)]" />
}
