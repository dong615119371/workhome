import * as React from 'react'
import { useStore } from '@xyflow/react'
import { Maximize2, Minus, Plus, Redo2, Undo2 } from 'lucide-react'
import { Tooltip } from '../ui/primitives'
import { useWorkbenchStore } from '@/store/workbenchStore'

const zoomPercentSelector = (s: { transform: [number, number, number] }): number =>
  Math.round(s.transform[2] * 100)

interface CanvasFloatingToolbarProps {
  insetLeft?: number
  insetRight?: number
  onAddCardAtCenter: () => void
  onZoomOut: () => void
  onZoomTo100: () => void
  onZoomIn: () => void
  onFitView: () => void
}

export function CanvasFloatingToolbar({
  insetLeft = 0,
  insetRight = 0,
  onAddCardAtCenter,
  onZoomOut,
  onZoomTo100,
  onZoomIn,
  onFitView
}: CanvasFloatingToolbarProps): React.JSX.Element {
  const canUndo = useWorkbenchStore((s) => s.past.length > 0)
  const canRedo = useWorkbenchStore((s) => s.future.length > 0)
  const undo = useWorkbenchStore((s) => s.undo)
  const redo = useWorkbenchStore((s) => s.redo)
  const zoomPercent = useStore(zoomPercentSelector)

  const centerOffsetPx = Math.round((insetLeft - insetRight) / 2)

  return (
    <div
      style={{ left: `calc(50% + ${centerOffsetPx}px)` }}
      className="pointer-events-auto absolute bottom-3 z-15 flex h-9 -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full border border-[var(--border-strong)] bg-[var(--bg-card)]/95 px-2 shadow-sm transition-[left] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
    >
      <Tooltip content="在视口中心新建卡片（也可双击空白）" side="top">
        <button
          type="button"
          onClick={onAddCardAtCenter}
          className="flex h-6.5 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full bg-[var(--accent)] px-2.5 text-[11.5px] font-medium text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)]"
        >
          <Plus className="h-3 w-3 shrink-0" />
          <span>新建卡片</span>
        </button>
      </Tooltip>

      <div className="mx-0.5 h-4 w-px shrink-0 bg-[var(--border-subtle)]" />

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

      <Tooltip content="缩小 (Ctrl+-)" side="top">
        <button
          type="button"
          onClick={onZoomOut}
          className="flex h-6.5 w-6.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          aria-label="缩小"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
      </Tooltip>

      <Tooltip content="重置为 100% (Ctrl+0)" side="top">
        <button
          type="button"
          onClick={onZoomTo100}
          className="h-6.5 min-w-[44px] shrink-0 cursor-pointer whitespace-nowrap rounded-full px-1 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          {zoomPercent}%
        </button>
      </Tooltip>

      <Tooltip content="放大 (Ctrl+=)" side="top">
        <button
          type="button"
          onClick={onZoomIn}
          className="flex h-6.5 w-6.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          aria-label="放大"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </Tooltip>

      <Tooltip content="适应全部卡片" side="top">
        <button
          type="button"
          onClick={onFitView}
          className="flex h-6.5 w-6.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          aria-label="适应全图"
        >
          <Maximize2 className="h-3 w-3" />
        </button>
      </Tooltip>
    </div>
  )
}
