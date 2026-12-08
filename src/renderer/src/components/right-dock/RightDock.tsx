import * as React from 'react'
import * as ContextMenu from '@radix-ui/react-context-menu'
import {
  FileCode2,
  FileText,
  Folder,
  GitCompareArrows,
  Globe,
  Maximize2,
  Minimize2,
  PanelLeftClose,
  PanelRightClose,
  Plus,
  Terminal as TerminalIcon,
  X
} from 'lucide-react'
import type { WorkspaceFileEntry } from '@shared/types'
import { useWorkbenchStore, type RightTab } from '@/store/workbenchStore'
import { TerminalPane, type TerminalPaneHandle } from '@/components/TerminalPane'
import { NewTabLauncher } from './NewTabLauncher'
import { FileExplorerPane } from './FileExplorerPane'
import { FileViewerPane } from './FileViewerPane'
import { BrowserPane } from './BrowserPane'
import { CompilePreviewPane } from './CompilePreviewPane'
import { GitReviewPane } from './GitReviewPane'
import { Tooltip } from '../ui/primitives'
import { cn } from '@/lib/utils'

export interface RightDockHandle {
  feedText: (text: string, submit?: boolean) => void
  injectRaw: (text: string) => void
  restartActiveTerminal: () => void
}

interface RightDockProps {
  side?: 'right' | 'left'
  onQuickFeed: () => Promise<void>
  onDirectInject: (markdown: string) => void
}

function getTabIcon(type: RightTab['type']): React.ReactNode {
  switch (type) {
    case 'terminal':
      return <TerminalIcon className="h-3 w-3 shrink-0 opacity-75" />
    case 'files':
      return <Folder className="h-3 w-3 shrink-0 opacity-75" />
    case 'file-view':
      return <FileText className="h-3 w-3 shrink-0 opacity-75" />
    case 'browser':
      return <Globe className="h-3 w-3 shrink-0 opacity-75" />
    case 'compile':
      return <FileCode2 className="h-3 w-3 shrink-0 opacity-75" />
    case 'review':
      return <GitCompareArrows className="h-3 w-3 shrink-0 opacity-75" />
    case 'newtab':
      return <FileText className="h-3 w-3 shrink-0 opacity-65" />
  }
}

