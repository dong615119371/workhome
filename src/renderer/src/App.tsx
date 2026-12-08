import * as React from 'react'
import { ReactFlowProvider } from '@xyflow/react'
import { PanelLeftOpen, PanelRightOpen } from 'lucide-react'
import { compileCanvasToMarkdown } from '@shared/compiler'
import { DEFAULT_INJECTION_TEMPLATES } from '@shared/types'
import { useWorkbenchStore } from '@/store/workbenchStore'
import { WorkspaceSidebar } from '@/components/WorkspaceSidebar'
import { CanvasView } from '@/components/CanvasView'
import { RightDock, type RightDockHandle } from '@/components/right-dock/RightDock'
import { CommandPalette } from '@/components/CommandPalette'
import { SettingsDialog } from '@/components/SettingsDialog'
import { Button, Tooltip, TooltipProvider } from '@/components/ui/primitives'

const SIDEBAR_WIDTH_KEY = 'wb-sidebar-width-px'
const RIGHT_DOCK_WIDTH_KEY = 'wb-terminal-width-px'
const DEFAULT_SIDEBAR_WIDTH = 220
const DEFAULT_RIGHT_DOCK_WIDTH = 440

function readStoredPx(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = Number(localStorage.getItem(key))
    if (Number.isFinite(raw) && raw >= min && raw <= max) return Math.round(raw)
  } catch {
    // ignore
  }
  return fallback
}

