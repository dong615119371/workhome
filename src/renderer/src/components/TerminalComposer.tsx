import * as React from 'react'
import { ArrowUpToLine, GripVertical, Keyboard, SendHorizontal, X } from 'lucide-react'
import { isImeEvent } from '@/lib/ime'
import {
  DEFAULT_COMPOSER_LAYOUT,
  useTerminalDraftStore,
  type TerminalComposerLayout
} from '@/store/terminalDraftStore'
import { useWorkbenchStore } from '@/store/workbenchStore'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'

const MIN_TEXTAREA_PX = 24
const MAX_TEXTAREA_PX = 104
const ORB_SIZE_PX = 36
const EDGE_MARGIN_PX = 12
const MIN_BAR_WIDTH_PX = 280
const DRAG_THRESHOLD_PX = 4

interface HostSize {
  width: number
  height: number
}

export interface TerminalComposerProps {
  /** Terminal tab id — routes the persistent draft, history & independent floating geometry. */
  tabId: string
  /** Parent terminal container used to clamp floating coordinates safely. */
  boundsRef: React.RefObject<HTMLElement | null>
  /** Insert text into the terminal input line WITHOUT submitting (bracketed paste). */
  onStage: (text: string) => boolean
  /** Insert text into the terminal AND submit (`paste` + delayed `\r`). */
  onSend: (text: string) => boolean
}

/**
 * Draggable floating orb <-> resizable capsule native `<textarea>` bar for
 * the terminal pane.
 *
 * Geometry (`expanded`, orb 2D position, bar vertical position, custom bar
 * width & horizontal offset) is persisted **per terminal tab** so switching
 * tabs never resets custom placement and never forces all tabs onto one shared
 * coordinate. Container shrinking clamps display coordinates without erasing
 * the user's saved geometry.
 */
