import * as React from 'react'
import * as ContextMenu from '@radix-ui/react-context-menu'
import {
  ChevronLeft,
  ChevronRight,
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
import { Tooltip } from '../ui/primitives'

const FileViewerPane = React.lazy(() =>
  import('./FileViewerPane').then((m) => ({ default: m.FileViewerPane }))
)
const BrowserPane = React.lazy(() =>
  import('./BrowserPane').then((m) => ({ default: m.BrowserPane }))
)
const CompilePreviewPane = React.lazy(() =>
  import('./CompilePreviewPane').then((m) => ({ default: m.CompilePreviewPane }))
)
const GitReviewPane = React.lazy(() =>
  import('./GitReviewPane').then((m) => ({ default: m.GitReviewPane }))
)
import { isImeEvent } from '@/lib/ime'
import { resolveEffectiveFeedTerminalId } from '@/lib/compileFeed'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'

export interface RightDockFeedResult {
  fed: boolean
  tabId: string | null
}

export interface RightDockHandle {
  /** Returns `{ fed: true, tabId }` when fed into an existing terminal, `{ fed: false, tabId: null }` when a new tab had to be spawned. */
  feedText: (text: string, submit?: boolean, preferredTabId?: string | null) => RightDockFeedResult
  injectRaw: (text: string, preferredTabId?: string | null) => void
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
    const { t } = useT()
    const tabLabel = React.useCallback(
      (tab: RightTab): string =>
        tab.titleKey ? t(tab.titleKey, tab.titleParams) : tab.title,
      [t]
    )
    const rightDockOpen = useWorkbenchStore((s) => s.rightDockOpen)
    const rightDockMaximized = useWorkbenchStore((s) => s.rightDockMaximized)
    const rightTabs = useWorkbenchStore((s) => s.rightTabs)
    const activeRightTabId = useWorkbenchStore((s) => s.activeRightTabId)
    const setActiveRightTab = useWorkbenchStore((s) => s.setActiveRightTab)
    const openNewRightTab = useWorkbenchStore((s) => s.openNewRightTab)
    const openRightFeatureTab = useWorkbenchStore((s) => s.openRightFeatureTab)
    const updateRightTab = useWorkbenchStore((s) => s.updateRightTab)
    const renameRightTab = useWorkbenchStore((s) => s.renameRightTab)
    const setTerminalAutoTitle = useWorkbenchStore((s) => s.setTerminalAutoTitle)
    const closeRightTab = useWorkbenchStore((s) => s.closeRightTab)
    const closeOtherRightTabs = useWorkbenchStore((s) => s.closeOtherRightTabs)
    const closeAllRightTabs = useWorkbenchStore((s) => s.closeAllRightTabs)
    const setRightDockOpen = useWorkbenchStore((s) => s.setRightDockOpen)
    const toggleRightDockMaximized = useWorkbenchStore((s) => s.toggleRightDockMaximized)
    const addCardAt = useWorkbenchStore((s) => s.addCardAt)
    const insertLinkedFileCardsAt = useWorkbenchStore((s) => s.insertLinkedFileCardsAt)
    const showToast = useWorkbenchStore((s) => s.showToast)

    const terminalRefs = React.useRef<Map<string, TerminalPaneHandle>>(new Map())
    const tabStripRef = React.useRef<HTMLDivElement>(null)
    const tabItemRefs = React.useRef<Map<string, HTMLDivElement>>(new Map())
    const [tabScrollState, setTabScrollState] = React.useState({ left: false, right: false })
    const [renamingTabId, setRenamingTabId] = React.useState<string | null>(null)
    const [renameDraft, setRenameDraft] = React.useState('')
    const renameComposingRef = React.useRef(false)
    const renameInputRef = React.useRef<HTMLInputElement>(null)
    const skipMenuCloseFocusRef = React.useRef(false)

    const updateTabScrollState = React.useCallback(() => {
      const el = tabStripRef.current
      if (!el) return
      const left = el.scrollLeft > 2
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
      setTabScrollState((prev) =>
        prev.left === left && prev.right === right ? prev : { left, right }
      )
    }, [])

    React.useEffect(() => {
      const el = tabStripRef.current
      if (!el) return
      updateTabScrollState()
      const ro = new ResizeObserver(updateTabScrollState)
      ro.observe(el)
      return () => ro.disconnect()
    }, [rightTabs.length, updateTabScrollState])

    React.useEffect(() => {
      const activeEl = tabItemRefs.current.get(activeRightTabId)
      if (activeEl) {
        activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
      }
      const timer = setTimeout(updateTabScrollState, 160)
      return () => clearTimeout(timer)
    }, [activeRightTabId, rightTabs.length, updateTabScrollState])

    const scrollTabsBy = React.useCallback((delta: number) => {
      const el = tabStripRef.current
      if (!el) return
      el.scrollBy({ left: delta, behavior: 'smooth' })
    }, [])

    const beginRenameTab = React.useCallback(
      (tab: RightTab) => {
        if (tab.type !== 'terminal') return
        skipMenuCloseFocusRef.current = true
        setRenamingTabId(tab.id)
        setRenameDraft(tabLabel(tab))
        setTimeout(() => {
          renameInputRef.current?.focus()
          renameInputRef.current?.select()
        }, 20)
      },
      [tabLabel]
    )

    const commitRenameTab = React.useCallback(() => {
      if (!renamingTabId) return
      const trimmed = renameDraft.trim()
      if (trimmed) {
        renameRightTab(renamingTabId, trimmed)
      }
      setRenamingTabId(null)
    }, [renameDraft, renameRightTab, renamingTabId])

    React.useEffect(() => {
      return window.workbench.onBrowserOpenTab((url) => {
        openRightFeatureTab('browser', undefined, url)
      })
    }, [openRightFeatureTab])

    const resolveTargetTerminal = React.useCallback(
      (
        preferredTabId?: string | null
      ): {
        tabId: string
        handle: TerminalPaneHandle
      } | null => {
        const s = useWorkbenchStore.getState()
        const effective = resolveEffectiveFeedTerminalId(s)
        const candidates = [
          preferredTabId,
          effective,
          s.activeRightTabId,
          s.lastActiveTerminalTabId,
          ...s.rightTabs.filter((t) => t.type === 'terminal').map((t) => t.id)
        ].filter((id): id is string => Boolean(id))

        for (const id of candidates) {
          const h = terminalRefs.current.get(id)
          if (h) return { tabId: id, handle: h }
        }
        return null
      },
      []
    )

    React.useImperativeHandle(
      ref,
      () => ({
        feedText: (text: string, submit = true, preferredTabId?: string | null): RightDockFeedResult => {
          const target = resolveTargetTerminal(preferredTabId)
          if (!target) {
            openRightFeatureTab('terminal')
            showToast(t('dock.toast.newTerminalFeed'))
            return { fed: false, tabId: null }
          }
          setActiveRightTab(target.tabId)
          const fed = target.handle.feedText(text, submit)
          return { fed, tabId: fed ? target.tabId : null }
        },
        injectRaw: (text: string, preferredTabId?: string | null) => {
          const target = resolveTargetTerminal(preferredTabId)
          if (!target) {
            openRightFeatureTab('terminal')
            showToast(t('dock.toast.newTerminalInsert'))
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
      [openRightFeatureTab, resolveTargetTerminal, setActiveRightTab, showToast, t]
    )

    const handleCopyPath = React.useCallback(
      (fullPath: string) => {
        void navigator.clipboard.writeText(fullPath)
        showToast(t('dock.toast.copiedAbs'))
      },
      [showToast, t]
    )

    const handleSendEntryToCanvas = React.useCallback(
      (entry: WorkspaceFileEntry) => {
        const x = 260 + Math.random() * 80
        const y = 180 + Math.random() * 60
        if (!entry.isDir) {
          insertLinkedFileCardsAt(x, y, [{ fullPath: entry.fullPath, name: entry.name }])
          return
        }
        addCardAt(x, y, {
          title: entry.name,
          body: `${t('dock.card.dirLabel')}：\`${entry.fullPath}\``
        })
        showToast(t('dock.toast.entrySent', { name: entry.name }))
      },
      [addCardAt, insertLinkedFileCardsAt, showToast, t]
    )

    const handleSendContentToCanvas = React.useCallback(
      (title: string, body: string) => {
        addCardAt(260 + Math.random() * 80, 180 + Math.random() * 60, { title, body })
        showToast(t('dock.toast.contentSent', { name: title }))
      },
      [addCardAt, showToast, t]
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
          <div className="flex min-w-0 flex-1 items-center gap-0.5">
            {tabScrollState.left && (
              <button
                type="button"
                aria-label={t('dock.scrollTabsLeft')}
                onClick={() => scrollTabsBy(-140)}
                className={cn(
                  'flex h-5 w-4 shrink-0 cursor-pointer items-center justify-center rounded transition-colors',
                  isDarkSurface
                    ? 'text-[#9d988f] hover:bg-white/10 hover:text-[#f2eee7]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                )}
              >
                <ChevronLeft className="h-3 w-3" />
              </button>
            )}
            <div
              ref={tabStripRef}
              onScroll={updateTabScrollState}
              onWheel={(e) => {
                const el = tabStripRef.current
                if (!el || el.scrollWidth <= el.clientWidth) return
                const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
                if (delta !== 0) {
                  el.scrollLeft += delta
                  updateTabScrollState()
                }
              }}
              className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {rightTabs.map((tab) => {
                const active = tab.id === activeRightTabId
                return (
                  <ContextMenu.Root key={tab.id}>
                    <ContextMenu.Trigger asChild>
                      <div
                        ref={(el) => {
                          if (el) {
                            tabItemRefs.current.set(tab.id, el)
                          } else {
                            tabItemRefs.current.delete(tab.id)
                          }
                        }}
                        onClick={() => setActiveRightTab(tab.id)}
                        onDoubleClick={(e) => {
                          if (tab.type === 'terminal') {
                            e.stopPropagation()
                            beginRenameTab(tab)
                          }
                        }}
                        onMouseDown={(e) => {
                          if (e.button === 1) {
                            e.preventDefault()
                            closeRightTab(tab.id)
                          }
                        }}
                        title={
                          tab.type === 'terminal'
                            ? `${tabLabel(tab)} (${t('dock.tab.renameTip')})`
                            : tabLabel(tab)
                        }
                        className={cn(
                          'group flex h-5.5 max-w-[120px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded px-2 text-[11px] transition-colors',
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
                      {renamingTabId === tab.id ? (
                        <input
                          ref={renameInputRef}
                          type="text"
                          value={renameDraft}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onBlur={commitRenameTab}
                          onCompositionStart={() => {
                            renameComposingRef.current = true
                          }}
                          onCompositionEnd={() => {
                            renameComposingRef.current = false
                          }}
                          onKeyDown={(e) => {
                            if (isImeEvent(e, renameComposingRef.current)) return
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              commitRenameTab()
                            } else if (e.key === 'Escape') {
                              e.preventDefault()
                              setRenamingTabId(null)
                            }
                          }}
                          className="w-20 rounded bg-black/25 px-1 py-0 text-[11px] text-inherit outline-none ring-1 ring-[var(--border-focus)]"
                        />
                      ) : (
                        <span className="truncate">{tabLabel(tab)}</span>
                      )}
                      <button
                        type="button"
                        aria-label={t('dock.closeTabAria', { name: tabLabel(tab) })}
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
                    <ContextMenu.Content
                      onCloseAutoFocus={(e) => {
                        if (skipMenuCloseFocusRef.current) {
                          skipMenuCloseFocusRef.current = false
                          e.preventDefault()
                        }
                      }}
                      className="wb-popover-in z-50 w-max min-w-[148px] rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1 text-xs text-[var(--text-primary)] shadow-lg"
                    >
                      {tab.type === 'terminal' && (
                        <>
                          <ContextMenu.Item
                            onSelect={() => beginRenameTab(tab)}
                            className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
                          >
                            <span>{t('dock.menu.renameTab')}</span>
                          </ContextMenu.Item>
                          <ContextMenu.Separator className="my-1 h-px bg-[var(--border-subtle)]" />
                        </>
                      )}
                      <ContextMenu.Item
                        onSelect={() => closeRightTab(tab.id)}
                        className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
                      >
                        <span>{t('dock.menu.closeCurrent')}</span>
                      </ContextMenu.Item>
                      <ContextMenu.Item
                        onSelect={() => closeOtherRightTabs(tab.id)}
                        className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
                      >
                        <span>{t('dock.menu.closeOthers')}</span>
                      </ContextMenu.Item>
                      <ContextMenu.Item
                        onSelect={closeAllRightTabs}
                        className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-1.5 outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)]"
                      >
                        <span>{t('dock.menu.closeAll')}</span>
                      </ContextMenu.Item>
                    </ContextMenu.Content>
                  </ContextMenu.Portal>
                </ContextMenu.Root>
              )
            })}

            </div>
            {tabScrollState.right && (
              <button
                type="button"
                aria-label={t('dock.scrollTabsRight')}
                onClick={() => scrollTabsBy(140)}
                className={cn(
                  'flex h-5 w-4 shrink-0 cursor-pointer items-center justify-center rounded transition-colors',
                  isDarkSurface
                    ? 'text-[#9d988f] hover:bg-white/10 hover:text-[#f2eee7]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                )}
              >
                <ChevronRight className="h-3 w-3" />
              </button>
            )}
            <Tooltip content={t('dock.newTabTip')} side="bottom">
              <button
                type="button"
                aria-label={t('dock.newTabAria')}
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
              content={
                rightDockMaximized ? t('dock.restoreTip') : t('dock.fullscreenTip')
              }
              side="bottom"
            >
              <button
                type="button"
                aria-label={
                  rightDockMaximized ? t('dock.restoreAria') : t('dock.maximizeAria')
                }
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

            <Tooltip content={t('dock.collapseTip')} side="bottom">
              <button
                type="button"
                aria-label={t('dock.collapseAria')}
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
                    tabId={tab.id}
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
                      setTerminalAutoTitle(tab.id, shellName || t('terminal.defaultName'), false)
                    }}
                    onFirstCommand={(commandTitle) => {
                      setTerminalAutoTitle(tab.id, commandTitle, true)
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
                  <React.Suspense fallback={<div className="h-full w-full" />}>
                    <BrowserPane tabId={tab.id} initialUrl={tab.url} />
                  </React.Suspense>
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
                  <React.Suspense fallback={<div className="h-full w-full" />}>
                    <FileViewerPane
                      filePath={tab.filePath}
                      relPath={tab.relPath}
                      forceRaw={tab.forceRaw}
                      onCopyPath={handleCopyPath}
                      onSendContentToCanvas={handleSendContentToCanvas}
                    />
                  </React.Suspense>
                </div>
              )
            }

            if (tab.type === 'compile') {
              return (
                <div key={tab.id} className="wb-tab-fade h-full w-full">
                  <React.Suspense fallback={<div className="h-full w-full" />}>
                    <CompilePreviewPane
                      onFeedByFile={onQuickFeed}
                      onDirectInject={onDirectInject}
                    />
                  </React.Suspense>
                </div>
              )
            }

            return (
              <div key={tab.id} className="wb-tab-fade h-full w-full">
                <React.Suspense fallback={<div className="h-full w-full" />}>
                  <GitReviewPane />
                </React.Suspense>
              </div>
            )
          })}
        </div>
      </section>
    )
  }
)
