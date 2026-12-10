import * as React from 'react'
import * as ContextMenu from '@radix-ui/react-context-menu'
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  FileCode2,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  Globe,
  Image as ImageIcon,
  Pencil,
  PlusSquare,
  RefreshCw,
  Search,
  Trash2
} from 'lucide-react'
import type { WorkspaceFileEntry } from '@shared/types'
import { useWorkbenchStore } from '@/store/workbenchStore'
import { isImeEvent } from '@/lib/ime'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'

interface FileExplorerPaneProps {
  onCopyPath: (fullPath: string, relPath: string) => void
  onSendEntryToCanvas: (entry: WorkspaceFileEntry) => void
}

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.ico'])
const WEB_EXTS = new Set(['.html', '.htm'])
const EXTERNAL_BINARY_EXTS = new Set([
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.zip',
  '.7z',
  '.rar',
  '.mp4',
  '.mp3',
  '.wav',
  '.exe',
  '.msi'
])

export function FileExplorerPane({
  onCopyPath,
  onSendEntryToCanvas
}: FileExplorerPaneProps): React.JSX.Element {
  const { t } = useT()
  const workspaceFolder = useWorkbenchStore((s) => s.workspaceFolder)
  const settings = useWorkbenchStore((s) => s.settings)
  const updateSettings = useWorkbenchStore((s) => s.updateSettings)
  const openCanvas = useWorkbenchStore((s) => s.openCanvas)
  const syncAfterFileSystemMutation = useWorkbenchStore((s) => s.syncAfterFileSystemMutation)
  const openFilePreviewTab = useWorkbenchStore((s) => s.openFilePreviewTab)
  const openLocalInBrowserTab = useWorkbenchStore((s) => s.openLocalInBrowserTab)
  const closeFileTabsUnderPath = useWorkbenchStore((s) => s.closeFileTabsUnderPath)
  const showToast = useWorkbenchStore((s) => s.showToast)

  const [rootEntries, setRootEntries] = React.useState<WorkspaceFileEntry[]>([])
  const [childrenMap, setChildrenMap] = React.useState<Record<string, WorkspaceFileEntry[]>>({})
  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({})
  const [selectedPath, setSelectedPath] = React.useState<string | null>(null)
  const [query, setQuery] = React.useState('')
  const [searchResults, setSearchResults] = React.useState<WorkspaceFileEntry[]>([])
  const [loading, setLoading] = React.useState(false)

  const [creating, setCreating] = React.useState<{
    kind: 'file' | 'folder'
    parentDir?: string
  } | null>(null)
  const [createDraft, setCreateDraft] = React.useState('')
  const [renamingPath, setRenamingPath] = React.useState<string | null>(null)
  const [renameDraft, setRenameDraft] = React.useState('')

  const loadRoot = React.useCallback(async () => {
    if (!workspaceFolder) return
    setLoading(true)
    try {
      const list = await window.workbench.listWorkspaceDir(
        workspaceFolder,
        undefined,
        settings.showHiddenFiles
      )
      setRootEntries(list)
      setChildrenMap({})
      setExpanded({})
    } finally {
      setLoading(false)
    }
  }, [settings.showHiddenFiles, workspaceFolder])

  React.useEffect(() => {
    void loadRoot()
  }, [loadRoot])

  React.useEffect(() => {
    const trimmed = query.trim()
    if (!workspaceFolder || !trimmed) {
      setSearchResults([])
      return
    }
    let cancelled = false
    const t = setTimeout(() => {
      void window.workbench.searchWorkspaceFiles(workspaceFolder, trimmed, 40).then((res) => {
        if (!cancelled) {
          const filtered = settings.showHiddenFiles
            ? res
            : res.filter((f) => !f.relPath.split('/').some((seg) => seg.startsWith('.')))
          setSearchResults(filtered)
        }
      })
    }, 100)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [query, settings.showHiddenFiles, workspaceFolder])

  const refreshDir = async (dirPath?: string): Promise<void> => {
    if (!dirPath || dirPath.toLowerCase() === workspaceFolder.toLowerCase()) {
      await loadRoot()
    } else {
      const list = await window.workbench.listWorkspaceDir(
        workspaceFolder,
        dirPath,
        settings.showHiddenFiles
      )
      setChildrenMap((prev) => ({ ...prev, [dirPath]: list }))
    }
    await syncAfterFileSystemMutation()
  }

  const toggleDir = async (entry: WorkspaceFileEntry): Promise<void> => {
    const nextOpen = !expanded[entry.fullPath]
    setExpanded((prev) => ({ ...prev, [entry.fullPath]: nextOpen }))
    if (nextOpen && !childrenMap[entry.fullPath]) {
      const list = await window.workbench.listWorkspaceDir(
        workspaceFolder,
        entry.fullPath,
        settings.showHiddenFiles
      )
      setChildrenMap((prev) => ({ ...prev, [entry.fullPath]: list }))
    }
  }

  const submitCreate = async (): Promise<void> => {
    const target = creating
    const name = createDraft.trim()
    setCreating(null)
    setCreateDraft('')
    if (!target || !name) return
    try {
      if (target.kind === 'file') {
        const created = await window.workbench.createWorkspaceFile(target.parentDir, name)
        await refreshDir(target.parentDir)
        openFilePreviewTab(created.fullPath, created.relPath, created.name, { forceRaw: true })
        showToast(t('explorer.toast.fileCreated', { name: created.name }))
      } else {
        const created = await window.workbench.createWorkspaceFolder(target.parentDir, name)
        await refreshDir(target.parentDir)
        showToast(t('explorer.toast.folderCreated', { name: created.name }))
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('explorer.toast.createFailed'))
    }
  }

  const submitRename = async (entry: WorkspaceFileEntry): Promise<void> => {
    const nextName = renameDraft.trim()
    setRenamingPath(null)
    if (!nextName || nextName === entry.name) return
    try {
      await window.workbench.renameWorkspaceEntry(entry.fullPath, nextName)
      closeFileTabsUnderPath(entry.fullPath)
      await loadRoot()
      await syncAfterFileSystemMutation(entry.fullPath)
      showToast(t('explorer.toast.renamed', { name: nextName }))
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('explorer.toast.renameFailed'))
    }
  }

  const handleTrashEntry = async (entry: WorkspaceFileEntry): Promise<void> => {
    try {
      const state = useWorkbenchStore.getState()
      // Protect against deleting the last remaining canvas from file explorer too
      if (
        !entry.isDir &&
        entry.ext === '.canvas' &&
        state.canvases.length <= 1 &&
        state.canvases.some((c) => c.fullPath.toLowerCase() === entry.fullPath.toLowerCase())
      ) {
        showToast(t('explorer.toast.keepOneCanvas'))
        return
      }
      await window.workbench.trashPath(entry.fullPath)
      closeFileTabsUnderPath(entry.fullPath)
      await loadRoot()
      await syncAfterFileSystemMutation(entry.fullPath)
      showToast(t('explorer.toast.trashed', { name: entry.name }))
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('explorer.toast.deleteFailed'))
    }
  }

  const handleOpenFileSmart = async (entry: WorkspaceFileEntry): Promise<void> => {
    if (entry.ext === '.canvas') {
      await openCanvas(entry.fullPath)
      showToast(t('explorer.toast.canvasSwitched', { name: entry.name }))
      return
    }
    if (WEB_EXTS.has(entry.ext)) {
      await openLocalInBrowserTab(entry.fullPath, entry.name)
      return
    }
    if (EXTERNAL_BINARY_EXTS.has(entry.ext)) {
      await window.workbench.openWithSystem(entry.fullPath)
      return
    }
    openFilePreviewTab(entry.fullPath, entry.relPath, entry.name, { forceRaw: false })
  }

  const handleOpenAsText = (entry: WorkspaceFileEntry): void => {
    openFilePreviewTab(entry.fullPath, entry.relPath, entry.name, { forceRaw: true })
  }

  const renderEntryRow = (
    entry: WorkspaceFileEntry,
    depth: number,
    showRel = false
  ): React.JSX.Element => {
    const isExpanded = Boolean(expanded[entry.fullPath])
    const isRenaming = renamingPath === entry.fullPath
    const isImage = IMAGE_EXTS.has(entry.ext)

    if (isRenaming) {
      return (
        <div
          key={entry.fullPath}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          className="py-0.5 pr-2"
        >
          <input
            autoFocus
            type="text"
            value={renameDraft}
            onChange={(e) => setRenameDraft(e.target.value)}
            onBlur={() => void submitRename(entry)}
            onKeyDown={(e) => {
              if (isImeEvent(e)) return
              if (e.key === 'Enter') void submitRename(entry)
              if (e.key === 'Escape') setRenamingPath(null)
            }}
            className="w-full rounded border border-[var(--border-focus)] bg-[var(--bg-app)] px-2 py-0.5 text-xs text-[var(--text-primary)] focus:outline-none select-text"
          />
        </div>
      )
    }

    if (entry.isDir) {
      const sub = childrenMap[entry.fullPath] ?? []
      const isSelected = selectedPath === entry.fullPath
      return (
        <div key={entry.fullPath}>
          <ContextMenu.Root>
            <ContextMenu.Trigger asChild>
              <div
                role="treeitem"
                tabIndex={0}
                onClick={() => setSelectedPath(entry.fullPath)}
                onDoubleClick={() => void toggleDir(entry)}
                onContextMenu={() => setSelectedPath(entry.fullPath)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    void toggleDir(entry)
                  }
                }}
                style={{ paddingLeft: `${8 + depth * 14}px` }}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-1.5 rounded px-2 py-1 text-left text-xs select-none transition-colors focus:outline-none',
                  isSelected
                    ? 'bg-[var(--bg-muted)] font-medium text-[var(--text-primary)]'
                    : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                )}
              >
                <span
                  onClick={(e) => {
                    e.stopPropagation()
                    setSelectedPath(entry.fullPath)
                    void toggleDir(entry)
                  }}
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded hover:bg-[var(--bg-muted)]"
                >
                  {isExpanded ? (
                    <ChevronDown className="h-3 w-3 opacity-65" />
                  ) : (
                    <ChevronRight className="h-3 w-3 opacity-65" />
                  )}
                </span>
                {isExpanded ? (
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                ) : (
                  <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                )}
                <span className="min-w-0 flex-1 truncate">{entry.name}</span>
              </div>
            </ContextMenu.Trigger>
            <ContextMenu.Portal>
              <ContextMenu.Content className="z-50 w-max min-w-[176px] rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1 text-xs text-[var(--text-primary)] shadow-lg">
                <ContextMenu.Item
                  onSelect={() => void toggleDir(entry)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
                >
                  {isExpanded ? (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  )}
                  <span>
                    {isExpanded
                      ? t('explorer.menu.collapseFolder')
                      : t('explorer.menu.expandFolder')}
                  </span>
                </ContextMenu.Item>

                {entry.hasIndexHtml && (
                  <ContextMenu.Item
                    onSelect={() => void openLocalInBrowserTab(entry.fullPath, entry.name)}
                    className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
                  >
                    <Globe className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    <span>{t('explorer.menu.openInBrowser')}</span>
                  </ContextMenu.Item>
                )}

                <ContextMenu.Separator className="my-1 h-px bg-[var(--border-subtle)]" />

                <ContextMenu.Item
                  onSelect={() => {
                    setExpanded((prev) => ({ ...prev, [entry.fullPath]: true }))
                    setCreating({ kind: 'file', parentDir: entry.fullPath })
                    setCreateDraft('')
                  }}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
                >
                  <FilePlus className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  <span>{t('explorer.menu.newFileHere')}</span>
                </ContextMenu.Item>
                <ContextMenu.Item
                  onSelect={() => {
                    setExpanded((prev) => ({ ...prev, [entry.fullPath]: true }))
                    setCreating({ kind: 'folder', parentDir: entry.fullPath })
                    setCreateDraft('')
                  }}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
                >
                  <FolderPlus className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  <span>{t('explorer.menu.newFolderHere')}</span>
                </ContextMenu.Item>

                <ContextMenu.Separator className="my-1 h-px bg-[var(--border-subtle)]" />

                <ContextMenu.Item
                  onSelect={() => onCopyPath(entry.fullPath, entry.relPath)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
                >
                  <Copy className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  <span>{t('explorer.menu.copyFolderPath')}</span>
                </ContextMenu.Item>
                <ContextMenu.Item
                  onSelect={() => onSendEntryToCanvas(entry)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
                >
                  <PlusSquare className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  <span>{t('explorer.menu.sendToCanvas')}</span>
                </ContextMenu.Item>
                <ContextMenu.Item
                  onSelect={() => void window.workbench.showInFolder(entry.fullPath)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
                >
                  <FolderSearch className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  <span>{t('explorer.menu.showInFolder')}</span>
                </ContextMenu.Item>

                <ContextMenu.Separator className="my-1 h-px bg-[var(--border-subtle)]" />

                <ContextMenu.Item
                  onSelect={() => {
                    setRenamingPath(entry.fullPath)
                    setRenameDraft(entry.name)
                  }}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
                >
                  <Pencil className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  <span>{t('common.rename')}</span>
                </ContextMenu.Item>
                <ContextMenu.Item
                  onSelect={() => void handleTrashEntry(entry)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 text-[var(--edge-constrain)] outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0 opacity-80" />
                  <span>{t('explorer.menu.trash')}</span>
                </ContextMenu.Item>
              </ContextMenu.Content>
            </ContextMenu.Portal>
          </ContextMenu.Root>

          {isExpanded && sub.map((child) => renderEntryRow(child, depth + 1))}
        </div>
      )
    }

    const showExplicitBrowserOption = entry.ext === '.svg'
    const isSelected = selectedPath === entry.fullPath

    return (
      <ContextMenu.Root key={entry.fullPath}>
        <ContextMenu.Trigger asChild>
          <button
            type="button"
            onClick={() => setSelectedPath(entry.fullPath)}
            onDoubleClick={() => void handleOpenFileSmart(entry)}
            onContextMenu={() => setSelectedPath(entry.fullPath)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void handleOpenFileSmart(entry)
              }
            }}
            style={{ paddingLeft: `${26 + depth * 14}px` }}
            className={cn(
              'flex w-full cursor-pointer items-center gap-1.5 rounded px-2 py-1 text-left text-xs select-none transition-colors focus:outline-none',
              isSelected
                ? 'bg-[var(--bg-muted)] font-medium text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            )}
          >
            {isImage ? (
              <ImageIcon className="h-3.5 w-3.5 shrink-0 opacity-65" />
            ) : WEB_EXTS.has(entry.ext) ? (
              <Globe className="h-3.5 w-3.5 shrink-0 opacity-65" />
            ) : (
              <FileText className="h-3.5 w-3.5 shrink-0 opacity-65" />
            )}
            <span className="min-w-0 flex-1 truncate">{entry.name}</span>
            {showRel && (
              <span className="max-w-[140px] shrink-0 truncate font-mono text-[10px] text-[var(--text-muted)]">
                {entry.relPath}
              </span>
            )}
          </button>
        </ContextMenu.Trigger>
        <ContextMenu.Portal>
          <ContextMenu.Content className="z-50 w-max min-w-[176px] rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1 text-xs text-[var(--text-primary)] shadow-lg">
            <ContextMenu.Item
              onSelect={() => void handleOpenFileSmart(entry)}
              className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0 opacity-70" />
              <span>{t('explorer.menu.open')}</span>
            </ContextMenu.Item>
            <ContextMenu.Item
              onSelect={() => handleOpenAsText(entry)}
              className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
            >
              <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-70" />
              <span>{t('explorer.menu.openAsText')}</span>
            </ContextMenu.Item>

            {showExplicitBrowserOption && (
              <ContextMenu.Item
                onSelect={() => void openLocalInBrowserTab(entry.fullPath, entry.name)}
                className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
              >
                <Globe className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <span>{t('explorer.menu.openInBrowser')}</span>
              </ContextMenu.Item>
            )}

            <ContextMenu.Separator className="my-1 h-px bg-[var(--border-subtle)]" />

            <ContextMenu.Item
              onSelect={() => onCopyPath(entry.fullPath, entry.relPath)}
              className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
            >
              <Copy className="h-3.5 w-3.5 shrink-0 opacity-70" />
              <span>{t('explorer.menu.copyFilePath')}</span>
            </ContextMenu.Item>
            <ContextMenu.Item
              onSelect={() => onSendEntryToCanvas(entry)}
              className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
            >
              <PlusSquare className="h-3.5 w-3.5 shrink-0 opacity-70" />
              <span>{t('explorer.menu.sendToCanvas')}</span>
            </ContextMenu.Item>
            <ContextMenu.Item
              onSelect={() => void window.workbench.showInFolder(entry.fullPath)}
              className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
            >
              <FolderSearch className="h-3.5 w-3.5 shrink-0 opacity-70" />
              <span>{t('explorer.menu.showInFolder')}</span>
            </ContextMenu.Item>

            <ContextMenu.Separator className="my-1 h-px bg-[var(--border-subtle)]" />

            <ContextMenu.Item
              onSelect={() => {
                setRenamingPath(entry.fullPath)
                setRenameDraft(entry.name)
              }}
              className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
            >
              <Pencil className="h-3.5 w-3.5 shrink-0 opacity-70" />
              <span>{t('common.rename')}</span>
            </ContextMenu.Item>
            <ContextMenu.Item
              onSelect={() => void handleTrashEntry(entry)}
              className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 text-[var(--edge-constrain)] outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0 opacity-80" />
              <span>{t('explorer.menu.trash')}</span>
            </ContextMenu.Item>
          </ContextMenu.Content>
        </ContextMenu.Portal>
      </ContextMenu.Root>
    )
  }

  return (
    <div className="flex h-full w-full flex-col bg-[var(--bg-card)] text-[var(--text-primary)]">
      {/* Compact search + new file/folder + refresh bar */}
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-[var(--border-subtle)] px-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('explorer.filterPlaceholder')}
            className="h-6.5 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] pr-2 pl-7 text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none select-text"
          />
        </div>
        <button
          type="button"
          title={t('explorer.newFileTip')}
          onClick={() => {
            setCreating({ kind: 'file' })
            setCreateDraft('')
          }}
          className="flex h-6.5 w-6.5 shrink-0 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <FilePlus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title={t('explorer.newFolderTip')}
          onClick={() => {
            setCreating({ kind: 'folder' })
            setCreateDraft('')
          }}
          className="flex h-6.5 w-6.5 shrink-0 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <FolderPlus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title={
            settings.showHiddenFiles
              ? t('files.toggleHidden.hide')
              : t('files.toggleHidden.show')
          }
          aria-pressed={settings.showHiddenFiles}
          onClick={() => updateSettings({ showHiddenFiles: !settings.showHiddenFiles })}
          className={cn(
            'flex h-6.5 w-6.5 shrink-0 cursor-pointer items-center justify-center rounded transition-colors',
            settings.showHiddenFiles
              ? 'bg-[var(--bg-muted)] text-[var(--text-primary)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
          )}
        >
          {settings.showHiddenFiles ? (
            <Eye className="h-3.5 w-3.5" />
          ) : (
            <EyeOff className="h-3.5 w-3.5" />
          )}
        </button>
        <button
          type="button"
          title={t('explorer.refreshTip')}
          onClick={() => void loadRoot()}
          className="flex h-6.5 w-6.5 shrink-0 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
        </button>
      </div>

      {creating && (
        <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/40 px-2.5 py-1.5">
          <input
            autoFocus
            type="text"
            value={createDraft}
            placeholder={
              creating.kind === 'file'
                ? t('explorer.createFilePlaceholder')
                : t('explorer.createFolderPlaceholder')
            }
            onChange={(e) => setCreateDraft(e.target.value)}
            onBlur={() => void submitCreate()}
            onKeyDown={(e) => {
              if (isImeEvent(e)) return
              if (e.key === 'Enter') void submitCreate()
              if (e.key === 'Escape') {
                setCreating(null)
                setCreateDraft('')
              }
            }}
            className="w-full rounded border border-[var(--border-focus)] bg-[var(--bg-card)] px-2 py-1 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none select-text"
          />
        </div>
      )}

      {/* Tree or search result list */}
      <div className="flex-1 overflow-y-auto px-1.5 py-1.5">
        {query.trim() ? (
          searchResults.length > 0 ? (
            searchResults.map((entry) => renderEntryRow(entry, 0, true))
          ) : (
            <div className="py-8 text-center text-xs text-[var(--text-muted)]">
              {t('explorer.noMatches')}
            </div>
          )
        ) : rootEntries.length > 0 ? (
          rootEntries.map((entry) => renderEntryRow(entry, 0))
        ) : (
          <div className="py-8 text-center text-xs text-[var(--text-muted)]">
            {t('explorer.emptyWorkspace')}
          </div>
        )}
      </div>
    </div>
  )
}
