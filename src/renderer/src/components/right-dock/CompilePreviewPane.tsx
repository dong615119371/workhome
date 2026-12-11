import * as React from 'react'
import { Check, Copy, History, Send, Settings, Terminal } from 'lucide-react'
import { compileCanvasDiffToMarkdown, compileCanvasToMarkdown } from '@shared/compiler'
import {
  type CompiledSnapshotItem,
  type FeedScopeMode,
  type SubCanvasBundle
} from '@shared/types'
import { getLocalizedInjectionTemplates } from '@shared/i18n'
import { useWorkbenchStore, type RightTab } from '@/store/workbenchStore'
import {
  formatDiffSummary,
  makeFedBaselineKey,
  resolveEffectiveFeedTerminalId,
  toCompileOptions
} from '@/lib/compileFeed'
import { Button } from '../ui/primitives'
import { useT, type MessageKey } from '@/lib/i18n'

const FEED_SCOPE_OPTIONS: {
  id: FeedScopeMode
  labelKey: MessageKey
  titleKey: MessageKey
}[] = [
  { id: 'full', labelKey: 'preview.scope.full', titleKey: 'preview.scope.fullTitle' },
  { id: 'diff', labelKey: 'preview.scope.diff', titleKey: 'preview.scope.diffTitle' },
  {
    id: 'selected',
    labelKey: 'preview.scope.selected',
    titleKey: 'preview.scope.selectedTitle'
  }
]

interface CompilePreviewPaneProps {
  onFeedByFile: () => Promise<void>
  onDirectInject: (markdown: string) => void
}