export function TerminalComposer({
  tabId,
  boundsRef,
  onStage,
  onSend
}: TerminalComposerProps): React.JSX.Element {
  const { t } = useT()
  const settings = useWorkbenchStore((s) => s.settings)
  const draft = useTerminalDraftStore((s) => s.drafts[tabId] ?? '')
  const layout = useTerminalDraftStore((s) => s.layouts[tabId] ?? DEFAULT_COMPOSER_LAYOUT)
  const setDraft = useTerminalDraftStore((s) => s.setDraft)
  const clearDraft = useTerminalDraftStore((s) => s.clearDraft)
  const pushHistory = useTerminalDraftStore((s) => s.pushHistory)
  const setLayout = useTerminalDraftStore((s) => s.setLayout)

  const [hostSize, setHostSize] = React.useState<HostSize>({ width: 0, height: 0 })
  const [draggingMode, setDraggingMode] = React.useState<'none' | 'move' | 'resize'>('none')
  const [liveLayout, setLiveLayout] = React.useState<TerminalComposerLayout | null>(null)
  const [multiline, setMultiline] = React.useState(false)

  const textareaRef = React.useRef<HTMLTextAreaElement>(null)
  const barRef = React.useRef<HTMLDivElement>(null)
  const composingRef = React.useRef(false)
  const browseIndexRef = React.useRef<number | null>(null)
  const liveDraftRef = React.useRef('')
  const pendingCaretRef = React.useRef(false)

  const activeLayout = liveLayout ?? layout
  const activeLayoutRef = React.useRef(activeLayout)
  activeLayoutRef.current = activeLayout

  const expanded = activeLayout.expanded
  const sendKeyMode = settings.terminalComposerSendKey
  const trimEmpty = draft.trim().length === 0
  const hasDraft = draft.length > 0

  // Reset history-browse cursor when switching tabs; never reset geometry.
  React.useEffect(() => {
    browseIndexRef.current = null
    liveDraftRef.current = ''
    setLiveLayout(null)
    setDraggingMode('none')
  }, [tabId])

  // Track terminal container dimensions for non-destructive display clamping.
  React.useEffect(() => {
    const host = boundsRef.current
    if (!host) return
    const sync = (): void => {
      const w = host.clientWidth
      const h = host.clientHeight
      setHostSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }))
    }
    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(host)
    return () => ro.disconnect()
  }, [boundsRef])

  const getHostMetrics = React.useCallback((): { width: number; height: number; barHeight: number } => {
    const host = boundsRef.current
    return {
      width: host?.clientWidth ?? hostSize.width,
      height: host?.clientHeight ?? hostSize.height,
      barHeight: barRef.current?.offsetHeight ?? 44
    }
  }, [boundsRef, hostSize.height, hostSize.width])

  const clampOrb = React.useCallback(
    (orbRight: number, orbBottom: number): { orbRight: number; orbBottom: number } => {
      const { width, height } = getHostMetrics()
      if (width <= 0 || height <= 0) {
        return {
          orbRight: Math.max(EDGE_MARGIN_PX, Math.round(orbRight)),
          orbBottom: Math.max(EDGE_MARGIN_PX, Math.round(orbBottom))
        }
      }
      const maxRight = Math.max(EDGE_MARGIN_PX, width - ORB_SIZE_PX - EDGE_MARGIN_PX)
      const maxBottom = Math.max(EDGE_MARGIN_PX, height - ORB_SIZE_PX - EDGE_MARGIN_PX)
      return {
        orbRight: Math.min(maxRight, Math.max(EDGE_MARGIN_PX, Math.round(orbRight))),
        orbBottom: Math.min(maxBottom, Math.max(EDGE_MARGIN_PX, Math.round(orbBottom)))
      }
    },
    [getHostMetrics]
  )

  const clampBar = React.useCallback(
    (
      barBottom: number,
      barWidth: number | null,
      barLeft: number | null
    ): { barBottom: number; barWidth: number | null; barLeft: number | null } => {
      const { width, height, barHeight } = getHostMetrics()
      const maxBottom =
        height > 0 ? Math.max(EDGE_MARGIN_PX, height - barHeight - EDGE_MARGIN_PX) : barBottom
      const clampedBottom = Math.min(maxBottom, Math.max(EDGE_MARGIN_PX, Math.round(barBottom)))

      if (barWidth === null || width <= 0) {
        return { barBottom: clampedBottom, barWidth: null, barLeft: null }
      }

      const maxWidth = Math.max(MIN_BAR_WIDTH_PX, width - EDGE_MARGIN_PX * 2)
      const clampedWidth = Math.min(maxWidth, Math.max(MIN_BAR_WIDTH_PX, Math.round(barWidth)))
      // If narrowed container leaves no slack beyond full width, display flush full-width cleanly.
      if (width - EDGE_MARGIN_PX * 2 <= MIN_BAR_WIDTH_PX) {
        return { barBottom: clampedBottom, barWidth: null, barLeft: null }
      }
      const maxLeft = Math.max(EDGE_MARGIN_PX, width - clampedWidth - EDGE_MARGIN_PX)
      const rawLeft = barLeft ?? Math.round((width - clampedWidth) / 2)
      const clampedLeft = Math.min(maxLeft, Math.max(EDGE_MARGIN_PX, Math.round(rawLeft)))
      return {
        barBottom: clampedBottom,
        barWidth: clampedWidth,
        barLeft: clampedLeft
      }
    },
    [getHostMetrics]
  )

  const resizeTextarea = React.useCallback(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    const measured = el.scrollHeight
    const next = Math.max(MIN_TEXTAREA_PX, Math.min(MAX_TEXTAREA_PX, measured))
    el.style.height = `${next}px`
    el.style.overflowY = measured > MAX_TEXTAREA_PX ? 'auto' : 'hidden'
    setMultiline(next > MIN_TEXTAREA_PX + 6 || el.value.includes('\n'))
  }, [])

  React.useLayoutEffect(() => {
    if (!expanded) return
    resizeTextarea()
  }, [draft, expanded, activeLayout.barWidth, hostSize.width, resizeTextarea])

  // Focus at end of text whenever expanded.
  React.useEffect(() => {
    if (!expanded) return
    const frame = requestAnimationFrame(() => {
      const el = textareaRef.current
      if (!el) return
      el.focus()
      const end = el.value.length
      el.setSelectionRange(end, end)
      el.scrollTop = el.scrollHeight
    })
    return () => cancelAnimationFrame(frame)
  }, [expanded, tabId])

  // Restore caret to end after history recall swapped the draft text.
  React.useLayoutEffect(() => {
    if (!pendingCaretRef.current) return
    pendingCaretRef.current = false
    const el = textareaRef.current
    if (!el) return
    const end = el.value.length
    el.setSelectionRange(end, end)
  }, [draft])

  const applyRecalledText = React.useCallback(
    (text: string) => {
      const current = useTerminalDraftStore.getState().drafts[tabId] ?? ''
      setDraft(tabId, text)
      pendingCaretRef.current = text !== current
    },
    [setDraft, tabId]
  )

  const focusComposer = React.useCallback(() => {
    textareaRef.current?.focus()
  }, [])

  const doSend = React.useCallback(() => {
    const text = useTerminalDraftStore.getState().drafts[tabId] ?? ''
    if (!text.trim()) return
    const sent = onSend(text)
    if (!sent) {
      focusComposer()
      return
    }
    pushHistory(tabId, text)
    clearDraft(tabId)
    browseIndexRef.current = null
    liveDraftRef.current = ''
    focusComposer()
  }, [clearDraft, focusComposer, onSend, pushHistory, tabId])

  const doStage = React.useCallback(() => {
    const text = useTerminalDraftStore.getState().drafts[tabId] ?? ''
    if (!text) return
    const staged = onStage(text)
    if (!staged) {
      focusComposer()
      return
    }
    pushHistory(tabId, text)
    if (settings.terminalComposerClearOnStage) {
      clearDraft(tabId)
      browseIndexRef.current = null
      liveDraftRef.current = ''
    }
    focusComposer()
  }, [
    clearDraft,
    focusComposer,
    onStage,
    pushHistory,
    settings.terminalComposerClearOnStage,
    tabId
  ])

  // Dragging for the collapsed orb (2D free move per tab; click expands).
  const handleOrbPointerDown = (e: React.PointerEvent<HTMLButtonElement>): void => {
    if (e.button !== 0) return
    e.stopPropagation()
    const target = e.currentTarget
    const pointerId = e.pointerId
    target.setPointerCapture(pointerId)

    const startX = e.clientX
    const startY = e.clientY
    const origin = activeLayoutRef.current
    const startOrb = clampOrb(origin.orbRight, origin.orbBottom)
    let moved = false

    const onMove = (ev: PointerEvent): void => {
      const dx = ev.clientX - startX
      const dy = ev.clientY - startY
      if (!moved && Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
        moved = true
        setDraggingMode('move')
      }
      if (!moved) return
      const nextOrb = clampOrb(startOrb.orbRight - dx, startOrb.orbBottom - dy)
      setLiveLayout({ ...origin, ...nextOrb })
    }

    const onEnd = (): void => {
      try {
        if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId)
      } catch {
        // ignore
      }
      target.removeEventListener('pointermove', onMove)
      target.removeEventListener('pointerup', onEnd)
      target.removeEventListener('pointercancel', onEnd)
      setDraggingMode('none')
      if (moved) {
        const final = activeLayoutRef.current
        setLayout(tabId, { orbRight: final.orbRight, orbBottom: final.orbBottom })
        setLiveLayout(null)
      } else {
        setLiveLayout(null)
        setLayout(tabId, { expanded: true })
      }
    }

    target.addEventListener('pointermove', onMove)
    target.addEventListener('pointerup', onEnd)
    target.addEventListener('pointercancel', onEnd)
  }

  // Dragging for the expanded bar (vertical always; horizontal too when custom width fits host).
  // IMPORTANT: never write display-clamped barWidth/barLeft back to storage when dragging
  // vertically in a temporarily narrowed dock — preserve the user's saved custom width/left.
  const handleBarDragPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const target = e.currentTarget
    const pointerId = e.pointerId
    target.setPointerCapture(pointerId)

    const startX = e.clientX
    const startY = e.clientY
    const origin = activeLayoutRef.current
    const { width: hostWidth } = getHostMetrics()
    const startBar = clampBar(origin.barBottom, origin.barWidth, origin.barLeft)
    const canDragHorizontally =
      origin.barWidth !== null &&
      hostWidth > 0 &&
      hostWidth - EDGE_MARGIN_PX * 2 > origin.barWidth + 2
    let movedY = false
    let movedX = false
    setDraggingMode('move')

    const onMove = (ev: PointerEvent): void => {
      const dx = ev.clientX - startX
      const dy = ev.clientY - startY
      if (dy !== 0) movedY = true
      if (canDragHorizontally && dx !== 0) movedX = true
      const nextBar = clampBar(
        startBar.barBottom - dy,
        origin.barWidth,
        canDragHorizontally && startBar.barLeft !== null ? startBar.barLeft + dx : origin.barLeft
      )
      setLiveLayout({
        ...origin,
        barBottom: nextBar.barBottom,
        // Keep origin.barWidth intact so narrowing never erases saved custom width.
        barWidth: origin.barWidth,
        barLeft: canDragHorizontally ? nextBar.barLeft : origin.barLeft
      })
    }

    const onEnd = (): void => {
      try {
        if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId)
      } catch {
        // ignore
      }
      target.removeEventListener('pointermove', onMove)
      target.removeEventListener('pointerup', onEnd)
      target.removeEventListener('pointercancel', onEnd)
      const final = activeLayoutRef.current
      const patch: Partial<TerminalComposerLayout> = {}
      if (movedY) patch.barBottom = final.barBottom
      if (movedX && canDragHorizontally) patch.barLeft = final.barLeft
      if (Object.keys(patch).length > 0) {
        setLayout(tabId, patch)
      }
      setLiveLayout(null)
      setDraggingMode('none')
    }

    target.addEventListener('pointermove', onMove)
    target.addEventListener('pointerup', onEnd)
    target.addEventListener('pointercancel', onEnd)
  }

  // Left/right edge dragging to freely resize the expanded capsule width.
  const handleEdgeResizePointerDown = (
    side: 'left' | 'right',
    e: React.PointerEvent<HTMLDivElement>
  ): void => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const { width: hostWidth } = getHostMetrics()
    if (hostWidth <= MIN_BAR_WIDTH_PX + EDGE_MARGIN_PX * 2) return

    const target = e.currentTarget
    const pointerId = e.pointerId
    target.setPointerCapture(pointerId)

    const startX = e.clientX
    const origin = activeLayoutRef.current
    const startBar = clampBar(origin.barBottom, origin.barWidth, origin.barLeft)
    const fullWidth = hostWidth - EDGE_MARGIN_PX * 2
    const initialLeft = startBar.barLeft ?? EDGE_MARGIN_PX
    const initialWidth = startBar.barWidth ?? fullWidth
    const initialRightEdge = initialLeft + initialWidth
    let moved = false

    setDraggingMode('resize')

    const onMove = (ev: PointerEvent): void => {
      const dx = ev.clientX - startX
      if (!moved && Math.abs(dx) < 1) return
      moved = true

      let nextLeft = initialLeft
      let nextWidth = initialWidth

      if (side === 'right') {
        const maxWidth = hostWidth - EDGE_MARGIN_PX - initialLeft
        nextWidth = Math.min(maxWidth, Math.max(MIN_BAR_WIDTH_PX, Math.round(initialWidth + dx)))
      } else {
        const maxLeft = initialRightEdge - MIN_BAR_WIDTH_PX
        nextLeft = Math.min(maxLeft, Math.max(EDGE_MARGIN_PX, Math.round(initialLeft + dx)))
        nextWidth = initialRightEdge - nextLeft
      }

      // Snap cleanly back to full-width mode when dragged flush to both edges.
      const isFlushFull = nextLeft <= EDGE_MARGIN_PX + 4 && nextWidth >= fullWidth - 8
      setLiveLayout({
        ...origin,
        barBottom: origin.barBottom,
        barWidth: isFlushFull ? null : nextWidth,
        barLeft: isFlushFull ? null : nextLeft
      })
    }

    const onEnd = (): void => {
      try {
        if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId)
      } catch {
        // ignore
      }
      target.removeEventListener('pointermove', onMove)
      target.removeEventListener('pointerup', onEnd)
      target.removeEventListener('pointercancel', onEnd)
      if (moved) {
        const final = activeLayoutRef.current
        setLayout(tabId, {
          barWidth: final.barWidth,
          barLeft: final.barLeft
        })
      }
      setLiveLayout(null)
      setDraggingMode('none')
    }

    target.addEventListener('pointermove', onMove)
    target.addEventListener('pointerup', onEnd)
    target.addEventListener('pointercancel', onEnd)
  }

  const resetBarWidth = (e: React.MouseEvent<HTMLDivElement>): void => {
    e.stopPropagation()
    setLayout(tabId, { barWidth: null, barLeft: null })
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    const mod = e.ctrlKey || e.metaKey
    const el = e.currentTarget
    const ime = isImeEvent(e, composingRef.current)

    if (e.key === 'Escape' && !ime) {
      e.preventDefault()
      e.stopPropagation()
      setLayout(tabId, { expanded: false })
      return
    }

    // Ctrl/Cmd+Enter: always consumed here (never bubbles to global canvas quick-feed).
    if (mod && e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      e.nativeEvent.stopImmediatePropagation()
      if (!ime) doSend()
      return
    }

    if (e.key === 'Enter') {
      if (ime) return
      if (sendKeyMode === 'enter') {
        if (e.shiftKey) return
      } else {
        return
      }
      e.preventDefault()
      e.stopPropagation()
      e.nativeEvent.stopImmediatePropagation()
      doSend()
      return
    }

    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      if (mod || e.shiftKey || e.altKey || ime) return
      const browsing = browseIndexRef.current !== null
      if (!browsing && draft.length > 0 && el.selectionStart > 0) return
      const history = useTerminalDraftStore.getState().history[tabId] ?? []
      if (e.key === 'ArrowUp') {
        if (history.length === 0) return
        if (browseIndexRef.current === null) {
          liveDraftRef.current = draft
          browseIndexRef.current = 0
          applyRecalledText(history[0])
        } else if (browseIndexRef.current + 1 < history.length) {
          browseIndexRef.current += 1
          applyRecalledText(history[browseIndexRef.current])
        }
        e.preventDefault()
        e.stopPropagation()
        return
      }
      if (!browsing) return
      if (browseIndexRef.current === 0) {
        browseIndexRef.current = null
        applyRecalledText(liveDraftRef.current)
      } else {
        browseIndexRef.current = (browseIndexRef.current ?? 0) - 1
        const idx = browseIndexRef.current
        applyRecalledText(history[idx] ?? '')
      }
      e.preventDefault()
      e.stopPropagation()
    }
  }

  const handleWrapperKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      e.nativeEvent.stopImmediatePropagation()
      if (e.target === textareaRef.current) return
      if (isImeEvent(e, composingRef.current)) return
      doSend()
    }
  }

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>): void => {
    browseIndexRef.current = null
    liveDraftRef.current = e.target.value
    pendingCaretRef.current = false
    setDraft(tabId, e.target.value)
  }

  const sendHint =
    sendKeyMode === 'enter' ? t('composer.hint.enter') : t('composer.hint.ctrlEnter')

  if (!expanded) {
    const displayOrb = clampOrb(activeLayout.orbRight, activeLayout.orbBottom)
    return (
      <button
        type="button"
        data-tab-id={tabId}
        aria-label={t('composer.orbTitle')}
        title={t('composer.orbTitle')}
        onPointerDown={handleOrbPointerDown}
        onMouseDown={(e) => e.stopPropagation()}
        style={{ right: displayOrb.orbRight, bottom: displayOrb.orbBottom }}
        className={cn(
          'wb-terminal-composer absolute z-25 flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-[#18191d]/92 text-[#d6d3cc] backdrop-blur-md select-none',
          'shadow-[0_6px_22px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.08)]',
          'transition-[transform,background-color,border-color,color] duration-150',
          draggingMode === 'move'
            ? 'scale-105 cursor-grabbing border-white/30 bg-[#23252c] text-white'
            : 'cursor-pointer hover:border-white/28 hover:bg-[#22242a] hover:text-white active:scale-95'
        )}
      >
        <Keyboard className="h-[15px] w-[15px]" />
        {hasDraft && (
          <span
            aria-hidden="true"
            className="absolute top-0.5 right-0.5 h-2 w-2 rounded-full bg-[#eab308] ring-2 ring-[#0c0c0c]"
          />
        )}
      </button>
    )
  }

  const displayBar = clampBar(activeLayout.barBottom, activeLayout.barWidth, activeLayout.barLeft)
  const barStyle: React.CSSProperties =
    displayBar.barWidth !== null && displayBar.barLeft !== null
      ? {
          bottom: displayBar.barBottom,
          left: displayBar.barLeft,
          width: displayBar.barWidth
        }
      : {
          bottom: displayBar.barBottom,
          left: EDGE_MARGIN_PX,
          right: EDGE_MARGIN_PX
        }

  return (
    <div
      ref={barRef}
      data-tab-id={tabId}
      onKeyDown={handleWrapperKeyDown}
      onMouseDown={(e) => e.stopPropagation()}
      style={barStyle}
      className={cn(
        'wb-terminal-composer wb-popover-in absolute z-25 flex gap-1.5 border border-white/15 bg-[#141519]/94 py-1.5 pr-1.5 pl-1.5 text-[#f2f2f2] backdrop-blur-md',
        'shadow-[0_10px_32px_rgba(0,0,0,0.62),inset_0_1px_0_rgba(255,255,255,0.06)]',
        'transition-[border-radius,border-color] duration-150 focus-within:border-white/28',
        multiline ? 'items-end rounded-[18px]' : 'items-center rounded-full',
        draggingMode !== 'none' && 'border-white/32'
      )}
    >
      {/* Left width resize hit zone */}
      <div
        role="presentation"
        title={t('composer.resizeWidthTip')}
        onPointerDown={(e) => handleEdgeResizePointerDown('left', e)}
        onDoubleClick={resetBarWidth}
        className="group/resize absolute top-1 bottom-1 -left-1.5 z-10 flex w-3 cursor-ew-resize items-center justify-center select-none"
      >
        <span className="h-3.5 w-[2px] rounded-full bg-white/0 transition-colors group-hover/resize:bg-white/45" />
      </div>

      {/* Right width resize hit zone */}
      <div
        role="presentation"
        title={t('composer.resizeWidthTip')}
        onPointerDown={(e) => handleEdgeResizePointerDown('right', e)}
        onDoubleClick={resetBarWidth}
        className="group/resize absolute top-1 -right-1.5 bottom-1 z-10 flex w-3 cursor-ew-resize items-center justify-center select-none"
      >
        <span className="h-3.5 w-[2px] rounded-full bg-white/0 transition-colors group-hover/resize:bg-white/45" />
      </div>

      {/* Left drag grip (vertical always; 2D when narrowed) */}
      <div
        role="presentation"
        title={t('composer.dragTitle')}
        onPointerDown={handleBarDragPointerDown}
        className={cn(
          'flex h-7 w-4 shrink-0 items-center justify-center rounded-full text-[#5c5a55] transition-colors hover:text-[#b2aea6] select-none',
          draggingMode === 'move' ? 'cursor-grabbing text-[#e4e2dc]' : 'cursor-grab'
        )}
      >
        <GripVertical className="h-3.5 w-3.5" />
      </div>

      {/* Native textarea (1-line capsule -> multi-line rounded bar) */}
      <textarea
        ref={textareaRef}
        value={draft}
        rows={1}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        placeholder={t('composer.placeholder')}
        aria-label={t('composer.aria.input')}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onCompositionStart={() => {
          composingRef.current = true
        }}
        onCompositionEnd={() => {
          composingRef.current = false
        }}
        style={{ height: MIN_TEXTAREA_PX, maxHeight: MAX_TEXTAREA_PX }}
        className="block min-w-0 flex-1 resize-none overflow-hidden bg-transparent px-1 py-[2px] text-[13px] leading-[20px] text-[#f4f4f5] outline-none placeholder:text-[#66645e]"
      />

      {/* Right side-by-side action pills + collapse-to-orb button */}
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          aria-label={t('composer.stageAria')}
          title={`${t('composer.stageTitle')} · ${t('composer.historyHint')}`}
          disabled={trimEmpty}
          onClick={doStage}
          className="flex h-7 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border border-white/12 bg-white/[0.05] px-2.5 text-[11.5px] font-medium text-[#d4d0c8] transition-colors hover:border-white/25 hover:bg-white/[0.11] hover:text-white active:scale-[0.98] disabled:cursor-default disabled:opacity-35 disabled:hover:border-white/12 disabled:hover:bg-white/[0.05] disabled:hover:text-[#d4d0c8]"
        >
          <ArrowUpToLine className="h-3 w-3 shrink-0" />
          <span>{t('composer.stage')}</span>
        </button>

        <button
          type="button"
          aria-label={t('composer.sendAria')}
          title={`${t('composer.sendTitle')} (${sendHint})`}
          disabled={trimEmpty}
          onClick={doSend}
          className="flex h-7 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full bg-[#f2f2f2] px-3 text-[11.5px] font-medium text-[#0c0c0c] transition-colors hover:bg-white active:scale-[0.98] disabled:cursor-default disabled:opacity-35 disabled:hover:bg-[#f2f2f2]"
        >
          <SendHorizontal className="h-3 w-3 shrink-0" />
          <span>{t('composer.send')}</span>
        </button>

        <button
          type="button"
          aria-label={t('composer.collapseAria')}
          title={t('composer.collapseTitle')}
          onClick={() => setLayout(tabId, { expanded: false })}
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-[#6f6d67] transition-colors hover:bg-white/10 hover:text-[#e4e2dc]"
        >
          <X className="h-3 w-3" />
        </button>
      </div>
    </div>
  )
}
