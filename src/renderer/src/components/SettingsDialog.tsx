import * as React from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import {
  Download,
  ExternalLink,
  FileCode2,
  FolderOpen,
  Info,
  LayoutGrid,
  RefreshCw,
  RotateCcw,
  Terminal,
  X
} from 'lucide-react'
import { formatBytes } from '@shared/updater'
import {
  DEFAULT_INJECTION_TEMPLATES,
  TERMINAL_FONT_PRESETS,
  type CompileMode,
  type CopyPathMode,
  type EdgePortMode,
  type EdgeStyle,
  type GridSnapMode,
  type ThemeMode
} from '@shared/types'
import { useWorkbenchStore } from '@/store/workbenchStore'
import type { SettingsTabId } from '@/store/types'
import { Button } from './ui/primitives'
import { cn } from '@/lib/utils'

export function SettingsDialog(): React.JSX.Element {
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
    { id: 'canvas', label: '外观与画布', icon: <LayoutGrid className="h-3.5 w-3.5" /> },
    { id: 'files', label: '文件与预览', icon: <FolderOpen className="h-3.5 w-3.5" /> },
    { id: 'terminal', label: '终端渲染', icon: <Terminal className="h-3.5 w-3.5" /> },
    { id: 'compile', label: '编译与投喂', icon: <FileCode2 className="h-3.5 w-3.5" /> },
    { id: 'about', label: '关于与更新', icon: <Info className="h-3.5 w-3.5" /> }
  ]

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="wb-overlay-in fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px]" />
        <Dialog.Content className="wb-dialog-in fixed top-1/2 left-1/2 z-50 flex h-[500px] max-h-[86vh] w-[660px] max-w-[92vw] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-card)] text-[var(--text-primary)] shadow-2xl focus:outline-none">
          {/* Left category rail */}
          <nav className="flex w-[168px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-2.5">
            <Dialog.Title className="px-2 py-1.5 text-xs font-semibold text-[var(--text-primary)]">
              Workhome 设置
              {appMeta && (
                <span className="ml-1.5 font-mono text-[10px] font-normal text-[var(--text-muted)]">
                  v{appMeta.version}
                </span>
              )}
            </Dialog.Title>
            <Dialog.Description className="sr-only">
              调整画布交互、终端字体渲染与 Markdown 编译投喂规则
            </Dialog.Description>

            <div className="mt-2 space-y-0.5">
              {tabs.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={cn(
                    'flex w-full cursor-pointer items-center gap-2 whitespace-nowrap rounded-md px-2.5 py-2 text-xs transition-colors',
                    tab === item.id
                      ? 'bg-[var(--bg-card)] font-medium text-[var(--text-primary)] shadow-[0_1px_1px_rgba(0,0,0,0.03)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  )}
                >
                  <span className="opacity-75">{item.icon}</span>
                  <span>{item.label}</span>
                </button>
              ))}
            </div>

            <div className="mt-auto pt-2">
              <Button
                variant="ghost"
                size="xs"
                onClick={resetSettings}
                className="w-full justify-start text-[var(--text-muted)]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>恢复默认</span>
              </Button>
            </div>
          </nav>

          {/* Right setting detail pane */}
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="flex h-11 items-center justify-between border-b border-[var(--border-subtle)] px-5">
              <span className="text-xs font-semibold">
                {tabs.find((t) => t.id === tab)?.label}
              </span>
              <Dialog.Close asChild>
                <Button variant="ghost" size="icon" aria-label="关闭设置">
                  <X className="h-4 w-4" />
                </Button>
              </Dialog.Close>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 text-xs">
              {tab === 'canvas' && (
                <>
                  <SettingRow label="主题风格" desc="画布与右侧终端同步色相">
                    <Segmented<ThemeMode>
                      value={theme}
                      onChange={setTheme}
                      options={[
                        { value: 'paper', label: '纸与墨（浅）' },
                        { value: 'graphite', label: '石墨一体（深）' }
                      ]}
                    />
                  </SettingRow>

                  <SettingRow label="左右浮层布局" desc="互换画布菜单与终端工作坞的停靠侧，不牵动底层画布">
                    <Segmented<'right' | 'left'>
                      value={settings.dockSide}
                      onChange={(v) => updateSettings({ dockSide: v })}
                      options={[
                        { value: 'right', label: '工作坞在右' },
                        { value: 'left', label: '工作坞在左' }
                      ]}
                    />
                  </SettingRow>

                  <SettingRow label="鼠标滚轮行为" desc="缩放模式下直接滚轮缩放，左键拖空白平移">
                    <Segmented<'zoom' | 'pan'>
                      value={settings.scrollMode}
                      onChange={(v) => updateSettings({ scrollMode: v })}
                      options={[
                        { value: 'zoom', label: '直接缩放' },
                        { value: 'pan', label: '滚轮平移' }
                      ]}
                    />
                  </SettingRow>

                  <SettingRow label="左键拖空白行为" desc="无论选哪种，按住 Shift 拖动均可拉框多选卡片">
                    <Segmented<'pan' | 'select'>
                      value={settings.canvasDragMode}
                      onChange={(v) => updateSettings({ canvasDragMode: v })}
                      options={[
                        { value: 'pan', label: '平移画布' },
                        { value: 'select', label: '框选卡片' }
                      ]}
                    />
                  </SettingRow>

                  <SettingRow label="画布点阵背景" desc="极低对比定位点阵，关掉则为纯净底面">
                    <Toggle
                      checked={settings.showDotGrid}
                      onChange={(v) => updateSettings({ showDotGrid: v })}
                    />
                  </SettingRow>

                  <SettingRow
                    label="智能对齐参考线"
                    desc="拖动靠近卡片边/中线自动轻吸附，带磁滞防松手抖偏（按住 Alt 临时关闭）"
                  >
                    <Toggle
                      checked={settings.smartGuides}
                      onChange={(v) => updateSettings({ smartGuides: v })}
                    />
                  </SettingRow>

                  <SettingRow
                    label="点阵网格对齐"
                    desc="「松手落格」拖动全程丝滑、松手瞬间轻落格；按住 Alt 可临时微调"
                  >
                    <Segmented<GridSnapMode>
                      value={settings.gridSnapMode}
                      onChange={(v) => updateSettings({ gridSnapMode: v, snapToGrid: v !== 'off' })}
                      options={[
                        { value: 'off', label: '关闭' },
                        { value: 'drop', label: '松手落格' },
                        { value: 'live', label: '实时吸附' }
                      ]}
                    />
                  </SettingRow>

                  <SettingRow label="网格步长" desc="同步控制画布点阵间距与网格吸附粒度">
                    <Segmented<number>
                      value={settings.gridSize}
                      onChange={(v) => updateSettings({ gridSize: v })}
                      options={[
                        { value: 16, label: '16px' },
                        { value: 20, label: '20px' },
                        { value: 28, label: '28px' }
                      ]}
                    />
                  </SettingRow>

                  <SettingRow label="缩小自动折叠卡片" desc="缩放低于 58% 时自动收起正文，仅留标题便于俯瞰">
                    <Toggle
                      checked={settings.autoCollapseOnZoom}
                      onChange={(v) => updateSettings({ autoCollapseOnZoom: v })}
                    />
                  </SettingRow>

                  <SettingRow
                    label="连线风格"
                    desc="流畅曲线适合发散脑图，圆角折线适合并行流程与架构图"
                  >
                    <Segmented<EdgeStyle>
                      value={settings.edgeStyle}
                      onChange={(v) => updateSettings({ edgeStyle: v })}
                      options={[
                        { value: 'bezier', label: '流畅曲线' },
                        { value: 'smoothstep', label: '圆角折线' }
                      ]}
                    />
                  </SettingRow>

                  <SettingRow
                    label="连线端口模式"
                    desc="尊重你拖放时的上下左右端口，或自动吸附最近一侧"
                  >
                    <Segmented<EdgePortMode>
                      value={settings.edgePortMode}
                      onChange={(v) => updateSettings({ edgePortMode: v })}
                      options={[
                        { value: 'locked', label: '尊重拖放侧' },
                        { value: 'auto', label: '自动吸附' }
                      ]}
                    />
                  </SettingRow>
                </>
              )}

              {tab === 'files' && (
                <>
                  <SettingRow
                    label="本地网页与前端页默认用内置浏览器打开"
                    desc="开启后，打开 .html / .htm 直接调用内置静态服务在浏览器预览，菜单不再重复显示「在浏览器中打开」"
                  >
                    <Toggle
                      checked={settings.openWebFilesInBrowser}
                      onChange={(v) => updateSettings({ openWebFilesInBrowser: v })}
                    />
                  </SettingRow>

                  <SettingRow
                    label="复制路径格式"
                    desc="文件与文件夹右键「复制路径」时写入剪贴板的格式"
                  >
                    <Segmented<CopyPathMode>
                      value={settings.copyPathMode}
                      onChange={(v) => updateSettings({ copyPathMode: v })}
                      options={[
                        { value: 'relative', label: '相对路径' },
                        { value: 'absolute', label: '绝对路径' }
                      ]}
                    />
                  </SettingRow>

                  <SettingRow
                    label="显示隐藏文件（. 开头）"
                    desc="关闭可隐藏 .workbench / .env 等点文件，保持文件树清爽"
                  >
                    <Toggle
                      checked={settings.showHiddenFiles}
                      onChange={(v) => updateSettings({ showHiddenFiles: v })}
                    />
                  </SettingRow>
                </>
              )}

              {tab === 'terminal' && (
                <>
                  <div className="space-y-1.5">
                    <div className="font-medium text-[var(--text-primary)]">终端字体预设</div>
                    <div className="space-y-1">
                      {TERMINAL_FONT_PRESETS.map((p) => {
                        const active = settings.terminalFontFamily === p.value
                        return (
                          <button
                            key={p.label}
                            type="button"
                            onClick={() => updateSettings({ terminalFontFamily: p.value })}
                            className={cn(
                              'flex w-full cursor-pointer items-center justify-between whitespace-nowrap rounded border px-3 py-2 text-left text-xs transition-colors',
                              active
                                ? 'border-[var(--border-focus)] bg-[var(--bg-muted)] font-medium'
                                : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                            )}
                          >
                            <span>{p.label}</span>
                          </button>
                        )
                      })}
                    </div>
                    <input
                      type="text"
                      value={settings.terminalFontFamily}
                      onChange={(e) => updateSettings({ terminalFontFamily: e.target.value })}
                      placeholder="或输入任意已安装字体栈..."
                      className="mt-1.5 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none select-text"
                    />
                  </div>

                  <SettingRow label={`字号：${settings.terminalFontSize}px`} desc="也可在终端里 Ctrl+滚轮 随时调节">
                    <input
                      type="range"
                      min={11}
                      max={19}
                      step={0.5}
                      value={settings.terminalFontSize}
                      onChange={(e) =>
                        updateSettings({ terminalFontSize: Number(e.target.value) })
                      }
                      className="w-36 accent-[var(--accent)]"
                    />
                  </SettingRow>

                  <SettingRow label={`行高：${settings.terminalLineHeight.toFixed(2)}`} desc="越紧凑 TUI 框线越贴合">
                    <input
                      type="range"
                      min={1.0}
                      max={1.45}
                      step={0.02}
                      value={settings.terminalLineHeight}
                      onChange={(e) =>
                        updateSettings({ terminalLineHeight: Number(e.target.value) })
                      }
                      className="w-36 accent-[var(--accent)]"
                    />
                  </SettingRow>

                  <SettingRow label="WebGL2 GPU 硬件渲染" desc="开启矢量框线重绘，显著提升 TUI 细腻度与帧率">
                    <Toggle
                      checked={settings.terminalUseWebgl}
                      onChange={(v) => updateSettings({ terminalUseWebgl: v })}
                    />
                  </SettingRow>

                  <div className="space-y-1">
                    <div className="font-medium text-[var(--text-primary)]">自定义默认 Shell</div>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      留空默认启动 PowerShell；可填 pwsh.exe / cmd.exe 或绝对路径
                    </p>
                    <input
                      type="text"
                      value={settings.terminalShell}
                      onChange={(e) => updateSettings({ terminalShell: e.target.value })}
                      placeholder="留空自动使用系统 PowerShell"
                      className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none select-text"
                    />
                  </div>
                </>
              )}

              {tab === 'compile' && (
                <>
                  <SettingRow
                    label="Markdown 编译精简度"
                    desc="极简模式只保留树状卡片正文与你写明的关系列表；详细模式附带统计头与目标标题"
                  >
                    <Segmented<CompileMode>
                      value={settings.compileMode}
                      onChange={(v) => updateSettings({ compileMode: v })}
                      options={[
                        { value: 'concise', label: '极简（推荐）' },
                        { value: 'verbose', label: '详细' }
                      ]}
                    />
                  </SettingRow>

                  <SettingRow
                    label={`单卡正文上限：${settings.maxBodyChars === 0 ? '不截断' : `${settings.maxBodyChars} 字`}`}
                    desc="避免单张长卡片撑爆 Agent 上下文"
                  >
                    <Segmented<number>
                      value={settings.maxBodyChars}
                      onChange={(v) => updateSettings({ maxBodyChars: v })}
                      options={[
                        { value: 800, label: '800' },
                        { value: 1200, label: '1200' },
                        { value: 0, label: '不限' }
                      ]}
                    />
                  </SettingRow>

                  <div className="space-y-1.5">
                    <div className="font-medium text-[var(--text-primary)]">投喂指令模板</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {[
                        ...DEFAULT_INJECTION_TEMPLATES,
                        { id: 'custom', name: '自定义模板', template: '', description: '' }
                      ].map((tpl) => {
                        const active = settings.injectionTemplateId === tpl.id
                        return (
                          <button
                            key={tpl.id}
                            type="button"
                            onClick={() => updateSettings({ injectionTemplateId: tpl.id })}
                            className={cn(
                              'cursor-pointer whitespace-nowrap rounded border px-2.5 py-1.5 text-left text-xs transition-colors',
                              active
                                ? 'border-[var(--border-focus)] bg-[var(--bg-muted)] font-medium'
                                : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                            )}
                          >
                            {tpl.name}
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
                        placeholder="使用 {rel} 代表编译产物相对路径"
                        className="mt-1.5 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none select-text"
                      />
                    )}
                  </div>

                  <SettingRow label="投喂后自动回车提交" desc="关闭则只把引用指令填入终端输入框，等你确认再回车">
                    <Toggle
                      checked={settings.autoSubmitOnFeed}
                      onChange={(v) => updateSettings({ autoSubmitOnFeed: v })}
                    />
                  </SettingRow>
                </>
              )}

              {tab === 'about' && (
                <>
                  <SettingRow
                    label={`Workhome v${appMeta?.version ?? '0.3.0'}`}
                    desc={`更新源：github.com/${appMeta?.repoSlug ?? 'dong615119371/workhome'} · ${
                      appMeta?.isPackaged ? '便携运行模式' : '开发运行模式'
                    }`}
                  >
                    <Button
                      variant="outline"
                      size="xs"
                      disabled={updateChecking}
                      onClick={() => void checkForUpdates()}
                    >
                      <RefreshCw className={cn('h-3 w-3', updateChecking && 'animate-spin')} />
                      <span>{updateChecking ? '检查中...' : '检查更新'}</span>
                    </Button>
                  </SettingRow>

                  {updateCheck && (
                    <div className="space-y-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-medium text-[var(--text-primary)]">
                          {updateCheck.status === 'available' && updateCheck.release
                            ? `发现新版本 v${updateCheck.release.version}`
                            : updateCheck.status === 'up-to-date'
                              ? `✓ 已是最新版本 (v${updateCheck.currentVersion})`
                              : updateCheck.status === 'no-release'
                                ? '暂未检测到正式 Release'
                                : '检查更新失败'}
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

                      {updateCheck.status === 'no-release' && (
                        <div>
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() =>
                              void window.workbench.openExternalUrl(
                                `https://github.com/${updateCheck.repoSlug}/releases`
                              )
                            }
                          >
                            <ExternalLink className="h-3 w-3" />
                            <span>打开 GitHub Releases</span>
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
                                <span>正在下载 {updateCheck.release.assetName ?? '更新包'}</span>
                                <span>
                                  {updateDownload.percent}% · {formatBytes(updateDownload.receivedBytes)}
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
                            {updateDownload?.status === 'downloaded' && updateDownload.filePath ? (
                              <>
                                <Button
                                  variant="primary"
                                  size="xs"
                                  onClick={() => void applyDownloadedUpdate()}
                                >
                                  <Download className="h-3 w-3" />
                                  <span>
                                    {appMeta?.isPackaged && appMeta.platform === 'win32'
                                      ? '重启并自动替换更新'
                                      : '在资源管理器打开更新包'}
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
                                    <span>定位文件</span>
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
                                    下载更新
                                    {updateCheck.release.assetSize > 0
                                      ? ` (${formatBytes(updateCheck.release.assetSize)})`
                                      : ''}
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
                              <span>前往 Release 页面</span>
                            </Button>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  <div className="border-t border-[var(--border-subtle)] pt-3 text-[11px] leading-5 text-[var(--text-muted)]">
                    <p>绿色便携版支持应用内下载 .zip 后自动解压替换并重启，不修改你的画布工作区文件。</p>
                  </div>
                </>
              )}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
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
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <div className="font-medium text-[var(--text-primary)]">{label}</div>
        {desc && <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">{desc}</div>}
      </div>
      <div className="shrink-0">{children}</div>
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
    <div className="inline-flex shrink-0 whitespace-nowrap rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] p-0.5">
      {options.map((opt) => {
        const active = opt.value === value
        return (
          <button
            key={String(opt.value)}
            type="button"
            onClick={() => onChange(opt.value)}
            className={cn(
              'shrink-0 whitespace-nowrap cursor-pointer rounded px-2.5 py-1 text-[11px] transition-colors',
              active
                ? 'bg-[var(--bg-elevated)] font-medium text-[var(--text-primary)] shadow-xs'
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
        'relative inline-flex h-5 w-9 cursor-pointer items-center rounded-full border transition-colors',
        checked
          ? 'border-[var(--accent)] bg-[var(--accent)]'
          : 'border-[var(--border-strong)] bg-[var(--bg-muted)]'
      )}
    >
      <span
        className={cn(
          'inline-block h-3.5 w-3.5 rounded-full transition-transform',
          checked
            ? 'translate-x-4 bg-[var(--accent-fg)]'
            : 'translate-x-0.5 bg-[var(--text-muted)]'
        )}
      />
    </button>
  )
}
