import * as React from 'react'
import { useStore } from '@xyflow/react'
import { FolderTree, Maximize2, Minus, Plus, Redo2, Send, Undo2 } from 'lucide-react'
import type { FeedScopeMode } from '@shared/types'
import { Tooltip } from '../ui/primitives'
import { useWorkbenchStore, type RightTab } from '@/store/workbenchStore'
import { resolveEffectiveFeedTerminalId } from '@/lib/compileFeed'
import { useT } from '@/lib/i18n'

const zoomPercentSelector = (s: { transform: [number, number, number] }): number =>
  Math.round(s.transform[2] * 100)

interface CanvasFloatingToolbarProps {
  insetLeft?: number
  insetRight?: number
  onAddCardAtCenter: () => void
  onOpenSubCanvasDialog: () => void
  onQuickFeed: (scope?: FeedScopeMode) => Promise<void>
  onZoomOut: () => void
  onZoomTo100: () => void
  onZoomIn: () => void
  onFitView: () => void
}

export function CanvasFloatingToolbar({
  insetLeft = 0,
  insetRight = 0,
  onAddCardAtCenter,
  onOpenSubCanvasDialog,
  onQuickFeed,
  onZoomOut,
  onZoomTo100,
  onZoomIn,
  onFitView
}: CanvasFloatingToolbarProps): React.JSX.Element {
  const { t } = useT()
  const canUndo = useWorkbenchStore((s) => s.past.length > 0)
  const canRedo = useWorkbenchStore((s) => s.future.length > 0)
  const selectedCount = useWorkbenchStore((s) => s.nodes.filter((n) => n.selected).length)
  const rightTabs = useWorkbenchStore((s) => s.rightTabs)
  const activeRightTabId = useWorkbenchStore((s) => s.activeRightTabId)
  const lastActiveTerminalTabId = useWorkbenchStore((s) => s.lastActiveTerminalTabId)
  const feedTargetTerminalTabId = useWorkbenchStore((s) => s.feedTargetTerminalTabId)
  const setFeedTargetTerminalTabId = useWorkbenchStore((s) => s.setFeedTargetTerminalTabId)
  const undo = useWorkbenchStore((s) => s.undo)
  const redo = useWorkbenchStore((s) => s.redo)
  const zoomPercent = useStore(zoomPercentSelector)

  const terminalTabs = React.useMemo(
    () => rightTabs.filter((tab) => tab.type === 'terminal'),
    [rightTabs]
  )
  const effectiveTargetId = resolveEffectiveFeedTerminalId({
    rightTabs,
    activeRightTabId,
    lastActiveTerminalTabId,
    feedTargetTerminalTabId
  })
  const tabLabel = (tab: RightTab): string =>
    tab.titleKey ? t(tab.titleKey, tab.titleParams) : tab.title
  const effectiveTargetTab = terminalTabs.find((tab) => tab.id === effectiveTargetId)

  const centerOffsetPx = Math.round((insetLeft - insetRight) / 2)

  return (
    <div
      style={{ left: `calc(50% + ${centerOffsetPx}px)` }}
      className="pointer-events-auto absolute bottom-3 z-15 flex h-9 -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full border border-[var(--border-strong)] bg-[var(--bg-card)]/95 px-2 shadow-sm transition-[left] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
    >
      <Tooltip content={t('canvas.toolbar.newCardTip')} side="top">
        <button
          type="button"
          onClick={onAddCardAtCenter}
          className="flex h-6.5 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full bg-[var(--accent)] px-2.5 text-[11.5px] font-medium text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)]"
        >
          <Plus className="h-3 w-3 shrink-0" />
          <span>{t('canvas.toolbar.newCard')}</span>
        </button>
      </Tooltip>

      <Tooltip content={t('canvas.toolbar.subCanvasTip')} side="top">
        <button
          type="button"
          onClick={onOpenSubCanvasDialog}
          aria-label={t('canvas.toolbar.aria.subCanvas')}
          className="flex h-6.5 w-6.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <FolderTree className="h-3.5 w-3.5" />
        </button>
      </Tooltip>

      {selectedCount > 0 && (
        <Tooltip
          content={t('canvas.toolbar.feedSelectedTip', { count: selectedCount })}
          side="top"
        >
          <button
            type="button"
            onClick={() => void onQuickFeed('selected')}
            className="flex h-6.5 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full bg-[var(--bg-muted)] px-2 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
          >
            <Send className="h-3 w-3 shrink-0" />
            <span>{t('canvas.toolbar.feedSelected', { count: selectedCount })}</span>
          </button>
        </Tooltip>
      )}

      {terminalTabs.length >= 2 && effectiveTargetTab && (
        <select
          aria-label={t('preview.feedTargetTitle')}
          title={t('canvas.toolbar.feedTargetTitle', { name: tabLabel(effectiveTargetTab) })}
          value={effectiveTargetTab.id}
          onChange={(e) => setFeedTargetTerminalTabId(e.target.value)}
          className="h-6.5 max-w-[116px] shrink-0 cursor-pointer truncate rounded-full border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 text-[10.5px] font-medium text-[var(--text-secondary)] focus:border-[var(--border-focus)] focus:outline-none"
        >
          {terminalTabs.map((tab) => (
            <option key={tab.id} value={tab.id}>
              → {tabLabel(tab)}
            </option>
          ))}
        </select>
      )}

      <div className="mx-0.5 h-4 w-px shrink-0 bg-[var(--border-subtle)]" />

      <Tooltip content={t('canvas.toolbar.undoTip')} side="top">
        <button
          type="button"
          disabled={!canUndo}
          onClick={undo}
          className="flex h-6.5 w-6.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:pointer-events-none disabled:opacity-35"
          aria-label={t('canvas.toolbar.aria.undo')}
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
      </Tooltip>
      <Tooltip content={t('canvas.toolbar.redoTip')} side="top">
        <button
          type="button"
          disabled={!canRedo}
          onClick={redo}
          className="flex h-6.5 w-6.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:pointer-events-none disabled:opacity-35"
          aria-label={t('canvas.toolbar.aria.redo')}
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>
      </Tooltip>

      <div className="mx-0.5 h-4 w-px shrink-0 bg-[var(--border-subtle)]" />

      <Tooltip content={t('canvas.toolbar.zoomOutTip')} side="top">
        <button
          type="button"
          onClick={onZoomOut}
          className="flex h-6.5 w-6.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          aria-label={t('canvas.toolbar.aria.zoomOut')}
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
      </Tooltip>

      <Tooltip content={t('canvas.toolbar.resetZoomTip')} side="top">
        <button
          type="button"
          onClick={onZoomTo100}
          className="h-6.5 min-w-[44px] shrink-0 cursor-pointer whitespace-nowrap rounded-full px-1 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          {zoomPercent}%
        </button>
      </Tooltip>

      <Tooltip content={t('canvas.toolbar.zoomInTip')} side="top">
        <button
          type="button"
          onClick={onZoomIn}
          className="flex h-6.5 w-6.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          aria-label={t('canvas.toolbar.aria.zoomIn')}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </Tooltip>

      <Tooltip content={t('canvas.toolbar.fitAllTip')} side="top">
        <button
          type="button"
          onClick={onFitView}
          className="flex h-6.5 w-6.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          aria-label={t('canvas.toolbar.aria.fitAll')}
        >
          <Maximize2 className="h-3 w-3" />
        </button>
      </Tooltip>
    </div>
  )
}
