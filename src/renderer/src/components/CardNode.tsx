import * as React from 'react'
import {
  Handle,
  NodeResizer,
  Position,
  useConnection,
  useStore,
  type NodeProps
} from '@xyflow/react'
import { SafeMarkdown } from './ui/SafeMarkdown'
import {
  ExternalLink,
  FileText,
  FolderTree,
  Image as ImageIcon,
  Lock,
  Trash2
} from 'lucide-react'
import {
  isImageFilePath,
  resolveLinkedFileAbsolutePath,
  type CardColorPreset
} from '@shared/types'
import {
  useWorkbenchStore,
  type CardNodeData,
  type WorkbenchNode
} from '@/store/workbenchStore'
import { isImeEvent } from '@/lib/ime'
import { cn } from '@/lib/utils'
import { useT, type MessageKey } from '@/lib/i18n'

export const CARD_COLOR_PRESETS: {
  id: CardColorPreset
  labelKey: MessageKey
  dot: string
  glow?: boolean
}[] = [
  { id: 'none', labelKey: 'card.color.none', dot: 'var(--border-strong)' },
  { id: 'stone', labelKey: 'card.color.stone', dot: 'var(--card-stripe-stone)' },
  { id: 'sage', labelKey: 'card.color.sage', dot: 'var(--card-stripe-sage)' },
  { id: 'amber', labelKey: 'card.color.amber', dot: 'var(--card-stripe-amber)' },
  { id: 'rust', labelKey: 'card.color.rust', dot: 'var(--card-stripe-rust)' },
  { id: 'slate', labelKey: 'card.color.slate', dot: 'var(--card-stripe-slate)' },
  { id: 'glow', labelKey: 'card.color.glow', dot: 'var(--card-glow-border)', glow: true }
]

const TINT_BG: Record<CardColorPreset, string> = {
  none: 'var(--bg-card)',
  stone: 'var(--card-tint-stone)',
  amber: 'var(--card-tint-amber)',
  sage: 'var(--card-tint-sage)',
  rust: 'var(--card-tint-rust)',
  slate: 'var(--card-tint-slate)',
  glow: 'var(--card-glow-bg)'
}

const STRIPE_COLOR: Record<CardColorPreset, string> = {
  none: 'transparent',
  stone: 'var(--card-stripe-stone)',
  amber: 'var(--card-stripe-amber)',
  sage: 'var(--card-stripe-sage)',
  rust: 'var(--card-stripe-rust)',
  slate: 'var(--card-stripe-slate)',
  glow: 'var(--card-glow-border)'
}

const zoomSelector = (s: { transform: [number, number, number] }): boolean =>
  s.transform[2] < 0.58

const WORKSPACE_VIEWER_EXT_RE =
  /\.(md|markdown|txt|json|ya?ml|toml|xml|csv|ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|c|cpp|h|hpp|cs|css|scss|html?|sh|ps1|bat|sql|ini|env|log|png|jpe?g|webp|gif|svg|ico)$/i

const MAX_IMAGE_PREVIEW_CACHE = 32
const imagePreviewCache = new Map<string, string>()

function setImagePreviewCache(key: string, dataUrl: string): void {
  if (imagePreviewCache.has(key)) {
    imagePreviewCache.delete(key)
  } else if (imagePreviewCache.size >= MAX_IMAGE_PREVIEW_CACHE) {
    const oldest = imagePreviewCache.keys().next().value
    if (oldest !== undefined) imagePreviewCache.delete(oldest)
  }
  imagePreviewCache.set(key, dataUrl)
}

function isPlainPrimaryClick(e: React.MouseEvent): boolean {
  return e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey
}

function dirnameOfPath(filePath: string | null | undefined): string | undefined {
  if (!filePath) return undefined
  const idx = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'))
  return idx > 0 ? filePath.slice(0, idx) : undefined
}

function focusAtEnd(el: HTMLInputElement | HTMLTextAreaElement | null): void {
  if (!el) return
  el.focus()
  const len = el.value.length
  el.setSelectionRange(len, len)
  if (el.tagName === 'TEXTAREA') {
    el.scrollTop = el.scrollHeight
  }
}

