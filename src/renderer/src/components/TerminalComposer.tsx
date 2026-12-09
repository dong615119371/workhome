import * as React from 'react'
import { ArrowUpToLine, GripVertical, Keyboard, SendHorizontal, X } from 'lucide-react'
import { isImeEvent } from '@/lib/ime'
import { useTerminalDraftStore } from '@/store/terminalDraftStore'
import { useWorkbenchStore } from '@/store/workbenchStore'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'

const MIN_TEXTAREA_PX = 24
const MAX_TEXTAREA_PX = 104
const ORB_SIZE_PX = 36
const EDGE_MARGIN_PX = 12
const DRAG_THRESHOLD_PX = 4
const POS_STORAGE_KEY = 'wb-terminal-composer-pos-v1'

interface FloatingPos {
  right: number
  bottom: number
}

function loadFloatingPos(): FloatingPos {
  try {
    const raw = localStorage.getItem(POS_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<FloatingPos>
      if (
        typeof parsed.right === 'number' &&
        Number.isFinite(parsed.right) &&
        typeof parsed.bottom === 'number' &&
        Number.isFinite(parsed.bottom)
      ) {
        return {
          right: Math.max(EDGE_MARGIN_PX, Math.round(parsed.right)),
          bottom: Math.max(EDGE_MARGIN_PX, Math.round(parsed.bottom))
        }
      }
    }
  } catch {
    // ignore storage failures
  }
  return { right: 16, bottom: 16 }
}

function persistFloatingPos(pos: FloatingPos): void {
  try {
    localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(pos))
  } catch {
    // ignore storage failures
  }
}

export interface TerminalComposerProps {
  /** Terminal tab id — routes the persistent draft & history bucket. */
  tabId: string
  /** Parent terminal container used to clamp floating coordinates safely. */
  boundsRef: React.RefObject<HTMLElement | null>
  /** Insert text into the terminal input line WITHOUT submitting (bracketed paste). */
  onStage: (text: string) => boolean
  /** Insert text into the terminal AND submit (`paste` + delayed `\r`). */
  onSend: (text: string) => boolean
}

