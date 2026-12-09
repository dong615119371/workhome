import * as React from 'react'
import * as ContextMenu from '@radix-ui/react-context-menu'
import {
  Copy,
  CopyPlus,
  FileText,
  FolderOpen,
  FolderSearch,
  Moon,
  PanelLeftClose,
  PanelRightClose,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  Sun,
  Trash2
} from 'lucide-react'
import { useWorkbenchStore } from '@/store/workbenchStore'
import { isImeEvent } from '@/lib/ime'
import { Button, Tooltip } from './ui/primitives'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'

interface WorkspaceSidebarProps {
  side?: 'left' | 'right'
}

export function WorkspaceSidebar({ side = 'left' }: WorkspaceSidebarProps): React.JSX.Element {
  const { t } = useT()
  const workspaceFolder = useWorkbenchStore((s) => s.workspaceFolder)
  const canvases = useWorkbenchStore((s) => s.canvases)
  const activeCanvasPath = useWorkbenchStore((s) => s.activeCanvasPath)
  const theme = useWorkbenchStore((s) => s.theme)
  const saveState = useWorkbenchStore((s) => s.saveState)
  const appMeta = useWorkbenchStore((s) => s.appMeta)
  const hasAvailableUpdate = useWorkbenchStore((s) => s.updateCheck?.status === 'available')

  const selectWorkspaceFolder = useWorkbenchStore((s) => s.selectWorkspaceFolder)
  const refreshCanvases = useWorkbenchStore((s) => s.refreshCanvases)
  const openCanvas = useWorkbenchStore((s) => s.openCanvas)
  const createCanvas = useWorkbenchStore((s) => s.createCanvas)
  const renameCanvas = useWorkbenchStore((s) => s.renameCanvas)
  const duplicateCanvas = useWorkbenchStore((s) => s.duplicateCanvas)
  const deleteCanvas = useWorkbenchStore((s) => s.deleteCanvas)
  const setSidebarOpen = useWorkbenchStore((s) => s.setSidebarOpen)
  const toggleTheme = useWorkbenchStore((s) => s.toggleTheme)
  const setCommandPaletteOpen = useWorkbenchStore((s) => s.setCommandPaletteOpen)
  const setSettingsOpen = useWorkbenchStore((s) => s.setSettingsOpen)
  const showToast = useWorkbenchStore((s) => s.showToast)

  const [creating, setCreating] = React.useState(false)
  const [newName, setNewName] = React.useState('')
  const [renamingPath, setRenamingPath] = React.useState<string | null>(null)
  const [renameDraft, setRenameDraft] = React.useState('')

  const folderShortName = React.useMemo(() => {
    if (!workspaceFolder) return t('sidebar.noWorkspace')
    const parts = workspaceFolder.split(/[\\/]/).filter(Boolean)
    return parts[parts.length - 1] ?? workspaceFolder
  }, [t, workspaceFolder])

  const submitCreate = async (): Promise<void> => {
    const trimmed = newName.trim()
    setCreating(false)
    setNewName('')
    if (!trimmed) return
    await createCanvas(trimmed)
  }

  const submitRename = async (filePath: string): Promise<void> => {
    const trimmed = renameDraft.trim()
    setRenamingPath(null)
    if (!trimmed) return
    await renameCanvas(filePath, trimmed)
  }

  const copyCanvasPath = (fullPath: string, fileName: string): void => {
    const mode = useWorkbenchStore.getState().settings.copyPathMode
    const text = mode === 'absolute' ? fullPath : fileName
    void navigator.clipboard.writeText(text)
    showToast(mode === 'absolute' ? t('sidebar.copiedAbs') : t('sidebar.copiedRel'))
  }

  return (
    <aside
      className={cn(
        'flex h-full w-full flex-col bg-[var(--bg-sidebar)] text-[var(--text-primary)]',
        side === 'left'
          ? 'border-r border-[var(--border-subtle)]'
          : 'border-l border-[var(--border-subtle)]'
      )}
    >
      {/* Workspace directory header */}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-2">
        <Tooltip content={workspaceFolder || t('sidebar.chooseFolderTip')} side="bottom">
          <button
            type="button"
            onClick={() => void selectWorkspaceFolder()}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 text-left hover:bg-[var(--bg-hover)]"
          >
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
            <span className="truncate text-xs font-semibold">{folderShortName}</span>
          </button>
        </Tooltip>

        <div className="flex shrink-0 items-center gap-0.5">
          <Tooltip content={t('sidebar.refreshList')}>
            <Button
              size="icon"
              variant="ghost"
              className="h-6.5 w-6.5"
              onClick={() => void refreshCanvases()}
              aria-label={t('sidebar.refreshList')}
            >
              <RefreshCw className="h-3 w-3" />
            </Button>
          </Tooltip>

          <Tooltip content={t('sidebar.newCanvasTip')}>
            <Button
              size="icon"
              variant="ghost"
              className="h-6.5 w-6.5"
              onClick={() => {
                setCreating(true)
                setNewName('')
              }}
              aria-label={t('sidebar.newCanvas')}
            >
              <Plus className="h-3.5 w-3.5" />
            </Button>
          </Tooltip>

          <Tooltip content={t('sidebar.collapseTip')}>
            <Button
              size="icon"
              variant="ghost"
              className="h-6.5 w-6.5"
              onClick={() => setSidebarOpen(false)}
              aria-label={t('sidebar.collapse')}
            >
              {side === 'left' ? (
                <PanelLeftClose className="h-3.5 w-3.5" />
              ) : (
                <PanelRightClose className="h-3.5 w-3.5" />
              )}
            </Button>
          </Tooltip>
        </div>
      </div>

      {/* Inline create input */}
      {creating && (
        <div className="border-b border-[var(--border-subtle)] px-2.5 py-2">
          <input
            autoFocus
            type="text"
            value={newName}
            placeholder={t('sidebar.newCanvasPlaceholder')}
            onChange={(e) => setNewName(e.target.value)}
            onBlur={() => void submitCreate()}
            onKeyDown={(e) => {
              if (isImeEvent(e)) return
              if (e.key === 'Enter') void submitCreate()
              if (e.key === 'Escape') {
                setCreating(false)
                setNewName('')
              }
            }}
            className="w-full rounded border border-[var(--border-focus)] bg-[var(--bg-card)] px-2 py-1 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none select-text"
          />
        </div>
      )}

      {/* Canvas file list */}
      <div className="flex-1 overflow-y-auto px-1.5 py-2">
        <div className="mb-1.5 flex items-center justify-between px-2 text-[10.5px] font-medium tracking-wide text-[var(--text-muted)]">
          <span className="flex items-center gap-1.5">
            <img src="./icon.svg" alt="" className="h-3.5 w-3.5 shrink-0 rounded-[3px]" />
            <span>{t('sidebar.canvasListTitle', { count: canvases.length })}</span>
          </span>
        </div>

        <ul className="space-y-0.5">
          {canvases.map((c) => {
            const active =
              Boolean(activeCanvasPath) &&
              c.fullPath.toLowerCase() === activeCanvasPath!.toLowerCase()
            const isRenaming = renamingPath === c.fullPath
            const canDelete = canvases.length > 1
            return (
                <li key={c.fullPath}>
                  {isRenaming ? (
                    <div className="px-1 py-0.5">
                      <input
                        autoFocus
                        type="text"
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onBlur={() => void submitRename(c.fullPath)}
                        onKeyDown={(e) => {
                          if (isImeEvent(e)) return
                          if (e.key === 'Enter') void submitRename(c.fullPath)
                          if (e.key === 'Escape') setRenamingPath(null)
                        }}
                        className="w-full rounded border border-[var(--border-focus)] bg-[var(--bg-card)] px-2 py-1 text-xs text-[var(--text-primary)] focus:outline-none select-text"
                      />
                    </div>
                  ) : (
                    <ContextMenu.Root>
                      <ContextMenu.Trigger asChild>
                        <div
                          onClick={() => void openCanvas(c.fullPath)}
                          className={cn(
                            'group flex cursor-pointer items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors',
                            active
                              ? 'bg-[var(--bg-card)] font-medium text-[var(--text-primary)] shadow-[0_1px_1px_rgba(0,0,0,0.03)]'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            <FileText className="h-3.5 w-3.5 shrink-0 opacity-65" />
                            <span className="truncate">{c.name}</span>
                          </div>

                          <div className="flex shrink-0 items-center gap-0.5">
                            <span className="mr-0.5 font-mono text-[10px] text-[var(--text-muted)] group-hover:hidden">
                              {c.nodeCount}
                            </span>
                            <button
                              type="button"
                              title={t('sidebar.rename')}
                              onClick={(e) => {
                                e.stopPropagation()
                                setRenamingPath(c.fullPath)
                                setRenameDraft(c.name)
                              }}
                              className="hidden h-4 w-4 cursor-pointer items-center justify-center rounded hover:bg-[var(--bg-muted)] group-hover:flex"
                            >
                              <Pencil className="h-2.5 w-2.5 text-[var(--text-muted)]" />
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                title={t('sidebar.trash')}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  void deleteCanvas(c.fullPath)
                                }}
                                className="hidden h-4 w-4 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--edge-constrain)] group-hover:flex"
                              >
                                <Trash2 className="h-2.5 w-2.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </ContextMenu.Trigger>

                      <ContextMenu.Portal>
                        <ContextMenu.Content className="wb-popover-in z-50 w-max min-w-[172px] rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1 text-xs text-[var(--text-primary)] shadow-lg">
                          <ContextMenu.Item
                            onSelect={() => void openCanvas(c.fullPath)}
                            className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
                          >
                            <FileText className="h-3.5 w-3.5 shrink-0 opacity-70" />
                            <span>{t('sidebar.openCanvas')}</span>
                          </ContextMenu.Item>
                          <ContextMenu.Item
                            onSelect={() => {
                              setRenamingPath(c.fullPath)
                              setRenameDraft(c.name)
                            }}
                            className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
                          >
                            <Pencil className="h-3.5 w-3.5 shrink-0 opacity-70" />
                            <span>{t('sidebar.rename')}</span>
                          </ContextMenu.Item>
                          <ContextMenu.Item
                            onSelect={() => void duplicateCanvas(c.fullPath)}
                            className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
                          >
                            <CopyPlus className="h-3.5 w-3.5 shrink-0 opacity-70" />
                            <span>{t('sidebar.duplicate')}</span>
                          </ContextMenu.Item>
                          <ContextMenu.Separator className="my-1 h-px bg-[var(--border-subtle)]" />
                          <ContextMenu.Item
                            onSelect={() => copyCanvasPath(c.fullPath, c.fileName)}
                            className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
                          >
                            <Copy className="h-3.5 w-3.5 shrink-0 opacity-70" />
                            <span>{t('sidebar.copyPath')}</span>
                          </ContextMenu.Item>
                          <ContextMenu.Item
                            onSelect={() => void window.workbench.showInFolder(c.fullPath)}
                            className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
                          >
                            <FolderSearch className="h-3.5 w-3.5 shrink-0 opacity-70" />
                            <span>{t('sidebar.showInFolder')}</span>
                          </ContextMenu.Item>
                          <ContextMenu.Separator className="my-1 h-px bg-[var(--border-subtle)]" />
                          <ContextMenu.Item
                            disabled={!canDelete}
                            onSelect={() => void deleteCanvas(c.fullPath)}
                            className={cn(
                              'flex items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none',
                              canDelete
                                ? 'cursor-pointer text-[var(--edge-constrain)] hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]'
                                : 'cursor-not-allowed text-[var(--text-muted)] opacity-50'
                            )}
                          >
                            <Trash2 className="h-3.5 w-3.5 shrink-0 opacity-80" />
                            <span>
                              {canDelete ? t('sidebar.trash') : t('sidebar.trashKeepOne')}
                            </span>
                          </ContextMenu.Item>
                        </ContextMenu.Content>
                      </ContextMenu.Portal>
                    </ContextMenu.Root>
                  )}
                </li>
              )
            })}
        </ul>
      </div>

      {/* Quiet footer: Ctrl+K, version badge, save indicator, theme & settings */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-1 border-t border-[var(--border-subtle)] px-2 text-[11px] text-[var(--text-muted)]">
        <div className="flex min-w-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            className="shrink-0 cursor-pointer whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10.5px] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            Ctrl+K
          </button>
          {appMeta && (
            <Tooltip
              content={
                hasAvailableUpdate
                  ? t('sidebar.updateAvailable', { version: appMeta.version })
                  : t('sidebar.checkUpdate', { version: appMeta.version })
              }
              side="top"
            >
              <button
                type="button"
                onClick={() => setSettingsOpen(true, 'about')}
                className="relative flex min-w-0 cursor-pointer items-center gap-1 truncate rounded px-1 py-0.5 font-mono text-[10px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <span className="truncate">v{appMeta.version}</span>
                {hasAvailableUpdate && (
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                )}
              </button>
            </Tooltip>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <span className="mr-1 whitespace-nowrap text-[10.5px]">
            {saveState === 'saving'
              ? t('sidebar.save.saving')
              : saveState === 'dirty'
                ? t('sidebar.save.dirty')
                : t('sidebar.save.saved')}
          </span>
          <Tooltip
            content={theme === 'paper' ? t('sidebar.tip.graphite') : t('sidebar.tip.paper')}
            side="top"
          >
            <Button
              size="icon"
              variant="ghost"
              onClick={toggleTheme}
              aria-label={t('sidebar.aria.theme')}
            >
              {theme === 'paper' ? (
                <Moon className="h-3.5 w-3.5" />
              ) : (
                <Sun className="h-3.5 w-3.5" />
              )}
            </Button>
          </Tooltip>
          <Tooltip content={t('sidebar.tip.settings')} side="top">
            <Button
              size="icon"
              variant="ghost"
              onClick={() => setSettingsOpen(true)}
              aria-label={t('sidebar.aria.settings')}
            >
              <Settings className="h-3.5 w-3.5" />
            </Button>
          </Tooltip>
        </div>
      </div>
    </aside>
  )
}