export const CardNode = React.memo(function CardNode({
  id,
  data,
  selected
}: NodeProps<WorkbenchNode>): React.JSX.Element {
  const { t } = useT()
  const cardData = data as CardNodeData
  const isZoomCollapsed = useStore(zoomSelector)
  const connection = useConnection()
  const isConnectingTarget =
    connection.inProgress && connection.fromNode?.id !== id

  const autoCollapseOnZoom = useWorkbenchStore((s) => s.settings.autoCollapseOnZoom)
  const workspaceFolder = useWorkbenchStore((s) => s.workspaceFolder)
  const activeCanvasPath = useWorkbenchStore((s) => s.activeCanvasPath)
  const editingBodyNodeId = useWorkbenchStore((s) => s.editingBodyNodeId)
  const setEditingBodyNodeId = useWorkbenchStore((s) => s.setEditingBodyNodeId)
  const editingCidNodeId = useWorkbenchStore((s) => s.editingCidNodeId)
  const setEditingCidNodeId = useWorkbenchStore((s) => s.setEditingCidNodeId)
  const focusNodeRequest = useWorkbenchStore((s) => s.focusNodeRequest)
  const isRecentlyMutated = useWorkbenchStore((s) => s.recentlyMutatedIds.includes(id))
  const canvases = useWorkbenchStore((s) => s.canvases)
  const updateCardData = useWorkbenchStore((s) => s.updateCardData)
  const renameCardCid = useWorkbenchStore((s) => s.renameCardCid)
  const deleteNode = useWorkbenchStore((s) => s.deleteNode)
  const openLinkedCanvas = useWorkbenchStore((s) => s.openLinkedCanvas)
  const openFilePreviewTab = useWorkbenchStore((s) => s.openFilePreviewTab)
  const showToast = useWorkbenchStore((s) => s.showToast)

  const [editingTitle, setEditingTitle] = React.useState(false)
  const [editingBody, setEditingBody] = React.useState(false)
  const [editingCid, setEditingCid] = React.useState(false)
  const [cidDraft, setCidDraft] = React.useState(cardData.cid)
  const [titleDraft, setTitleDraft] = React.useState(cardData.title)
  const [bodyDraft, setBodyDraft] = React.useState(cardData.body)
  const [showColorRow, setShowColorRow] = React.useState(false)
  const [focusPulse, setFocusPulse] = React.useState(false)
  const [imagePreviewUrl, setImagePreviewUrl] = React.useState<string | null | undefined>(
    undefined
  )

  const titleInputRef = React.useRef<HTMLInputElement>(null)
  const bodyRef = React.useRef<HTMLTextAreaElement>(null)
  const cidInputRef = React.useRef<HTMLInputElement>(null)
  const colorPickerRef = React.useRef<HTMLDivElement>(null)
  const pointerDownRef = React.useRef<{
    wasSelected: boolean
    x: number
    y: number
  } | null>(null)

  const titleComposingRef = React.useRef(false)
  const bodyComposingRef = React.useRef(false)
  const cidComposingRef = React.useRef(false)

  React.useEffect(() => {
    setCidDraft(cardData.cid)
  }, [cardData.cid])

  React.useEffect(() => {
    if (!titleComposingRef.current) {
      setTitleDraft(cardData.title)
    }
  }, [cardData.title])

  React.useEffect(() => {
    if (!bodyComposingRef.current) {
      setBodyDraft(cardData.body)
    }
  }, [cardData.body])

  // Close color popover ONLY on outside click or Escape (never accidental mouseleave)
  React.useEffect(() => {
    if (!showColorRow) return
    const onPointerDown = (e: PointerEvent): void => {
      if (colorPickerRef.current && !colorPickerRef.current.contains(e.target as Node)) {
        setShowColorRow(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setShowColorRow(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [showColorRow])

  React.useEffect(() => {
    if (editingCidNodeId === id) {
      setCidDraft(cardData.cid)
      setEditingCid(true)
      setEditingCidNodeId(null)
      setTimeout(() => {
        cidInputRef.current?.focus()
        cidInputRef.current?.select()
      }, 0)
    }
  }, [editingCidNodeId, id, cardData.cid, setEditingCidNodeId])

  React.useEffect(() => {
    if (!focusNodeRequest || focusNodeRequest.nodeId !== id) return
    setFocusPulse(true)
    const timer = setTimeout(() => setFocusPulse(false), 750)
    return () => clearTimeout(timer)
  }, [focusNodeRequest, id])

  const commitCid = (): void => {
    setEditingCid(false)
    const trimmed = cidDraft.trim()
    if (!trimmed || trimmed.toUpperCase() === cardData.cid) {
      setCidDraft(cardData.cid)
      return
    }
    const res = renameCardCid(id, trimmed)
    if (!res.ok) {
      setCidDraft(cardData.cid)
    }
  }

  React.useEffect(() => {
    if (cardData.autoFocusTitle) {
      setEditingTitle(true)
      updateCardData(id, { autoFocusTitle: false })
      setTimeout(() => focusAtEnd(titleInputRef.current), 0)
    }
  }, [cardData.autoFocusTitle, id, updateCardData])

  React.useEffect(() => {
    if (!selected) {
      setEditingTitle(false)
    }
  }, [selected])

  const linkedExternalFile =
    !cardData.linkedCanvasFile && cardData.rawNodeType === 'file' && cardData.rawFile
      ? cardData.rawFile.trim()
      : undefined
  const baseDir = (workspaceFolder || undefined) ?? dirnameOfPath(activeCanvasPath)
  const resolvedExternalPath = linkedExternalFile
    ? resolveLinkedFileAbsolutePath(linkedExternalFile, baseDir)
    : undefined
  const isLinkedImage = Boolean(resolvedExternalPath && isImageFilePath(resolvedExternalPath))
  const linkedExternalName = linkedExternalFile
    ? linkedExternalFile.split(/[\\/]/).pop() || linkedExternalFile
    : ''

  React.useEffect(() => {
    if (!isLinkedImage || !resolvedExternalPath) {
      setImagePreviewUrl(undefined)
      return
    }
    if (imagePreviewCache.has(resolvedExternalPath)) {
      const cached = imagePreviewCache.get(resolvedExternalPath)!
      // Refresh LRU recency
      setImagePreviewCache(resolvedExternalPath, cached)
      setImagePreviewUrl(cached)
      return
    }
    let cancelled = false
    setImagePreviewUrl(undefined)
    void window.workbench
      .readImagePreview(resolvedExternalPath)
      .then((res) => {
        const url = res?.dataUrl ?? null
        if (url) setImagePreviewCache(resolvedExternalPath, url)
        if (!cancelled) setImagePreviewUrl(url)
      })
      .catch(() => {
        if (!cancelled) setImagePreviewUrl(null)
      })
    return () => {
      cancelled = true
    }
  }, [isLinkedImage, resolvedExternalPath])

  const openLinkedExternalFile = React.useCallback(async () => {
    if (!resolvedExternalPath) return
    const normWs = workspaceFolder.replace(/[\\/]+$/, '').toLowerCase()
    const normTarget = resolvedExternalPath.replace(/\//g, '\\')
    const normTargetLower = normTarget.toLowerCase()
    const insideWs =
      Boolean(normWs) &&
      (normTargetLower === normWs.replace(/\//g, '\\') ||
        normTargetLower.startsWith(normWs.replace(/\//g, '\\') + '\\'))
    if (insideWs && WORKSPACE_VIEWER_EXT_RE.test(resolvedExternalPath)) {
      const relPath = normTarget.slice(normWs.length + 1).replace(/\\/g, '/')
      openFilePreviewTab(resolvedExternalPath, relPath, linkedExternalName)
      return
    }
    try {
      const errMsg = await window.workbench.openLinkedFile(resolvedExternalPath)
      if (errMsg) showToast(errMsg)
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err))
    }
  }, [linkedExternalName, openFilePreviewTab, resolvedExternalPath, showToast, workspaceFolder])

  const isStaticClickOnAlreadySelected = (e: React.MouseEvent): boolean => {
    if (!isPlainPrimaryClick(e)) return false
    const start = pointerDownRef.current
    if (!start || !start.wasSelected) return false
    const dx = Math.abs(e.clientX - start.x)
    const dy = Math.abs(e.clientY - start.y)
    return dx <= 4 && dy <= 4
  }

  const isLocked = Boolean(cardData.locked)
  const isAiEditable = Boolean(cardData.aiEditable)
  const isSubCanvasReadOnly = React.useMemo(() => {
    if (!cardData.linkedCanvasFile) return false
    if (cardData.subCanvasReadOnly) return true
    const wanted = cardData.linkedCanvasFile.trim().replace(/\\/g, '/').toLowerCase()
    const match = canvases.find((c) => {
      const fn = c.fileName.replace(/\\/g, '/').toLowerCase()
      const named = `${c.name}.canvas`.toLowerCase()
      const full = c.fullPath.replace(/\\/g, '/').toLowerCase()
      return fn === wanted || named === wanted || full === wanted || full.endsWith(`/${wanted}`)
    })
    return Boolean(match?.readOnly)
  }, [canvases, cardData.linkedCanvasFile, cardData.subCanvasReadOnly])

  React.useEffect(() => {
    if (editingBodyNodeId === id) {
      if (isLocked) {
        setEditingBodyNodeId(null)
        return
      }
      if (cardData.collapsed) {
        updateCardData(id, { collapsed: false })
      }
      setEditingBody(true)
      setEditingBodyNodeId(null)
      setTimeout(() => focusAtEnd(bodyRef.current), 0)
    }
  }, [editingBodyNodeId, id, isLocked, cardData.collapsed, setEditingBodyNodeId, updateCardData])

  React.useEffect(() => {
    if (!editingBody || !bodyRef.current) return
    const el = bodyRef.current
    el.style.height = 'auto'
    el.style.height = `${Math.max(48, el.scrollHeight)}px`
  }, [editingBody, bodyDraft])

  const preset: CardColorPreset = cardData.colorPreset ?? 'none'
  const isGlow = preset === 'glow'
  const showCollapsed =
    (autoCollapseOnZoom && isZoomCollapsed) || Boolean(cardData.collapsed)

  return (
    <div
      onPointerDown={(e) => {
        pointerDownRef.current = { wasSelected: selected, x: e.clientX, y: e.clientY }
      }}
      className={cn(
        'wb-card-enter group relative flex h-full w-full flex-col rounded-md border transition-[border-color,box-shadow,background-color] duration-180',
        focusPulse && 'wb-card-focus-pulse',
        isRecentlyMutated && 'wb-card-ai-fresh',
        isGlow
          ? selected
            ? 'wb-card-glow wb-card-glow-selected'
            : 'wb-card-glow'
          : selected
            ? 'border-[var(--border-focus)] ring-1 ring-[var(--border-focus)]/25'
            : isConnectingTarget
              ? 'border-[var(--border-strong)]'
              : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
      )}
      style={{
        backgroundColor: TINT_BG[preset],
        boxShadow: isGlow ? undefined : '0 1px 2px rgba(20, 18, 15, 0.04)'
      }}
    >
      <NodeResizer isVisible={selected && !isLocked} minWidth={180} minHeight={72} />

      {preset !== 'none' && !isGlow && (
        <div
          className="pointer-events-none absolute top-1.5 bottom-1.5 left-0 w-[2.5px] rounded-r"
          style={{ backgroundColor: STRIPE_COLOR[preset] }}
        />
      )}

      {/* Four-side connection handles with generous 24px invisible hit targets.
          Rely on @xyflow/react's native .react-flow__handle-{top,right,bottom,left}
          positioning + transform: translate(-50%, ±50%) — never stack Tailwind translate-*
          utilities on top, which double-shifts the handle box and edge anchors by 12px. */}
      {(
        [
          { id: 't', pos: Position.Top },
          { id: 'r', pos: Position.Right },
          { id: 'b', pos: Position.Bottom },
          { id: 'l', pos: Position.Left }
        ] as const
      ).map((h) => (
        <Handle
          key={h.id}
          id={h.id}
          type="source"
          position={h.pos}
          className={cn(
            'wb-handle transition-opacity duration-150',
            isConnectingTarget
              ? 'opacity-90'
              : selected
                ? 'opacity-80 hover:!opacity-100'
                : 'opacity-0 group-hover:opacity-75 hover:!opacity-100'
          )}
        />
      ))}

      {/* Top-right card ID (always subtly visible, click to edit A0..Z999) + permission cues + hover actions */}
      <div className="absolute top-1.5 right-2 z-10 flex items-center gap-1 whitespace-nowrap">
        {isAiEditable && (
          <span
            title={t('card.tip.aiEditable')}
            className="pointer-events-none rounded border border-[var(--card-stripe-sage)]/55 bg-[var(--card-tint-sage)]/90 px-1 py-[1px] font-mono text-[9.5px] leading-none font-medium text-[var(--text-secondary)]"
          >
            {t('card.badge.aiEditable')}
          </span>
        )}
        {isLocked && (
          <span
            title={t('card.tip.locked')}
            className="flex h-4 w-4 items-center justify-center text-[var(--text-muted)]"
          >
            <Lock className="h-2.5 w-2.5" />
          </span>
        )}
        {editingCid ? (
          <input
            ref={cidInputRef}
            type="text"
            value={cidDraft}
            maxLength={4}
            onChange={(e) => setCidDraft(e.target.value)}
            onCompositionStart={() => {
              cidComposingRef.current = true
            }}
            onCompositionEnd={() => {
              cidComposingRef.current = false
            }}
            onClick={(e) => e.stopPropagation()}
            onBlur={commitCid}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (isImeEvent(e, cidComposingRef.current)) return
              if (e.key === 'Enter') {
                e.preventDefault()
                commitCid()
              } else if (e.key === 'Escape') {
                setCidDraft(cardData.cid)
                setEditingCid(false)
              }
            }}
            className="nodrag h-4 w-11 rounded border border-[var(--border-focus)] bg-[var(--bg-elevated)] px-1 text-center font-mono text-[10px] font-medium uppercase text-[var(--text-primary)] focus:outline-none select-text"
          />
        ) : (
          <button
            type="button"
            title={isLocked ? t('card.tip.locked') : t('card.tip.editCid')}
            onClick={(e) => {
              e.stopPropagation()
              if (isLocked) return
              setCidDraft(cardData.cid)
              setEditingCid(true)
              setTimeout(() => {
                cidInputRef.current?.focus()
                cidInputRef.current?.select()
              }, 0)
            }}
            className={cn(
              'nodrag rounded px-1 py-0.5 font-mono text-[10px] leading-none tracking-tight transition-colors duration-150',
              isLocked
                ? 'cursor-default text-[var(--text-muted)]/75'
                : 'cursor-pointer hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
              selected ? 'text-[var(--text-secondary)]' : 'text-[var(--text-muted)]/75 group-hover:text-[var(--text-muted)]'
            )}
          >
            {cardData.cid}
          </button>
        )}

        <div
          className={cn(
            'flex items-center gap-0.5 transition-opacity duration-150',
            selected || showColorRow ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          )}
        >
          <div ref={colorPickerRef} className="relative">
            <button
              type="button"
              title={t('card.tip.color')}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                setShowColorRow((v) => !v)
              }}
              className="nodrag flex h-4 w-4 cursor-pointer items-center justify-center rounded hover:bg-[var(--bg-hover)]"
            >
              <span
                className="h-2 w-2 rounded-full border border-black/15"
                style={{
                  backgroundColor:
                    preset === 'none' ? 'var(--bg-muted)' : STRIPE_COLOR[preset],
                  boxShadow: isGlow ? '0 0 6px var(--card-glow-border)' : undefined
                }}
              />
            </button>

            {showColorRow && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="wb-popover-in nodrag absolute top-5 right-0 z-30 flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 shadow-lg"
              >
                {CARD_COLOR_PRESETS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    title={t(c.labelKey)}
                    onClick={(e) => {
                      e.stopPropagation()
                      updateCardData(id, { colorPreset: c.id })
                      setShowColorRow(false)
                    }}
                    className={cn(
                      'h-4 w-4 shrink-0 cursor-pointer rounded-full border transition-transform duration-150 hover:scale-115',
                      preset === c.id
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
            )}
          </div>

          {!isLocked && (
            <button
              type="button"
              title={t('card.tip.delete')}
              onClick={(e) => {
                e.stopPropagation()
                deleteNode(id)
              }}
              className="nodrag flex h-4 w-4 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--edge-constrain)]"
            >
              <Trash2 className="h-2.5 w-2.5" />
            </button>
          )}
        </div>
      </div>

      {/* Pure Title + Linked file/image preview + Freeform Markdown body */}
      <div className="flex flex-1 flex-col overflow-hidden px-3.5 pt-3 pb-2.5">
        {editingTitle ? (
          <input
            ref={titleInputRef}
            type="text"
            value={titleDraft}
            placeholder={t('card.titlePlaceholder')}
            onChange={(e) => {
              const val = e.target.value
              setTitleDraft(val)
              if (!titleComposingRef.current) {
                updateCardData(id, { title: val })
              }
            }}
            onCompositionStart={() => {
              titleComposingRef.current = true
            }}
            onCompositionEnd={(e) => {
              titleComposingRef.current = false
              const val = e.currentTarget.value
              setTitleDraft(val)
              updateCardData(id, { title: val })
            }}
            onBlur={() => {
              if (titleDraft !== cardData.title) {
                updateCardData(id, { title: titleDraft })
              }
              setEditingTitle(false)
            }}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (isImeEvent(e, titleComposingRef.current)) return
              if (e.key === 'Enter') {
                e.preventDefault()
                setEditingTitle(false)
                setEditingBody(true)
                setTimeout(() => focusAtEnd(bodyRef.current), 0)
              } else if (e.key === 'Escape') {
                e.currentTarget.blur()
              }
            }}
            className={cn(
              'nodrag w-full bg-transparent pr-14 font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/60 focus:outline-none select-text',
              showCollapsed ? 'text-[14.5px] leading-snug' : 'text-[13.5px] leading-snug'
            )}
          />
        ) : (
          <div
            onClick={(e) => {
              if (isLocked) return
              if (isStaticClickOnAlreadySelected(e)) {
                e.stopPropagation()
                setEditingTitle(true)
                setTimeout(() => focusAtEnd(titleInputRef.current), 0)
              }
            }}
            onDoubleClick={(e) => {
              if (isLocked || !isPlainPrimaryClick(e)) return
              e.stopPropagation()
              setEditingTitle(true)
              setTimeout(() => focusAtEnd(titleInputRef.current), 0)
            }}
            className={cn(
              'w-full truncate pr-14 font-semibold select-none',
              cardData.title ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]/60',
              showCollapsed ? 'text-[14.5px] leading-snug' : 'text-[13.5px] leading-snug'
            )}
          >
            {cardData.title || t('card.titlePlaceholder')}
          </div>
        )}

        {cardData.linkedCanvasFile && (
          <div className="nodrag mt-1.5 flex items-center gap-1.5 rounded border border-[var(--border-subtle)]/90 bg-[var(--bg-app)]/70 px-2 py-1 text-[10.5px] text-[var(--text-secondary)]">
            <FolderTree className="h-3 w-3 shrink-0 opacity-65" />
            <span className="min-w-0 flex-1 truncate font-mono text-[10.5px]">
              {cardData.linkedCanvasFile}
            </span>
            {isSubCanvasReadOnly && (
              <span
                title={t('sidebar.readOnlyTip')}
                className="flex shrink-0 items-center gap-0.5 rounded bg-[var(--bg-muted)] px-1 py-[1px] text-[9.5px] font-medium text-[var(--text-muted)]"
              >
                <Lock className="h-2.5 w-2.5" />
                <span>{t('card.badge.subReadOnly')}</span>
              </span>
            )}
            <button
              type="button"
              title={t('card.tip.openSubCanvas')}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                void openLinkedCanvas(cardData.linkedCanvasFile!)
              }}
              className="flex shrink-0 cursor-pointer items-center gap-0.5 whitespace-nowrap rounded px-1.5 py-0.5 font-medium text-[var(--text-primary)]/85 transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <span>{t('card.openSubCanvas')}</span>
              <ExternalLink className="h-2.5 w-2.5 opacity-75" />
            </button>
          </div>
        )}

        {linkedExternalFile && !showCollapsed && (
          isLinkedImage ? (
            <div className="mt-1.5 flex flex-col gap-1">
              {imagePreviewUrl ? (
                <div
                  onDoubleClick={(e) => {
                    e.stopPropagation()
                    void openLinkedExternalFile()
                  }}
                  title={resolvedExternalPath}
                  className="overflow-hidden rounded border border-[var(--border-subtle)]/80 bg-[var(--bg-app)]/60"
                >
                  <img
                    src={imagePreviewUrl}
                    alt={linkedExternalName}
                    draggable={false}
                    className="max-h-40 w-full object-contain"
                  />
                </div>
              ) : imagePreviewUrl === null ? (
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    void openLinkedExternalFile()
                  }}
                  title={resolvedExternalPath}
                  className="nodrag flex cursor-pointer items-center gap-1.5 rounded border border-dashed border-[var(--border-subtle)] bg-[var(--bg-app)]/60 px-2 py-2 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                >
                  <ImageIcon className="h-3.5 w-3.5 shrink-0 opacity-65" />
                  <span className="truncate">{t('card.imagePreviewFailed')}</span>
                </button>
              ) : null}
              <div
                title={resolvedExternalPath}
                className="nodrag flex items-center gap-1.5 rounded border border-[var(--border-subtle)]/80 bg-[var(--bg-app)]/65 px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)]"
              >
                <ImageIcon className="h-3 w-3 shrink-0 opacity-65" />
                <span className="min-w-0 flex-1 truncate font-mono text-[10px]">
                  {linkedExternalName}
                </span>
                <button
                  type="button"
                  title={t('card.tip.openFile')}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    void openLinkedExternalFile()
                  }}
                  className="flex shrink-0 cursor-pointer items-center gap-0.5 whitespace-nowrap rounded px-1 py-0.5 font-medium text-[var(--text-primary)]/85 transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <span>{t('card.openFile')}</span>
                  <ExternalLink className="h-2.5 w-2.5 opacity-75" />
                </button>
              </div>
            </div>
          ) : (
            <div
              title={resolvedExternalPath}
              className="nodrag mt-1.5 flex items-center gap-1.5 rounded border border-[var(--border-subtle)]/90 bg-[var(--bg-app)]/70 px-2 py-1 text-[10.5px] text-[var(--text-secondary)]"
            >
              <FileText className="h-3 w-3 shrink-0 opacity-65" />
              <span className="min-w-0 flex-1 truncate font-mono text-[10.5px]">
                {linkedExternalName}
              </span>
              <button
                type="button"
                title={t('card.tip.openFile')}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  void openLinkedExternalFile()
                }}
                className="flex shrink-0 cursor-pointer items-center gap-0.5 whitespace-nowrap rounded px-1.5 py-0.5 font-medium text-[var(--text-primary)]/85 transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <span>{t('card.openFile')}</span>
                <ExternalLink className="h-2.5 w-2.5 opacity-75" />
              </button>
            </div>
          )
        )}

        {!showCollapsed && (
          <div
            className="mt-1.5 flex-1 overflow-auto"
            onClick={(e) => {
              if (editingBody) {
                e.stopPropagation()
                return
              }
              if (isLocked) return
              if (isStaticClickOnAlreadySelected(e)) {
                e.stopPropagation()
                setEditingBody(true)
                setTimeout(() => focusAtEnd(bodyRef.current), 0)
              }
            }}
            onDoubleClick={(e) => {
              if (isLocked || !isPlainPrimaryClick(e)) return
              e.stopPropagation()
              if (!editingBody) {
                setEditingBody(true)
                setTimeout(() => focusAtEnd(bodyRef.current), 0)
              }
            }}
          >
            {editingBody ? (
              <textarea
                ref={bodyRef}
                value={bodyDraft}
                placeholder={t('card.bodyPlaceholder')}
                onChange={(e) => {
                  const val = e.target.value
                  setBodyDraft(val)
                  if (!bodyComposingRef.current) {
                    updateCardData(id, { body: val })
                  }
                }}
                onCompositionStart={() => {
                  bodyComposingRef.current = true
                }}
                onCompositionEnd={(e) => {
                  bodyComposingRef.current = false
                  const val = e.currentTarget.value
                  setBodyDraft(val)
                  updateCardData(id, { body: val })
                }}
                onBlur={() => {
                  if (bodyDraft !== cardData.body) {
                    updateCardData(id, { body: bodyDraft })
                  }
                  setEditingBody(false)
                }}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (isImeEvent(e, bodyComposingRef.current)) return
                  if (e.key === 'Escape') {
                    e.currentTarget.blur()
                  }
                }}
                className="nodrag nowheel w-full resize-none bg-transparent text-[12.5px] leading-relaxed text-[var(--text-secondary)] placeholder:text-[var(--text-muted)]/55 focus:outline-none select-text"
              />
            ) : cardData.body.trim() ? (
              <div className="wb-card-md text-[12.5px] leading-relaxed text-[var(--text-secondary)] select-none">
                <SafeMarkdown>{cardData.body}</SafeMarkdown>
              </div>
            ) : !linkedExternalFile ? (
              <p className="text-[12px] text-[var(--text-muted)]/50 select-none">
                {t('card.bodyEmpty')}
              </p>
            ) : null}
          </div>
        )}
      </div>
    </div>
  )
})
