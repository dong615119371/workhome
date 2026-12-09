import * as React from 'react'
import { GitBranch, RefreshCw } from 'lucide-react'
import type { GitStatusSummary } from '@shared/types'
import { useWorkbenchStore } from '@/store/workbenchStore'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'

export function GitReviewPane(): React.JSX.Element {
  const { t } = useT()
  const workspaceFolder = useWorkbenchStore((s) => s.workspaceFolder)
  const [summary, setSummary] = React.useState<GitStatusSummary | null>(null)
  const [selectedPath, setSelectedPath] = React.useState<string | null>(null)
  const [diffText, setDiffText] = React.useState<string>('')
  const [loading, setLoading] = React.useState(false)

  const refresh = React.useCallback(async () => {
    if (!workspaceFolder) return
    setLoading(true)
    try {
      const res = await window.workbench.getGitSummary(workspaceFolder)
      setSummary(res)
      if (res.changedFiles.length > 0) {
        const keep = res.changedFiles.find((f) => f.path === selectedPath)
        const target = keep?.path ?? res.changedFiles[0].path
        setSelectedPath(target)
        const diff = await window.workbench.getGitFileDiff(workspaceFolder, target)
        setDiffText(diff)
      } else {
        setSelectedPath(null)
        setDiffText('')
      }
    } finally {
      setLoading(false)
    }
  }, [selectedPath, workspaceFolder])

  React.useEffect(() => {
    void refresh()
  }, [refresh])

  const selectFile = async (relPath: string): Promise<void> => {
    setSelectedPath(relPath)
    const diff = await window.workbench.getGitFileDiff(workspaceFolder, relPath)
    setDiffText(diff)
  }

  return (
    <div className="flex h-full w-full flex-col bg-[var(--bg-card)] text-[var(--text-primary)]">
      <div className="flex h-7 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/50 px-3 text-[11px] text-[var(--text-muted)]">
        <div className="flex min-w-0 items-center gap-1.5">
          <GitBranch className="h-3 w-3 shrink-0" />
          <span className="truncate font-mono">
            {summary?.isRepo ? summary.branch || 'HEAD' : t('git.notRepo')}
          </span>
          {summary?.isRepo && (
            <span className="shrink-0 whitespace-nowrap">
              {t('git.changedCount', { count: summary.changedFiles.length })}
            </span>
          )}
        </div>
        <button
          type="button"
          title={t('git.refreshTitle')}
          onClick={() => void refresh()}
          className="flex h-5.5 w-5.5 shrink-0 cursor-pointer items-center justify-center rounded hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <RefreshCw className={cn('h-3 w-3', loading && 'animate-spin')} />
        </button>
      </div>

      {!summary?.isRepo ? (
        <div className="flex flex-1 items-center justify-center text-xs text-[var(--text-muted)]">
          {t('git.notRepoEmpty')}
        </div>
      ) : summary.changedFiles.length === 0 ? (
        <div className="flex flex-1 items-center justify-center text-xs text-[var(--text-muted)]">
          {t('git.clean')}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Changed file list */}
          <div className="max-h-[34%] shrink-0 overflow-y-auto border-b border-[var(--border-subtle)] p-1.5">
            {summary.changedFiles.map((f) => {
              const active = f.path === selectedPath
              return (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => void selectFile(f.path)}
                  className={cn(
                    'flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1 text-left text-xs transition-colors',
                    active
                      ? 'bg-[var(--bg-muted)] font-medium text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  )}
                >
                  <span
                    className={cn(
                      'w-5 shrink-0 font-mono text-[10.5px] font-semibold',
                      f.status.includes('D')
                        ? 'text-[var(--edge-constrain)]'
                        : f.status.includes('?') || f.status.includes('A')
                          ? 'text-[var(--card-stripe-sage)]'
                          : 'text-[var(--card-stripe-amber)]'
                    )}
                  >
                    {f.status}
                  </span>
                  <span className="truncate font-mono text-[11px]">{f.path}</span>
                </button>
              )
            })}
          </div>

          {/* Diff content */}
          <div className="flex-1 overflow-auto bg-[var(--bg-app)] p-2.5 font-mono text-[11.5px] leading-relaxed select-text">
            {diffText.split('\n').map((line, i) => (
              <div
                key={i}
                className={cn(
                  'whitespace-pre-wrap break-all px-1.5',
                  line.startsWith('+') && !line.startsWith('+++')
                    ? 'bg-[#2e6b3e]/18 text-[#58a66d]'
                    : line.startsWith('-') && !line.startsWith('---')
                      ? 'bg-[#a63a2e]/18 text-[#df695b]'
                      : line.startsWith('@@')
                        ? 'text-[var(--card-stripe-slate)]'
                        : 'text-[var(--text-secondary)]'
                )}
              >
                {line || ' '}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
