import * as React from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import {
  Check,
  Download,
  ExternalLink,
  FileCode2,
  Info,
  LayoutGrid,
  RefreshCw,
  RotateCcw,
  Terminal,
  X
} from 'lucide-react'
import { formatBytes } from '@shared/updater'
import {
  TERMINAL_COLOR_SCHEME_PRESETS,
  type TerminalColorSchemeId
} from '@shared/terminalThemes'
import {
  TERMINAL_FONT_PRESETS,
  type EdgeStyle,
  type FeedScopeMode,
  type GridSnapMode,
  type TerminalComposerSendKey,
  type TerminalRightClickMode,
  type ThemeMode,
  type UiLocale
} from '@shared/types'
import { getLocalizedInjectionTemplates } from '@shared/i18n'
import { useWorkbenchStore } from '@/store/workbenchStore'
import { useT, type MessageKey } from '@/lib/i18n'
import type { SettingsTabId } from '@/store/types'
import { Button } from './ui/primitives'
import { cn } from '@/lib/utils'

const FONT_PRESET_LABEL_KEYS: Record<string, MessageKey> = {
  maple: 'settings.terminal.fontPreset.maple',
  jetbrains: 'settings.terminal.fontPreset.jetbrains',
  consolas: 'settings.terminal.fontPreset.consolas'
}

const COLOR_SCHEME_LABEL_KEYS: Record<TerminalColorSchemeId, MessageKey> = {
  campbell: 'settings.terminal.colorScheme.campbell',
  'one-dark': 'settings.terminal.colorScheme.oneDark',
  'tokyo-night': 'settings.terminal.colorScheme.tokyoNight',
  'solarized-dark': 'settings.terminal.colorScheme.solarizedDark',
  'paper-light': 'settings.terminal.colorScheme.paperLight'
}

