import * as React from 'react'
import { ReactFlowProvider } from '@xyflow/react'
import { PanelLeftOpen, PanelRightOpen } from 'lucide-react'
import { compileCanvasDiffToMarkdown, compileCanvasToMarkdown } from '@shared/compiler'
import type { FeedScopeMode } from '@shared/types'
import { getLocalizedInjectionTemplates } from '@shared/i18n'
import { useWorkbenchStore } from '@/store/workbenchStore'
import {
  formatDiffSummary,
  formatPathForPrompt,
  makeFedBaselineKey,
  resolveEffectiveFeedTerminalId,
  toCompileOptions
} from '@/lib/compileFeed'
import { STORAGE_KEYS, readLocalNumber, writeLocalNumber } from '@/lib/storage'
import { WorkspaceSidebar } from '@/components/WorkspaceSidebar'
import { CanvasView } from '@/components/CanvasView'
import { RightDock, type RightDockHandle } from '@/components/right-dock/RightDock'
import { CommandPalette } from '@/components/CommandPalette'
import { Button, Tooltip, TooltipProvider } from '@/components/ui/primitives'

const SettingsDialog = React.lazy(() =>
  import('@/components/SettingsDialog').then((m) => ({ default: m.SettingsDialog }))
)
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'

const SIDEBAR_WIDTH_KEY = STORAGE_KEYS.global.sidebarWidth
const RIGHT_DOCK_WIDTH_KEY = STORAGE_KEYS.global.rightDockWidth
const DEFAULT_SIDEBAR_WIDTH = 220
const DEFAULT_RIGHT_DOCK_WIDTH = 460
const FULLSCREEN_SNAP_MARGIN = 56

function readStoredPx(key: string, fallback: number, min: number, max: number): number {
  return Math.round(readLocalNumber(key, fallback, min, max))
}

