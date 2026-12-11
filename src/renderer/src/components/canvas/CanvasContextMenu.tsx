import * as React from 'react'
import {
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignHorizontalJustifyStart,
  AlignHorizontalSpaceBetween,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  AlignVerticalSpaceBetween,
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  CopyPlus,
  ExternalLink,
  Eye,
  FileText,
  FolderPlus,
  FolderTree,
  Group,
  Hash,
  LayoutGrid,
  Lock,
  Maximize2,
  Paperclip,
  Pencil,
  Plus,
  Send,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Unlink,
  Unlock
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
  | { type: 'selection'; clientX: number; clientY: number; nodeIds: string[] }
  | { type: 'edge'; clientX: number; clientY: number; edgeId: string }

interface CanvasContextMenuProps {
  target: CanvasContextTarget | null
  onClose: () => void
  onQuickFeed: (scope?: FeedScopeMode) => Promise<void>
  onFitView: () => void
  onZoomTo100: () => void
}

export function CanvasContextMenu(props: CanvasContextMenuProps): React.JSX.Element | null {
  if (!props.target) return null
  return <CanvasContextMenuContent {...props} target={props.target} />
}

function CanvasContextMenuContent({
  target,
  onClose,
  onQuickFeed,
  onFitView,
  onZoomTo100
}: Omit<CanvasContextMenuProps, 'target'> & {
  target: CanvasContextTarget
}): React.JSX.Element {
  const { t } = useT()
  const nodes = useWorkbenchStore((s) => s.nodes)
  const edges = useWorkbenchStore((s) => s.edges)
  const clipboardCount = useWorkbenchStore((s) => s.clipboardCard?.cards.length ?? 0)
  const hasClipboard = clipboardCount > 0
  const selectedCount = useWorkbenchStore((s) => s.nodes.filter((n) => n.selected).length)

  const addCardAt = useWorkbenchStore((s) => s.addCardAt)
  const addGroupAt = useWorkbenchStore((s) => s.addGroupAt)
  const wrapSelectionInGroup = useWorkbenchStore((s) => s.wrapSelectionInGroup)
  const arrangeSelectedNodes = useWorkbenchStore((s) => s.arrangeSelectedNodes)
  const openLinkedCanvas = useWorkbenchStore((s) => s.openLinkedCanvas)
  const unlinkSubCanvasFromCard = useWorkbenchStore((s) => s.unlinkSubCanvasFromCard)
  const setSubCanvasPortalReadOnly = useWorkbenchStore((s) => s.setSubCanvasPortalReadOnly)
  const pickAndInsertLinkedFilesAt = useWorkbenchStore((s) => s.pickAndInsertLinkedFilesAt)
  const pickAndLinkFileToCard = useWorkbenchStore((s) => s.pickAndLinkFileToCard)
  const unlinkFileFromCard = useWorkbenchStore((s) => s.unlinkFileFromCard)
  const setSubCanvasDialogTarget = useWorkbenchStore((s) => s.setSubCanvasDialogTarget)
  const updateCardData = useWorkbenchStore((s) => s.updateCardData)
  const updateNodesData = useWorkbenchStore((s) => s.updateNodesData)
  const deleteNode = useWorkbenchStore((s) => s.deleteNode)
  const deleteNodes = useWorkbenchStore((s) => s.deleteNodes)
  const disconnectNode = useWorkbenchStore((s) => s.disconnectNode)
  const disconnectNodes = useWorkbenchStore((s) => s.disconnectNodes)
  const copyNode = useWorkbenchStore((s) => s.copyNode)
  const copyNodes = useWorkbenchStore((s) => s.copyNodes)
  const duplicateNode = useWorkbenchStore((s) => s.duplicateNode)
  const duplicateNodes = useWorkbenchStore((s) => s.duplicateNodes)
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
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('pointerdown', onClose)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onClose)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  const menuPosition = React.useMemo(() => {
    const menuW = 236
    const menuH =
      target.type === 'node'
        ? 470
        : target.type === 'selection'
          ? 420
          : target.type === 'edge'
            ? 240
            : 340
    const left = Math.min(target.clientX, window.innerWidth - menuW - 8)
    const top = Math.min(target.clientY, window.innerHeight - menuH - 8)
    return { left: Math.max(8, left), top: Math.max(8, top) }
  }, [target])

  const targetNode =
    target.type === 'node' ? nodes.find((n) => n.id === target.nodeId) : undefined
  const targetEdge =
    target.type === 'edge' ? edges.find((e) => e.id === target.edgeId) : undefined
  const selectionNodes =
    target.type === 'selection'
      ? nodes.filter((n) => target.nodeIds.includes(n.id))
      : []
  const selectionCardNodes = selectionNodes.filter((n) => n.type !== 'group')
  const selectionCardIds = selectionCardNodes.map((n) => n.id)
  const selectionIds = selectionNodes.map((n) => n.id)
  const allSelectionCollapsed =
    selectionCardNodes.length > 0 && selectionCardNodes.every((n) => Boolean(n.data.collapsed))
  const allSelectionAiEditable =
    selectionCardNodes.length > 0 && selectionCardNodes.every((n) => Boolean(n.data.aiEditable))
  const allSelectionLocked =
    selectionNodes.length > 0 && selectionNodes.every((n) => Boolean(n.data.locked))
  const targetSubCanvasReadOnly = Boolean(targetNode?.data.subCanvasReadOnly)
  const isTargetGroup = targetNode?.type === 'group'

  const runMenuAction = (fn: () => unknown): void => {
    onClose()
    void Promise.resolve()
      .then(fn)
      .catch(() => {
        // Store actions surface user-facing toasts on error
      })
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
            icon={<Group className="h-3.5 w-3.5" />}
            label={t('canvas.menu.newGroupHere')}
            onClick={() => runMenuAction(() => addGroupAt(target.flowX - 220, target.flowY - 140))}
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
          <MenuItem
            icon={<Paperclip className="h-3.5 w-3.5" />}
            label={t('canvas.menu.linkFileHere')}
            onClick={() =>
              runMenuAction(() =>
                pickAndInsertLinkedFilesAt(target.flowX - 130, target.flowY - 44)
              )
            }
          />
          {hasClipboard && (
            <MenuItem
              icon={<ClipboardPaste className="h-3.5 w-3.5" />}
              label={
                clipboardCount > 1
                  ? t('canvas.menu.pasteCardsHere', { count: clipboardCount })
                  : t('canvas.menu.pasteCardHere')
              }
              onClick={() =>
                runMenuAction(() =>
                  pasteCardAt(
                    clipboardCount > 1 ? target.flowX : target.flowX - 130,
                    clipboardCount > 1 ? target.flowY : target.flowY - 44
                  )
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

      {target.type === 'node' && targetNode && isTargetGroup && (
        <>
          <div className="whitespace-nowrap px-2.5 py-1 font-mono text-[10.5px] text-[var(--text-muted)]">
            {targetNode.data.title || t('canvas.group.defaultTitle')}
          </div>
          <MenuItem
            icon={<Pencil className="h-3.5 w-3.5" />}
            label={t('canvas.menu.renameGroup')}
            onClick={() =>
              runMenuAction(() => updateCardData(targetNode.id, { autoFocusTitle: true }))
            }
          />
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
                    'h-3.5 w-3.5 shrink-0 cursor-pointer rounded-full border border-black/15 transition-transform hover:scale-115',
                    targetNode.data.colorPreset === c.id &&
                      'ring-2 ring-[var(--border-focus)] ring-offset-1 ring-offset-[var(--bg-elevated)]'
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
            icon={
              targetNode.data.locked ? (
                <Unlock className="h-3.5 w-3.5" />
              ) : (
                <Lock className="h-3.5 w-3.5" />
              )
            }
            label={
              targetNode.data.locked ? t('canvas.menu.unlockCard') : t('canvas.menu.lockCard')
            }
            onClick={() =>
              runMenuAction(() =>
                updateCardData(targetNode.id, {
                  locked: targetNode.data.locked ? undefined : true
                })
              )
            }
          />
          <MenuItem
            icon={<Trash2 className="h-3.5 w-3.5" />}
            label={t('canvas.menu.deleteGroupOnly')}
            danger
            onClick={() => runMenuAction(() => deleteNode(targetNode.id))}
          />
        </>
      )}

      {target.type === 'node' && targetNode && !isTargetGroup && (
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
                icon={
                  targetSubCanvasReadOnly ? (
                    <Unlock className="h-3.5 w-3.5" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" />
                  )
                }
                label={
                  targetSubCanvasReadOnly
                    ? t('canvas.menu.subCanvasWritable')
                    : t('canvas.menu.subCanvasReadOnly')
                }
                onClick={() =>
                  runMenuAction(() =>
                    setSubCanvasPortalReadOnly(targetNode.id, !targetSubCanvasReadOnly)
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
          {!targetNode.data.linkedCanvasFile && (
            targetNode.data.rawNodeType === 'file' && targetNode.data.rawFile ? (
              <>
                <MenuItem
                  icon={<FileText className="h-3.5 w-3.5" />}
                  label={t('canvas.menu.changeLinkedFile')}
                  onClick={() => runMenuAction(() => pickAndLinkFileToCard(targetNode.id))}
                />
                <MenuItem
                  icon={<Unlink className="h-3.5 w-3.5" />}
                  label={t('canvas.menu.unlinkFile')}
                  onClick={() => runMenuAction(() => unlinkFileFromCard(targetNode.id))}
                />
              </>
            ) : (
              <MenuItem
                icon={<Paperclip className="h-3.5 w-3.5" />}
                label={t('canvas.menu.linkFileCard')}
                onClick={() => runMenuAction(() => pickAndLinkFileToCard(targetNode.id))}
              />
            )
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
            icon={
              targetNode.data.aiEditable ? (
                <ShieldOff className="h-3.5 w-3.5" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" />
              )
            }
            label={
              targetNode.data.aiEditable
                ? t('canvas.menu.revokeAiEdit')
                : t('canvas.menu.allowAiEdit')
            }
            onClick={() =>
              runMenuAction(() =>
                updateCardData(targetNode.id, {
                  aiEditable: targetNode.data.aiEditable ? undefined : true
                })
              )
            }
          />
          <MenuItem
            icon={
              targetNode.data.locked ? (
                <Unlock className="h-3.5 w-3.5" />
              ) : (
                <Lock className="h-3.5 w-3.5" />
              )
            }
            label={targetNode.data.locked ? t('canvas.menu.unlockCard') : t('canvas.menu.lockCard')}
            onClick={() =>
              runMenuAction(() =>
                updateCardData(targetNode.id, {
                  locked: targetNode.data.locked ? undefined : true
                })
              )
            }
          />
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

      {target.type === 'selection' && selectionIds.length > 0 && (
        <>
          <div className="whitespace-nowrap px-2.5 py-1 font-mono text-[10.5px] text-[var(--text-muted)]">
            {t('canvas.selectionHeader', { count: selectionIds.length })}
          </div>
          <MenuItem
            icon={<Copy className="h-3.5 w-3.5" />}
            label={t('canvas.menu.copySelected', { count: selectionIds.length })}
            shortcut="Ctrl+C"
            onClick={() => runMenuAction(() => copyNodes(selectionIds))}
          />
          <MenuItem
            icon={<CopyPlus className="h-3.5 w-3.5" />}
            label={t('canvas.menu.cloneSelected', { count: selectionIds.length })}
            shortcut="Ctrl+D"
            onClick={() => runMenuAction(() => duplicateNodes(selectionIds))}
          />
          <MenuItem
            icon={<Group className="h-3.5 w-3.5" />}
            label={t('canvas.menu.wrapInGroup')}
            onClick={() => runMenuAction(() => wrapSelectionInGroup(selectionCardIds))}
          />
          <MenuItem
            icon={<FolderPlus className="h-3.5 w-3.5" />}
            label={t('canvas.menu.extractSubCanvas')}
            onClick={() =>
              runMenuAction(() =>
                setSubCanvasDialogTarget({
                  mode: 'extract-selection',
                  selectedIds: selectionCardIds
                })
              )
            }
          />
          {selectionCardIds.length >= 2 && (
            <>
              <MenuDivider />
              <div className="px-2 py-1">
                <div className="mb-1 text-[10.5px] text-[var(--text-muted)]">
                  {t('canvas.menu.arrange')}
                </div>
                <div className="flex items-center gap-0.5">
                  {(
                    [
                      {
                        key: 'left',
                        title: t('canvas.menu.alignLeft'),
                        icon: <AlignHorizontalJustifyStart className="h-3.5 w-3.5" />,
                        action: { kind: 'align' as const, mode: 'left' as const }
                      },
                      {
                        key: 'centerX',
                        title: t('canvas.menu.alignCenterX'),
                        icon: <AlignHorizontalJustifyCenter className="h-3.5 w-3.5" />,
                        action: { kind: 'align' as const, mode: 'centerX' as const }
                      },
                      {
                        key: 'right',
                        title: t('canvas.menu.alignRight'),
                        icon: <AlignHorizontalJustifyEnd className="h-3.5 w-3.5" />,
                        action: { kind: 'align' as const, mode: 'right' as const }
                      },
                      {
                        key: 'top',
                        title: t('canvas.menu.alignTop'),
                        icon: <AlignVerticalJustifyStart className="h-3.5 w-3.5" />,
                        action: { kind: 'align' as const, mode: 'top' as const }
                      },
                      {
                        key: 'centerY',
                        title: t('canvas.menu.alignCenterY'),
                        icon: <AlignVerticalJustifyCenter className="h-3.5 w-3.5" />,
                        action: { kind: 'align' as const, mode: 'centerY' as const }
                      },
                      {
                        key: 'bottom',
                        title: t('canvas.menu.alignBottom'),
                        icon: <AlignVerticalJustifyEnd className="h-3.5 w-3.5" />,
                        action: { kind: 'align' as const, mode: 'bottom' as const }
                      }
                    ] as const
                  ).map((btn) => (
                    <button
                      key={btn.key}
                      type="button"
                      title={btn.title}
                      onClick={() =>
                        runMenuAction(() => arrangeSelectedNodes(btn.action, selectionCardIds))
                      }
                      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    >
                      {btn.icon}
                    </button>
                  ))}
                  {selectionCardIds.length >= 3 && (
                    <>
                      <button
                        type="button"
                        title={t('canvas.menu.distributeH')}
                        onClick={() =>
                          runMenuAction(() =>
                            arrangeSelectedNodes(
                              { kind: 'distribute', axis: 'horizontal' },
                              selectionCardIds
                            )
                          )
                        }
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      >
                        <AlignHorizontalSpaceBetween className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title={t('canvas.menu.distributeV')}
                        onClick={() =>
                          runMenuAction(() =>
                            arrangeSelectedNodes(
                              { kind: 'distribute', axis: 'vertical' },
                              selectionCardIds
                            )
                          )
                        }
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      >
                        <AlignVerticalSpaceBetween className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    runMenuAction(() => arrangeSelectedNodes({ kind: 'tidy' }, selectionCardIds))
                  }
                  className="mt-1 flex w-full cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  <span>{t('canvas.menu.tidyLayout')}</span>
                </button>
              </div>
            </>
          )}
          <MenuItem
            icon={<Send className="h-3.5 w-3.5" />}
            label={t('canvas.feedSelected', { count: selectionIds.length })}
            onClick={() => runMenuAction(() => onQuickFeed('selected'))}
          />
          <MenuDivider />
          <MenuItem
            icon={
              allSelectionCollapsed ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5" />
              )
            }
            label={
              allSelectionCollapsed
                ? t('canvas.menu.expandSelected')
                : t('canvas.menu.collapseSelected')
            }
            onClick={() =>
              runMenuAction(() =>
                updateNodesData(selectionIds, { collapsed: !allSelectionCollapsed })
              )
            }
          />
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
                    runMenuAction(() => updateNodesData(selectionIds, { colorPreset: c.id }))
                  }
                  className="h-3.5 w-3.5 shrink-0 cursor-pointer rounded-full border border-black/15 transition-transform hover:scale-115"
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
            icon={
              allSelectionAiEditable ? (
                <ShieldOff className="h-3.5 w-3.5" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" />
              )
            }
            label={
              allSelectionAiEditable
                ? t('canvas.menu.revokeAiEditSelected')
                : t('canvas.menu.allowAiEditSelected')
            }
            onClick={() =>
              runMenuAction(() =>
                updateNodesData(selectionIds, {
                  aiEditable: allSelectionAiEditable ? undefined : true
                })
              )
            }
          />
          <MenuItem
            icon={
              allSelectionLocked ? (
                <Unlock className="h-3.5 w-3.5" />
              ) : (
                <Lock className="h-3.5 w-3.5" />
              )
            }
            label={
              allSelectionLocked ? t('canvas.menu.unlockSelected') : t('canvas.menu.lockSelected')
            }
            onClick={() =>
              runMenuAction(() =>
                updateNodesData(selectionIds, {
                  locked: allSelectionLocked ? undefined : true
                })
              )
            }
          />
          <MenuDivider />
          <MenuItem
            icon={<Unlink className="h-3.5 w-3.5" />}
            label={t('canvas.menu.disconnectSelected')}
            onClick={() => runMenuAction(() => disconnectNodes(selectionIds))}
          />
          <MenuItem
            icon={<Trash2 className="h-3.5 w-3.5" />}
            label={t('canvas.menu.deleteSelected', { count: selectionIds.length })}
            danger
            onClick={() => runMenuAction(() => deleteNodes(selectionIds))}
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
