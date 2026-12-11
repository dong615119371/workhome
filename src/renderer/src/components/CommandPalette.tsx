import * as React from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Command } from 'cmdk'
import {
  ArrowLeftRight,
  Eye,
  FilePlus,
  FileText,
  FolderOpen,
  FolderTree,
  Maximize2,
  Minimize2,
  Moon,
  PanelLeft,
  PanelRight,
  PlusSquare,
  Redo2,
  RotateCw,
  Send,
  Settings,
  Sun,
  Undo2
} from 'lucide-react'
import type { WorkspaceCardSearchHit } from '@shared/types'
import { useWorkbenchStore } from '@/store/workbenchStore'
import { useT } from '@/lib/i18n'

interface CommandPaletteProps {
  onQuickFeed: () => Promise<void>
  onRestartTerminal: () => void
  onNewCardCenter: () => void
}

export function CommandPalette({
  onQuickFeed,
  onRestartTerminal,
  onNewCardCenter
}: CommandPaletteProps): React.JSX.Element {
  const { t } = useT()
  const open = useWorkbenchStore((s) => s.commandPaletteOpen)
  const setOpen = useWorkbenchStore((s) => s.setCommandPaletteOpen)
  const workspaceFolder = useWorkbenchStore((s) => s.workspaceFolder)
  const activeCanvasPath = useWorkbenchStore((s) => s.activeCanvasPath)
  const canvases = useWorkbenchStore((s) => s.canvases)
  const nodes = useWorkbenchStore((s) => s.nodes)
  const theme = useWorkbenchStore((s) => s.theme)
  const sidebarOpen = useWorkbenchStore((s) => s.sidebarOpen)
  const rightDockOpen = useWorkbenchStore((s) => s.rightDockOpen)
  const rightDockMaximized = useWorkbenchStore((s) => s.rightDockMaximized)
  const dockSide = useWorkbenchStore((s) => s.settings.dockSide)

  const openCanvas = useWorkbenchStore((s) => s.openCanvas)
  const createCanvas = useWorkbenchStore((s) => s.createCanvas)
  const selectWorkspaceFolder = useWorkbenchStore((s) => s.selectWorkspaceFolder)
  const toggleTheme = useWorkbenchStore((s) => s.toggleTheme)
  const setSidebarOpen = useWorkbenchStore((s) => s.setSidebarOpen)
  const setRightDockOpen = useWorkbenchStore((s) => s.setRightDockOpen)
  const toggleRightDockMaximized = useWorkbenchStore((s) => s.toggleRightDockMaximized)
  const updateSettings = useWorkbenchStore((s) => s.updateSettings)
  const openNewRightTab = useWorkbenchStore((s) => s.openNewRightTab)
  const setCompileSheetOpen = useWorkbenchStore((s) => s.setCompileSheetOpen)
  const setSettingsOpen = useWorkbenchStore((s) => s.setSettingsOpen)
  const setSubCanvasDialogTarget = useWorkbenchStore((s) => s.setSubCanvasDialogTarget)
  const requestFocusNode = useWorkbenchStore((s) => s.requestFocusNode)
  const undo = useWorkbenchStore((s) => s.undo)
  const redo = useWorkbenchStore((s) => s.redo)

  const [query, setQuery] = React.useState('')
  const [remoteCardHits, setRemoteCardHits] = React.useState<WorkspaceCardSearchHit[]>([])

  React.useEffect(() => {
    if (!open) {
      setQuery('')
      setRemoteCardHits([])
      return
    }
    const q = query.trim()
    if (!q || !workspaceFolder || typeof window.workbench.searchWorkspaceCards !== 'function') {
      setRemoteCardHits([])
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      void window.workbench
        .searchWorkspaceCards(workspaceFolder, q, 30)
        .then((hits) => {
          if (cancelled) return
          const activeNorm = activeCanvasPath?.replace(/\\/g, '/').toLowerCase() ?? ''
          setRemoteCardHits(
            hits.filter((h) => h.canvasPath.replace(/\\/g, '/').toLowerCase() !== activeNorm)
          )
        })
        .catch(() => {
          if (!cancelled) setRemoteCardHits([])
        })
    }, 120)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [activeCanvasPath, open, query, workspaceFolder])

  const run = (fn: () => void | Promise<void>): void => {
    setOpen(false)
    void fn()
  }

  const jumpToRemoteCard = async (hit: WorkspaceCardSearchHit): Promise<void> => {
    await openCanvas(hit.canvasPath)
    window.setTimeout(() => {
      requestFocusNode(hit.nodeId)
    }, 70)
  }

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="wb-overlay-in fixed inset-0 z-50 bg-black/25 backdrop-blur-[1px]" />
        <Dialog.Content className="wb-dialog-in fixed top-[18%] left-1/2 z-50 w-[480px] max-w-[92vw] -translate-x-1/2 overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-2xl focus:outline-none">
          <Dialog.Title className="sr-only">{t('cmd.title')}</Dialog.Title>
          <Command label={t('cmd.label')}>
            <Command.Input
              autoFocus
              value={query}
              onValueChange={setQuery}
              placeholder={t('cmd.placeholder')}
              className="h-11 w-full border-b border-[var(--border-subtle)] bg-transparent px-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
            <Command.List className="max-h-[320px] overflow-y-auto p-1.5 text-xs">
              <Command.Empty className="py-6 text-center text-[var(--text-muted)]">
                {t('cmd.empty')}
              </Command.Empty>

              <Command.Group
                heading={t('cmd.group.canvas')}
                className="px-1 py-1 text-[10.5px] font-medium text-[var(--text-muted)]"
              >
                <Command.Item
                  onSelect={() => run(onNewCardCenter)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <PlusSquare className="h-3.5 w-3.5 opacity-70" />
                  <span>{t('cmd.newBlankCard')}</span>
                </Command.Item>
                <Command.Item
                  onSelect={() =>
                    run(() =>
                      setSubCanvasDialogTarget({
                        mode: 'create-at',
                        x: Math.round(260 + Math.random() * 80),
                        y: Math.round(180 + Math.random() * 60)
                      })
                    )
                  }
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <FolderTree className="h-3.5 w-3.5 opacity-70" />
                  <span>{t('cmd.subCanvas')}</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(onQuickFeed)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <Send className="h-3.5 w-3.5 opacity-70" />
                  <span>{t('cmd.compileFeed')}</span>
                  <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">
                    Ctrl+Enter
                  </span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(() => setCompileSheetOpen(true))}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <Eye className="h-3.5 w-3.5 opacity-70" />
                  <span>{t('cmd.previewCompile')}</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(undo)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <Undo2 className="h-3.5 w-3.5 opacity-70" />
                  <span>{t('cmd.undo')}</span>
                  <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">
                    Ctrl+Z
                  </span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(redo)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <Redo2 className="h-3.5 w-3.5 opacity-70" />
                  <span>{t('cmd.redo')}</span>
                  <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">
                    Ctrl+Y
                  </span>
                </Command.Item>
              </Command.Group>

              <Command.Group
                heading={t('cmd.group.workspace')}
                className="mt-1 px-1 py-1 text-[10.5px] font-medium text-[var(--text-muted)]"
              >
                <Command.Item
                  onSelect={() => run(() => createCanvas(t('cmd.defaultCanvasName')))}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <FilePlus className="h-3.5 w-3.5 opacity-70" />
                  <span>{t('cmd.newCanvasFile')}</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(selectWorkspaceFolder)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <FolderOpen className="h-3.5 w-3.5 opacity-70" />
                  <span>{t('cmd.switchWorkspace')}</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(() => setSidebarOpen(!sidebarOpen))}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <PanelLeft className="h-3.5 w-3.5 opacity-70" />
                  <span>
                    {sidebarOpen ? t('cmd.collapseSidebar') : t('cmd.expandSidebar')}
                  </span>
                  <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">
                    Ctrl+B
                  </span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(() => setRightDockOpen(!rightDockOpen))}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <PanelRight className="h-3.5 w-3.5 opacity-70" />
                  <span>{rightDockOpen ? t('cmd.collapseDock') : t('cmd.expandDock')}</span>
                  <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">
                    Ctrl+J
                  </span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(toggleRightDockMaximized)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  {rightDockMaximized ? (
                    <Minimize2 className="h-3.5 w-3.5 opacity-70" />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5 opacity-70" />
                  )}
                  <span>
                    {rightDockMaximized ? t('cmd.restoreDock') : t('cmd.fullscreenDock')}
                  </span>
                  <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">
                    Ctrl+Shift+J
                  </span>
                </Command.Item>
                <Command.Item
                  onSelect={() =>
                    run(() => updateSettings({ dockSide: dockSide === 'right' ? 'left' : 'right' }))
                  }
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5 opacity-70" />
                  <span>{t('cmd.swapPanels')}</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(openNewRightTab)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <PlusSquare className="h-3.5 w-3.5 opacity-70" />
                  <span>{t('cmd.newRightTab')}</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(toggleTheme)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  {theme === 'paper' ? (
                    <Moon className="h-3.5 w-3.5 opacity-70" />
                  ) : (
                    <Sun className="h-3.5 w-3.5 opacity-70" />
                  )}
                  <span>
                    {theme === 'paper' ? t('cmd.themeGraphite') : t('cmd.themePaper')}
                  </span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(onRestartTerminal)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <RotateCw className="h-3.5 w-3.5 opacity-70" />
                  <span>{t('cmd.restartTerminal')}</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(() => setSettingsOpen(true))}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <Settings className="h-3.5 w-3.5 opacity-70" />
                  <span>{t('cmd.openSettings')}</span>
                  <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">
                    Ctrl+,
                  </span>
                </Command.Item>
              </Command.Group>

              {nodes.length > 0 && (
                <Command.Group
                  heading={t('cmd.group.cards')}
                  className="mt-1 px-1 py-1 text-[10.5px] font-medium text-[var(--text-muted)]"
                >
                  {nodes.map((n) => (
                    <Command.Item
                      key={n.id}
                      value={`card ${n.data.cid} ${n.data.title} ${n.data.body.slice(0, 80)}`}
                      onSelect={() => run(() => requestFocusNode(n.id))}
                      className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                    >
                      <span className="shrink-0 font-mono text-[10.5px] text-[var(--text-muted)]">
                        {n.type === 'group' ? `[${t('canvas.group.defaultTitle')}]` : `[${n.data.cid}]`}
                      </span>
                      <span className="truncate">
                        {n.data.title || t('cmd.untitledCard')}
                      </span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              {remoteCardHits.length > 0 && (
                <Command.Group
                  heading={t('cmd.group.otherCanvasCards')}
                  className="mt-1 px-1 py-1 text-[10.5px] font-medium text-[var(--text-muted)]"
                >
                  {remoteCardHits.map((hit) => (
                    <Command.Item
                      key={`${hit.canvasPath}::${hit.nodeId}`}
                      value={`remote ${query} ${hit.canvasName} ${hit.cid} ${hit.title} ${hit.snippet}`}
                      onSelect={() => run(() => jumpToRemoteCard(hit))}
                      className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                    >
                      <span className="shrink-0 rounded bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                        {hit.canvasName}
                      </span>
                      {hit.cid && (
                        <span className="shrink-0 font-mono text-[10.5px] text-[var(--text-muted)]">
                          [{hit.cid}]
                        </span>
                      )}
                      <span className="truncate">
                        {hit.title || hit.snippet || t('cmd.untitledCard')}
                      </span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              {canvases.length > 0 && (
                <Command.Group
                  heading={t('cmd.group.canvases')}
                  className="mt-1 px-1 py-1 text-[10.5px] font-medium text-[var(--text-muted)]"
                >
                  {canvases.map((c) => (
                    <Command.Item
                      key={c.fullPath}
                      value={`canvas ${c.name}`}
                      onSelect={() => run(() => openCanvas(c.fullPath))}
                      className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                    >
                      <FileText className="h-3.5 w-3.5 opacity-60" />
                      <span>{c.name}</span>
                      <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">
                        {t('cmd.cardCount', { count: c.nodeCount })}
                      </span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
