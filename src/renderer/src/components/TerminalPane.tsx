import * as React from 'react'
import * as ContextMenu from '@radix-ui/react-context-menu'
import { Terminal, type ITheme } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { WebglAddon } from '@xterm/addon-webgl'
import { WebLinksAddon } from '@xterm/addon-web-links'
import {
  ClipboardPaste,
  Copy,
  Eraser,
  Eye,
  Keyboard,
  Minus,
  Plus,
  RotateCw,
  Send
} from 'lucide-react'
import { getTerminalColorScheme } from '@shared/terminalThemes'
import { useWorkbenchStore } from '@/store/workbenchStore'
import { useTerminalDraftStore } from '@/store/terminalDraftStore'
import { TerminalComposer } from '@/components/TerminalComposer'
import {
  classifyGlobalTerminalKey,
  isInsideTerminalInput,
  isNonTerminalEditable
} from '@/lib/terminalFocus'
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
}

export const TerminalPane = React.forwardRef<TerminalPaneHandle, TerminalPaneProps>(
  function TerminalPane(
    { tabId, visible = true, onQuickFeed, onOpenCompilePreview, onShellChange },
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
    const submitTimersRef = React.useRef<Set<ReturnType<typeof setTimeout>>>(new Set())
    const onShellChangeRef = React.useRef(onShellChange)
    onShellChangeRef.current = onShellChange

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
          const exe = (res.shell.split(/[\\/]/).pop() ?? t('terminal.defaultName')).replace(
            /\.exe$/i,
            ''
          )
          onShellChangeRef.current?.(exe)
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

    /** Insert composer text into the terminal input line without submitting. */
    const stageText = React.useCallback(
      (text: string): boolean => {
        if (!text.trim()) return false
        const term = termRef.current
        if (!term) return false
        if (!sessionIdRef.current) {
          showToast(t('terminal.notStarted'))
          return false
        }
        // `paste()` uses bracketed paste when the TUI enables it, so multi-line
        // text lands intact instead of triggering accidental submits.
        term.paste(text)
        return true
      },
      [showToast, t]
    )

    /** Insert composer text and submit with a delayed `\r` for TUI agents. */
    const sendComposedText = React.useCallback(
      (text: string): boolean => {
        if (!text.trim()) return false
        const term = termRef.current
        if (!term) return false
        if (!sessionIdRef.current) {
          showToast(t('terminal.notStarted'))
          return false
        }
        term.paste(text)
        // Track every pending submit timer so overlapping sends never cancel
        // an earlier `\r`, and unmount clears all of them.
        const timer = setTimeout(() => {
          submitTimersRef.current.delete(timer)
          const liveSid = sessionIdRef.current
          if (liveSid) void window.workbench.ptyWrite(liveSid, '\r')
        }, 100)
        submitTimersRef.current.add(timer)
        return true
      },
      [showToast, t]
    )

    const adjustFontSize = React.useCallback(
      (delta: number) => {
        const cur = useWorkbenchStore.getState().settings.terminalFontSize
        const next = Math.max(11, Math.min(20, Math.round((cur + delta) * 2) / 2))
        updateSettings({ terminalFontSize: next })
      },
      [updateSettings]
    )

    const focusPreferredInput = React.useCallback(
      (opts?: { allowWhenCanvasSelected?: boolean }): 'composer' | 'xterm' | null => {
        const s = useWorkbenchStore.getState()
        if (s.settingsOpen || s.commandPaletteOpen || s.subCanvasDialogTarget) return null
        if (document.querySelector('[role="dialog"], [role="menu"]')) return null
        const active = document.activeElement as HTMLElement | null
        if (isNonTerminalEditable(active)) return null
        if (!opts?.allowWhenCanvasSelected) {
          const hasSelection =
            s.nodes.some((n) => n.selected) || s.edges.some((ed) => ed.selected)
          if (hasSelection) return null
        }
        const composerTextarea = sectionRef.current?.querySelector<HTMLTextAreaElement>(
          'textarea:not(.xterm-helper-textarea)'
        )
        if (composerTextarea && composerTextarea.offsetParent !== null) {
          composerTextarea.focus()
          return 'composer'
        }
        if (termRef.current) {
          termRef.current.focus()
          return 'xterm'
        }
        return null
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

      term.attachCustomKeyEventHandler((ev) => {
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
        const sid = sessionIdRef.current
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
        for (const timer of submitTimersRef.current) clearTimeout(timer)
        submitTimersRef.current.clear()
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

        const focusedTarget = focusPreferredInput({ allowWhenCanvasSelected: true })
        if (!focusedTarget) return

        if (action.kind === 'focus-only') {
          return
        }

        if (focusedTarget === 'composer') {
          if (action.kind === 'text') {
            e.preventDefault()
            const prev = useTerminalDraftStore.getState().drafts[tabId] ?? ''
            useTerminalDraftStore.getState().setDraft(tabId, prev + action.text)
          } else if (action.kind === 'pty-sequence' && action.composerEditable === 'backspace') {
            e.preventDefault()
            const prev = useTerminalDraftStore.getState().drafts[tabId] ?? ''
            if (prev.length > 0) {
              useTerminalDraftStore.getState().setDraft(tabId, prev.slice(0, -1))
            }
          }
          return
        }

        const sid = sessionIdRef.current
        if (!sid) return
        if (action.kind === 'text') {
          e.preventDefault()
          void window.workbench.ptyWrite(sid, action.text)
        } else if (action.kind === 'pty-sequence') {
          e.preventDefault()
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
    }, [visible, tabId, focusPreferredInput])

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
              <ContextMenu.Separator className="my-1 h-px bg-[var(--border-subtle)]" />
              <ContextMenu.Item
                onSelect={() =>
                  updateSettings({
                    terminalComposerEnabled: !settings.terminalComposerEnabled
                  })
                }
                className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
              >
                <Keyboard className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <span>
                  {settings.terminalComposerEnabled
                    ? t('terminal.menu.hideComposer')
                    : t('terminal.menu.showComposer')}
                </span>
              </ContextMenu.Item>
            </ContextMenu.Content>
          </ContextMenu.Portal>
        </ContextMenu.Root>
        {settings.terminalComposerEnabled && (
          <TerminalComposer
            tabId={tabId}
            boundsRef={sectionRef}
            onStage={stageText}
            onSend={sendComposedText}
          />
        )}
      </section>
    )
  }
)