/**
 * Draggable floating orb <-> full-width capsule native `<textarea>` bar for
 * the terminal pane.
 *
 * Bypasses xterm's hidden textarea so Windows TSF voice typing and CJK IME
 * work cleanly without occupying permanent terminal height.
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
  const setDraft = useTerminalDraftStore((s) => s.setDraft)
  const clearDraft = useTerminalDraftStore((s) => s.clearDraft)
  const pushHistory = useTerminalDraftStore((s) => s.pushHistory)

  const [expanded, setExpanded] = React.useState(false)
  const [pos, setPos] = React.useState<FloatingPos>(() => loadFloatingPos())
  const [dragging, setDragging] = React.useState(false)
  const [multiline, setMultiline] = React.useState(false)

  const textareaRef = React.useRef<HTMLTextAreaElement>(null)
  const barRef = React.useRef<HTMLDivElement>(null)
  const composingRef = React.useRef(false)
  const browseIndexRef = React.useRef<number | null>(null)
  const liveDraftRef = React.useRef('')
  const pendingCaretRef = React.useRef(false)
  const posRef = React.useRef(pos)
  posRef.current = pos

  const sendKeyMode = settings.terminalComposerSendKey
  const trimEmpty = draft.trim().length === 0
  const hasDraft = draft.length > 0

  const clampPos = React.useCallback(
    (candidate: FloatingPos, isBar: boolean): FloatingPos => {
      const host = boundsRef.current
      if (!host) {
        return {
          right: Math.max(EDGE_MARGIN_PX, candidate.right),
          bottom: Math.max(EDGE_MARGIN_PX, candidate.bottom)
        }
      }
      const maxRight = Math.max(EDGE_MARGIN_PX, host.clientWidth - ORB_SIZE_PX - EDGE_MARGIN_PX)
      const elemHeight = isBar ? (barRef.current?.offsetHeight ?? 44) : ORB_SIZE_PX
      const maxBottom = Math.max(EDGE_MARGIN_PX, host.clientHeight - elemHeight - EDGE_MARGIN_PX)
      return {
        right: Math.min(maxRight, Math.max(EDGE_MARGIN_PX, Math.round(candidate.right))),
        bottom: Math.min(maxBottom, Math.max(EDGE_MARGIN_PX, Math.round(candidate.bottom)))
      }
    },
    [boundsRef]
  )

  // Keep orb/bar inside bounds when the terminal pane is resized or toggled.
  React.useEffect(() => {
    const host = boundsRef.current
    if (!host) return
    const sync = (): void => {
      setPos((prev) => {
        const clamped = clampPos(prev, expanded)
        if (clamped.right === prev.right && clamped.bottom === prev.bottom) return prev
        return clamped
      })
    }
    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(host)
    return () => ro.disconnect()
  }, [boundsRef, clampPos, expanded])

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
  }, [draft, expanded, resizeTextarea])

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
  }, [expanded])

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

  // Dragging for the collapsed orb (2D free move; click expands).
  const handleOrbPointerDown = (e: React.PointerEvent<HTMLButtonElement>): void => {
    if (e.button !== 0) return
    e.stopPropagation()
    const target = e.currentTarget
    const pointerId = e.pointerId
    target.setPointerCapture(pointerId)

    const startX = e.clientX
    const startY = e.clientY
    const origin = posRef.current
    let moved = false

    const onMove = (ev: PointerEvent): void => {
      const dx = ev.clientX - startX
      const dy = ev.clientY - startY
      if (!moved && Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
        moved = true
        setDragging(true)
      }
      if (!moved) return
      const next = clampPos({ right: origin.right - dx, bottom: origin.bottom - dy }, false)
      setPos(next)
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
      setDragging(false)
      if (moved) {
        persistFloatingPos(posRef.current)
      } else {
        setPos((prev) => clampPos(prev, true))
        setExpanded(true)
      }
    }

    target.addEventListener('pointermove', onMove)
    target.addEventListener('pointerup', onEnd)
    target.addEventListener('pointercancel', onEnd)
  }

  // Vertical dragging for the expanded full-width capsule bar.
  const handleBarDragPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const target = e.currentTarget
    const pointerId = e.pointerId
    target.setPointerCapture(pointerId)

    const startY = e.clientY
    const origin = posRef.current
    setDragging(true)

    const onMove = (ev: PointerEvent): void => {
      const dy = ev.clientY - startY
      const next = clampPos({ right: origin.right, bottom: origin.bottom - dy }, true)
      setPos(next)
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
      setDragging(false)
      persistFloatingPos(posRef.current)
    }

    target.addEventListener('pointermove', onMove)
    target.addEventListener('pointerup', onEnd)
    target.addEventListener('pointercancel', onEnd)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    const mod = e.ctrlKey || e.metaKey
    const el = e.currentTarget
    const ime = isImeEvent(e, composingRef.current)

    if (e.key === 'Escape' && !ime) {
      e.preventDefault()
      e.stopPropagation()
      setExpanded(false)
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
    return (
      <button
        type="button"
        aria-label={t('composer.orbTitle')}
        title={t('composer.orbTitle')}
        onPointerDown={handleOrbPointerDown}
        onMouseDown={(e) => e.stopPropagation()}
        style={{ right: pos.right, bottom: pos.bottom }}
        className={cn(
          'wb-terminal-composer absolute z-25 flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-[#18191d]/92 text-[#d6d3cc] backdrop-blur-md select-none',
          'shadow-[0_6px_22px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.08)]',
          'transition-[transform,background-color,border-color,color] duration-150',
          dragging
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

  return (
    <div
      ref={barRef}
      data-tab-id={tabId}
      onKeyDown={handleWrapperKeyDown}
      onMouseDown={(e) => e.stopPropagation()}
      style={{ bottom: pos.bottom }}
      className={cn(
        'wb-terminal-composer wb-popover-in absolute right-3 left-3 z-25 flex gap-1.5 border border-white/15 bg-[#141519]/94 pr-1.5 pl-1.5 py-1.5 text-[#f2f2f2] backdrop-blur-md',
        'shadow-[0_10px_32px_rgba(0,0,0,0.62),inset_0_1px_0_rgba(255,255,255,0.06)]',
        'transition-[border-radius,border-color] duration-150 focus-within:border-white/28',
        multiline ? 'items-end rounded-[18px]' : 'items-center rounded-full',
        dragging && 'border-white/32'
      )}
    >
      {/* Left vertical drag grip */}
      <div
        role="presentation"
        title={t('composer.dragTitle')}
        onPointerDown={handleBarDragPointerDown}
        className={cn(
          'flex h-7 w-4 shrink-0 items-center justify-center rounded-full text-[#5c5a55] transition-colors hover:text-[#b2aea6] select-none',
          dragging ? 'cursor-grabbing text-[#e4e2dc]' : 'cursor-grab'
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
          onClick={() => setExpanded(false)}
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-[#6f6d67] transition-colors hover:bg-white/10 hover:text-[#e4e2dc]"
        >
          <X className="h-3 w-3" />
        </button>
      </div>
    </div>
  )
}
