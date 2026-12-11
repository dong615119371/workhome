import * as React from 'react'
import * as ContextMenu from '@radix-ui/react-context-menu'
import { Terminal, type ITheme } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { WebglAddon } from '@xterm/addon-webgl'
import { WebLinksAddon } from '@xterm/addon-web-links'
import {
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  Eraser,
  Eye,
  Minus,
  Plus,
  RotateCw,
  Search,
  Send,
  X
} from 'lucide-react'
import { getTerminalColorScheme } from '@shared/terminalThemes'
import { useWorkbenchStore } from '@/store/workbenchStore'
import {
  classifyGlobalTerminalKey,
  isInsideTerminalInput,
  isNonTerminalEditable
} from '@/lib/terminalFocus'
import { createTerminalImeGuard } from '@/lib/terminalImeGuard'
import {
  extractTerminalBufferLines,
  findTerminalMatches,
  stepSearchMatchIndex,
  type TerminalSearchMatch
} from '@/lib/terminalSearch'
import { createFirstCommandTracker } from '@/lib/terminalTabTitle'
import { useT } from '@/lib/i18n'

export interface TerminalPaneHandle {
  /** Returns `true` only when the text was actually injected into a live session. */
  feedText: (text: string, submit?: boolean) => boolean
  injectRaw: (text: string) => void
  restart: () => void
  focus: () => void
  fit: () => void
}

interface TerminalPaneProps {
  /** Terminal tab id — routes per-tab composer drafts & history. */
  tabId: string
  visible?: boolean
  onQuickFeed: () => Promise<void>
  onOpenCompilePreview: () => void
  onShellChange?: (shellName: string) => void
  onFirstCommand?: (commandTitle: string) => void
}

function formatShellDisplayName(rawExe: string): string {
  const lower = rawExe.toLowerCase()
  if (lower === 'powershell' || lower === 'pwsh') return 'PowerShell'
  if (lower === 'cmd') return 'CMD'
  return rawExe
}

