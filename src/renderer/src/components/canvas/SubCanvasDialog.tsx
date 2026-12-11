import * as React from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { FileText, FolderPlus, Link2, X } from 'lucide-react'
import { useWorkbenchStore } from '@/store/workbenchStore'
import { analyzeSelectionExtraction } from '@/lib/canvasSelection'
import { isImeEvent } from '@/lib/ime'
import { normalizePathKey } from '@/lib/compileFeed'
import { Button } from '../ui/primitives'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'

export function SubCanvasDialog(): React.JSX.Element {
  const { t } = useT()
  const target = useWorkbenchStore((s) => s.subCanvasDialogTarget)
  const setTarget = useWorkbenchStore((s) => s.setSubCanvasDialogTarget)
  const canvases = useWorkbenchStore((s) => s.canvases)
  const activeCanvasPath = useWorkbenchStore((s) => s.activeCanvasPath)
  const nodes = useWorkbenchStore((s) => s.nodes)
  const edges = useWorkbenchStore((s) => s.edges)
  const createSubCanvasLinkCard = useWorkbenchStore((s) => s.createSubCanvasLinkCard)
  const insertSubCanvasLinkCard = useWorkbenchStore((s) => s.insertSubCanvasLinkCard)
  const linkExistingCanvasToCard = useWorkbenchStore((s) => s.linkExistingCanvasToCard)
  const extractSelectionToSubCanvas = useWorkbenchStore((s) => s.extractSelectionToSubCanvas)

  const [mode, setMode] = React.useState<'create' | 'existing'>('create')
  const [name, setName] = React.useState('')
  const composingRef = React.useRef(false)
  const inputRef = React.useRef<HTMLInputElement>(null)

  const attachNode =
    target?.mode === 'attach-card'
      ? nodes.find((n) => n.id === target.nodeId)
      : undefined
  const isExtractMode = target?.mode === 'extract-selection'
  const extractAnalysis = React.useMemo(
    () =>
      target?.mode === 'extract-selection'
        ? analyzeSelectionExtraction(nodes, edges, target.selectedIds)
        : null,
    [edges, nodes, target]
  )

  const activeKey = normalizePathKey(activeCanvasPath)
  const existingCandidates = React.useMemo(
    () => canvases.filter((c) => normalizePathKey(c.fullPath) !== activeKey),
    [canvases, activeKey]
  )

  React.useEffect(() => {
    if (!target) return
    const defaultName =
      target.mode === 'extract-selection' && extractAnalysis?.suggestedName
        ? extractAnalysis.suggestedName
        : target.mode === 'attach-card' && attachNode?.data.title?.trim()
          ? attachNode.data.title.trim()
          : t('canvas.subCanvasDefault', { count: canvases.length + 1 })
    setName(defaultName)
    setMode('create')
    const timer = setTimeout(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    }, 30)
    return () => clearTimeout(timer)
    // Only reset when dialog opens for a new target
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target])

  const close = (): void => setTarget(null)

  const handleCreate = async (): Promise<void> => {
    if (!target) return
    const trimmed = name.trim() || t('canvas.subCanvasDefault', { count: canvases.length + 1 })
    const curTarget = target
    close()
    if (curTarget.mode === 'extract-selection') {
      await extractSelectionToSubCanvas(curTarget.selectedIds, trimmed)
    } else if (curTarget.mode === 'attach-card') {
      await createSubCanvasLinkCard(0, 0, trimmed, { attachToNodeId: curTarget.nodeId })
    } else {
      await createSubCanvasLinkCard(curTarget.x, curTarget.y, trimmed)
    }
  }

  const handlePickExisting = (fileName: string, canvasName: string): void => {
    if (!target) return
    const curTarget = target
    close()
    if (curTarget.mode === 'attach-card') {
      linkExistingCanvasToCard(curTarget.nodeId, fileName, canvasName)
    } else if (curTarget.mode === 'create-at') {
      insertSubCanvasLinkCard(curTarget.x, curTarget.y, fileName, canvasName)
    }
  }

  return (
    <Dialog.Root open={Boolean(target)} onOpenChange={(open) => !open && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="wb-overlay-in fixed inset-0 z-50 bg-black/25 backdrop-blur-[1px]" />
        <Dialog.Content
          onEscapeKeyDown={(e) => {
            if (composingRef.current) {
              e.preventDefault()
            }
          }}
          className="wb-dialog-in fixed top-[20%] left-1/2 z-50 w-[392px] max-w-[92vw] -translate-x-1/2 overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-2xl focus:outline-none"
        >
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
            <Dialog.Title className="text-[13px] font-medium">
              {isExtractMode
                ? t('subCanvas.dialog.titleExtract')
                : target?.mode === 'attach-card'
                  ? t('subCanvas.dialog.titleAttach')
                  : t('subCanvas.dialog.titleNew')}
            </Dialog.Title>
            <Dialog.Description className="sr-only">
              {t('subCanvas.dialog.titleNew')}
            </Dialog.Description>
            <button
              type="button"
              onClick={close}
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              aria-label={t('common.close')}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {!isExtractMode && (
            <div className="border-b border-[var(--border-subtle)] px-4 py-2">
              <div className="inline-flex items-center gap-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] p-0.5 text-[11.5px]">
                <button
                  type="button"
                  onClick={() => setMode('create')}
                  className={cn(
                    'flex cursor-pointer items-center gap-1.5 rounded px-2.5 py-1 transition-colors',
                    mode === 'create'
                      ? 'bg-[var(--bg-card)] font-medium text-[var(--text-primary)] shadow-[0_1px_1px_rgba(0,0,0,0.04)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  )}
                >
                  <FolderPlus className="h-3.5 w-3.5 opacity-75" />
                  <span>{t('subCanvas.dialog.tabCreate')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode('existing')}
                  className={cn(
                    'flex cursor-pointer items-center gap-1.5 rounded px-2.5 py-1 transition-colors',
                    mode === 'existing'
                      ? 'bg-[var(--bg-card)] font-medium text-[var(--text-primary)] shadow-[0_1px_1px_rgba(0,0,0,0.04)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  )}
                >
                  <Link2 className="h-3.5 w-3.5 opacity-75" />
                  <span>{t('subCanvas.dialog.tabExisting')}</span>
                </button>
              </div>
            </div>
          )}

          {mode === 'create' || isExtractMode ? (
            <div className="space-y-3 p-4">
              {isExtractMode && extractAnalysis && (
                <div className="space-y-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)]/70 px-3 py-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                  <p>
                    {t('subCanvas.dialog.extractSummary', {
                      cards: extractAnalysis.selectedCount,
                      edges: extractAnalysis.internalEdgeCount
                    })}
                  </p>
                  {extractAnalysis.externalEdgeCount > 0 && (
                    <p className="text-[var(--text-primary)]">
                      {extractAnalysis.externalNeighborCount <= 1
                        ? t('subCanvas.dialog.extractExternalSingle', {
                            edges: extractAnalysis.externalEdgeCount
                          })
                        : t('subCanvas.dialog.extractExternalMulti', {
                            edges: extractAnalysis.externalEdgeCount,
                            neighbors: extractAnalysis.externalNeighborCount
                          })}
                    </p>
                  )}
                </div>
              )}
              <div className="space-y-1.5">
                <label className="block text-[11.5px] text-[var(--text-secondary)]">
                  {t('subCanvas.dialog.nameLabel')}
                </label>
                <input
                  ref={inputRef}
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onCompositionStart={() => {
                    composingRef.current = true
                  }}
                  onCompositionEnd={() => {
                    composingRef.current = false
                  }}
                  onKeyDown={(e) => {
                    if (isImeEvent(e, composingRef.current)) {
                      if (e.key === 'Escape') e.stopPropagation()
                      return
                    }
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      void handleCreate()
                    }
                  }}
                  placeholder={t('subCanvas.dialog.namePlaceholder')}
                  className="h-8 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none select-text"
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" size="xs" onClick={close}>
                  {t('common.cancel')}
                </Button>
                <Button variant="primary" size="xs" onClick={() => void handleCreate()}>
                  {isExtractMode
                    ? t('subCanvas.dialog.extractBtn')
                    : target?.mode === 'attach-card'
                      ? t('subCanvas.dialog.createAttachBtn')
                      : t('subCanvas.dialog.createBtn')}
                </Button>
              </div>
            </div>
          ) : (
            <div className="max-h-[260px] overflow-y-auto p-2">
              {existingCandidates.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                  {t('subCanvas.dialog.emptyExisting')}
                </div>
              ) : (
                <div className="space-y-0.5">
                  {existingCandidates.map((c) => {
                    const isCurrentLink =
                      attachNode?.data.linkedCanvasFile?.toLowerCase() ===
                      c.fileName.toLowerCase()
                    return (
                      <button
                        key={c.fullPath}
                        type="button"
                        onClick={() => handlePickExisting(c.fileName, c.name)}
                        className={cn(
                          'flex w-full cursor-pointer items-center gap-2 rounded px-2.5 py-2 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]',
                          isCurrentLink
                            ? 'bg-[var(--bg-muted)] font-medium text-[var(--text-primary)]'
                            : 'text-[var(--text-primary)]'
                        )}
                      >
                        <FileText className="h-3.5 w-3.5 shrink-0 opacity-65" />
                        <span className="min-w-0 flex-1 truncate">{c.name}</span>
                        <span className="shrink-0 font-mono text-[10.5px] text-[var(--text-muted)]">
                          {t('cmd.cardCount', { count: c.nodeCount })}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
