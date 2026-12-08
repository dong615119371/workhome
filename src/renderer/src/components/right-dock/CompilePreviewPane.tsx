import * as React from 'react'
import { Check, Copy, History, Send, Settings, Terminal } from 'lucide-react'
import { compileCanvasToMarkdown } from '@shared/compiler'
import { DEFAULT_INJECTION_TEMPLATES, type CompiledSnapshotItem } from '@shared/types'
import { useWorkbenchStore } from '@/store/workbenchStore'
import { Button } from '../ui/primitives'

interface CompilePreviewPaneProps {
  onFeedByFile: () => Promise<void>
  onDirectInject: (markdown: string) => void
}

export function CompilePreviewPane({
  onFeedByFile,
  onDirectInject
}: CompilePreviewPaneProps): React.JSX.Element {
  const workspaceFolder = useWorkbenchStore((s) => s.workspaceFolder)
  const nodes = useWorkbenchStore((s) => s.nodes)
  const edges = useWorkbenchStore((s) => s.edges)
  const nextCid = useWorkbenchStore((s) => s.nextCid)
  const activeCanvasName = useWorkbenchStore((s) => s.activeCanvasName)
  const settings = useWorkbenchStore((s) => s.settings)
  const updateSettings = useWorkbenchStore((s) => s.updateSettings)
  const setSettingsOpen = useWorkbenchStore((s) => s.setSettingsOpen)
  const openFilePreviewTab = useWorkbenchStore((s) => s.openFilePreviewTab)
  const getCurrentRawDoc = useWorkbenchStore((s) => s.getCurrentRawDoc)

  const [copied, setCopied] = React.useState(false)
  const [snapshots, setSnapshots] = React.useState<CompiledSnapshotItem[]>([])
  const [showHistory, setShowHistory] = React.useState(false)

  const compiled = React.useMemo(
    () =>
      compileCanvasToMarkdown(getCurrentRawDoc(), {
        canvasName: activeCanvasName,
        mode: settings.compileMode,
        maxBodyChars: settings.maxBodyChars
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nodes, edges, nextCid, activeCanvasName, settings.compileMode, settings.maxBodyChars]
  )

  React.useEffect(() => {
    if (!workspaceFolder || !showHistory) return
    void window.workbench.listCompiledSnapshots(workspaceFolder).then(setSnapshots)
  }, [workspaceFolder, showHistory])

  const handleCopy = async (): Promise<void> => {
    await navigator.clipboard.writeText(compiled.markdown)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="flex h-full w-full flex-col bg-[var(--bg-card)] text-[var(--text-primary)]">
      {/* Compact stats + history toggle */}
      <div className="flex h-7 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/50 px-3 text-[11px] text-[var(--text-muted)]">
        <span className="truncate whitespace-nowrap">
          {compiled.cardCount} 卡 · {compiled.edgeCount} 关系 ·{' '}
          {compiled.topology === 'dag' ? '图拓扑' : compiled.topology === 'tree' ? '树状大纲' : '空白'}
          {compiled.cycleEdgeCount > 0 ? ` · ${compiled.cycleEdgeCount} 环` : ''}
        </span>
        <button
          type="button"
          onClick={() => setShowHistory((v) => !v)}
          className="flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[10.5px] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <History className="h-3 w-3" />
          <span>{showHistory ? '返回实时' : '历史快照'}</span>
        </button>
      </div>

      {/* Main preview or snapshot list */}
      <div className="flex-1 overflow-auto p-3.5">
        {showHistory ? (
          snapshots.length > 0 ? (
            <div className="space-y-1">
              {snapshots.map((snap) => (
                <button
                  key={snap.fullPath}
                  type="button"
                  onClick={() =>
                    openFilePreviewTab(
                      snap.fullPath,
                      `.workbench/out/history/${snap.fileName}`,
                      snap.fileName
                    )
                  }
                  className="flex w-full cursor-pointer items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1.5 text-left font-mono text-[11px] hover:bg-[var(--bg-hover)]"
                >
                  <span className="truncate">{snap.fileName}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-[var(--text-muted)]">
              暂无历史投喂快照
            </div>
          )
        ) : (
          <pre className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3 font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-[var(--text-primary)] select-text">
            {compiled.markdown}
          </pre>
        )}
      </div>

      {/* Compact feed footer */}
      <div className="shrink-0 space-y-2.5 border-t border-[var(--border-subtle)] px-3.5 py-2.5">
        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
          <div className="flex items-center gap-1 overflow-x-auto">
            {DEFAULT_INJECTION_TEMPLATES.map((tpl) => {
              const active = tpl.id === settings.injectionTemplateId
              return (
                <button
                  key={tpl.id}
                  type="button"
                  title={tpl.description}
                  onClick={() => updateSettings({ injectionTemplateId: tpl.id })}
                  className={`shrink-0 whitespace-nowrap cursor-pointer rounded border px-2 py-0.5 text-[10.5px] transition-colors ${
                    active
                      ? 'border-[var(--border-focus)] bg-[var(--bg-muted)] font-medium text-[var(--text-primary)]'
                      : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {tpl.name}
                </button>
              )
            })}
          </div>
          <label className="flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap text-[10.5px] text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={settings.autoSubmitOnFeed}
              onChange={(e) => updateSettings({ autoSubmitOnFeed: e.target.checked })}
              className="h-3 w-3 accent-[var(--accent)]"
            />
            <span>自动回车</span>
          </label>
        </div>

        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            <Button variant="outline" size="xs" onClick={() => void handleCopy()}>
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{copied ? '已复制' : '复制'}</span>
            </Button>
            <Button
              variant="ghost"
              size="xs"
              title="直接单行写入终端，不落盘"
              onClick={() => onDirectInject(compiled.markdown)}
            >
              <Terminal className="h-3 w-3" />
              <span>直注</span>
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6"
              title="编译与投喂设置"
              onClick={() => setSettingsOpen(true)}
            >
              <Settings className="h-3 w-3" />
            </Button>
          </div>

          <Button variant="primary" size="xs" onClick={() => void onFeedByFile()}>
            <Send className="h-3 w-3" />
            <span>落盘投喂</span>
          </Button>
        </div>
      </div>
    </div>
  )
}
