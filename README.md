# Workhome

> 将无限画布与终端 AI Agent 双向打通的本地桌面工作台。

中文 | [English](./README.en.md)

Workhome 把无限画布、多标签终端、文件浏览器、内置浏览器和 Git Diff 审查整合在同一个桌面环境中。你可以在画布上梳理复杂架构与约束，将其编译为结构化上下文交给终端里的 Agent，再让 Agent 通过 CLI 把方案直接写回画布。

**Workhome 不绑定任何 Agent 或模型生态。** 内置终端随时敞开，你可以直接运行 Claude Code、Codex、Antigravity 或任何你习惯的命令行工具。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/hero-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/hero-light.png">
    <img alt="Workhome 双向思维白板与实时编译预览" src="./docs/assets/hero-light.png" width="100%">
  </picture>
</p>

## 为什么需要 Workhome？

用 CLI Agent 做复杂工程时，通常有三个绕不开的痛点：

- **长对话容易丢约束**：聊到后面，AI 经常忘记前期定好的架构边界，顺手把不该改的地方重构了。
- **纯文本看不清网状关系**：需求拆解、模块依赖、多方案对比天然是网状的，塞进线性对话或长篇 Markdown 里很难一眼看清全局。
- **白板和执行环境割裂**：在普通白板工具里画完图，还得手动转写成文字喂给终端，AI 的输出也没法直接回到图里继续迭代。

Workhome 的做法是：先在画布上把结构、依赖和边界画清楚，再让 AI 读这个结构，并把它的理解写回画布。

## 核心工作流

### 1. 在无限画布上组织结构

把需求、约束、问题和方案拆成节点，用连线表达依赖、冲突或优先级。支持自由拖拽、视觉分组框、子画布层级、折叠展开、文档/图片链接（支持直接粘贴截图）和持续重构，让项目脉络保持可见。

### 2. 编译为无噪音的语义化上下文

一键将画布（及关联子画布）编译为结构化 Markdown：

- 树状结构自动转为缩进大纲；
- 复杂有向图自动转为 Mermaid 流程图及关系描述；
- 自动剔除坐标、颜色等纯视觉噪音，只保留对 AI 有用的语义信息，实时落盘并直接交给终端里的 Agent 读取。

### 3. 通过 CLI 双向写回画布（零配置、无污染）

借助内置的 Workhome CLI，外部 Agent 不仅能读取当前画布，还可以创建新画布，或在现有画布的空白区域追加方案与节点（也可在人类明确勾选「允许 AI 编辑」白名单的卡片上原地修订）。AI 的产出不再只是一段刷屏的终端日志，而是画布上可直接审查、批注、修改的实体节点。

**无需配置复杂的 MCP，也不往你的环境里塞全局 Skill。** 所有操作说明都直接内聚在命令行中：Agent 在读取或操作画布前，只需运行一次 `workhome helper`（或 `workhome guide` / `WorkHomeHelper`）即可获取完整用法，随用随查、零环境污染。

### 4. 单窗口完成思考与执行

常用工具直接集成在画布旁边，减少窗口切换：

- **多标签终端**：运行 Claude Code、Codex、Antigravity 等任意命令行工具，支持标签自动命名、终端内搜索（`Ctrl+F`）、多套浅深配色与右键模式；
- **文件浏览器 & 查看器**：直接浏览工作区文件、文本与图片；
- **Git Diff 审查**：随时检查代码变更；
- **内置浏览器 & Markdown 预览**：查资料、核对画布编译结果。

<p align="center">
  <img alt="Workhome 人机双向白板实时演示：一键编译投喂终端 Agent 并热刷新右侧方案卡片" src="./docs/assets/demo-bidirectional.gif" width="100%">
</p>

## 设计原则

