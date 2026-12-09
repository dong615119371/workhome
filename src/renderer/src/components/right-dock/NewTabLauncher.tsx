import * as React from 'react'
import {
  FileCode2,
  FileText,
  Folder,
  GitCompareArrows,
  Globe,
  Search,
  Terminal as TerminalIcon
} from 'lucide-react'
import type { WorkspaceFileEntry } from '@shared/types'
import { useWorkbenchStore } from '@/store/workbenchStore'
import { isImeEvent } from '@/lib/ime'
import { useT } from '@/lib/i18n'

interface NewTabLauncherProps {
  tabId: string
}

function normalizeUrlCandidate(input: string): string | null {
  const s = input.trim()
  if (!s) return null
  if (/^https?:\/\//i.test(s)) return s
  if (/^localhost(:\d+)?(\/.*)?$/i.test(s) || /^127\.0\.0\.1(:\d+)?(\/.*)?$/i.test(s)) {
    return `http://${s}`
  }
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(s) && !s.endsWith('.md') && !s.endsWith('.ts') && !s.endsWith('.tsx') && !s.endsWith('.js') && !s.endsWith('.json') && !s.endsWith('.canvas')) {
    return `https://${s}`
  }
  return null
}

export function NewTabLauncher({ tabId }: NewTabLauncherProps): React.JSX.Element {
  const { t } = useT()
  const workspaceFolder = useWorkbenchStore((s) => s.workspaceFolder)
  const settings = useWorkbenchStore((s) => s.settings)
  const openRightFeatureTab = useWorkbenchStore((s) => s.openRightFeatureTab)
  const openFilePreviewTab = useWorkbenchStore((s) => s.openFilePreviewTab)
  const openLocalInBrowserTab = useWorkbenchStore((s) => s.openLocalInBrowserTab)

  const [query, setQuery] = React.useState('')
  const [matches, setMatches] = React.useState<WorkspaceFileEntry[]>([])
  const [isGitRepo, setIsGitRepo] = React.useState(false)
  const [changedCount, setChangedCount] = React.useState(0)

  React.useEffect(() => {
    if (!workspaceFolder) return
    let cancelled = false
    void window.workbench.getGitSummary(workspaceFolder).then((res) => {
      if (!cancelled) {
        setIsGitRepo(res.isRepo)
        setChangedCount(res.changedFiles.length)
      }
    })
    return () => {
      cancelled = true
    }
  }, [workspaceFolder])

  React.useEffect(() => {
    const trimmed = query.trim()
    if (!workspaceFolder || !trimmed) {
      setMatches([])
      return
    }
    let cancelled = false
    const t = setTimeout(() => {
      void window.workbench.searchWorkspaceFiles(workspaceFolder, trimmed, 10).then((res) => {
        if (!cancelled) setMatches(res)
      })
    }, 90)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [query, workspaceFolder])

  const urlCandidate = React.useMemo(() => normalizeUrlCandidate(query), [query])

  const openMatchedFile = (file: WorkspaceFileEntry): void => {
    if ((file.ext === '.html' || file.ext === '.htm') && settings.openWebFilesInBrowser) {
      void openLocalInBrowserTab(file.fullPath, file.name, tabId)
      return
    }
    openFilePreviewTab(file.fullPath, file.relPath, file.name, { replaceTabId: tabId })
  }

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault()
    if (urlCandidate) {
      openRightFeatureTab('browser', tabId, urlCandidate)
      return
    }
    if (matches.length > 0) {
      openMatchedFile(matches[0])
    }
  }

  const actions: {
    id: 'files' | 'browser' | 'terminal' | 'compile' | 'review'
    title: string
    desc: string
    icon: React.ReactNode
    visible: boolean
  }[] = [
    {
      id: 'files',
      title: t('newtab.action.files.title'),
      desc: t('newtab.action.files.desc'),
      icon: <Folder className="h-4.5 w-4.5" />,
      visible: true
    },
    {
      id: 'browser',
      title: t('newtab.action.browser.title'),
      desc: t('newtab.action.browser.desc'),
      icon: <Globe className="h-4.5 w-4.5" />,
      visible: true
    },
    {
      id: 'terminal',
      title: t('newtab.action.terminal.title'),
      desc: t('newtab.action.terminal.desc'),
      icon: <TerminalIcon className="h-4.5 w-4.5" />,
      visible: true
    },
    {
      id: 'compile',
      title: t('newtab.action.compile.title'),
      desc: t('newtab.action.compile.desc'),
      icon: <FileCode2 className="h-4.5 w-4.5" />,
      visible: true
    },
    {
      id: 'review',
      title: t('newtab.action.review.title'),
      desc:
        changedCount > 0
          ? t('newtab.action.review.descCount', { count: changedCount })
          : t('newtab.action.review.desc'),
      icon: <GitCompareArrows className="h-4.5 w-4.5" />,
      visible: isGitRepo
    }
  ]

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto bg-[var(--bg-card)] px-5 py-5 text-[var(--text-primary)]">
      <div className="mx-auto w-full max-w-[460px]">
        {/* Rounded pill search bar */}
        <form onSubmit={handleSubmit} className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (isImeEvent(e) && e.key === 'Enter') {
                e.preventDefault()
              }
            }}
            placeholder={t('newtab.searchPlaceholder')}
            className="h-10 w-full rounded-full border border-[var(--border-subtle)] bg-[var(--bg-app)] pr-4 pl-10 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none select-text"
          />
        </form>

        {/* Live search results or direct URL entry */}
        {query.trim() && (
          <div className="mt-2.5 overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-1">
            {urlCandidate && (
              <button
                type="button"
                onClick={() => openRightFeatureTab('browser', tabId, urlCandidate)}
                className="flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                <Globe className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                <span className="min-w-0 flex-1 truncate">{urlCandidate}</span>
                <span className="shrink-0 whitespace-nowrap rounded-full bg-[var(--bg-muted)] px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
                  {t('newtab.visitUrl')}
                </span>
              </button>
            )}
            {matches.map((file) => (
              <button
                key={file.fullPath}
                type="button"
                onClick={() => openMatchedFile(file)}
                className="flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                <span className="min-w-0 flex-1 truncate text-[var(--text-primary)]">
                  {file.name}
                </span>
                <span className="max-w-[160px] shrink-0 truncate font-mono text-[10.5px] text-[var(--text-muted)]">
                  {file.relPath}
                </span>
              </button>
            ))}
            {!urlCandidate && matches.length === 0 && (
              <div className="px-3 py-2.5 text-center text-[11px] text-[var(--text-muted)]">
                {t('newtab.noMatches')}
              </div>
            )}
          </div>
        )}

        {/* Open launcher section matching reference aesthetics */}
        <div className="mt-6">
          <div className="mb-2.5 px-1 text-sm font-semibold tracking-tight text-[var(--text-primary)]">
            {t('newtab.openSection')}
          </div>

          <div className="space-y-1.5">
            {actions
              .filter((a) => a.visible)
              .map((item) => (
                <div
                  key={item.id}
                  onClick={() => openRightFeatureTab(item.id, tabId)}
                  className="group flex cursor-pointer items-center gap-3.5 rounded-xl px-2.5 py-2.5 transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)]/70 text-[var(--text-secondary)] transition-colors group-hover:text-[var(--text-primary)]">
                    {item.icon}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                      {item.title}
                    </div>
                    <div className="mt-0.5 truncate text-[11.5px] text-[var(--text-muted)]">
                      {item.desc}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      openRightFeatureTab(item.id, tabId)
                    }}
                    className="shrink-0 whitespace-nowrap cursor-pointer rounded-full bg-[var(--bg-muted)] px-3.5 py-1 text-[11.5px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--border-strong)]/40"
                  >
                    {t('newtab.openButton')}
                  </button>
                </div>
              ))}
          </div>
        </div>
      </div>
    </div>
  )
}
