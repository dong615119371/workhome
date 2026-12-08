import * as React from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Command } from 'cmdk'
import {
  ArrowLeftRight,
  Eye,
  FilePlus,
  FileText,
  FolderOpen,
  Maximize2,
  Minimize2,
  Moon,
  PanelLeft,
  PanelRight,
  PlusSquare,
  Redo2,
  RotateCw,
  Send,
  Settings,
  Sun,
  Undo2
} from 'lucide-react'
import { useWorkbenchStore } from '@/store/workbenchStore'

interface CommandPaletteProps {
  onQuickFeed: () => Promise<void>
  onRestartTerminal: () => void
  onNewCardCenter: () => void
}

export function CommandPalette({
  onQuickFeed,
  onRestartTerminal,
  onNewCardCenter
}: CommandPaletteProps): React.JSX.Element {
  const open = useWorkbenchStore((s) => s.commandPaletteOpen)
  const setOpen = useWorkbenchStore((s) => s.setCommandPaletteOpen)
  const canvases = useWorkbenchStore((s) => s.canvases)
  const nodes = useWorkbenchStore((s) => s.nodes)
  const theme = useWorkbenchStore((s) => s.theme)
  const sidebarOpen = useWorkbenchStore((s) => s.sidebarOpen)
  const rightDockOpen = useWorkbenchStore((s) => s.rightDockOpen)
  const rightDockMaximized = useWorkbenchStore((s) => s.rightDockMaximized)
  const dockSide = useWorkbenchStore((s) => s.settings.dockSide)

  const openCanvas = useWorkbenchStore((s) => s.openCanvas)
  const createCanvas = useWorkbenchStore((s) => s.createCanvas)
  const selectWorkspaceFolder = useWorkbenchStore((s) => s.selectWorkspaceFolder)
  const toggleTheme = useWorkbenchStore((s) => s.toggleTheme)
  const setSidebarOpen = useWorkbenchStore((s) => s.setSidebarOpen)
  const setRightDockOpen = useWorkbenchStore((s) => s.setRightDockOpen)
  const toggleRightDockMaximized = useWorkbenchStore((s) => s.toggleRightDockMaximized)
  const updateSettings = useWorkbenchStore((s) => s.updateSettings)
  const openNewRightTab = useWorkbenchStore((s) => s.openNewRightTab)
  const setCompileSheetOpen = useWorkbenchStore((s) => s.setCompileSheetOpen)
  const setSettingsOpen = useWorkbenchStore((s) => s.setSettingsOpen)
  const requestFocusNode = useWorkbenchStore((s) => s.requestFocusNode)
  const undo = useWorkbenchStore((s) => s.undo)
  const redo = useWorkbenchStore((s) => s.redo)

  const run = (fn: () => void | Promise<void>): void => {
    setOpen(false)
    void fn()
  }

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="wb-overlay-in fixed inset-0 z-50 bg-black/25 backdrop-blur-[1px]" />
        <Dialog.Content className="wb-dialog-in fixed top-[18%] left-1/2 z-50 w-[480px] max-w-[92vw] -translate-x-1/2 overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-2xl focus:outline-none">
          <Dialog.Title className="sr-only">命令面板</Dialog.Title>
          <Command label="工作台命令">
            <Command.Input
              autoFocus
              placeholder="输入命令、画布名或卡片关键词..."
              className="h-11 w-full border-b border-[var(--border-subtle)] bg-transparent px-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
            <Command.List className="max-h-[320px] overflow-y-auto p-1.5 text-xs">
              <Command.Empty className="py-6 text-center text-[var(--text-muted)]">
                无匹配命令
              </Command.Empty>

              <Command.Group
                heading="画布与编译"
                className="px-1 py-1 text-[10.5px] font-medium text-[var(--text-muted)]"
              >
                <Command.Item
                  onSelect={() => run(onNewCardCenter)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <PlusSquare className="h-3.5 w-3.5 opacity-70" />
                  <span>新建空白卡片</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(onQuickFeed)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <Send className="h-3.5 w-3.5 opacity-70" />
                  <span>编译画布并一键投喂终端</span>
                  <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">
                    Ctrl+Enter
                  </span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(() => setCompileSheetOpen(true))}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <Eye className="h-3.5 w-3.5 opacity-70" />
                  <span>预览编译 Markdown</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(undo)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <Undo2 className="h-3.5 w-3.5 opacity-70" />
                  <span>撤销</span>
                  <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">
                    Ctrl+Z
                  </span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(redo)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <Redo2 className="h-3.5 w-3.5 opacity-70" />
                  <span>重做</span>
                  <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">
                    Ctrl+Y
                  </span>
                </Command.Item>
              </Command.Group>

              <Command.Group
                heading="工作区与界面"
                className="mt-1 px-1 py-1 text-[10.5px] font-medium text-[var(--text-muted)]"
              >
                <Command.Item
                  onSelect={() => run(() => createCanvas('新灵感画布'))}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <FilePlus className="h-3.5 w-3.5 opacity-70" />
                  <span>新建画布文件 (.canvas)</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(selectWorkspaceFolder)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <FolderOpen className="h-3.5 w-3.5 opacity-70" />
                  <span>切换工作区目录...</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(() => setSidebarOpen(!sidebarOpen))}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <PanelLeft className="h-3.5 w-3.5 opacity-70" />
                  <span>{sidebarOpen ? '收起画布侧边栏' : '展开画布侧边栏'}</span>
                  <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">
                    Ctrl+B
                  </span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(() => setRightDockOpen(!rightDockOpen))}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <PanelRight className="h-3.5 w-3.5 opacity-70" />
                  <span>{rightDockOpen ? '收起工作坞' : '展开工作坞'}</span>
                  <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">
                    Ctrl+J
                  </span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(toggleRightDockMaximized)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  {rightDockMaximized ? (
                    <Minimize2 className="h-3.5 w-3.5 opacity-70" />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5 opacity-70" />
                  )}
                  <span>{rightDockMaximized ? '还原工作坞分屏' : '全屏铺满工作坞'}</span>
                  <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">
                    Ctrl+Shift+J
                  </span>
                </Command.Item>
                <Command.Item
                  onSelect={() =>
                    run(() => updateSettings({ dockSide: dockSide === 'right' ? 'left' : 'right' }))
                  }
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5 opacity-70" />
                  <span>互换左右浮层位置</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(openNewRightTab)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <PlusSquare className="h-3.5 w-3.5 opacity-70" />
                  <span>右边栏：新建标签页</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(toggleTheme)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  {theme === 'paper' ? (
                    <Moon className="h-3.5 w-3.5 opacity-70" />
                  ) : (
                    <Sun className="h-3.5 w-3.5 opacity-70" />
                  )}
                  <span>{theme === 'paper' ? '切换为石墨深色主题' : '切换为纸与墨浅色主题'}</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(onRestartTerminal)}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <RotateCw className="h-3.5 w-3.5 opacity-70" />
                  <span>重启右侧终端</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => run(() => setSettingsOpen(true))}
                  className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                >
                  <Settings className="h-3.5 w-3.5 opacity-70" />
                  <span>打开设置</span>
                  <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">
                    Ctrl+,
                  </span>
                </Command.Item>
              </Command.Group>

              {nodes.length > 0 && (
                <Command.Group
                  heading="定位当前画布卡片"
                  className="mt-1 px-1 py-1 text-[10.5px] font-medium text-[var(--text-muted)]"
                >
                  {nodes.map((n) => (
                    <Command.Item
                      key={n.id}
                      value={`card ${n.data.cid} ${n.data.title} ${n.data.body.slice(0, 80)}`}
                      onSelect={() => run(() => requestFocusNode(n.id))}
                      className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                    >
                      <span className="shrink-0 font-mono text-[10.5px] text-[var(--text-muted)]">
                        [{n.data.cid}]
                      </span>
                      <span className="truncate">
                        {n.data.title || '(未命名卡片)'}
                      </span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              {canvases.length > 0 && (
                <Command.Group
                  heading="切换画布"
                  className="mt-1 px-1 py-1 text-[10.5px] font-medium text-[var(--text-muted)]"
                >
                  {canvases.map((c) => (
                    <Command.Item
                      key={c.fullPath}
                      value={`canvas ${c.name}`}
                      onSelect={() => run(() => openCanvas(c.fullPath))}
                      className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--bg-hover)]"
                    >
                      <FileText className="h-3.5 w-3.5 opacity-60" />
                      <span>{c.name}</span>
                      <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">
                        {c.nodeCount} 卡
                      </span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
