import * as React from 'react'
import { SafeMarkdown } from '../ui/SafeMarkdown'
import { Code2, Copy, Eye, Pencil, PlusSquare, RefreshCw, Save } from 'lucide-react'
import type { WorkspaceFileContent } from '@shared/types'
import { useWorkbenchStore } from '@/store/workbenchStore'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'

interface FileViewerPaneProps {
  filePath: string
  relPath: string
  forceRaw?: boolean
  onCopyPath: (fullPath: string, relPath: string) => void
  onSendContentToCanvas: (title: string, body: string) => void
}

export function FileViewerPane({
  filePath,
  relPath,
  forceRaw = false,
  onCopyPath,
  onSendContentToCanvas
}: FileViewerPaneProps): React.JSX.Element {
  const { t } = useT()
  const workspaceFolder = useWorkbenchStore((s) => s.workspaceFolder)
  const showToast = useWorkbenchStore((s) => s.showToast)

  const [fileData, setFileData] = React.useState<WorkspaceFileContent | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [rawMode, setRawMode] = React.useState<boolean>(forceRaw)
  const [editing, setEditing] = React.useState<boolean>(false)
  const [draft, setDraft] = React.useState<string>('')
  const [dirty, setDirty] = React.useState<boolean>(false)
  const [loading, setLoading] = React.useState(false)

  React.useEffect(() => {
    setRawMode(forceRaw)
    setEditing(false)
    setDirty(false)
  }, [filePath, forceRaw])

  const loadFile = React.useCallback(async () => {
    if (!workspaceFolder) return
    setLoading(true)
    setError(null)
    try {
      const res = await window.workbench.readWorkspaceFile(workspaceFolder, filePath, rawMode)
      setFileData(res)
      if (res.kind === 'markdown' || res.kind === 'text') {
        setDraft(res.content ?? '')
        setDirty(false)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('viewer.readFailed'))
    } finally {
      setLoading(false)
    }
  }, [filePath, rawMode, workspaceFolder])

  React.useEffect(() => {
    void loadFile()
  }, [loadFile])

  const saveEdit = React.useCallback(async () => {
    if (!fileData || fileData.truncated) return
    try {
      await window.workbench.saveWorkspaceFile(filePath, draft)
      setFileData((prev) => (prev ? { ...prev, content: draft } : prev))
      setDirty(false)
      showToast(t('viewer.saved', { name: fileData.name }))
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('viewer.saveFailed'))
    }
  }, [draft, fileData, filePath, showToast, t])

  const isTextEditable =
    (fileData?.kind === 'markdown' || fileData?.kind === 'text') && !fileData.truncated

  const handleSendToCanvas = (): void => {
    if (!fileData) return
    const preview =
      fileData.kind === 'markdown' || fileData.kind === 'text'
        ? (editing ? draft : (fileData.content ?? '')).slice(0, 600).trim()
        : t('viewer.fileLabel', { rel: relPath })
    onSendContentToCanvas(
      fileData.name,
      preview
        ? `${preview}\n\n${t('viewer.sourceLabel', { rel: `\`${relPath}\`` })}`
        : t('viewer.sourceLabel', { rel: `\`${relPath}\`` })
    )
  }

  return (
    <div className="flex h-full w-full flex-col bg-[var(--bg-card)] text-[var(--text-primary)]">
      {/* Slim 28px path & quick actions strip */}
      <div className="flex h-7 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/50 px-2.5 text-[11px]">
        <div className="flex min-w-0 items-center gap-1.5">
          {dirty && (
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--card-stripe-amber)]"
              title={t('viewer.unsavedTitle')}
            />
          )}
          <span className="min-w-0 truncate font-mono text-[var(--text-muted)]" title={filePath}>
            {relPath}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-0.5 whitespace-nowrap">
          {isTextEditable && (
            <>
              {editing ? (
                <>
                  <button
                    type="button"
                    title={t('viewer.saveTip')}
                    onClick={() => void saveEdit()}
                    className="flex h-5.5 cursor-pointer items-center gap-1 whitespace-nowrap rounded px-1.5 text-[10.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <Save className="h-3 w-3" />
                    <span>{t('common.save')}</span>
                  </button>
                  <button
                    type="button"
                    title={t('viewer.exitEditTip')}
                    onClick={() => setEditing(false)}
                    className="flex h-5.5 cursor-pointer items-center gap-1 whitespace-nowrap rounded px-1.5 text-[10.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  >
                    <Eye className="h-3 w-3" />
                    <span>{t('common.preview')}</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  title={t('viewer.editTextTip')}
                  onClick={() => {
                    setDraft(fileData?.content ?? '')
                    setEditing(true)
                  }}
                  className="flex h-5.5 cursor-pointer items-center gap-1 whitespace-nowrap rounded px-1.5 text-[10.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <Pencil className="h-3 w-3" />
                  <span>{t('common.edit')}</span>
                </button>
              )}
            </>
          )}

          {fileData?.kind === 'markdown' && !editing && (
            <button
              type="button"
              title={rawMode ? t('viewer.renderReading') : t('viewer.viewSource')}
              onClick={() => setRawMode((v) => !v)}
              className="flex h-5.5 cursor-pointer items-center gap-1 whitespace-nowrap rounded px-1.5 text-[10.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              {rawMode ? <Eye className="h-3 w-3" /> : <Code2 className="h-3 w-3" />}
              <span>{rawMode ? t('viewer.reading') : t('viewer.source')}</span>
            </button>
          )}
          <button
            type="button"
            title={t('viewer.copyPathTip')}
            onClick={() => onCopyPath(filePath, relPath)}
            className="flex h-5.5 w-5.5 cursor-pointer items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Copy className="h-3 w-3" />
          </button>
          <button
            type="button"
            title={t('viewer.sendToCanvasTip')}
            onClick={handleSendToCanvas}
            className="flex h-5.5 w-5.5 cursor-pointer items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <PlusSquare className="h-3 w-3" />
          </button>
          <button
            type="button"
            title={t('viewer.reloadTip')}
            onClick={() => void loadFile()}
            className="flex h-5.5 w-5.5 cursor-pointer items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <RefreshCw className={cn('h-3 w-3', loading && 'animate-spin')} />
          </button>
        </div>
      </div>

      {/* Document content / lightweight text editor */}
      {editing && isTextEditable ? (
        <textarea
          autoFocus
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value)
            setDirty(true)
          }}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
              e.preventDefault()
              e.stopPropagation()
              void saveEdit()
            }
          }}
          spellCheck={false}
          className="h-full w-full flex-1 resize-none bg-[var(--bg-app)] p-4 font-mono text-[12.5px] leading-relaxed text-[var(--text-primary)] focus:outline-none select-text"
        />
      ) : (
        <div className="flex-1 overflow-auto p-4 select-text">
          {error ? (
            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3 text-xs text-[var(--edge-constrain)]">
              {error}
            </div>
          ) : !fileData ? (
            <div className="py-8 text-center text-xs text-[var(--text-muted)]">
              {t('viewer.loading')}
            </div>
          ) : fileData.kind === 'image' && fileData.dataUrl ? (
            <div className="flex h-full items-center justify-center">
              <img
                src={fileData.dataUrl}
                alt={fileData.name}
                className="max-h-full max-w-full rounded border border-[var(--border-subtle)] object-contain"
              />
            </div>
          ) : fileData.kind === 'binary' ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              {t('viewer.binaryUnsupported', {
                size: (fileData.size / 1024).toFixed(1)
              })}
            </div>
          ) : fileData.kind === 'too-large' ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              {t('viewer.tooLarge', {
                size: (fileData.size / (1024 * 1024)).toFixed(1)
              })}
            </div>
          ) : fileData.kind === 'markdown' && !rawMode ? (
            <article className="wb-doc-md text-[13px] leading-relaxed text-[var(--text-primary)]">
              <SafeMarkdown>{fileData.content ?? ''}</SafeMarkdown>
              {fileData.truncated && (
                <p className="mt-4 text-[11px] text-[var(--text-muted)]">
                  {t('viewer.truncatedNote')}
                </p>
              )}
            </article>
          ) : (
            <pre className="font-mono text-[12px] leading-relaxed whitespace-pre-wrap break-words text-[var(--text-primary)]">
              {fileData.content ?? ''}
              {fileData.truncated ? `\n\n${t('viewer.truncatedSuffix')}` : ''}
            </pre>
          )}
        </div>
      )}
    </div>
  )
}