- **不绑定生态，保留选择权**：内置终端完全开放，你习惯用什么 Agent 就跑什么。后续也会考虑内置 GUI 封装的命令行 Agent，给不习惯纯黑框终端的用户多一个开箱即用的选择。
- **零侵入，不污染全局环境**：拒绝往你的本地环境里强塞全局 Skill 或繁琐的 MCP 配置。只要 Agent 能调终端，跑一遍 `workhome helper` 就能直接上手。
- **人定边界，AI 发挥**：明确标出哪些架构和约束不可动摇（默认保护 + 画布只读锁定），哪些局部卡片允许 AI 自主修订（显式白名单授权），减少无效沟通和越界修改。

## 快速开始

### 方式一：下载 Windows 绿色便携版（推荐）

1. 前往 [GitHub Releases](https://github.com/dong615119371/workhome/releases/latest) 下载最新的 `Workhome-*-win-x64-portable.zip`。
2. 解压到固定目录（例如 `D:\Apps\Workhome`），双击 `Workhome.exe` 即可使用，无需安装与系统 Node.js。
3. 便携包根目录已包含：
   - `Workhome.exe` — 桌面主程序
   - `workhome.cmd` / `WorkHomeHelper.cmd` — 供外部 AI Agent 直接调用的 CLI 入口
   - `使用说明.txt` — 便携版快速指南

### 方式二：从源码运行与打包

环境要求：Node.js 20+、`pnpm` 9+（Windows 平台已验证）。

```bash
git clone https://github.com/dong615119371/workhome.git
cd workhome
pnpm install
pnpm dev
```

常用工程脚本：

```bash
pnpm typecheck     # Node + Web 双 tsconfig 严格类型检查
pnpm test          # 运行 Vitest 单元测试套件
pnpm build         # 编译 main / cli / preload / renderer 产物
pnpm package:win   # 打包 Windows x64 便携版 .zip（输出至 release/）
```

## AI Agent CLI 速查

在 Workhome 内置终端中直接运行 `workhome helper`（或等价的 `workhome guide` / `WorkHomeHelper`），或在外部 Agent 中调用便携目录下的 `WorkHomeHelper.cmd`，即可一次性获取当前激活工作区、激活画布、安全规则、完整命令列表与可复制的 JSON 示例。

常用子命令：

```bash
workhome helper                              # 一键查看完整协作手册与当前工作区状态
workhome status                              # 查看工作区、激活画布与画布清单
workhome canvas list                         # 列出当前工作区所有 .canvas 画布
workhome canvas links                        # 审计画布内的文件 / 子画布引用是否有效
workhome canvas read                         # 读取卡片与连线的完整属性、权限与包围盒
workhome canvas compile                      # 编译当前激活画布为 Markdown 输出到 stdout
workhome canvas create --name "方案评审" --stdin < spec.json
workhome canvas propose --stdin < proposal.json   # 在当前画布右侧空白区非破坏性追加对照方案
workhome card add --title "建议" --body "..." --color amber
workhome card edit A1 --body "..."           # 仅在人类勾选「允许 AI 编辑」白名单的卡片上原地修订
workhome edge add --from A1 --to C1 --label "批注"
workhome files --search spec --max 20         # 列出工作区文件或按名称搜索（只读）
```

> **安全不变量**：CLI 默认严格非破坏性——只开放读取、编译、新建画布与追加新卡片/连线，永不覆盖或删除人类的既有卡片。唯一的原地修改入口是 `workhome card edit <cid>`，且仅对人类显式授权为 `aiEditable`（未 `locked`）的卡片生效；标为只读的画布会拦截所有 CLI 写入（`CANVAS_READ_ONLY`）。任何越界操作都会被硬拦截并返回退出码 `2`（`FORBIDDEN_DESTRUCTIVE_OP`）。

## 常用快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Ctrl + K` | 打开命令面板（快速搜索/定位卡片、切换画布与操作） |
| `Ctrl + B` | 展开 / 收起侧边栏 |
| `Ctrl + J` | 展开 / 收起工作坞（全屏模式下可在全屏终端与纯画布间一键切换） |
| `Ctrl + Shift + J` | 工作坞最大化（100% 全屏）/ 还原 |
| `Ctrl + Enter` | 一键编译当前画布并喂给内置终端 |
| `Ctrl + S` | 立即保存当前画布 |
| `Ctrl + ,` | 打开设置（含画布对齐、左右栏互换、编译模板、关于与更新） |
| `Ctrl + Z` / `Ctrl + Y` | 画布撤销 / 重做（`Ctrl + Shift + Z` 亦可重做） |
| `Ctrl + C` / `Ctrl + V` / `Ctrl + D` | 复制 / 粘贴 / 快速副本选中卡片（`Ctrl + V` 也可直接把剪贴板截图落成图片卡片） |
| `Ctrl + F` | 在终端内搜索回滚缓冲（终端标签内） |
| `Shift + Enter` | 终端内换行而不提交（多行输入） |
| `Ctrl + +` / `Ctrl + -` / `Ctrl + 0` | 画布放大 / 缩小 / 重置 100% 缩放 |
| 拖动时按住 `Alt` | 临时禁用智能参考线与网格吸附 |

## 目录结构与 Agent 维护指南

代码库采用分层模块化结构，根目录的 [`AGENTS.md`](./AGENTS.md) 维护着完整的目录地图、按需求改点速查表与架构不变量，便于人类开发者与 AI Agent 快速定位与安全迭代：

- `src/shared/` — 零依赖纯 TypeScript（JSON Canvas 类型、Markdown 编译器、边路由、对齐磁滞算法、自动排版、非破坏性追加引擎、更新版本比对）
- `src/cli/` — 面向 AI Agent 的 `workhome` CLI（打包至 `out/main/cli.js`）
- `src/main/` — Electron 主进程（窗口与 `<webview>` 安全加固、`fs/` 工作区与 Git 服务、ConPTY 终端管理、本地预览服、GitHub Releases 更新服务）
- `src/renderer/src/` — React 19 + `@xyflow/react` + Zustand 5 渲染层（4 个独立 Store Slice、画布组件与多标签工作坞）
- `tests/` — Vitest 单元测试套件

## 致谢与开源组件

Workhome 的实现离不开以下优秀的开源项目（均按其各自开源协议使用）：

- **桌面与前端底座**：[Electron](https://www.electronjs.org/)、[React](https://react.dev/)、[Zustand](https://zustand-demo.pmnd.rs/)、[electron-vite](https://electron-vite.org/)、[Tailwind CSS](https://tailwindcss.com/)
- **画布与格式**：[React Flow](https://reactflow.dev/)（`@xyflow/react`）、[JSON Canvas](https://jsoncanvas.org/)
- **内置终端**：[xterm.js](https://xtermjs.org/)、[node-pty](https://github.com/microsoft/node-pty)
- **UI 与图标**：[Radix UI](https://www.radix-ui.com/)、[Lucide](https://lucide.dev/)
- **命令面板**：[cmdk](https://cmdk.paco.me/)
- **样式与渲染工具**：[class-variance-authority](https://cva.style/)、[clsx](https://github.com/lukeed/clsx)、[tailwind-merge](https://github.com/dcastil/tailwind-merge)、[react-markdown](https://github.com/remarkjs/react-markdown)

## 许可协议

本项目采用 **[Apache License 2.0](./LICENSE)** 开源协议，详见 [`LICENSE`](./LICENSE) 与 [`NOTICE`](./NOTICE)：

- 允许自由使用、修改、分发及商用，并附带明确的专利授权与商标边界保护（不授权直接使用原项目商标/名称冒名分发）；
- **必须署名与保留声明**：二次开发或再分发时须保留版权声明、[`LICENSE`](./LICENSE) 及 [`NOTICE`](./NOTICE) 署名信息，并在修改过的文件中注明变更说明。
