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
  Minus,
  Plus,
  RotateCw,
  Send
} from 'lucide-react'
import { useWorkbenchStore } from '@/store/workbenchStore'

export interface TerminalPaneHandle {
  feedText: (text: string, submit?: boolean) => void
  injectRaw: (text: string) => void
  restart: () => void
  focus: () => void
  fit: () => void
}

interface TerminalPaneProps {
  visible?: boolean
  onQuickFeed: () => Promise<void>
  onOpenCompilePreview: () => void
  onShellChange?: (shellName: string) => void
}

const TERMINAL_THEME_PAPER: ITheme = {
  background: '#1b1a18',
  foreground: '#e8e3d9',
  cursor: '#e8e3d9',
  cursorAccent: '#1b1a18',
  selectionBackground: '#4b453b',
  black: '#282622',
  red: '#d46b5c',
  green: '#84ad78',
  yellow: '#d8a657',
  blue: '#7b9ec2',
  magenta: '#b88ab4',
  cyan: '#72aba0',
  white: '#ddd7cb',
  brightBlack: '#6b655c',
  brightRed: '#e58374',
  brightGreen: '#9cc490',
  brightYellow: '#e8bc74',
  brightBlue: '#95b6d8',
  brightMagenta: '#cfa4cb',
  brightCyan: '#8cc2b7',
  brightWhite: '#f6f2ea'
}

const TERMINAL_THEME_GRAPHITE: ITheme = {
  background: '#121315',
  foreground: '#e2e5ea',
  cursor: '#e2e5ea',
  cursorAccent: '#121315',
  selectionBackground: '#353a44',
  black: '#1f2126',
  red: '#df6c62',
  green: '#7db683',
  yellow: '#ddb065',
  blue: '#79a4d6',
  magenta: '#bc8fd1',
  cyan: '#6eb5b5',
  white: '#d4d8e0',
  brightBlack: '#5f6572',
  brightRed: '#ef867c',
  brightGreen: '#95cb9b',
  brightYellow: '#ebc47f',
  brightBlue: '#94b9e6',
  brightMagenta: '#cfa7e2',
  brightCyan: '#89cbcb',
  brightWhite: '#f2f4f8'
}