export function SettingsDialog(): React.JSX.Element {
  const { t, locale } = useT()
  const open = useWorkbenchStore((s) => s.settingsOpen)
  const setOpen = useWorkbenchStore((s) => s.setSettingsOpen)
  const tab = useWorkbenchStore((s) => s.settingsTab)
  const setTab = useWorkbenchStore((s) => s.setSettingsTab)
  const theme = useWorkbenchStore((s) => s.theme)
  const setTheme = useWorkbenchStore((s) => s.setTheme)
  const settings = useWorkbenchStore((s) => s.settings)
  const updateSettings = useWorkbenchStore((s) => s.updateSettings)
  const resetSettings = useWorkbenchStore((s) => s.resetSettings)
  const appMeta = useWorkbenchStore((s) => s.appMeta)
  const updateCheck = useWorkbenchStore((s) => s.updateCheck)
  const updateChecking = useWorkbenchStore((s) => s.updateChecking)
  const updateDownload = useWorkbenchStore((s) => s.updateDownload)
  const checkForUpdates = useWorkbenchStore((s) => s.checkForUpdates)
  const downloadAvailableUpdate = useWorkbenchStore((s) => s.downloadAvailableUpdate)
  const applyDownloadedUpdate = useWorkbenchStore((s) => s.applyDownloadedUpdate)

  const tabs: { id: SettingsTabId; label: string; icon: React.ReactNode }[] = [
    { id: 'canvas', label: t('settings.tab.canvas'), icon: <LayoutGrid className="h-3.5 w-3.5" /> },
    { id: 'terminal', label: t('settings.tab.terminal'), icon: <Terminal className="h-3.5 w-3.5" /> },
    { id: 'compile', label: t('settings.tab.compile'), icon: <FileCode2 className="h-3.5 w-3.5" /> },
    { id: 'about', label: t('settings.tab.about'), icon: <Info className="h-3.5 w-3.5" /> }
  ]

  const localizedTemplates = getLocalizedInjectionTemplates(locale)
  const maxBodyValue =
    settings.maxBodyChars === 0
      ? t('settings.compile.maxBody.noLimit')
      : t('settings.compile.maxBody.value', { count: settings.maxBodyChars })

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="wb-overlay-in fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px]" />
        <Dialog.Content className="wb-dialog-in fixed top-1/2 left-1/2 z-50 flex h-[540px] max-h-[88vh] w-[720px] max-w-[94vw] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-card)] text-[var(--text-primary)] shadow-2xl focus:outline-none">
          {/* Left category rail */}
          <nav className="flex w-[176px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-2.5">
            <Dialog.Title className="flex items-baseline justify-between px-2 py-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <span>{t('settings.title')}</span>
              {appMeta && (
                <span className="font-mono text-[10px] font-normal text-[var(--text-muted)]">
                  v{appMeta.version}
                </span>
              )}
            </Dialog.Title>
            <Dialog.Description className="sr-only">
              {t('settings.description')}
            </Dialog.Description>

            <div className="mt-1.5 space-y-0.5">
              {tabs.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={cn(
                    'flex w-full cursor-pointer items-center gap-2 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs transition-colors',
                    tab === item.id
                      ? 'bg-[var(--bg-card)] font-medium text-[var(--text-primary)] shadow-[0_1px_1px_rgba(0,0,0,0.04)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  )}
                >
                  <span className={cn(tab === item.id ? 'opacity-95' : 'opacity-65')}>
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </button>
              ))}
            </div>

            <div className="mt-auto border-t border-[var(--border-subtle)]/70 pt-2">
              <Button
                variant="ghost"
                size="xs"
                onClick={resetSettings}
                className="w-full justify-start text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>{t('settings.resetDefaults')}</span>
              </Button>
            </div>
          </nav>

          {/* Right setting detail pane */}
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            <div className="flex h-10 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-5">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                {tabs.find((item) => item.id === tab)?.label}
              </span>
              <Dialog.Close asChild>
                <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={t('settings.close')}>
                  <X className="h-3.5 w-3.5" />
                </Button>
              </Dialog.Close>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-xs">
              {tab === 'canvas' && (
                <>
                  <SettingGroup title={t('settings.group.appearance')}>
                    <SettingRow
                      label={t('settings.language.label')}
                      desc={t('settings.language.desc')}
                    >
                      <Segmented<UiLocale>
                        value={settings.locale}
                        onChange={(v) => updateSettings({ locale: v })}
                        options={[
                          { value: 'auto', label: t('settings.language.auto') },
                          { value: 'zh-CN', label: t('settings.language.zhCN') },
                          { value: 'en', label: t('settings.language.en') }
                        ]}
                      />
                    </SettingRow>

                    <SettingRow label={t('settings.theme.label')} desc={t('settings.theme.desc')}>
                      <Segmented<ThemeMode>
                        value={theme}
                        onChange={setTheme}
                        options={[
                          { value: 'paper', label: t('settings.theme.paper') },
                          { value: 'graphite', label: t('settings.theme.graphite') }
                        ]}
                      />
                    </SettingRow>

                    <SettingRow
                      label={t('settings.dockSide.label')}
                      desc={t('settings.dockSide.desc')}
                    >
                      <Segmented<'right' | 'left'>
                        value={settings.dockSide}
                        onChange={(v) => updateSettings({ dockSide: v })}
                        options={[
                          { value: 'right', label: t('settings.dockSide.right') },
                          { value: 'left', label: t('settings.dockSide.left') }
                        ]}
                      />
                    </SettingRow>
                  </SettingGroup>

                  <SettingGroup title={t('settings.group.canvasInteraction')}>
                    <SettingRow
                      label={t('settings.scrollMode.label')}
                      desc={t('settings.scrollMode.desc')}
                    >
                      <Segmented<'zoom' | 'pan'>
                        value={settings.scrollMode}
                        onChange={(v) => updateSettings({ scrollMode: v })}
                        options={[
                          { value: 'zoom', label: t('settings.scrollMode.zoom') },
                          { value: 'pan', label: t('settings.scrollMode.pan') }
                        ]}
                      />
                    </SettingRow>

                    <SettingRow
                      label={t('settings.dragMode.label')}
                      desc={t('settings.dragMode.desc')}
                    >
                      <Segmented<'pan' | 'select'>
                        value={settings.canvasDragMode}
                        onChange={(v) => updateSettings({ canvasDragMode: v })}
                        options={[
                          { value: 'pan', label: t('settings.dragMode.pan') },
                          { value: 'select', label: t('settings.dragMode.select') }
                        ]}
                      />
                    </SettingRow>

                    <SettingRow
                      label={t('settings.dotGrid.label')}
                      desc={t('settings.dotGrid.desc')}
                    >
                      <Toggle
                        checked={settings.showDotGrid}
                        onChange={(v) => updateSettings({ showDotGrid: v })}
                      />
                    </SettingRow>

                    <SettingRow
                      label={t('settings.smartGuides.label')}
                      desc={t('settings.smartGuides.desc')}
                    >
                      <Toggle
                        checked={settings.smartGuides}
                        onChange={(v) => updateSettings({ smartGuides: v })}
                      />
                    </SettingRow>

                    <SettingRow
                      label={t('settings.gridSnap.label')}
                      desc={t('settings.gridSnap.desc')}
                    >
                      <Segmented<GridSnapMode>
                        value={settings.gridSnapMode}
                        onChange={(v) => updateSettings({ gridSnapMode: v })}
                        options={[
                          { value: 'off', label: t('settings.gridSnap.off') },
                          { value: 'drop', label: t('settings.gridSnap.drop') },
                          { value: 'live', label: t('settings.gridSnap.live') }
                        ]}
                      />
                    </SettingRow>

                    <SettingRow
                      label={t('settings.autoCollapse.label')}
                      desc={t('settings.autoCollapse.desc')}
                    >
                      <Toggle
                        checked={settings.autoCollapseOnZoom}
                        onChange={(v) => updateSettings({ autoCollapseOnZoom: v })}
                      />
                    </SettingRow>
                  </SettingGroup>

                  <SettingGroup title={t('settings.group.edges')}>
                    <SettingRow
                      label={t('settings.edgeStyle.label')}
                      desc={t('settings.edgeStyle.desc')}
                    >
                      <Segmented<EdgeStyle>
                        value={settings.edgeStyle}
                        onChange={(v) => updateSettings({ edgeStyle: v })}
                        options={[
                          { value: 'bezier', label: t('settings.edgeStyle.bezier') },
                          { value: 'smoothstep', label: t('settings.edgeStyle.smoothstep') }
                        ]}
                      />
                    </SettingRow>
                  </SettingGroup>
                </>
              )}

              {tab === 'terminal' && (
                <>
                  <SettingGroup title={t('settings.group.terminalRender')}>
                    <SettingBlock label={t('settings.terminal.fontPreset')}>
                      <div className="space-y-1">
                        {TERMINAL_FONT_PRESETS.map((preset) => {
                          const active = settings.terminalFontFamily === preset.value
                          const labelKey =
                            FONT_PRESET_LABEL_KEYS[preset.id] ??
                            'settings.terminal.fontPreset.maple'
                          return (
                            <button
                              key={preset.value}
                              type="button"
                              onClick={() => updateSettings({ terminalFontFamily: preset.value })}
                              className={cn(
                                'flex w-full cursor-pointer items-center justify-between whitespace-nowrap rounded border px-2.5 py-1.5 text-left text-[11.5px] transition-colors',
                                active
                                  ? 'border-[var(--border-focus)] bg-[var(--bg-elevated)] font-medium text-[var(--text-primary)]'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-card)]/60 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                              )}
                            >
                              <span>{t(labelKey)}</span>
                              {active && <Check className="h-3 w-3 shrink-0 opacity-80" />}
                            </button>
                          )
                        })}
                      </div>
                      <input
                        type="text"
                        value={settings.terminalFontFamily}
                        onChange={(e) => updateSettings({ terminalFontFamily: e.target.value })}
                        placeholder={t('settings.terminal.fontPlaceholder')}
                        className="mt-1.5 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none select-text"
                      />
                    </SettingBlock>

                    <SettingRow
                      label={t('settings.terminal.fontSize.label', {
                        size: settings.terminalFontSize
                      })}
                      desc={t('settings.terminal.fontSize.desc')}
                    >
                      <input
                        type="range"
                        min={11}
                        max={20}
                        step={0.5}
                        value={settings.terminalFontSize}
                        onChange={(e) =>
                          updateSettings({ terminalFontSize: Number(e.target.value) })
                        }
                        className="w-32 accent-[var(--accent)]"
                      />
                    </SettingRow>

                    <SettingRow
                      label={t('settings.terminal.lineHeight.label', {
                        height: settings.terminalLineHeight.toFixed(2)
                      })}
                      desc={t('settings.terminal.lineHeight.desc')}
                    >
                      <input
                        type="range"
                        min={1.0}
                        max={1.45}
                        step={0.02}
                        value={settings.terminalLineHeight}
                        onChange={(e) =>
                          updateSettings({ terminalLineHeight: Number(e.target.value) })
                        }
                        className="w-32 accent-[var(--accent)]"
                      />
                    </SettingRow>

                    <SettingBlock
                      label={t('settings.terminal.colorScheme.label')}
                      desc={t('settings.terminal.colorScheme.desc')}
                    >
                      <div className="grid grid-cols-3 gap-1.5">
                        {TERMINAL_COLOR_SCHEME_PRESETS.map((preset) => {
                          const active = settings.terminalColorScheme === preset.id
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => updateSettings({ terminalColorScheme: preset.id })}
                              className={cn(
                                'flex cursor-pointer items-center gap-2 rounded border px-2 py-1.5 text-left text-[11px] transition-colors',
                                active
                                  ? 'border-[var(--border-focus)] bg-[var(--bg-elevated)] font-medium text-[var(--text-primary)]'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-card)]/60 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                              )}
                            >
                              <span
                                className="flex h-4 w-7 shrink-0 items-center justify-center gap-0.5 rounded-[3px] border border-black/15 px-1"
                                style={{ backgroundColor: preset.palette.background }}
                              >
                                <span
                                  className="h-1.5 w-1.5 rounded-full"
                                  style={{ backgroundColor: preset.swatches[1] }}
                                />
                                <span
                                  className="h-1.5 w-1.5 rounded-full"
                                  style={{ backgroundColor: preset.swatches[2] }}
                                />
                              </span>
                              <span className="min-w-0 flex-1 truncate">
                                {t(COLOR_SCHEME_LABEL_KEYS[preset.id])}
                              </span>
                              {active && <Check className="h-3 w-3 shrink-0 opacity-80" />}
                            </button>
                          )
                        })}
                      </div>
                    </SettingBlock>

                    <SettingRow
                      label={t('settings.terminal.rightClick.label')}
                      desc={t('settings.terminal.rightClick.desc')}
                    >
                      <Segmented<TerminalRightClickMode>
                        value={settings.terminalRightClickMode}
                        onChange={(v) => updateSettings({ terminalRightClickMode: v })}
                        options={[
                          { value: 'menu', label: t('settings.terminal.rightClick.menu') },
                          {
                            value: 'copy-paste',
                            label: t('settings.terminal.rightClick.copyPaste')
                          },
                          {
                            value: 'passthrough',
                            label: t('settings.terminal.rightClick.passthrough')
                          }
                        ]}
                      />
                    </SettingRow>

                    <SettingRow
                      label={t('settings.terminal.webgl.label')}
                      desc={t('settings.terminal.webgl.desc')}
                    >
                      <Toggle
                        checked={settings.terminalUseWebgl}
                        onChange={(v) => updateSettings({ terminalUseWebgl: v })}
                      />
                    </SettingRow>

                    <SettingBlock
                      label={t('settings.terminal.shell.label')}
                      desc={t('settings.terminal.shell.desc')}
                    >
                      <input
                        type="text"
                        value={settings.terminalShell}
                        onChange={(e) => updateSettings({ terminalShell: e.target.value })}
                        placeholder={t('settings.terminal.shell.placeholder')}
                        className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none select-text"
                      />
                    </SettingBlock>
                  </SettingGroup>

                  <SettingGroup title={t('settings.group.terminalComposer')}>
                    <SettingRow
                      label={t('settings.terminal.composerEnabled.enable')}
                      desc={t('settings.terminal.composerEnabled.desc')}
                    >
                      <Toggle
                        checked={settings.terminalComposerEnabled}
                        onChange={(v) => updateSettings({ terminalComposerEnabled: v })}
                      />
                    </SettingRow>

                    <fieldset
                      disabled={!settings.terminalComposerEnabled}
                      className={cn(
                        'm-0 border-0 p-0 transition-opacity',
                        !settings.terminalComposerEnabled && 'opacity-45'
                      )}
                    >
                      <SettingRow
                        label={t('settings.terminal.composerSendKey.label')}
                        desc={t('settings.terminal.composerSendKey.desc')}
                      >
                        <Segmented<TerminalComposerSendKey>
                          value={settings.terminalComposerSendKey}
                          onChange={(v) => updateSettings({ terminalComposerSendKey: v })}
                          options={[
                            {
                              value: 'ctrl-enter',
                              label: t('settings.terminal.composerSendKey.ctrlEnter')
                            },
                            { value: 'enter', label: t('settings.terminal.composerSendKey.enter') }
                          ]}
                        />
                      </SettingRow>
                    </fieldset>
                  </SettingGroup>
                </>
              )}

              {tab === 'compile' && (
                <>
                  <SettingGroup title={t('settings.group.compileFormat')}>
                    <SettingRow
                      label={t('settings.compile.maxBody.label', { value: maxBodyValue })}
                      desc={t('settings.compile.maxBody.desc')}
                    >
                      <Segmented<number>
                        value={settings.maxBodyChars}
                        onChange={(v) => updateSettings({ maxBodyChars: v })}
                        options={[
                          { value: 800, label: '800' },
                          { value: 1200, label: '1200' },
                          { value: 0, label: t('settings.compile.maxBody.unlimited') }
                        ]}
                      />
                    </SettingRow>
                  </SettingGroup>

                  <SettingGroup title={t('settings.group.compileFeed')}>
                    <SettingRow
                      label={t('settings.compile.feedScope.label')}
                      desc={t('settings.compile.feedScope.desc')}
                    >
                      <Segmented<FeedScopeMode>
                        value={settings.feedScopeMode}
                        onChange={(v) => updateSettings({ feedScopeMode: v })}
                        options={[
                          { value: 'full', label: t('settings.compile.feedScope.full') },
                          { value: 'diff', label: t('settings.compile.feedScope.diff') },
                          { value: 'selected', label: t('settings.compile.feedScope.selected') }
                        ]}
                      />
                    </SettingRow>

                    <SettingBlock label={t('settings.compile.templates')}>
                      <div className="grid grid-cols-3 gap-1.5">
                        {[
                          ...localizedTemplates,
                          {
                            id: 'custom',
                            name: t('settings.compile.template.custom'),
                            template: '',
                            description: ''
                          }
                        ].map((tpl) => {
                          const active = settings.injectionTemplateId === tpl.id
                          return (
                            <button
                              key={tpl.id}
                              type="button"
                              onClick={() => updateSettings({ injectionTemplateId: tpl.id })}
                              className={cn(
                                'flex cursor-pointer items-center justify-between gap-1.5 whitespace-nowrap rounded border px-2.5 py-1.5 text-left text-[11.5px] transition-colors',
                                active
                                  ? 'border-[var(--border-focus)] bg-[var(--bg-elevated)] font-medium text-[var(--text-primary)]'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-card)]/60 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                              )}
                            >
                              <span className="truncate">{tpl.name}</span>
                              {active && <Check className="h-3 w-3 shrink-0 opacity-80" />}
                            </button>
                          )
                        })}
                      </div>

                      {settings.injectionTemplateId === 'custom' && (
                        <input
                          type="text"
                          value={settings.customInjectionTemplate}
                          onChange={(e) =>
                            updateSettings({ customInjectionTemplate: e.target.value })
                          }
                          placeholder={t('settings.compile.template.customPlaceholder')}
                          className="mt-1.5 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none select-text"
                        />
                      )}
                    </SettingBlock>

                    <SettingRow
                      label={t('settings.compile.autoSubmit.label')}
                      desc={t('settings.compile.autoSubmit.desc')}
                    >
                      <Toggle
                        checked={settings.autoSubmitOnFeed}
                        onChange={(v) => updateSettings({ autoSubmitOnFeed: v })}
                      />
                    </SettingRow>
                  </SettingGroup>
                </>
              )}

              {tab === 'about' && (
                <>
                  <SettingGroup title={t('settings.group.about')}>
                    <SettingRow
                      label={t('settings.about.version', {
                        version: appMeta?.version ?? '0.4.4'
                      })}
                      desc={t('settings.about.source', {
                        repo: appMeta?.repoSlug ?? 'dong615119371/workhome',
                        mode: appMeta?.isPackaged
                          ? t('settings.about.mode.portable')
                          : t('settings.about.mode.dev')
                      })}
                    >
                      <Button
                        variant="outline"
                        size="xs"
                        disabled={updateChecking}
                        onClick={() => void checkForUpdates()}
                      >
                        <RefreshCw className={cn('h-3 w-3', updateChecking && 'animate-spin')} />
                        <span>
                          {updateChecking
                            ? t('settings.about.checking')
                            : t('settings.about.check')}
                        </span>
                      </Button>
                    </SettingRow>

                    {updateCheck && (
                      <div className="space-y-2.5 px-3.5 py-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="font-medium text-[var(--text-primary)]">
                            {updateCheck.status === 'available' && updateCheck.release
                              ? t('settings.about.available', {
                                  version: updateCheck.release.version
                                })
                              : updateCheck.status === 'up-to-date'
                                ? t('settings.about.upToDate', {
                                    version: updateCheck.currentVersion
                                  })
                                : updateCheck.status === 'no-release'
                                  ? t('settings.about.noRelease')
                                  : t('settings.about.checkFailed')}
                          </div>
                          {updateCheck.release?.publishedAt && (
                            <span className="font-mono text-[10.5px] text-[var(--text-muted)]">
                              {updateCheck.release.publishedAt.slice(0, 10)}
                            </span>
                          )}
                        </div>

                        {updateCheck.message && updateCheck.status !== 'available' && (
                          <p className="text-[11px] leading-5 text-[var(--text-secondary)]">
                            {updateCheck.message}
                          </p>
                        )}

                        {(updateCheck.status === 'no-release' ||
                          updateCheck.status === 'error') && (
                          <div>
                            <Button
                              variant="outline"
                              size="xs"
                              onClick={() =>
                                void window.workbench.openExternalUrl(
                                  `https://github.com/${updateCheck.repoSlug}/releases`
                                )
                              }
                            >
                              <ExternalLink className="h-3 w-3" />
                              <span>{t('settings.about.openReleases')}</span>
                            </Button>
                          </div>
                        )}

                        {updateCheck.status === 'available' && updateCheck.release && (
                          <>
                            {updateCheck.release.notes && (
                              <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] p-2.5 font-sans text-[11px] leading-5 text-[var(--text-secondary)] select-text">
                                {updateCheck.release.notes}
                              </pre>
                            )}

                            {updateDownload?.status === 'downloading' && (
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between font-mono text-[10.5px] text-[var(--text-muted)]">
                                  <span>
                                    {t('settings.about.downloading', {
                                      name:
                                        updateCheck.release.assetName ??
                                        t('settings.about.updatePackage')
                                    })}
                                  </span>
                                  <span>
                                    {updateDownload.percent}% ·{' '}
                                    {formatBytes(updateDownload.receivedBytes)}
                                    {updateDownload.totalBytes > 0
                                      ? ` / ${formatBytes(updateDownload.totalBytes)}`
                                      : ''}
                                  </span>
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-muted)]">
                                  <div
                                    className="h-full bg-[var(--accent)] transition-[width] duration-150"
                                    style={{ width: `${Math.max(4, updateDownload.percent)}%` }}
                                  />
                                </div>
                              </div>
                            )}

                            {updateDownload?.status === 'error' && updateDownload.message && (
                              <p className="text-[11px] text-[var(--edge-constrain)]">
                                {updateDownload.message}
                              </p>
                            )}

                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                              {updateDownload?.status === 'downloaded' &&
                              updateDownload.filePath ? (
                                <>
                                  <Button
                                    variant="primary"
                                    size="xs"
                                    onClick={() => void applyDownloadedUpdate()}
                                  >
                                    <Download className="h-3 w-3" />
                                    <span>
                                      {appMeta?.isPackaged && appMeta.platform === 'win32'
                                        ? t('settings.about.restartApply')
                                        : t('settings.about.reveal')}
                                    </span>
                                  </Button>
                                  {appMeta?.isPackaged && (
                                    <Button
                                      variant="ghost"
                                      size="xs"
                                      onClick={() =>
                                        void window.workbench.revealDownloadedUpdate(
                                          updateDownload.filePath!
                                        )
                                      }
                                    >
                                      <span>{t('settings.about.locate')}</span>
                                    </Button>
                                  )}
                                </>
                              ) : (
                                updateCheck.release.assetUrl && (
                                  <Button
                                    variant="primary"
                                    size="xs"
                                    disabled={updateDownload?.status === 'downloading'}
                                    onClick={() => void downloadAvailableUpdate()}
                                  >
                                    <Download className="h-3 w-3" />
                                    <span>
                                      {updateCheck.release.assetSize > 0
                                        ? t('settings.about.downloadWithSize', {
                                            size: formatBytes(updateCheck.release.assetSize)
                                          })
                                        : t('settings.about.download')}
                                    </span>
                                  </Button>
                                )
                              )}

                              <Button
                                variant="outline"
                                size="xs"
                                onClick={() =>
                                  void window.workbench.openExternalUrl(
                                    updateCheck.release!.releaseUrl
                                  )
                                }
                              >
                                <ExternalLink className="h-3 w-3" />
                                <span>{t('settings.about.releasePage')}</span>
                              </Button>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </SettingGroup>

                  <p className="px-0.5 text-[11px] leading-5 text-[var(--text-muted)]">
                    {t('settings.about.note')}
                  </p>
                </>
              )}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function SettingGroup({
  title,
  children
}: {
  title: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section className="space-y-1.5">
      <h3 className="px-0.5 text-[10.5px] font-medium tracking-wide text-[var(--text-muted)]">
        {title}
      </h3>
      <div className="divide-y divide-[var(--border-subtle)]/75 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)]/55">
        {children}
      </div>
    </section>
  )
}

function SettingRow({
  label,
  desc,
  children
}: {
  label: string
  desc?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
      <div className="min-w-0">
        <div className="font-medium text-[var(--text-primary)]">{label}</div>
        {desc && (
          <div className="mt-0.5 text-[11px] leading-4 text-[var(--text-muted)]">{desc}</div>
        )}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

function SettingBlock({
  label,
  desc,
  children
}: {
  label: string
  desc?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="space-y-2 px-3.5 py-2.5">
      <div>
        <div className="font-medium text-[var(--text-primary)]">{label}</div>
        {desc && (
          <div className="mt-0.5 text-[11px] leading-4 text-[var(--text-muted)]">{desc}</div>
        )}
      </div>
      {children}
    </div>
  )
}

function Segmented<T extends string | number>({
  value,
  onChange,
  options
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string }[]
}): React.JSX.Element {
  return (
    <div className="inline-flex shrink-0 whitespace-nowrap rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-0.5">
      {options.map((opt) => {
        const active = opt.value === value
        return (
          <button
            key={String(opt.value)}
            type="button"
            onClick={() => onChange(opt.value)}
            className={cn(
              'shrink-0 cursor-pointer whitespace-nowrap rounded px-2.5 py-0.5 text-[11px] leading-5 transition-colors',
              active
                ? 'bg-[var(--bg-muted)] font-medium text-[var(--text-primary)] shadow-[0_1px_1px_rgba(0,0,0,0.04)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            )}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

function Toggle({
  checked,
  onChange
}: {
  checked: boolean
  onChange: (next: boolean) => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-[18px] w-8 shrink-0 cursor-pointer items-center rounded-full border transition-colors',
        checked
          ? 'border-[var(--accent)] bg-[var(--accent)]'
          : 'border-[var(--border-strong)] bg-[var(--bg-muted)]'
      )}
    >
      <span
        className={cn(
          'inline-block h-3 w-3 rounded-full transition-transform duration-150',
          checked
            ? 'translate-x-[15px] bg-[var(--accent-fg)]'
            : 'translate-x-[2px] bg-[var(--text-muted)]'
        )}
      />
    </button>
  )
}