export function CompilePreviewPane({
  onFeedByFile,
  onDirectInject
}: CompilePreviewPaneProps): React.JSX.Element {
  const { t, locale } = useT()
  const workspaceFolder = useWorkbenchStore((s) => s.workspaceFolder)
  const canvases = useWorkbenchStore((s) => s.canvases)
  const nodes = useWorkbenchStore((s) => s.nodes)
  const edges = useWorkbenchStore((s) => s.edges)
  const nextCid = useWorkbenchStore((s) => s.nextCid)
  const activeCanvasName = useWorkbenchStore((s) => s.activeCanvasName)
  const activeCanvasPath = useWorkbenchStore((s) => s.activeCanvasPath)
  const lastFedDocByCanvas = useWorkbenchStore((s) => s.lastFedDocByCanvas)
  const lastFedSubCanvasesByCanvas = useWorkbenchStore((s) => s.lastFedSubCanvasesByCanvas)
  const clearFedDoc = useWorkbenchStore((s) => s.clearFedDoc)
  const rightTabs = useWorkbenchStore((s) => s.rightTabs)
  const activeRightTabId = useWorkbenchStore((s) => s.activeRightTabId)
  const lastActiveTerminalTabId = useWorkbenchStore((s) => s.lastActiveTerminalTabId)
  const feedTargetTerminalTabId = useWorkbenchStore((s) => s.feedTargetTerminalTabId)
  const setFeedTargetTerminalTabId = useWorkbenchStore((s) => s.setFeedTargetTerminalTabId)
  const settings = useWorkbenchStore((s) => s.settings)
  const updateSettings = useWorkbenchStore((s) => s.updateSettings)
  const setSettingsOpen = useWorkbenchStore((s) => s.setSettingsOpen)
  const openFilePreviewTab = useWorkbenchStore((s) => s.openFilePreviewTab)
  const getCurrentRawDoc = useWorkbenchStore((s) => s.getCurrentRawDoc)

  const localizedTemplates = getLocalizedInjectionTemplates(locale)
  const [copied, setCopied] = React.useState(false)
  const [snapshots, setSnapshots] = React.useState<CompiledSnapshotItem[]>([])
  const [showHistory, setShowHistory] = React.useState(false)

  const terminalTabs = React.useMemo(
    () => rightTabs.filter((tab) => tab.type === 'terminal'),
    [rightTabs]
  )
  const effectiveTargetId = resolveEffectiveFeedTerminalId({
    rightTabs,
    activeRightTabId,
    lastActiveTerminalTabId,
    feedTargetTerminalTabId
  })
  const tabLabel = (tab: RightTab): string =>
    tab.titleKey ? t(tab.titleKey, tab.titleParams) : tab.title

  const scope = settings.feedScopeMode
  const baselineKey = makeFedBaselineKey(activeCanvasPath, effectiveTargetId)
  const prevDoc = baselineKey ? lastFedDocByCanvas[baselineKey] : undefined
  const prevSubCanvases = baselineKey ? lastFedSubCanvasesByCanvas[baselineKey] : undefined

  const linkedRefsSignature = React.useMemo(
    () =>
      nodes
        .map((n) => n.data.linkedCanvasFile?.trim() ?? '')
        .filter((f) => f.toLowerCase().endsWith('.canvas'))
        .sort()
        .join('\u0000'),
    [nodes]
  )

  const [subCanvases, setSubCanvases] = React.useState<SubCanvasBundle | undefined>(undefined)

  React.useEffect(() => {
    if (!workspaceFolder || !activeCanvasPath || !linkedRefsSignature) {
      setSubCanvases(undefined)
      return
    }
    const loader = window.workbench.loadSubCanvasBundle
    if (!loader) {
      setSubCanvases(undefined)
      return
    }
    let cancelled = false
    const rawDoc = getCurrentRawDoc()
    void loader(activeCanvasPath, rawDoc)
      .then((bundle) => {
        if (!cancelled) setSubCanvases(bundle)
      })
      .catch(() => {
        if (!cancelled) setSubCanvases(undefined)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceFolder, activeCanvasPath, linkedRefsSignature, canvases])

  const baseDir = React.useMemo(() => {
    if (workspaceFolder) return workspaceFolder
    if (activeCanvasPath) {
      const idx = Math.max(activeCanvasPath.lastIndexOf('/'), activeCanvasPath.lastIndexOf('\\'))
      if (idx > 0) return activeCanvasPath.slice(0, idx)
    }
    return undefined
  }, [activeCanvasPath, workspaceFolder])

  const fullCompiled = React.useMemo(
    () =>
      compileCanvasToMarkdown(getCurrentRawDoc(), {
        ...toCompileOptions({ maxBodyChars: settings.maxBodyChars }, activeCanvasName),
        ...(subCanvases ? { subCanvases } : {}),
        ...(baseDir ? { baseDir } : {})
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nodes, edges, nextCid, activeCanvasName, settings.maxBodyChars, subCanvases, baseDir]
  )

  const preview = React.useMemo((): {
    markdown: string
    hint: string | null
    isPlaceholder: boolean
  } => {
    const rawDoc = getCurrentRawDoc()
    const options = {
      ...toCompileOptions({ maxBodyChars: settings.maxBodyChars }, activeCanvasName),
      ...(subCanvases ? { subCanvases } : {}),
      ...(baseDir ? { baseDir } : {})
    }
    if (scope === 'selected') {
      const selectedIds = nodes.filter((n) => n.selected).map((n) => n.id)
      if (selectedIds.length === 0) {
        return {
          markdown: t('preview.selectFirst'),
          hint: t('preview.scopeHint'),
          isPlaceholder: true
        }
      }
      return {
        markdown: compileCanvasToMarkdown(rawDoc, {
          ...options,
          selectedNodeIds: selectedIds
        }).markdown,
        hint: t('preview.selectedHint', { count: selectedIds.length }),
        isPlaceholder: false
      }
    }
    if (scope === 'diff') {
      if (!prevDoc) {
        return {
          markdown: fullCompiled.markdown,
          hint: t('preview.noBaseline'),
          isPlaceholder: false
        }
      }
      const diff = compileCanvasDiffToMarkdown(prevDoc, rawDoc, {
        ...options,
        ...(prevSubCanvases ? { prevSubCanvases } : {})
      })
      if (!diff.hasChanges) {
        return { markdown: t('preview.noChanges'), hint: null, isPlaceholder: true }
      }
      return {
        markdown: diff.markdown,
        hint: formatDiffSummary(t, diff),
        isPlaceholder: false
      }
    }
    return { markdown: fullCompiled.markdown, hint: null, isPlaceholder: false }
  }, [
    activeCanvasName,
    fullCompiled.markdown,
    getCurrentRawDoc,
    nodes,
    prevDoc,
    prevSubCanvases,
    scope,
    settings.maxBodyChars,
    subCanvases,
    t
  ])

  React.useEffect(() => {
    if (!workspaceFolder || !showHistory) return
    void window.workbench.listCompiledSnapshots(workspaceFolder).then(setSnapshots)
  }, [workspaceFolder, showHistory])

  const handleCopy = async (): Promise<void> => {
    if (preview.isPlaceholder) return
    await navigator.clipboard.writeText(preview.markdown)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="flex h-full w-full flex-col bg-[var(--bg-card)] text-[var(--text-primary)]">
      {/* Unified single-row header: scope switcher + compact stats + baseline reset + history */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/45 px-3 text-[11px] text-[var(--text-muted)]">
        <div className="flex min-w-0 items-center gap-2">
          <div className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] p-0.5">
            {FEED_SCOPE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                title={t(opt.titleKey)}
                onClick={() => updateSettings({ feedScopeMode: opt.id })}
                className={`shrink-0 cursor-pointer whitespace-nowrap rounded px-2 py-0.5 text-[10.5px] transition-colors ${
                  scope === opt.id
                    ? 'bg-[var(--bg-card)] font-medium text-[var(--text-primary)] shadow-[0_1px_1px_rgba(0,0,0,0.04)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t(opt.labelKey)}
              </button>
            ))}
          </div>
          <span className="truncate whitespace-nowrap text-[10.5px] text-[var(--text-muted)]">
            {t('preview.stats', {
              cards: fullCompiled.cardCount,
              edges: fullCompiled.edgeCount,
              topology:
                fullCompiled.topology === 'dag'
                  ? t('preview.topology.dag')
                  : fullCompiled.topology === 'tree'
                    ? t('preview.topology.tree')
                    : t('preview.topology.empty')
            })}
            {fullCompiled.cycleEdgeCount > 0
              ? t('preview.cycles', { count: fullCompiled.cycleEdgeCount })
              : ''}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {scope === 'diff' && prevDoc && (
            <button
              type="button"
              title={t('preview.resetBaselineTitle')}
              onClick={() =>
                activeCanvasPath && clearFedDoc(activeCanvasPath, effectiveTargetId)
              }
              className="shrink-0 cursor-pointer whitespace-nowrap rounded px-1.5 py-0.5 text-[10.5px] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              {t('preview.resetBaseline')}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[10.5px] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <History className="h-3 w-3" />
            <span>{showHistory ? t('preview.backLive') : t('preview.history')}</span>
          </button>
        </div>
      </div>

      {preview.hint && (
        <div className="shrink-0 border-b border-[var(--border-subtle)]/75 bg-[var(--bg-app)]/60 px-3 py-1 text-[10.5px] text-[var(--text-muted)]">
          {preview.hint}
        </div>
      )}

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
              {t('preview.noSnapshots')}
            </div>
          )
        ) : (
          <pre className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3 font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-[var(--text-primary)] select-text">
            {preview.markdown}
          </pre>
        )}
      </div>

      {/* Compact feed footer */}
      <div className="shrink-0 space-y-2.5 border-t border-[var(--border-subtle)] px-3.5 py-2.5">
        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
          <div className="flex items-center gap-1 overflow-x-auto">
            {[
              ...localizedTemplates,
              {
                id: 'custom',
                name: t('settings.compile.template.custom'),
                template: '',
                description: t('settings.compile.template.customDesc')
              }
            ].map((tpl) => {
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
            <span>{t('preview.autoSubmit')}</span>
          </label>
        </div>

        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="xs"
              disabled={preview.isPlaceholder}
              onClick={() => void handleCopy()}
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{copied ? t('preview.copied') : t('common.copy')}</span>
            </Button>
            <Button
              variant="ghost"
              size="xs"
              disabled={preview.isPlaceholder}
              title={t('preview.directInjectTitle')}
              onClick={() => onDirectInject(preview.markdown)}
            >
              <Terminal className="h-3 w-3" />
              <span>{t('preview.directInject')}</span>
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6"
              title={t('preview.settingsTitle')}
              onClick={() => setSettingsOpen(true)}
            >
              <Settings className="h-3 w-3" />
            </Button>
          </div>

          <div className="flex items-center gap-1.5">
            {terminalTabs.length >= 2 && effectiveTargetId && (
              <select
                aria-label={t('preview.feedTargetLabel')}
                title={t('preview.feedTargetTitle')}
                value={effectiveTargetId}
                onChange={(e) => setFeedTargetTerminalTabId(e.target.value)}
                className="h-6 max-w-[132px] cursor-pointer truncate rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-1.5 text-[10.5px] text-[var(--text-secondary)] focus:border-[var(--border-focus)] focus:outline-none"
              >
                {terminalTabs.map((tab) => (
                  <option key={tab.id} value={tab.id}>
                    → {tabLabel(tab)}
                  </option>
                ))}
              </select>
            )}
            <Button variant="primary" size="xs" onClick={() => void onFeedByFile()}>
              <Send className="h-3 w-3" />
              <span>{t('preview.feedToFile')}</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