export function App(): React.JSX.Element {
  const theme = useWorkbenchStore((s) => s.theme)
  const sidebarOpen = useWorkbenchStore((s) => s.sidebarOpen)
  const rightDockOpen = useWorkbenchStore((s) => s.rightDockOpen)
  const setSidebarOpen = useWorkbenchStore((s) => s.setSidebarOpen)
  const setRightDockOpen = useWorkbenchStore((s) => s.setRightDockOpen)
  const setCommandPaletteOpen = useWorkbenchStore((s) => s.setCommandPaletteOpen)
  const setSettingsOpen = useWorkbenchStore((s) => s.setSettingsOpen)
  const initWorkspace = useWorkbenchStore((s) => s.initWorkspace)
  const handleExternalFsChange = useWorkbenchStore((s) => s.handleExternalFsChange)
  const workspaceFolder = useWorkbenchStore((s) => s.workspaceFolder)
  const activeCanvasName = useWorkbenchStore((s) => s.activeCanvasName)
  const settings = useWorkbenchStore((s) => s.settings)
  const getCurrentRawDoc = useWorkbenchStore((s) => s.getCurrentRawDoc)
  const flushSaveNow = useWorkbenchStore((s) => s.flushSaveNow)
  const addCardAt = useWorkbenchStore((s) => s.addCardAt)
  const undo = useWorkbenchStore((s) => s.undo)
  const redo = useWorkbenchStore((s) => s.redo)
  const showToast = useWorkbenchStore((s) => s.showToast)
  const lastToast = useWorkbenchStore((s) => s.lastToast)

  const rightDockRef = React.useRef<RightDockHandle>(null)

  const [sidebarWidth, setSidebarWidth] = React.useState<number>(() =>
    readStoredPx(SIDEBAR_WIDTH_KEY, DEFAULT_SIDEBAR_WIDTH, 168, 340)
  )
  const [rightDockWidth, setRightDockWidth] = React.useState<number>(() =>
    readStoredPx(RIGHT_DOCK_WIDTH_KEY, DEFAULT_RIGHT_DOCK_WIDTH, 280, 960)
  )
  const [draggingHandle, setDraggingHandle] = React.useState<'sidebar' | 'rightDock' | null>(null)

  React.useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
  }, [theme])

  React.useEffect(() => {
    void initWorkspace()
  }, [initWorkspace])

  React.useEffect(() => {
    return window.workbench.onWorkspaceExternalChange((event) => {
      void handleExternalFsChange(event)
    })
  }, [handleExternalFsChange])

  React.useEffect(() => {
    const onResize = (): void => {
      const maxRight = Math.max(280, Math.floor(window.innerWidth * 0.65))
      setRightDockWidth((prev) => (prev > maxRight ? maxRight : prev))
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const startDrag = React.useCallback(
    (which: 'sidebar' | 'rightDock', startEvent: React.PointerEvent) => {
      startEvent.preventDefault()
      setDraggingHandle(which)
      const startX = startEvent.clientX
      const initialSidebar = sidebarWidth
      const initialRight = rightDockWidth

      const onMove = (e: PointerEvent): void => {
        const dx = e.clientX - startX
        if (which === 'sidebar') {
          const maxSide = Math.min(340, Math.floor(window.innerWidth * 0.32))
          const next = Math.max(168, Math.min(maxSide, initialSidebar + dx))
          setSidebarWidth(next)
          try {
            localStorage.setItem(SIDEBAR_WIDTH_KEY, String(Math.round(next)))
          } catch {
            // ignore
          }
        } else {
          const maxRight = Math.max(280, Math.floor(window.innerWidth - 320))
          const next = Math.max(280, Math.min(maxRight, initialRight - dx))
          setRightDockWidth(next)
          try {
            localStorage.setItem(RIGHT_DOCK_WIDTH_KEY, String(Math.round(next)))
          } catch {
            // ignore
          }
        }
      }

      const onUp = (): void => {
        setDraggingHandle(null)
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    },
    [rightDockWidth, sidebarWidth]
  )

  const handleQuickFeed = React.useCallback(async () => {
    if (!workspaceFolder) {
      showToast('尚未打开工作区目录')
      return
    }
    await flushSaveNow()
    const curSettings = useWorkbenchStore.getState().settings
    const compiled = compileCanvasToMarkdown(getCurrentRawDoc(), {
      canvasName: activeCanvasName,
      mode: curSettings.compileMode,
      maxBodyChars: curSettings.maxBodyChars
    })
    const written = await window.workbench.writeCompiledMarkdown(
      workspaceFolder,
      activeCanvasName || '画布',
      compiled.markdown
    )
    const templateStr =
      curSettings.injectionTemplateId === 'custom'
        ? curSettings.customInjectionTemplate || '{rel}'
        : (
            DEFAULT_INJECTION_TEMPLATES.find((t) => t.id === curSettings.injectionTemplateId) ??
            DEFAULT_INJECTION_TEMPLATES[0]
          ).template
    const cmdText = templateStr.replaceAll('{rel}', written.latestRelPath)
    setRightDockOpen(true)
    rightDockRef.current?.feedText(cmdText, curSettings.autoSubmitOnFeed)
    showToast(`已写入 ${written.latestRelPath} 并投喂终端`)
  }, [activeCanvasName, flushSaveNow, getCurrentRawDoc, setRightDockOpen, showToast, workspaceFolder])

  const handleDirectInject = React.useCallback(
    (markdown: string) => {
      const compact = markdown
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .join(' | ')
      setRightDockOpen(true)
      rightDockRef.current?.feedText(compact, false)
      showToast('已将编译摘要直接注入终端（未自动回车）')
    },
    [setRightDockOpen, showToast]
  )

  // Global keyboard shortcuts: Ctrl+K, Ctrl+B (left), Ctrl+J (right), Ctrl+,, Ctrl+Enter, Ctrl+S, Ctrl+Z/Y
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const mod = e.ctrlKey || e.metaKey
      if (!mod) return
      const key = e.key.toLowerCase()
      const target = e.target as HTMLElement | null
      const inEditable =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        Boolean(target?.closest('.wb-xterm-host'))

      if (key === 'k') {
        e.preventDefault()
        setCommandPaletteOpen(true)
      } else if (key === ',') {
        e.preventDefault()
        setSettingsOpen(true)
      } else if (key === 'b') {
        e.preventDefault()
        setSidebarOpen(!useWorkbenchStore.getState().sidebarOpen)
      } else if (key === 'j') {
        e.preventDefault()
        setRightDockOpen(!useWorkbenchStore.getState().rightDockOpen)
      } else if (key === 's') {
        e.preventDefault()
        void flushSaveNow()
        showToast('画布已保存')
      } else if (e.key === 'Enter') {
        e.preventDefault()
        void handleQuickFeed()
      } else if (!inEditable && key === 'z' && !e.shiftKey) {
        e.preventDefault()
        undo()
      } else if (!inEditable && (key === 'y' || (key === 'z' && e.shiftKey))) {
        e.preventDefault()
        redo()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    flushSaveNow,
    handleQuickFeed,
    redo,
    setCommandPaletteOpen,
    setRightDockOpen,
    setSettingsOpen,
    setSidebarOpen,
    showToast,
    undo
  ])

  void settings

  return (
    <TooltipProvider>
      <ReactFlowProvider>
        <main className="relative flex h-screen w-screen overflow-hidden bg-[var(--bg-app)]">
          {/* Independent left sidebar with smooth slide/width transition (disabled while dragging) */}
          <div
            style={{ width: sidebarOpen ? `${sidebarWidth}px` : 0 }}
            className={
              draggingHandle === 'sidebar'
                ? 'h-full shrink-0 overflow-hidden'
                : sidebarOpen
                  ? 'h-full shrink-0 overflow-hidden opacity-100 transition-[width,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]'
                  : 'pointer-events-none h-full shrink-0 overflow-hidden opacity-0 transition-[width,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]'
            }
          >
            <div style={{ width: `${sidebarWidth}px` }} className="h-full">
              <WorkspaceSidebar />
            </div>
          </div>

          {sidebarOpen && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="调整侧边栏宽度"
              onPointerDown={(e) => startDrag('sidebar', e)}
              onDoubleClick={() => {
                setSidebarWidth(DEFAULT_SIDEBAR_WIDTH)
                try {
                  localStorage.setItem(SIDEBAR_WIDTH_KEY, String(DEFAULT_SIDEBAR_WIDTH))
                } catch {
                  // ignore
                }
              }}
              className="relative z-10 -mx-[1px] w-[3px] shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-[var(--border-strong)]"
            />
          )}

          {/* Center infinite canvas */}
          <div className="relative h-full min-w-0 flex-1 overflow-hidden">
            {!sidebarOpen && (
              <div className="wb-popover-in absolute top-2 left-2 z-20">
                <Tooltip content="展开画布侧边栏 (Ctrl+B)" side="right">
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={() => setSidebarOpen(true)}
                    className="h-6.5 w-6.5 bg-[var(--bg-card)]/90 shadow-xs transition-transform duration-150 active:scale-95"
                    aria-label="展开左侧边栏"
                  >
                    <PanelLeftOpen className="h-3.5 w-3.5" />
                  </Button>
                </Tooltip>
              </div>
            )}

            {!rightDockOpen && (
              <div className="wb-popover-in absolute top-2 right-2 z-20">
                <Tooltip content="展开右边栏 (Ctrl+J)" side="left">
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={() => setRightDockOpen(true)}
                    className="h-6.5 w-6.5 bg-[var(--bg-card)]/90 shadow-xs transition-transform duration-150 active:scale-95"
                    aria-label="展开右边栏"
                  >
                    <PanelRightOpen className="h-3.5 w-3.5" />
                  </Button>
                </Tooltip>
              </div>
            )}

            <CanvasView onQuickFeed={handleQuickFeed} />
          </div>

          {/* Stable splitter between canvas & right dock */}
          {rightDockOpen && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="调整右边栏宽度"
              onPointerDown={(e) => startDrag('rightDock', e)}
              onDoubleClick={() => {
                setRightDockWidth(DEFAULT_RIGHT_DOCK_WIDTH)
                try {
                  localStorage.setItem(RIGHT_DOCK_WIDTH_KEY, String(DEFAULT_RIGHT_DOCK_WIDTH))
                } catch {
                  // ignore
                }
              }}
              className="relative z-10 -mx-[1px] w-[3px] shrink-0 cursor-col-resize bg-[var(--border-subtle)] transition-colors hover:bg-[var(--border-strong)]"
            />
          )}

          {/* Right multi-tab dock: kept mounted when collapsed so terminals/browser stay alive */}
          <div
            style={{ width: rightDockOpen ? `${rightDockWidth}px` : 0 }}
            className={
              draggingHandle === 'rightDock'
                ? 'h-full shrink-0 overflow-hidden'
                : rightDockOpen
                  ? 'h-full shrink-0 overflow-hidden opacity-100 transition-[width,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]'
                  : 'pointer-events-none h-full shrink-0 overflow-hidden opacity-0 transition-[width,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]'
            }
          >
            <div style={{ width: `${rightDockWidth}px` }} className="h-full">
              <RightDock
                ref={rightDockRef}
                onQuickFeed={handleQuickFeed}
                onDirectInject={handleDirectInject}
              />
            </div>
          </div>

          {/* Transparent overlay while dragging splitters so xterm/webview don't swallow pointer */}
          {draggingHandle && <div className="fixed inset-0 z-50 cursor-col-resize" />}

          <CommandPalette
            onQuickFeed={handleQuickFeed}
            onRestartTerminal={() => rightDockRef.current?.restartActiveTerminal()}
            onNewCardCenter={() =>
              addCardAt(260 + Math.random() * 80, 180 + Math.random() * 60)
            }
          />

          <SettingsDialog />

          {lastToast && (
            <div className="wb-toast-in pointer-events-none fixed bottom-14 left-1/2 z-50 -translate-x-1/2 rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs whitespace-nowrap text-[var(--text-primary)] shadow-md">
              {lastToast}
            </div>
          )}
        </main>
      </ReactFlowProvider>
    </TooltipProvider>
  )
}
