import * as React from 'react'
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  CopyPlus,
  ExternalLink,
  Eye,
  FolderPlus,
  FolderTree,
  Hash,
  Maximize2,
  Pencil,
  Plus,
  Send,
  Trash2,
  Unlink
} from 'lucide-react'
import type { FeedScopeMode } from '@shared/types'
import { CARD_COLOR_PRESETS } from '../CardNode'
import { EDGE_COLOR_PRESETS, EDGE_STROKE_PATTERNS } from './CanvasEdgeMarkers'
import { useWorkbenchStore } from '@/store/workbenchStore'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'

export type CanvasContextTarget =
  | { type: 'pane'; clientX: number; clientY: number; flowX: number; flowY: number }
  | { type: 'node'; clientX: number; clientY: number; nodeId: string }
  | { type: 'edge'; clientX: number; clientY: number; edgeId: string }

interface CanvasContextMenuProps {
  target: CanvasContextTarget | null
  onClose: () => void
  onQuickFeed: (scope?: FeedScopeMode) => Promise<void>
  onFitView: () => void
  onZoomTo100: () => void
}

export function CanvasContextMenu({
  target,
  onClose,
  onQuickFeed,
  onFitView,
  onZoomTo100
}: CanvasContextMenuProps): React.JSX.Element | null {
  const { t } = useT()
  const nodes = useWorkbenchStore((s) => s.nodes)
  const edges = useWorkbenchStore((s) => s.edges)
  const hasClipboard = useWorkbenchStore((s) => s.clipboardCard !== null)
  const selectedCount = useWorkbenchStore((s) => s.nodes.filter((n) => n.selected).length)

  const addCardAt = useWorkbenchStore((s) => s.addCardAt)
  const openLinkedCanvas = useWorkbenchStore((s) => s.openLinkedCanvas)
  const unlinkSubCanvasFromCard = useWorkbenchStore((s) => s.unlinkSubCanvasFromCard)
  const setSubCanvasDialogTarget = useWorkbenchStore((s) => s.setSubCanvasDialogTarget)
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

  // Close context menu on outside click or Esc
  React.useEffect(() => {
    if (!target) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('pointerdown', onClose)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onClose)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose, target])

  const menuPosition = React.useMemo(() => {
    if (!target) return { left: 0, top: 0 }
    const menuW = 224
    const menuH = target.type === 'node' ? 360 : target.type === 'edge' ? 240 : 300
    const left = Math.min(target.clientX, window.innerWidth - menuW - 8)
    const top = Math.min(target.clientY, window.innerHeight - menuH - 8)
    return { left: Math.max(8, left), top: Math.max(8, top) }
  }, [target])

  if (!target) return null

  const targetNode =
    target.type === 'node' ? nodes.find((n) => n.id === target.nodeId) : undefined
  const targetEdge =
    target.type === 'edge' ? edges.find((e) => e.id === target.edgeId) : undefined

  const runMenuAction = (fn: () => unknown): void => {
    onClose()
    void fn()
  }

  return (
    <div
      style={{ left: menuPosition.left, top: menuPosition.top }}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      className="wb-popover-in fixed z-50 w-max min-w-[196px] rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1 text-xs text-[var(--text-primary)] shadow-xl"
    >
      {target.type === 'pane' && (
        <>
          <MenuItem
            icon={<Plus className="h-3.5 w-3.5" />}
            label={t('canvas.menu.newCardHere')}
            onClick={() => runMenuAction(() => addCardAt(target.flowX - 130, target.flowY - 44))}
          />
          <MenuItem
            icon={<FolderPlus className="h-3.5 w-3.5" />}
            label={t('canvas.menu.subCanvasHere')}
            onClick={() =>
              runMenuAction(() =>
                setSubCanvasDialogTarget({
                  mode: 'create-at',
                  x: target.flowX - 130,
                  y: target.flowY - 44
                })
              )
            }
          />
          {hasClipboard && (
            <MenuItem
              icon={<ClipboardPaste className="h-3.5 w-3.5" />}
              label={t('canvas.menu.pasteCardHere')}
              onClick={() =>
                runMenuAction(() => pasteCardAt(target.flowX - 130, target.flowY - 44))
              }
            />
          )}
          {selectedCount > 0 && (
            <MenuItem
              icon={<Send className="h-3.5 w-3.5" />}
              label={t('canvas.feedSelected', { count: selectedCount })}
              onClick={() => runMenuAction(() => onQuickFeed('selected'))}
            />
          )}
          <MenuDivider />
          <MenuItem
            icon={<Maximize2 className="h-3.5 w-3.5" />}
            label={t('canvas.menu.fitAll')}
            onClick={() => runMenuAction(onFitView)}
          />
          <MenuItem
            icon={<span className="w-3.5 text-center font-mono text-[10px]">1:1</span>}
            label={t('canvas.menu.zoom100')}
            shortcut="Ctrl+0"
            onClick={() => runMenuAction(onZoomTo100)}
          />
          <MenuDivider />
          <MenuItem
            icon={<Eye className="h-3.5 w-3.5" />}
            label={t('canvas.menu.previewCompile')}
            onClick={() => runMenuAction(() => setCompileSheetOpen(true))}
          />
          <MenuItem
            icon={<Send className="h-3.5 w-3.5" />}
            label={t('canvas.menu.feedTerminal')}
            shortcut="Ctrl+↵"
            onClick={() => runMenuAction(onQuickFeed)}
          />
        </>
      )}

      {target.type === 'node' && targetNode && (
        <>
          <div className="whitespace-nowrap px-2.5 py-1 font-mono text-[10.5px] text-[var(--text-muted)]">
            {t('canvas.cardHeader', { cid: targetNode.data.cid })}
          </div>
          <MenuItem
            icon={<Pencil className="h-3.5 w-3.5" />}
            label={t('canvas.menu.editBody')}
            onClick={() => runMenuAction(() => setEditingBodyNodeId(targetNode.id))}
          />
          <MenuItem
            icon={<Hash className="h-3.5 w-3.5" />}
            label={t('canvas.menu.editCid')}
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
            label={
              targetNode.data.collapsed ? t('canvas.menu.expandCard') : t('canvas.menu.collapseCard')
            }
            onClick={() =>
              runMenuAction(() =>
                updateCardData(targetNode.id, { collapsed: !targetNode.data.collapsed })
              )
            }
          />
          <MenuItem
            icon={<Copy className="h-3.5 w-3.5" />}
            label={t('canvas.menu.copyCard')}
            onClick={() => runMenuAction(() => copyNode(targetNode.id))}
          />
          <MenuItem
            icon={<CopyPlus className="h-3.5 w-3.5" />}
            label={t('canvas.menu.cloneCard')}
            onClick={() => runMenuAction(() => duplicateNode(targetNode.id))}
          />
          <MenuDivider />
          {targetNode.data.linkedCanvasFile ? (
            <>
              <MenuItem
                icon={<ExternalLink className="h-3.5 w-3.5" />}
                label={t('canvas.menu.openSubCanvas')}
                onClick={() =>
                  runMenuAction(() => openLinkedCanvas(targetNode.data.linkedCanvasFile!))
                }
              />
              <MenuItem
                icon={<FolderTree className="h-3.5 w-3.5" />}
                label={t('canvas.menu.changeSubCanvas')}
                onClick={() =>
                  runMenuAction(() =>
                    setSubCanvasDialogTarget({ mode: 'attach-card', nodeId: targetNode.id })
                  )
                }
              />
              <MenuItem
                icon={<Unlink className="h-3.5 w-3.5" />}
                label={t('canvas.menu.unlinkSubCanvas')}
                onClick={() => runMenuAction(() => unlinkSubCanvasFromCard(targetNode.id))}
              />
            </>
          ) : (
            <MenuItem
              icon={<FolderTree className="h-3.5 w-3.5" />}
              label={t('canvas.menu.linkSubCanvas')}
              onClick={() =>
                runMenuAction(() =>
                  setSubCanvasDialogTarget({ mode: 'attach-card', nodeId: targetNode.id })
                )
              }
            />
          )}
          {selectedCount > 0 && (
            <MenuItem
              icon={<Send className="h-3.5 w-3.5" />}
              label={t('canvas.feedSelected', { count: selectedCount })}
              onClick={() => runMenuAction(() => onQuickFeed('selected'))}
            />
          )}
          <MenuDivider />
          <div className="flex items-center justify-between gap-3 whitespace-nowrap px-2.5 py-1.5">
            <span className="text-[11px] text-[var(--text-muted)]">
              {t('canvas.menu.cardColor')}
            </span>
            <div className="flex items-center gap-1.5">
              {CARD_COLOR_PRESETS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  title={t(c.labelKey)}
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
            label={t('canvas.menu.disconnectAll')}
            onClick={() => runMenuAction(() => disconnectNode(targetNode.id))}
          />
          <MenuItem
            icon={<Trash2 className="h-3.5 w-3.5" />}
            label={t('canvas.menu.deleteCard')}
            danger
            onClick={() => runMenuAction(() => deleteNode(targetNode.id))}
          />
        </>
      )}

      {target.type === 'edge' && targetEdge && (
        <>
          <MenuItem
            icon={<Pencil className="h-3.5 w-3.5" />}
            label={t('canvas.menu.editRelation')}
            onClick={() => runMenuAction(() => setActiveEdgeId(targetEdge.id))}
          />
          <MenuItem
            icon={<ArrowLeftRight className="h-3.5 w-3.5" />}
            label={t('canvas.menu.reverseArrow')}
            onClick={() => runMenuAction(() => reverseEdge(targetEdge.id))}
          />
          <MenuDivider />
          <div className="flex items-center justify-between gap-3 whitespace-nowrap px-2.5 py-1.5">
            <span className="text-[11px] text-[var(--text-muted)]">
              {t('canvas.menu.edgeColor')}
            </span>
            <div className="flex items-center gap-1.5">
              {EDGE_COLOR_PRESETS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  title={t(c.labelKey)}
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
            <span className="text-[11px] text-[var(--text-muted)]">
              {t('canvas.menu.edgePattern')}
            </span>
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
                  {t(p.labelKey)}
                </button>
              ))}
            </div>
          </div>
          <MenuDivider />
          <MenuItem
            icon={<Trash2 className="h-3.5 w-3.5" />}
            label={t('canvas.menu.deleteEdge')}
            danger
            onClick={() => runMenuAction(() => deleteEdge(targetEdge.id))}
          />
        </>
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