export const TerminalPane = React.forwardRef<TerminalPaneHandle, TerminalPaneProps>(
  function TerminalPane(
    { visible = true, onQuickFeed, onOpenCompilePreview, onShellChange },
    ref
  ) {
    const workspaceFolder = useWorkbenchStore((s) => s.workspaceFolder)
    const theme = useWorkbenchStore((s) => s.theme)
    const settings = useWorkbenchStore((s) => s.settings)
    const updateSettings = useWorkbenchStore((s) => s.updateSettings)
    const showToast = useWorkbenchStore((s) => s.showToast)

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
          const exe = (res.shell.split(/[\\/]/).pop() ?? '终端').replace(/\.exe$/i, '')
          onShellChangeRef.current?.(exe)
          term.focus()
        } catch (err) {
          if (mySeq !== spawnSeqRef.current || !mountedRef.current) return
          const msg = err instanceof Error ? err.message : String(err)
          term.writeln(`\r\n\x1b[31m[终端启动失败] ${msg}\x1b[0m`)
        }
      },
      [safeFit]
    )

    const copySelection = React.useCallback(async () => {
      const term = termRef.current
      if (!term) return
      const sel = term.getSelection()
      if (!sel) return
      await navigator.clipboard.writeText(sel)
      term.clearSelection()
      showToast('已复制终端选中内容')
    }, [showToast])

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

    React.useImperativeHandle(
      ref,
      () => ({
        feedText: (text: string, submit = true) => {
          const sid = sessionIdRef.current
          if (!sid) {
            showToast('终端尚未启动，请右键重启终端')
            return
          }
          void window.workbench.ptyInjectCommand(sid, text, submit)
          termRef.current?.focus()
        },
        injectRaw: (text: string) => {
          const sid = sessionIdRef.current
          if (!sid) {
            showToast('终端尚未启动，请右键重启终端')
            return
          }
          void window.workbench.ptyWrite(sid, text)
          termRef.current?.focus()
        },
        restart: () => {
          void startSession(workspaceFolder)
        },
        focus: () => {
          termRef.current?.focus()
        },
        fit: safeFit
      }),
      [safeFit, showToast, startSession, workspaceFolder]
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
          addon.dispose()
          webglRef.current = null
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
        minimumContrastRatio: 1,
        scrollback: 6000,
        theme: s.theme === 'paper' ? TERMINAL_THEME_PAPER : TERMINAL_THEME_GRAPHITE
      })

      const fitAddon = new FitAddon()
      const unicode11 = new Unicode11Addon()
      const webLinks = new WebLinksAddon()
      term.loadAddon(fitAddon)
      term.loadAddon(unicode11)
      term.loadAddon(webLinks)
      term.unicode.activeVersion = '11'

      term.open(host)
      attachWebgl(term, s.settings.terminalUseWebgl)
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
          void navigator.clipboard.readText().then((txt) => {
            if (txt) term.paste(txt)
          })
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
          term.writeln(`\r\n\x1b[90m[终端会话已结束，退出码 ${ev.exitCode}]\x1b[0m`)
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
    }, [attachWebgl, safeFit])

    // Re-fit when this terminal tab becomes visible again
    React.useEffect(() => {
      if (!visible) return
      const t = setTimeout(() => {
        safeFit()
      }, 20)
      return () => clearTimeout(t)
    }, [visible, safeFit])

    // Live-sync theme & typography settings without restarting shell
    React.useEffect(() => {
      const term = termRef.current
      if (!term) return
      term.options.theme =
        theme === 'paper' ? TERMINAL_THEME_PAPER : TERMINAL_THEME_GRAPHITE
      term.options.fontFamily = settings.terminalFontFamily
      term.options.fontSize = settings.terminalFontSize
      term.options.lineHeight = settings.terminalLineHeight
      safeFit()
    }, [
      theme,
      settings.terminalFontFamily,
      settings.terminalFontSize,
      settings.terminalLineHeight,
      safeFit
    ])

    // Live-toggle WebGL renderer
    React.useEffect(() => {
      const term = termRef.current
      if (!term) return
      attachWebgl(term, settings.terminalUseWebgl)
      safeFit()
    }, [settings.terminalUseWebgl, attachWebgl, safeFit])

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

    return (
      <section className="flex h-full w-full flex-col bg-[var(--bg-terminal)] text-[#e8e3d9]">
        <ContextMenu.Root>
          <ContextMenu.Trigger asChild>
            <div
              ref={containerRef}
              onWheel={handleWheel}
              className="wb-xterm-host h-full w-full flex-1 overflow-hidden"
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
                <span>一键投喂画布</span>
                <span className="ml-auto shrink-0 pl-3 font-mono text-[10px] text-[var(--text-muted)]">
                  Ctrl+↵
                </span>
              </ContextMenu.Item>
              <ContextMenu.Item
                onSelect={onOpenCompilePreview}
                className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
              >
                <Eye className="h-3.5 w-3.5 shrink-0 opacity-75" />
                <span>预览编译 Markdown</span>
              </ContextMenu.Item>
              <ContextMenu.Separator className="my-1 h-px bg-[var(--border-subtle)]" />
              <ContextMenu.Item
                onSelect={() => void copySelection()}
                className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
              >
                <Copy className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <span>复制选中</span>
                <span className="ml-auto shrink-0 pl-3 font-mono text-[10px] text-[var(--text-muted)]">
                  Ctrl+C
                </span>
              </ContextMenu.Item>
              <ContextMenu.Item
                onSelect={() => void pasteClipboard()}
                className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
              >
                <ClipboardPaste className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <span>粘贴</span>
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
                <span>增大字号</span>
                <span className="ml-auto shrink-0 pl-3 font-mono text-[10px] text-[var(--text-muted)]">
                  {settings.terminalFontSize}px
                </span>
              </ContextMenu.Item>
              <ContextMenu.Item
                onSelect={() => adjustFontSize(-1)}
                className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
              >
                <Minus className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <span>减小字号</span>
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
                <span>清屏</span>
              </ContextMenu.Item>
              <ContextMenu.Item
                onSelect={() => void startSession(workspaceFolder)}
                className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
              >
                <RotateCw className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <span>重启终端</span>
              </ContextMenu.Item>
            </ContextMenu.Content>
          </ContextMenu.Portal>
        </ContextMenu.Root>
      </section>
    )
  }
)