export const TerminalPane = React.forwardRef<TerminalPaneHandle, TerminalPaneProps>(
  function TerminalPane(
    { visible = true, onQuickFeed, onOpenCompilePreview, onShellChange, onFirstCommand },
    ref
  ) {
    const { t } = useT()
    const workspaceFolder = useWorkbenchStore((s) => s.workspaceFolder)
    const settings = useWorkbenchStore((s) => s.settings)
    const updateSettings = useWorkbenchStore((s) => s.updateSettings)
    const showToast = useWorkbenchStore((s) => s.showToast)
    const colorScheme = React.useMemo(
      () => getTerminalColorScheme(settings.terminalColorScheme),
      [settings.terminalColorScheme]
    )

    const sectionRef = React.useRef<HTMLElement>(null)
    const containerRef = React.useRef<HTMLDivElement>(null)
    const termRef = React.useRef<Terminal | null>(null)
    const fitRef = React.useRef<FitAddon | null>(null)
    const webglRef = React.useRef<WebglAddon | null>(null)
    const sessionIdRef = React.useRef<string | null>(null)
    const cwdRef = React.useRef<string>('')
    const shellRef = React.useRef<string>('')
    const spawnSeqRef = React.useRef<number>(0)
    const mountedRef = React.useRef<boolean>(true)
    const onShellChangeRef = React.useRef(onShellChange)
    onShellChangeRef.current = onShellChange
    const onFirstCommandRef = React.useRef(onFirstCommand)
    onFirstCommandRef.current = onFirstCommand
    const firstCmdTrackerRef = React.useRef(createFirstCommandTracker())
    const imeGuardRef = React.useRef(createTerminalImeGuard())
    const searchInputRef = React.useRef<HTMLInputElement>(null)
    const [searchOpen, setSearchOpen] = React.useState(false)
    const [searchQuery, setSearchQuery] = React.useState('')
    const [searchMatches, setSearchMatches] = React.useState<TerminalSearchMatch[]>([])
    const [searchMatchIdx, setSearchMatchIdx] = React.useState(-1)

    const highlightSearchMatch = React.useCallback((match: TerminalSearchMatch | undefined) => {
      const term = termRef.current
      if (!term) return
      if (!match) {
        term.clearSelection()
        return
      }
      term.scrollToLine(Math.max(0, match.row - 4))
      term.select(match.col, match.row, match.length)
    }, [])

    const runTerminalSearch = React.useCallback(
      (query: string, jumpDirection: 'next' | 'prev' = 'next', reuseCurrent = false) => {
        const term = termRef.current
        const q = query.trim()
        if (!term || !q) {
          setSearchMatches([])
          setSearchMatchIdx(-1)
          term?.clearSelection()
          return
        }
        const lines = extractTerminalBufferLines(term.buffer.active)
        const matches = findTerminalMatches(lines, q)
        setSearchMatches(matches)
        if (matches.length === 0) {
          setSearchMatchIdx(-1)
          term.clearSelection()
          return
        }
        const nextIdx = reuseCurrent
          ? stepSearchMatchIndex(searchMatchIdx, matches.length, jumpDirection)
          : matches.length - 1
        setSearchMatchIdx(nextIdx)
        highlightSearchMatch(matches[nextIdx])
      },
      [highlightSearchMatch, searchMatchIdx]
    )

    const openSearch = React.useCallback(() => {
      setSearchOpen(true)
      const selected = termRef.current?.getSelection()?.trim()
      if (selected && !selected.includes('\n') && selected.length <= 80) {
        setSearchQuery(selected)
      }
      requestAnimationFrame(() => {
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
      })
    }, [])

    const closeSearch = React.useCallback(() => {
      setSearchOpen(false)
      setSearchMatches([])
      setSearchMatchIdx(-1)
      termRef.current?.clearSelection()
      termRef.current?.focus()
    }, [])

    const openSearchRef = React.useRef(openSearch)
    openSearchRef.current = openSearch

    React.useEffect(() => {
      if (!searchOpen) return
      const term = termRef.current
      const q = searchQuery.trim()
      if (!term || !q) {
        setSearchMatches([])
        setSearchMatchIdx(-1)
        term?.clearSelection()
        return
      }
      const lines = extractTerminalBufferLines(term.buffer.active)
      const matches = findTerminalMatches(lines, q)
      setSearchMatches(matches)
      if (matches.length === 0) {
        setSearchMatchIdx(-1)
        term.clearSelection()
        return
      }
      const idx = matches.length - 1
      setSearchMatchIdx(idx)
      highlightSearchMatch(matches[idx])
    }, [highlightSearchMatch, searchOpen, searchQuery])

    const safeFit = React.useCallback(() => {
      const host = containerRef.current
      if (!host || host.clientWidth < 40 || host.clientHeight < 40) return
      try {
        fitRef.current?.fit()
      } catch {
        // ignore when hidden
      }
    }, [])

    const startSession = React.useCallback(
      async (cwd: string, shellOverride?: string) => {
        const term = termRef.current
        if (!term) return

        const mySeq = ++spawnSeqRef.current
        if (sessionIdRef.current) {
          const prev = sessionIdRef.current
          sessionIdRef.current = null
          await window.workbench.ptyKill(prev)
        }
        if (mySeq !== spawnSeqRef.current || !mountedRef.current) return

        term.reset()
        safeFit()

        const requestedShell = shellOverride ?? useWorkbenchStore.getState().settings.terminalShell
        try {
          const res = await window.workbench.ptySpawn({
            cwd,
            cols: term.cols || 80,
            rows: term.rows || 24,
            shell: requestedShell || undefined
          })
          // Prevent orphan PTY if superseded by a newer spawn or unmount
          if (mySeq !== spawnSeqRef.current || !mountedRef.current) {
            void window.workbench.ptyKill(res.sessionId)
            return
          }
          sessionIdRef.current = res.sessionId
          cwdRef.current = cwd
          shellRef.current = requestedShell
          firstCmdTrackerRef.current.reset()
          imeGuardRef.current.reset()
          const exe = (res.shell.split(/[\\/]/).pop() ?? t('terminal.defaultName')).replace(
            /\.exe$/i,
            ''
          )
          onShellChangeRef.current?.(formatShellDisplayName(exe))
          term.focus()
        } catch (err) {
          if (mySeq !== spawnSeqRef.current || !mountedRef.current) return
          const msg = err instanceof Error ? err.message : String(err)
          term.writeln(`\r\n\x1b[31m${t('terminal.startFailed', { message: msg })}\x1b[0m`)
        }
      },
      [safeFit, t]
    )

    const copySelection = React.useCallback(async () => {
      const term = termRef.current
      if (!term) return
      const sel = term.getSelection()
      if (!sel) return
      try {
        await navigator.clipboard.writeText(sel)
        term.clearSelection()
        showToast(t('terminal.copiedSelection'))
      } catch {
        // Ignore clipboard permission/focus failure
      }
    }, [showToast, t])

    const pasteClipboard = React.useCallback(async () => {
      const sid = sessionIdRef.current
      if (!sid) return
      try {
        const text = await navigator.clipboard.readText()
        if (text) {
          termRef.current?.paste(text)
          termRef.current?.focus()
        }
      } catch {
        // ignore
      }
    }, [])

    const adjustFontSize = React.useCallback(
      (delta: number) => {
        const cur = useWorkbenchStore.getState().settings.terminalFontSize
        const next = Math.max(11, Math.min(20, Math.round((cur + delta) * 2) / 2))
        updateSettings({ terminalFontSize: next })
      },
      [updateSettings]
    )

    const focusPreferredInput = React.useCallback(
      (opts?: { allowWhenCanvasSelected?: boolean }): boolean => {
        const s = useWorkbenchStore.getState()
        if (s.settingsOpen || s.commandPaletteOpen || s.subCanvasDialogTarget) return false
        if (document.querySelector('[role="dialog"], [role="menu"]')) return false
        const active = document.activeElement as HTMLElement | null
        if (isNonTerminalEditable(active)) return false
        if (!opts?.allowWhenCanvasSelected) {
          const hasSelection =
            s.nodes.some((n) => n.selected) || s.edges.some((ed) => ed.selected)
          if (hasSelection) return false
        }
        if (termRef.current) {
          termRef.current.focus()
          return true
        }
        return false
      },
      []
    )

    React.useImperativeHandle(
      ref,
      () => ({
        feedText: (text: string, submit = true): boolean => {
          const sid = sessionIdRef.current
          if (!sid) {
            showToast(t('terminal.notStarted'))
            return false
          }
          void window.workbench.ptyInjectCommand(sid, text, submit)
          focusPreferredInput({ allowWhenCanvasSelected: true })
          return true
        },
        injectRaw: (text: string) => {
          const sid = sessionIdRef.current
          if (!sid) {
            showToast(t('terminal.notStarted'))
            return
          }
          void window.workbench.ptyWrite(sid, text)
          focusPreferredInput({ allowWhenCanvasSelected: true })
        },
        restart: () => {
          void startSession(workspaceFolder)
        },
        focus: () => {
          focusPreferredInput({ allowWhenCanvasSelected: true })
        },
        fit: safeFit
      }),
      [focusPreferredInput, safeFit, showToast, startSession, t, workspaceFolder]
    )

    const attachWebgl = React.useCallback((term: Terminal, enable: boolean) => {
      if (webglRef.current) {
        try {
          webglRef.current.dispose()
        } catch {
          // ignore
        }
        webglRef.current = null
      }
      if (!enable) return
      try {
        const addon = new WebglAddon()
        addon.onContextLoss(() => {
          try {
            addon.dispose()
          } catch {
            // ignore
          }
          if (webglRef.current === addon) {
            webglRef.current = null
          }
        })
        term.loadAddon(addon)
        webglRef.current = addon
      } catch {
        // fallback cleanly to DOM renderer
      }
    }, [])

    React.useEffect(() => {
      mountedRef.current = true
      const host = containerRef.current
      if (!host) return

      const s = useWorkbenchStore.getState()
      const initialScheme = getTerminalColorScheme(s.settings.terminalColorScheme)
      const term = new Terminal({
        allowProposedApi: true,
        cursorBlink: true,
        cursorStyle: 'bar',
        cursorWidth: 2,
        fontFamily: s.settings.terminalFontFamily,
        fontSize: s.settings.terminalFontSize,
        lineHeight: s.settings.terminalLineHeight,
        letterSpacing: 0,
        customGlyphs: true,
        rescaleOverlappingGlyphs: true,
        minimumContrastRatio: initialScheme.isLight ? 4.5 : 1,
        scrollback: 3000,
        theme: initialScheme.palette as ITheme
      })

      const fitAddon = new FitAddon()
      const unicode11 = new Unicode11Addon()
      const webLinks = new WebLinksAddon()
      term.loadAddon(fitAddon)
      term.loadAddon(unicode11)
      term.loadAddon(webLinks)
      term.unicode.activeVersion = '11'

      term.open(host)
      if (host.clientWidth >= 40 && host.clientHeight >= 40) {
        try {
          fitAddon.fit()
        } catch {
          // ignore
        }
      }

      // Direct xterm.js IME composition hooks (xterm#6398 / PR #6349 / #6012):
      // track composition lifecycle and clear residual helper-textarea text
      // after xterm's setTimeout(0) finalizer finishes so voice IMEs never
      // corrupt or re-send leftover commits.
      const helperTextarea = term.textarea
      let clearTextareaTimer: ReturnType<typeof setTimeout> | null = null
      const onTextareaCompStart = (): void => {
        if (clearTextareaTimer) {
          clearTimeout(clearTextareaTimer)
          clearTextareaTimer = null
        }
        imeGuardRef.current.onCompositionStart()
      }
      const onTextareaCompEnd = (): void => {
        imeGuardRef.current.onCompositionEnd()
        if (clearTextareaTimer) clearTimeout(clearTextareaTimer)
        clearTextareaTimer = setTimeout(() => {
          clearTextareaTimer = null
          if (
            helperTextarea &&
            !imeGuardRef.current.isComposing() &&
            !term.options.screenReaderMode &&
            helperTextarea.value.length > 0
          ) {
            helperTextarea.value = ''
          }
        }, 25)
      }
      helperTextarea?.addEventListener('compositionstart', onTextareaCompStart)
      helperTextarea?.addEventListener('compositionend', onTextareaCompEnd)

      term.attachCustomKeyEventHandler((ev) => {
        // Block Windows TSF / voice IME sentinel keydowns during active
        // composition BEFORE xterm's CompositionHelper.keydown() can flush
        // unfinished text prematurely (preventing double sentence output).
        if (imeGuardRef.current.shouldBlockKeydown(ev)) {
          return false
        }
        if (
          ev.type === 'keydown' &&
          (ev.ctrlKey || ev.metaKey) &&
          !ev.altKey &&
          !ev.shiftKey &&
          ev.key.toLowerCase() === 'f'
        ) {
          ev.preventDefault()
          openSearchRef.current()
          return false
        }
        const isShiftEnter =
          ev.key === 'Enter' &&
          ev.shiftKey &&
          !ev.ctrlKey &&
          !ev.altKey &&
          !ev.metaKey &&
          !ev.isComposing
        if (isShiftEnter) {
          if (ev.type === 'keydown') {
            ev.preventDefault()
            const sid = sessionIdRef.current
            if (sid) {
              // Meta+Enter (\x1b\r) is the industry-standard newline sequence for
              // Claude Code / Codex / Gemini CLI / readline without submitting.
              firstCmdTrackerRef.current.feedInput('\x1b\r')
              void window.workbench.ptyWrite(sid, '\x1b\r')
            }
          }
          return false
        }
        if (ev.type !== 'keydown') return true
        const mod = ev.ctrlKey || ev.metaKey
        if (mod && ev.key.toLowerCase() === 'c') {
          if (term.hasSelection()) {
            void navigator.clipboard.writeText(term.getSelection())
            term.clearSelection()
            return false
          }
          if (ev.shiftKey) return false
        }
        if (mod && ev.key.toLowerCase() === 'v') {
          if (ev.shiftKey) {
            ev.preventDefault()
            void navigator.clipboard
              .readText()
              .then((txt) => {
                if (txt) term.paste(txt)
              })
              .catch(() => {
                // Ignore clipboard permission/focus failure
              })
            return false
          }
          // Let Chromium's native `paste` event feed xterm's built-in paste listener once,
          // preventing duplicate text from clipboard-based voice typing and Ctrl+V.
          return false
        }
        return true
      })

      termRef.current = term
      fitRef.current = fitAddon

      const dataDisp = term.onData((data) => {
        if (imeGuardRef.current.shouldDropDuplicateData(data)) {
          return
        }
        const sid = sessionIdRef.current
        if (!firstCmdTrackerRef.current.isCaptured()) {
          const captured = firstCmdTrackerRef.current.feedInput(data)
          if (captured) {
            onFirstCommandRef.current?.(captured)
          }
        }
        if (sid) void window.workbench.ptyWrite(sid, data)
      })

      const resizeDisp = term.onResize(({ cols, rows }) => {
        const sid = sessionIdRef.current
        if (sid) void window.workbench.ptyResize(sid, cols, rows)
      })

      const offData = window.workbench.onPtyData((ev) => {
        if (ev.sessionId === sessionIdRef.current) {
          term.write(ev.data)
        }
      })

      const offExit = window.workbench.onPtyExit((ev) => {
        if (ev.sessionId === sessionIdRef.current) {
          sessionIdRef.current = null
          term.writeln(
            `\r\n\x1b[90m${t('terminal.sessionEnded', { code: ev.exitCode })}\x1b[0m`
          )
        }
      })

      let resizeTimer: ReturnType<typeof setTimeout> | null = null
      const observer = new ResizeObserver(() => {
        if (resizeTimer) clearTimeout(resizeTimer)
        resizeTimer = setTimeout(() => {
          safeFit()
        }, 40)
      })
      observer.observe(host)

      return () => {
        mountedRef.current = false
        spawnSeqRef.current += 1
        if (clearTextareaTimer) clearTimeout(clearTextareaTimer)
        helperTextarea?.removeEventListener('compositionstart', onTextareaCompStart)
        helperTextarea?.removeEventListener('compositionend', onTextareaCompEnd)
        if (resizeTimer) clearTimeout(resizeTimer)
        observer.disconnect()
        offData()
        offExit()
        dataDisp.dispose()
        resizeDisp.dispose()
        if (webglRef.current) {
          try {
            webglRef.current.dispose()
          } catch {
            // ignore
          }
          webglRef.current = null
        }
        const sid = sessionIdRef.current
        sessionIdRef.current = null
        if (sid) void window.workbench.ptyKill(sid)
        term.dispose()
        termRef.current = null
        fitRef.current = null
      }
    }, [safeFit])

    // Re-fit and focus terminal (or expanded composer) when this terminal tab becomes visible
    React.useEffect(() => {
      if (!visible) return
      const timer = setTimeout(() => {
        safeFit()
        focusPreferredInput({ allowWhenCanvasSelected: true })
      }, 20)
      return () => clearTimeout(timer)
    }, [visible, safeFit, focusPreferredInput])

    // Default idle focus & unfocused keystrokes to this visible terminal whenever
    // no modal, menu, webview, or canvas/UI text input is open.
    React.useEffect(() => {
      if (!visible) return
      let rafId: number | null = null

      const scheduleIdleFocus = (allowWhenCanvasSelected = false): void => {
        if (rafId !== null) cancelAnimationFrame(rafId)
        rafId = requestAnimationFrame(() => {
          rafId = null
          if (window.getSelection()?.toString()) return
          const active = document.activeElement as HTMLElement | null
          if (isInsideTerminalInput(active) || isNonTerminalEditable(active)) return
          focusPreferredInput({ allowWhenCanvasSelected })
        })
      }

      const onWindowFocus = (): void => {
        scheduleIdleFocus(false)
      }

      const onFocusOut = (e: FocusEvent): void => {
        const prev = e.target as HTMLElement | null
        if (!isNonTerminalEditable(prev)) return
        // User just finished editing a canvas card / search input / rename field
        scheduleIdleFocus(false)
      }

      const onPointerUp = (e: PointerEvent): void => {
        if (e.button !== 0) return
        const target = e.target as HTMLElement | null
        if (!target) return
        if (
          isInsideTerminalInput(target) ||
          isNonTerminalEditable(target) ||
          target.closest('[role="dialog"], [role="menu"], webview')
        ) {
          return
        }
        // When clicking/panning empty canvas or chrome without selecting cards,
        // return cursor focus to the terminal so IME/voice/typing works immediately.
        scheduleIdleFocus(false)
      }

      const onGlobalKeyDown = (e: KeyboardEvent): void => {
        const active = document.activeElement as HTMLElement | null
        if (isInsideTerminalInput(active) || isNonTerminalEditable(active)) return
        const s = useWorkbenchStore.getState()
        if (s.settingsOpen || s.commandPaletteOpen || s.subCanvasDialogTarget) return
        if (document.querySelector('[role="dialog"], [role="menu"]')) return

        const hasCanvasSelection =
          s.nodes.some((n) => n.selected) || s.edges.some((ed) => ed.selected)
        const action = classifyGlobalTerminalKey(e, hasCanvasSelection)
        if (action.kind === 'ignore') return

        const focused = focusPreferredInput({ allowWhenCanvasSelected: true })
        if (!focused) return

        if (action.kind === 'focus-only') {
          return
        }

        const sid = sessionIdRef.current
        if (!sid) return
        if (action.kind === 'text') {
          e.preventDefault()
          if (!firstCmdTrackerRef.current.isCaptured()) {
            const captured = firstCmdTrackerRef.current.feedInput(action.text)
            if (captured) onFirstCommandRef.current?.(captured)
          }
          void window.workbench.ptyWrite(sid, action.text)
        } else if (action.kind === 'pty-sequence') {
          e.preventDefault()
          if (!firstCmdTrackerRef.current.isCaptured()) {
            const captured = firstCmdTrackerRef.current.feedInput(action.seq)
            if (captured) onFirstCommandRef.current?.(captured)
          }
          void window.workbench.ptyWrite(sid, action.seq)
        }
      }

      window.addEventListener('focus', onWindowFocus)
      window.addEventListener('focusout', onFocusOut)
      window.addEventListener('pointerup', onPointerUp)
      window.addEventListener('keydown', onGlobalKeyDown, true)

      return () => {
        if (rafId !== null) cancelAnimationFrame(rafId)
        window.removeEventListener('focus', onWindowFocus)
        window.removeEventListener('focusout', onFocusOut)
        window.removeEventListener('pointerup', onPointerUp)
        window.removeEventListener('keydown', onGlobalKeyDown, true)
      }
    }, [visible, focusPreferredInput])

    // Live-sync color scheme & typography settings without restarting shell
    React.useEffect(() => {
      const term = termRef.current
      if (!term) return
      term.options.theme = colorScheme.palette as ITheme
      term.options.minimumContrastRatio = colorScheme.isLight ? 4.5 : 1
      term.options.fontFamily = settings.terminalFontFamily
      term.options.fontSize = settings.terminalFontSize
      term.options.lineHeight = settings.terminalLineHeight
      if (term.rows > 0) term.refresh(0, term.rows - 1)
      safeFit()
    }, [
      colorScheme,
      settings.terminalFontFamily,
      settings.terminalFontSize,
      settings.terminalLineHeight,
      safeFit
    ])

    // Live-toggle WebGL renderer and release GPU contexts while this tab is hidden
    React.useEffect(() => {
      const term = termRef.current
      if (!term) return
      const shouldEnable = visible && settings.terminalUseWebgl
      attachWebgl(term, shouldEnable)
      if (visible) safeFit()
    }, [visible, settings.terminalUseWebgl, attachWebgl, safeFit])

    // Boot / rebind terminal cwd or shell
    React.useEffect(() => {
      if (!workspaceFolder) return
      if (
        cwdRef.current === workspaceFolder &&
        shellRef.current === settings.terminalShell &&
        sessionIdRef.current
      ) {
        return
      }
      void startSession(workspaceFolder, settings.terminalShell)
    }, [workspaceFolder, settings.terminalShell, startSession])

    const handleWheel = (e: React.WheelEvent): void => {
      if (!e.ctrlKey) return
      e.preventDefault()
      adjustFontSize(e.deltaY < 0 ? 0.5 : -0.5)
    }

    const handleTerminalMouseDownCapture = (e: React.MouseEvent): void => {
      if (e.button !== 2) return
      const mode = useWorkbenchStore.getState().settings.terminalRightClickMode
      // In 'passthrough' without Shift, let xterm forward the right-button press to TUIs.
      if (mode === 'passthrough' && !e.shiftKey) return
      // In 'copy-paste' or 'menu' (or Shift+right-click), prevent xterm from sending a
      // right-click mouse sequence to TUIs or clearing the active text selection.
      e.preventDefault()
      e.stopPropagation()
      termRef.current?.focus()
    }

    const handleTerminalContextMenuCapture = (e: React.MouseEvent): void => {
      // Shift+right-click always opens Workhome's context menu regardless of mode.
      if (e.shiftKey) return
      const mode = useWorkbenchStore.getState().settings.terminalRightClickMode
      if (mode === 'menu') return
      // Stop Radix ContextMenuTrigger from opening the menu in copy-paste / passthrough modes.
      e.preventDefault()
      e.stopPropagation()
      if (mode === 'copy-paste') {
        const term = termRef.current
        if (term?.hasSelection()) {
          void copySelection()
        } else {
          void pasteClipboard()
        }
      }
      // In 'passthrough' mode, xterm already forwarded mousedown/mouseup to the TUI;
      // suppressing contextmenu keeps the browser/app menu out of the way.
    }

    return (
      <section
        ref={sectionRef}
        style={{
          backgroundColor: colorScheme.palette.background,
          color: colorScheme.palette.foreground
        }}
        className="relative flex h-full w-full flex-col overflow-hidden"
      >
        <ContextMenu.Root>
          <ContextMenu.Trigger asChild>
            <div
              ref={containerRef}
              onWheel={handleWheel}
              onMouseDownCapture={handleTerminalMouseDownCapture}
              onContextMenuCapture={handleTerminalContextMenuCapture}
              className="wb-xterm-host min-h-0 w-full flex-1 overflow-hidden"
              onMouseDown={() => termRef.current?.focus()}
            />
          </ContextMenu.Trigger>
          {searchOpen && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="wb-popover-in absolute top-2 right-3.5 z-20 flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)]/96 px-2 py-1 text-xs text-[var(--text-primary)] shadow-lg backdrop-blur-xs"
            >
              <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                placeholder={t('terminal.search.placeholder')}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    closeSearch()
                  } else if (e.key === 'Enter') {
                    e.preventDefault()
                    runTerminalSearch(searchQuery, e.shiftKey ? 'prev' : 'next', true)
                  }
                }}
                className="w-40 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              <span className="min-w-[38px] text-right font-mono text-[10.5px] text-[var(--text-muted)]">
                {searchMatches.length > 0 && searchMatchIdx >= 0
                  ? `${searchMatchIdx + 1}/${searchMatches.length}`
                  : searchQuery.trim()
                    ? t('terminal.search.noMatches')
                    : ''}
              </span>
              <button
                type="button"
                title={t('terminal.search.prev')}
                disabled={searchMatches.length === 0}
                onClick={() => runTerminalSearch(searchQuery, 'prev', true)}
                className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35"
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title={t('terminal.search.next')}
                disabled={searchMatches.length === 0}
                onClick={() => runTerminalSearch(searchQuery, 'next', true)}
                className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title={t('terminal.search.close')}
                onClick={closeSearch}
                className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <ContextMenu.Portal>
            <ContextMenu.Content className="z-50 w-max min-w-[184px] rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1 text-xs text-[var(--text-primary)] shadow-lg">
              <ContextMenu.Item
                onSelect={() => void onQuickFeed()}
                className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
              >
                <Send className="h-3.5 w-3.5 shrink-0 opacity-75" />
                <span>{t('terminal.menu.feed')}</span>
                <span className="ml-auto shrink-0 pl-3 font-mono text-[10px] text-[var(--text-muted)]">
                  Ctrl+↵
                </span>
              </ContextMenu.Item>
              <ContextMenu.Item
                onSelect={onOpenCompilePreview}
                className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
              >
                <Eye className="h-3.5 w-3.5 shrink-0 opacity-75" />
                <span>{t('terminal.menu.previewCompile')}</span>
              </ContextMenu.Item>
              <ContextMenu.Item
                onSelect={() => openSearch()}
                className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
              >
                <Search className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <span>{t('terminal.search.placeholder').replace(/\.\.\.$/, '')}</span>
                <span className="ml-auto shrink-0 pl-3 font-mono text-[10px] text-[var(--text-muted)]">
                  Ctrl+F
                </span>
              </ContextMenu.Item>
              <ContextMenu.Separator className="my-1 h-px bg-[var(--border-subtle)]" />
              <ContextMenu.Item
                onSelect={() => void copySelection()}
                className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
              >
                <Copy className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <span>{t('terminal.menu.copySelection')}</span>
                <span className="ml-auto shrink-0 pl-3 font-mono text-[10px] text-[var(--text-muted)]">
                  Ctrl+C
                </span>
              </ContextMenu.Item>
              <ContextMenu.Item
                onSelect={() => void pasteClipboard()}
                className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
              >
                <ClipboardPaste className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <span>{t('terminal.menu.paste')}</span>
                <span className="ml-auto shrink-0 pl-3 font-mono text-[10px] text-[var(--text-muted)]">
                  Ctrl+V
                </span>
              </ContextMenu.Item>
              <ContextMenu.Separator className="my-1 h-px bg-[var(--border-subtle)]" />
              <ContextMenu.Item
                onSelect={() => adjustFontSize(1)}
                className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
              >
                <Plus className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <span>{t('terminal.menu.increaseFont')}</span>
                <span className="ml-auto shrink-0 pl-3 font-mono text-[10px] text-[var(--text-muted)]">
                  {settings.terminalFontSize}px
                </span>
              </ContextMenu.Item>
              <ContextMenu.Item
                onSelect={() => adjustFontSize(-1)}
                className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
              >
                <Minus className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <span>{t('terminal.menu.decreaseFont')}</span>
              </ContextMenu.Item>
              <ContextMenu.Separator className="my-1 h-px bg-[var(--border-subtle)]" />
              <ContextMenu.Item
                onSelect={() => {
                  termRef.current?.clear()
                  termRef.current?.focus()
                }}
                className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
              >
                <Eraser className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <span>{t('terminal.menu.clear')}</span>
              </ContextMenu.Item>
              <ContextMenu.Item
                onSelect={() => void startSession(workspaceFolder)}
                className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
              >
                <RotateCw className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <span>{t('terminal.menu.restart')}</span>
              </ContextMenu.Item>
            </ContextMenu.Content>
          </ContextMenu.Portal>
        </ContextMenu.Root>
      </section>
    )
  }
)