export const RightDock = React.forwardRef<RightDockHandle, RightDockProps>(
  function RightDock({ side = 'right', onQuickFeed, onDirectInject }, ref) {
    const rightDockOpen = useWorkbenchStore((s) => s.rightDockOpen)
    const rightDockMaximized = useWorkbenchStore((s) => s.rightDockMaximized)
    const rightTabs = useWorkbenchStore((s) => s.rightTabs)
    const activeRightTabId = useWorkbenchStore((s) => s.activeRightTabId)
    const setActiveRightTab = useWorkbenchStore((s) => s.setActiveRightTab)
    const openNewRightTab = useWorkbenchStore((s) => s.openNewRightTab)
    const openRightFeatureTab = useWorkbenchStore((s) => s.openRightFeatureTab)
    const updateRightTab = useWorkbenchStore((s) => s.updateRightTab)
    const closeRightTab = useWorkbenchStore((s) => s.closeRightTab)
    const closeOtherRightTabs = useWorkbenchStore((s) => s.closeOtherRightTabs)
    const closeAllRightTabs = useWorkbenchStore((s) => s.closeAllRightTabs)
    const setRightDockOpen = useWorkbenchStore((s) => s.setRightDockOpen)
    const toggleRightDockMaximized = useWorkbenchStore((s) => s.toggleRightDockMaximized)
    const addCardAt = useWorkbenchStore((s) => s.addCardAt)
    const showToast = useWorkbenchStore((s) => s.showToast)

    const terminalRefs = React.useRef<Map<string, TerminalPaneHandle>>(new Map())

    React.useEffect(() => {
      return window.workbench.onBrowserOpenTab((url) => {
        openRightFeatureTab('browser', undefined, url)
      })
    }, [openRightFeatureTab])

    const resolveTargetTerminal = React.useCallback((): {
      tabId: string
      handle: TerminalPaneHandle
    } | null => {
      const s = useWorkbenchStore.getState()
      const candidates = [
        s.activeRightTabId,
        s.lastActiveTerminalTabId,
        ...s.rightTabs.filter((t) => t.type === 'terminal').map((t) => t.id)
      ].filter((id): id is string => Boolean(id))

      for (const id of candidates) {
        const h = terminalRefs.current.get(id)
        if (h) return { tabId: id, handle: h }
      }
      return null
    }, [])

    React.useImperativeHandle(
      ref,
      () => ({
        feedText: (text: string, submit = true) => {
          const target = resolveTargetTerminal()
          if (!target) {
            openRightFeatureTab('terminal')
            showToast('已新建终端标签，待启动后可再次投喂')
            return
          }
          setActiveRightTab(target.tabId)
          target.handle.feedText(text, submit)
        },
        injectRaw: (text: string) => {
          const target = resolveTargetTerminal()
          if (!target) {
            openRightFeatureTab('terminal')
            showToast('已新建终端标签，待启动后可再次插入')
            return
          }
          setActiveRightTab(target.tabId)
          target.handle.injectRaw(text)
        },
        restartActiveTerminal: () => {
          const target = resolveTargetTerminal()
          if (target) {
            setActiveRightTab(target.tabId)
            target.handle.restart()
          } else {
            openRightFeatureTab('terminal')
          }
        }
      }),
      [openRightFeatureTab, resolveTargetTerminal, setActiveRightTab, showToast]
    )

    const handleCopyPath = React.useCallback(
      (fullPath: string, relPath: string) => {
        const mode = useWorkbenchStore.getState().settings.copyPathMode
        const text = mode === 'absolute' ? fullPath : relPath
        void navigator.clipboard.writeText(text)
        showToast(mode === 'absolute' ? '已复制绝对路径' : '已复制相对路径')
      },
      [showToast]
    )

    const handleSendEntryToCanvas = React.useCallback(
      (entry: WorkspaceFileEntry) => {
        const mode = useWorkbenchStore.getState().settings.copyPathMode
        const displayPath = mode === 'absolute' ? entry.fullPath : entry.relPath
        addCardAt(260 + Math.random() * 80, 180 + Math.random() * 60, {
          title: entry.name,
          body: `${entry.isDir ? '目录' : '文件'}：\`${displayPath}\``
        })
        showToast(`已发送「${entry.name}」到画布`)
      },
      [addCardAt, showToast]
    )

    const handleSendContentToCanvas = React.useCallback(
      (title: string, body: string) => {
        addCardAt(260 + Math.random() * 80, 180 + Math.random() * 60, { title, body })
        showToast(`已将「${title}」创建为画布卡片`)
      },
      [addCardAt, showToast]
    )

    const activeTab = rightTabs.find((t) => t.id === activeRightTabId)
    const isDarkSurface = activeTab?.type === 'terminal'

    return (
      <section className="flex h-full w-full flex-col overflow-hidden bg-[var(--bg-card)]">
        {/* Ultra-slim 28px browser-style tab strip with single collapse button on right */}
        <div
          className={cn(
            'flex h-7 shrink-0 items-center justify-between gap-1 border-b px-1.5 select-none',
            isDarkSurface
              ? 'border-[var(--border-terminal)] bg-[var(--bg-terminal)] text-[#c8c3ba]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[var(--text-secondary)]'
          )}
        >
          <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {rightTabs.map((tab) => {
              const active = tab.id === activeRightTabId
              return (
                <ContextMenu.Root key={tab.id}>
                  <ContextMenu.Trigger asChild>
                    <div
                      onClick={() => setActiveRightTab(tab.id)}
                      onMouseDown={(e) => {
                        if (e.button === 1) {
                          e.preventDefault()
                          closeRightTab(tab.id)
                        }
                      }}
                      title={tab.title}
                      className={cn(
                        'group flex h-5.5 max-w-[144px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded px-2 text-[11px] transition-colors',
                        active
                          ? isDarkSurface
                            ? 'bg-white/12 font-medium text-[#f2eee7]'
                            : 'bg-[var(--bg-card)] font-medium text-[var(--text-primary)] shadow-[0_1px_1px_rgba(0,0,0,0.04)]'
                          : isDarkSurface
                            ? 'text-[#9d988f] hover:bg-white/6 hover:text-[#e5e0d7]'
                            : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                      )}
                    >
                      {getTabIcon(tab.type)}
                      <span className="truncate">{tab.title}</span>
                      <button
                        type="button"
                        aria-label={`关闭 ${tab.title}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          closeRightTab(tab.id)
                        }}
                        className={cn(
                          'ml-0.5 flex h-3.5 w-3.5 shrink-0 cursor-pointer items-center justify-center rounded opacity-60 transition-opacity hover:opacity-100',
                          isDarkSurface ? 'hover:bg-white/15' : 'hover:bg-[var(--bg-muted)]'
                        )}
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  </ContextMenu.Trigger>
                  <ContextMenu.Portal>
                    <ContextMenu.Content className="wb-popover-in z-50 w-max min-w-[148px] rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1 text-xs text-[var(--text-primary)] shadow-lg">
                      <ContextMenu.Item
                        onSelect={() => closeRightTab(tab.id)}
                        className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
                      >
                        <span>关闭当前标签</span>
                      </ContextMenu.Item>
                      <ContextMenu.Item
                        onSelect={() => closeOtherRightTabs(tab.id)}
                        className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
                      >
                        <span>关闭其他标签</span>
                      </ContextMenu.Item>
                      <ContextMenu.Item
                        onSelect={closeAllRightTabs}
                        className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
                      >
                        <span>关闭全部标签</span>
                      </ContextMenu.Item>
                    </ContextMenu.Content>
                  </ContextMenu.Portal>
                </ContextMenu.Root>
              )
            })}

            <Tooltip content="新标签页" side="bottom">
              <button
                type="button"
                aria-label="新建右边栏标签页"
                onClick={openNewRightTab}
                className={cn(
                  'flex h-5.5 w-5.5 shrink-0 cursor-pointer items-center justify-center rounded transition-colors',
                  isDarkSurface
                    ? 'text-[#9d988f] hover:bg-white/10 hover:text-[#f2eee7]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                )}
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </Tooltip>
          </div>

          {/* Maximize/restore + collapse controls */}
          <div className="flex shrink-0 items-center gap-0.5">
            <Tooltip
              content={rightDockMaximized ? '还原分屏 (Ctrl+Shift+J)' : '全屏工作坞 (Ctrl+Shift+J)'}
              side="bottom"
            >
              <button
                type="button"
                aria-label={rightDockMaximized ? '还原工作坞宽度' : '最大化工作坞'}
                onClick={toggleRightDockMaximized}
                className={cn(
                  'flex h-5.5 w-5.5 shrink-0 cursor-pointer items-center justify-center rounded transition-colors',
                  isDarkSurface
                    ? 'text-[#9d988f] hover:bg-white/10 hover:text-[#f2eee7]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                )}
              >
                {rightDockMaximized ? (
                  <Minimize2 className="h-3 w-3" />
                ) : (
                  <Maximize2 className="h-3 w-3" />
                )}
              </button>
            </Tooltip>

            <Tooltip content="收起工作坞，露出底层画布 (Ctrl+J)" side="bottom">
              <button
                type="button"
                aria-label="收起工作坞"
                onClick={() => setRightDockOpen(false)}
                className={cn(
                  'flex h-5.5 w-5.5 shrink-0 cursor-pointer items-center justify-center rounded transition-colors',
                  isDarkSurface
                    ? 'text-[#9d988f] hover:bg-white/10 hover:text-[#f2eee7]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                )}
              >
                {side === 'right' ? (
                  <PanelRightClose className="h-3.5 w-3.5" />
                ) : (
                  <PanelLeftClose className="h-3.5 w-3.5" />
                )}
              </button>
            </Tooltip>
          </div>
        </div>

        {/* Tab content stack (keep terminal & browser mounted when inactive so sessions persist) */}
        <div className="relative min-h-0 flex-1 overflow-hidden">
          {rightTabs.map((tab) => {
            const isActive = tab.id === activeRightTabId
            if (tab.type === 'terminal') {
              return (
                <div
                  key={tab.id}
                  className={cn('h-full w-full', !isActive && 'hidden')}
                >
                  <TerminalPane
                    ref={(instance) => {
                      if (instance) {
                        terminalRefs.current.set(tab.id, instance)
                      } else {
                        terminalRefs.current.delete(tab.id)
                      }
                    }}
                    visible={isActive && rightDockOpen}
                    onQuickFeed={onQuickFeed}
                    onOpenCompilePreview={() => openRightFeatureTab('compile')}
                    onShellChange={(shellName) => {
                      updateRightTab(tab.id, { title: shellName || '终端' })
                    }}
                  />
                </div>
              )
            }

            if (tab.type === 'browser') {
              return (
                <div
                  key={tab.id}
                  className={cn('h-full w-full', !isActive && 'hidden')}
                >
                  <BrowserPane tabId={tab.id} initialUrl={tab.url} />
                </div>
              )
            }

            if (!isActive) return null

            if (tab.type === 'newtab') {
              return (
                <div key={tab.id} className="wb-tab-fade h-full w-full">
                  <NewTabLauncher tabId={tab.id} />
                </div>
              )
            }

            if (tab.type === 'files') {
              return (
                <div key={tab.id} className="wb-tab-fade h-full w-full">
                  <FileExplorerPane
                    onCopyPath={handleCopyPath}
                    onSendEntryToCanvas={handleSendEntryToCanvas}
                  />
                </div>
              )
            }

            if (tab.type === 'file-view') {
              return (
                <div key={tab.id} className="wb-tab-fade h-full w-full">
                  <FileViewerPane
                    filePath={tab.filePath}
                    relPath={tab.relPath}
                    forceRaw={tab.forceRaw}
                    onCopyPath={handleCopyPath}
                    onSendContentToCanvas={handleSendContentToCanvas}
                  />
                </div>
              )
            }

            if (tab.type === 'compile') {
              return (
                <div key={tab.id} className="wb-tab-fade h-full w-full">
                  <CompilePreviewPane
                    onFeedByFile={onQuickFeed}
                    onDirectInject={onDirectInject}
                  />
                </div>
              )
            }

            return (
              <div key={tab.id} className="wb-tab-fade h-full w-full">
                <GitReviewPane />
              </div>
            )
          })}
        </div>
      </section>
    )
  }
)