export function App(): React.JSX.Element {
  const { t, locale } = useT()
  const theme = useWorkbenchStore((s) => s.theme)
  const sidebarOpen = useWorkbenchStore((s) => s.sidebarOpen)
  const rightDockOpen = useWorkbenchStore((s) => s.rightDockOpen)
  const rightDockMaximized = useWorkbenchStore((s) => s.rightDockMaximized)
  const setSidebarOpen = useWorkbenchStore((s) => s.setSidebarOpen)
  const setRightDockOpen = useWorkbenchStore((s) => s.setRightDockOpen)
  const setRightDockMaximized = useWorkbenchStore((s) => s.setRightDockMaximized)
  const toggleRightDockMaximized = useWorkbenchStore((s) => s.toggleRightDockMaximized)
  const setCommandPaletteOpen = useWorkbenchStore((s) => s.setCommandPaletteOpen)
  const settingsOpen = useWorkbenchStore((s) => s.settingsOpen)
  const setSettingsOpen = useWorkbenchStore((s) => s.setSettingsOpen)
  const initWorkspace = useWorkbenchStore((s) => s.initWorkspace)
  const handleExternalFsChange = useWorkbenchStore((s) => s.handleExternalFsChange)
  const loadAppMeta = useWorkbenchStore((s) => s.loadAppMeta)
  const setUpdateDownloadProgress = useWorkbenchStore((s) => s.setUpdateDownloadProgress)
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
  const dockOnRight = settings.dockSide !== 'left'

  const [sidebarWidth, setSidebarWidth] = React.useState<number>(() =>
    readStoredPx(SIDEBAR_WIDTH_KEY, DEFAULT_SIDEBAR_WIDTH, 168, 340)
  )
  const [rightDockWidth, setRightDockWidth] = React.useState<number>(() =>
    readStoredPx(RIGHT_DOCK_WIDTH_KEY, DEFAULT_RIGHT_DOCK_WIDTH, 280, 2400)
  )
  const [draggingHandle, setDraggingHandle] = React.useState<'sidebar' | 'rightDock' | null>(null)

  React.useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
  }, [theme])

  React.useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  React.useEffect(() => {
    void initWorkspace()
    void loadAppMeta()
  }, [initWorkspace, loadAppMeta])

  React.useEffect(() => {
    return window.workbench.onWorkspaceExternalChange((event) => {
      void handleExternalFsChange(event)
    })
  }, [handleExternalFsChange])

  React.useEffect(() => {
    return window.workbench.onUpdateDownloadProgress((event) => {
      setUpdateDownloadProgress(event)
    })
  }, [setUpdateDownloadProgress])

  React.useEffect(() => {
    const onResize = (): void => {
      const maxRight = Math.max(280, window.innerWidth)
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
      const initialRight = rightDockMaximized ? window.innerWidth : rightDockWidth

      const onMove = (e: PointerEvent): void => {
        const dx = e.clientX - startX
        if (which === 'sidebar') {
          const maxSide = Math.min(340, Math.floor(window.innerWidth * 0.36))
          const delta = dockOnRight ? dx : -dx
          const next = Math.max(168, Math.min(maxSide, initialSidebar + delta))
          setSidebarWidth(next)
          writeLocalNumber(SIDEBAR_WIDTH_KEY, Math.round(next))
        } else {
          const delta = dockOnRight ? -dx : dx
          const rawNext = initialRight + delta
          if (rawNext >= window.innerWidth - FULLSCREEN_SNAP_MARGIN) {
            setRightDockMaximized(true)
            return
          }
          if (useWorkbenchStore.getState().rightDockMaximized) {
            setRightDockMaximized(false)
          }
          const next = Math.max(280, Math.min(window.innerWidth, rawNext))
          setRightDockWidth(next)
          writeLocalNumber(RIGHT_DOCK_WIDTH_KEY, Math.round(next))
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
    [dockOnRight, rightDockMaximized, rightDockWidth, setRightDockMaximized, sidebarWidth]
  )

  const handleQuickFeed = React.useCallback(
    async (scopeOverride?: FeedScopeMode) => {
      if (!workspaceFolder) {
        showToast(t('app.toast.noWorkspace'))
        return
      }
      try {
        await flushSaveNow()
        const state = useWorkbenchStore.getState()
        const curSettings = state.settings
        const scope = scopeOverride ?? curSettings.feedScopeMode
        const activePath = state.activeCanvasPath
        if (!activePath) {
          showToast(t('app.toast.noCanvas'))
          return
        }
        const rawDoc = getCurrentRawDoc()
        const targetTerminalId = resolveEffectiveFeedTerminalId(state)
        const baselineKey = makeFedBaselineKey(activePath, targetTerminalId)
        const templates = getLocalizedInjectionTemplates(locale)
        const templateStr =
          curSettings.injectionTemplateId === 'custom'
            ? curSettings.customInjectionTemplate || t('feed.defaultCustomTemplate')
            : (templates.find((tpl) => tpl.id === curSettings.injectionTemplateId) ??
              templates[0]
            ).template
        const hasSubCanvasLinks = rawDoc.nodes.some(
          (n) =>
            n.type === 'file' &&
            typeof n.file === 'string' &&
            n.file.trim().toLowerCase().endsWith('.canvas')
        )
        const subCanvases =
          hasSubCanvasLinks && activePath && window.workbench.loadSubCanvasBundle
            ? await window.workbench.loadSubCanvasBundle(activePath, rawDoc).catch(() => undefined)
            : undefined
        const compileBaseDir =
          workspaceFolder ||
          (activePath
            ? activePath.slice(0, Math.max(activePath.lastIndexOf('/'), activePath.lastIndexOf('\\')))
            : '')
        const compileOptions = {
          ...toCompileOptions(curSettings, activeCanvasName),
          ...(subCanvases ? { subCanvases } : {}),
          ...(compileBaseDir ? { baseDir: compileBaseDir } : {})
        }

        const writeAndFeed = async (
          markdown: string,
          toastText: string,
          variant: FeedScopeMode = 'full'
        ): Promise<{ fed: boolean; tabId: string | null }> => {
          const written = await window.workbench.writeCompiledMarkdown(
            workspaceFolder,
            activeCanvasName || t('app.untitledCanvas'),
            markdown,
            variant
          )
          const formattedAbs = formatPathForPrompt(written.latestPath)
          const cmdText = templateStr
            .replaceAll('{abs}', formattedAbs)
            .replaceAll('{rel}', written.latestRelPath)
          setRightDockOpen(true)
          const res = rightDockRef.current?.feedText(
            cmdText,
            curSettings.autoSubmitOnFeed,
            targetTerminalId
          ) ?? { fed: false, tabId: null }
          // Only confirm when the text really landed in an existing terminal,
          // so the "new terminal created" toast is never overwritten.
          if (res.fed) showToast(toastText.replaceAll('{rel}', written.latestRelPath))
          return res
        }

        if (scope === 'selected') {
          const selectedIds = state.nodes.filter((n) => n.selected).map((n) => n.id)
          if (selectedIds.length === 0) {
            showToast(t('app.toast.selectCardsFirst'))
            return
          }
          const compiled = compileCanvasToMarkdown(rawDoc, {
            ...compileOptions,
            selectedNodeIds: selectedIds
          })
          const res = await writeAndFeed(
            compiled.markdown,
            t('app.toast.fedSelected', { count: selectedIds.length, rel: '{rel}' }),
            'selected'
          )
          if (res.fed) state.recordFedDoc(activePath, rawDoc, res.tabId, subCanvases)
          return
        }

        if (scope === 'diff') {
          const prevDoc = baselineKey ? state.lastFedDocByCanvas[baselineKey] : undefined
          const prevSubCanvases = baselineKey
            ? state.lastFedSubCanvasesByCanvas[baselineKey]
            : undefined
          if (!prevDoc) {
            const compiled = compileCanvasToMarkdown(rawDoc, compileOptions)
            const res = await writeAndFeed(
              compiled.markdown,
              t('app.toast.firstFeedBaseline', { rel: '{rel}' }),
              'full'
            )
            if (res.fed) state.recordFedDoc(activePath, rawDoc, res.tabId, subCanvases)
            return
          }
          const diff = compileCanvasDiffToMarkdown(prevDoc, rawDoc, {
            ...compileOptions,
            ...(prevSubCanvases ? { prevSubCanvases } : {})
          })
          if (!diff.hasChanges) {
            showToast(t('app.toast.noCanvasChanges'))
            return
          }
          const res = await writeAndFeed(
            diff.markdown,
            t('app.toast.diffFeed', { summary: formatDiffSummary(t, diff), rel: '{rel}' }),
            'diff'
          )
          if (res.fed) state.recordFedDoc(activePath, rawDoc, res.tabId, subCanvases)
          return
        }

        const compiled = compileCanvasToMarkdown(rawDoc, compileOptions)
        const res = await writeAndFeed(
          compiled.markdown,
          t('app.toast.feedFull', { rel: '{rel}' }),
          'full'
        )
        if (res.fed) state.recordFedDoc(activePath, rawDoc, res.tabId, subCanvases)
      } catch (err) {
        showToast(
          t('app.toast.feedFailed', {
            message: err instanceof Error ? err.message : String(err)
          })
        )
      }
    },
    [
      activeCanvasName,
      flushSaveNow,
      getCurrentRawDoc,
      locale,
      setRightDockOpen,
      showToast,
      t,
      workspaceFolder
    ]
  )

  const handleDirectInject = React.useCallback(
    (markdown: string) => {
      try {
        const compact = markdown
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .join(' | ')
        const targetTerminalId = resolveEffectiveFeedTerminalId(useWorkbenchStore.getState())
        setRightDockOpen(true)
        const res = rightDockRef.current?.feedText(compact, false, targetTerminalId) ?? {
          fed: false,
          tabId: null
        }
        if (res.fed) showToast(t('app.toast.directInjected'))
      } catch (err) {
        showToast(
          t('app.toast.feedFailed', {
            message: err instanceof Error ? err.message : String(err)
          })
        )
      }
    },
    [setRightDockOpen, showToast, t]
  )

  // Global shortcuts: Ctrl+K, Ctrl+B (sidebar), Ctrl+J (dock), Ctrl+Shift+J (dock fullscreen), Ctrl+,, Ctrl+Enter, Ctrl+S, Ctrl+Z/Y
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
      } else if (key === 'j' && e.shiftKey) {
        e.preventDefault()
        toggleRightDockMaximized()
      } else if (key === 'j') {
        e.preventDefault()
        setRightDockOpen(!useWorkbenchStore.getState().rightDockOpen)
      } else if (key === 's') {
        e.preventDefault()
        void flushSaveNow()
        showToast(t('app.toast.canvasSaved'))
      } else if (e.key === 'Enter') {
        // Never steal Worker B terminal composer Ctrl+Enter
        if (Boolean(target?.closest('.wb-terminal-composer'))) return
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
    toggleRightDockMaximized,
    undo
  ])

  const effectiveDockPx = rightDockOpen && !rightDockMaximized ? rightDockWidth : 0
  const effectiveSidebarPx = sidebarOpen && !(rightDockOpen && rightDockMaximized) ? sidebarWidth : 0
  const canvasInsetLeft = dockOnRight ? effectiveSidebarPx : effectiveDockPx
  const canvasInsetRight = dockOnRight ? effectiveDockPx : effectiveSidebarPx

  const sidebarHiddenTransform = dockOnRight ? '-translate-x-full' : 'translate-x-full'
  const dockHiddenTransform = dockOnRight ? 'translate-x-full' : '-translate-x-full'

  return (
    <TooltipProvider>
      <ReactFlowProvider>
        <main className="relative h-screen w-screen overflow-hidden bg-[var(--bg-app)]">
          {/* Layer 0: Permanent 100% × 100% infinite canvas — zero resize/reflow jitter */}
          <div className="absolute inset-0 z-0 h-full w-full overflow-hidden">
            <CanvasView
              onQuickFeed={handleQuickFeed}
              insetLeft={canvasInsetLeft}
              insetRight={canvasInsetRight}
            />
          </div>

          {/* Floating re-open buttons on Layer 1 when panels are collapsed */}
          {!sidebarOpen && !(rightDockOpen && rightDockMaximized) && (
            <div
              className={cn(
                'wb-popover-in absolute top-2 z-20',
                dockOnRight ? 'left-2' : 'right-2'
              )}
            >
              <Tooltip content={t('app.tip.expandSidebar')} side={dockOnRight ? 'right' : 'left'}>
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => setSidebarOpen(true)}
                  className="h-6.5 w-6.5 bg-[var(--bg-card)]/95 shadow-xs transition-transform duration-150 active:scale-95"
                  aria-label={t('app.aria.expandSidebar')}
                >
                  {dockOnRight ? (
                    <PanelLeftOpen className="h-3.5 w-3.5" />
                  ) : (
                    <PanelRightOpen className="h-3.5 w-3.5" />
                  )}
                </Button>
              </Tooltip>
            </div>
          )}

          {!rightDockOpen && (
            <div
              className={cn(
                'wb-popover-in absolute top-2 z-20',
                dockOnRight ? 'right-2' : 'left-2'
              )}
            >
              <Tooltip content={t('app.tip.expandDock')} side={dockOnRight ? 'left' : 'right'}>
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => setRightDockOpen(true)}
                  className="h-6.5 w-6.5 bg-[var(--bg-card)]/95 shadow-xs transition-transform duration-150 active:scale-95"
                  aria-label={t('app.aria.expandDock')}
                >
                  {dockOnRight ? (
                    <PanelRightOpen className="h-3.5 w-3.5" />
                  ) : (
                    <PanelLeftOpen className="h-3.5 w-3.5" />
                  )}
                </Button>
              </Tooltip>
            </div>
          )}

          {/* Layer 1A: Floating Workspace Sidebar overlay */}
          <div
            style={{ width: `${sidebarWidth}px` }}
            className={cn(
              'absolute top-0 bottom-0 z-20 h-full',
              dockOnRight
                ? 'left-0 shadow-[2px_0_12px_rgba(0,0,0,0.06)]'
                : 'right-0 shadow-[-2px_0_12px_rgba(0,0,0,0.06)]',
              draggingHandle === 'sidebar'
                ? ''
                : 'transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
              sidebarOpen ? 'translate-x-0 opacity-100' : cn(sidebarHiddenTransform, 'pointer-events-none opacity-0')
            )}
          >
            <WorkspaceSidebar side={dockOnRight ? 'left' : 'right'} />

            {sidebarOpen && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label={t('app.aria.resizeSidebar')}
                onPointerDown={(e) => startDrag('sidebar', e)}
                onDoubleClick={() => {
                  setSidebarWidth(DEFAULT_SIDEBAR_WIDTH)
                  writeLocalNumber(SIDEBAR_WIDTH_KEY, DEFAULT_SIDEBAR_WIDTH)
                }}
                className={cn(
                  'absolute top-0 bottom-0 z-30 w-[5px] cursor-col-resize bg-transparent transition-colors hover:bg-[var(--border-strong)]/70',
                  dockOnRight ? '-right-[2px]' : '-left-[2px]'
                )}
              />
            )}
          </div>

          {/* Layer 1B: Floating Multi-Tab Work Dock overlay (draggable up to 100% fullscreen) */}
          <div
            style={{
              width: rightDockMaximized ? '100%' : `${rightDockWidth}px`
            }}
            className={cn(
              'absolute top-0 bottom-0 z-30 h-full',
              dockOnRight ? 'right-0' : 'left-0',
              !rightDockMaximized &&
                (dockOnRight
                  ? 'border-l border-[var(--border-subtle)] shadow-[-4px_0_18px_rgba(0,0,0,0.09)]'
                  : 'border-r border-[var(--border-subtle)] shadow-[4px_0_18px_rgba(0,0,0,0.09)]'),
              draggingHandle === 'rightDock'
                ? ''
                : 'transition-[width,transform,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
              rightDockOpen ? 'translate-x-0 opacity-100' : cn(dockHiddenTransform, 'pointer-events-none opacity-0')
            )}
          >
            {rightDockOpen && !rightDockMaximized && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label={t('app.aria.resizeDock')}
                onPointerDown={(e) => startDrag('rightDock', e)}
                onDoubleClick={() => {
                  setRightDockWidth(DEFAULT_RIGHT_DOCK_WIDTH)
                  writeLocalNumber(RIGHT_DOCK_WIDTH_KEY, DEFAULT_RIGHT_DOCK_WIDTH)
                }}
                className={cn(
                  'absolute top-0 bottom-0 z-40 w-[5px] cursor-col-resize bg-transparent transition-colors hover:bg-[var(--border-strong)]/80',
                  dockOnRight ? '-left-[2px]' : '-right-[2px]'
                )}
              />
            )}

            <RightDock
              ref={rightDockRef}
              side={dockOnRight ? 'right' : 'left'}
              onQuickFeed={handleQuickFeed}
              onDirectInject={handleDirectInject}
            />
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

          {settingsOpen && (
            <React.Suspense fallback={null}>
              <SettingsDialog />
            </React.Suspense>
          )}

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
