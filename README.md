# Workhome（工作屋）

> **一个白板是帮助人们理清楚自己的思路，而一个双向的白板则是给双方都能尽量透明地展示自己的思维。**

中文 | [English](./README.en.md)

Workhome 是一款本地优先的桌面工作台（Electron + React + JSON Canvas + 内置终端），将**自由无限白板**与**多标签终端 / 文件浏览 / 代码预览 / 内置浏览器 / Git 审查**融合在同一个窗口里，专为**人类与 AI Agent 的双向思维对齐**而设计。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/hero-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/hero-light.png">
    <img alt="Workhome 双向思维白板与实时编译预览" src="./docs/assets/hero-light.png" width="100%">
  </picture>
</p>

---

## 为什么做 Workhome

写代码、拆需求、做架构评审时，纯聊天框很难表达网状逻辑，而传统白板又只面向人类——AI 既看不清图里的结构，也无法把自己的理解画回白板上。

Workhome 的工作流只有两步：

1. **人画思路 -> 一键编译喂给 AI**：在白板上拖拽卡片与语义连线，Workhome 自动将图结构编译为干净的语义 Markdown（纯树 -> 缩进大纲；DAG / 环 -> Mermaid `flowchart LR` + 拓扑分层 + 邻域关系），不含坐标颜色等噪音，一键发送给内置终端里的任意 Agent（Claude Code / Codex / Gemini CLI / Aider 等）。
2. **AI 画回白板 -> 非破坏性并排对照**：Agent 通过内置 `workhome` CLI 读取画布、开新画布，或在当前画布**右侧空白区**自动排版并落图。CLI 在代码层强制**非破坏性**——永不覆盖或删除人类的既有卡片；主界面实时热刷新且不跳视口，双方思维并排透明可见。

<p align="center">
  <img alt="Workhome 人机双向白板实时演示：一键编译投喂终端 Agent 并热刷新右侧方案卡片" src="./docs/assets/demo-bidirectional.gif" width="100%">
</p>

---

## 核心特性

- **双向协作白板（非破坏性 CLI + 热重载）**
  - 内置终端自动注入会话级 `workhome` 与 `WorkHomeHelper` 命令，零全局 `PATH` 污染；便携包根目录同时附带 `workhome.cmd` 与 `WorkHomeHelper.cmd`，外部 Agent 无需安装 Node.js 即可直接调用。
  - 支持 `guide`（一键输出工作区上下文、规则、完整命令与 JSON 示例）、`read`、`compile`、`canvas create / duplicate / propose`、`card add`、`edge add`。
  - 批注零新增 UI：直接建一张醒目卡片拉一条标明「批注 / 疑问 / 修改建议」的关系线指向目标卡片，双方即可无障碍理解。
- **双层零抖动工作台**
  - 底层永久 `100% × 100%` 无限画布，上层悬浮侧边栏与多标签工作坞（终端 / 文件浏览器 / 文本与图片查看器 / 轻量内置浏览器 / Markdown 编译预览 / Git Diff 审查），开关或拖拽面板时画布不抖动、视口不偏移。
  - 工作坞支持自由拖宽至 **100% 全屏**（`Ctrl+Shift+J` 最大化/还原，`Ctrl+J` 瞬切全屏终端与纯画布），支持左右栏位置一键互换，FitView 自动按未被遮挡的可视区居中。
- **丝滑画布与对齐手感**
  - 卡片与语义连线支持 7 种色板、折叠展开、自动避障路由与端口防重叠。
  - 智能参考线带**磁滞脱离保护**（`<= 5px` 吸附，`> 9px` 脱离），防止松手瞬间微颤偏移；网格对齐默认**松手轻落格（Snap on Drop）**，按住 `Alt` 临时关闭吸附。
- **本地明文存储与安全边界**
  - 原生 JSON Canvas（`.canvas`）格式存放在用户指定工作区，不锁死数据；支持 50 步撤销重做、编译快照与工作区路径越界守卫；删除操作统一走系统回收站。
- **版本显示与应用内更新**
  - 侧边栏与「设置 -> 关于与更新」直连 GitHub Releases，支持零依赖检查更新、进度条下载及 Windows 便携版一键替换重启。

---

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

---

## AI Agent CLI 速查

在 Workhome 内置终端中直接运行 `WorkHomeHelper`（或 `workhome guide`），或在外部 Agent 中调用便携目录下的 `WorkHomeHelper.cmd`，即可一次性获取当前激活工作区、激活画布、安全规则与可复制的 JSON 示例。

常用子命令：

```bash
WorkHomeHelper                               # 一键查看完整协作手册与当前工作区状态
workhome canvas list                         # 列出当前工作区所有 .canvas 画布
workhome canvas compile                      # 编译当前激活画布为 Markdown 输出到 stdout
workhome canvas create --name "方案评审" --stdin < spec.json
workhome canvas propose --stdin < proposal.json   # 在当前画布右侧空白区非破坏性追加对照方案
workhome card add --title "建议" --body "..." --color amber
workhome edge add --from A1 --to C1 --label "批注"
```

> **安全不变量**：CLI 仅开放读取、编译、新建画布与追加新卡片/连线；任何试图删除、改写或重命名已有画布/卡片/连线的命令都会被硬拦截并返回退出码 `2`（`FORBIDDEN_DESTRUCTIVE_OP`）。

---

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
| `Ctrl + C` / `Ctrl + V` / `Ctrl + D` | 复制 / 粘贴 / 快速副本选中卡片 |
| `Ctrl + +` / `Ctrl + -` / `Ctrl + 0` | 画布放大 / 缩小 / 重置 100% 缩放 |
| 拖动时按住 `Alt` | 临时禁用智能参考线与网格吸附 |

---

## 目录结构与 Agent 维护指南

代码库采用分层模块化结构，根目录的 [`AGENTS.md`](./AGENTS.md) 维护着完整的目录地图、按需求改点速查表与架构不变量，便于人类开发者与 AI Agent 快速定位与安全迭代：

- `src/shared/` — 零依赖纯 TypeScript（JSON Canvas 类型、Markdown 编译器、边路由、对齐磁滞算法、自动排版、非破坏性追加引擎、更新版本比对）
- `src/cli/` — 面向 AI Agent 的 `workhome` CLI（打包至 `out/main/cli.js`）
- `src/main/` — Electron 主进程（窗口与 `<webview>` 安全加固、`fs/` 工作区与 Git 服务、ConPTY 终端管理、本地预览服、GitHub Releases 更新服务）
- `src/renderer/src/` — React 19 + `@xyflow/react` + Zustand 5 渲染层（4 个独立 Store Slice、画布组件与多标签工作坞）
- `tests/` — Vitest 单元测试套件

---

## 致谢与开源组件

Workhome 的实现离不开以下优秀的开源项目（均按其各自开源协议使用）：

- **桌面与前端底座**：[Electron](https://www.electronjs.org/)、[React](https://react.dev/)、[Zustand](https://zustand-demo.pmnd.rs/)、[electron-vite](https://electron-vite.org/)、[Tailwind CSS](https://tailwindcss.com/)
- **画布与格式**：[React Flow](https://reactflow.dev/)（`@xyflow/react`）、[JSON Canvas](https://jsoncanvas.org/)
- **内置终端**：[xterm.js](https://xtermjs.org/)、[node-pty](https://github.com/microsoft/node-pty)
- **UI 与图标**：[Radix UI](https://www.radix-ui.com/)、[Lucide](https://lucide.dev/)
- **命令面板**：[cmdk](https://cmdk.paco.me/)
- **样式与渲染工具**：[class-variance-authority](https://cva.style/)、[clsx](https://github.com/lukeed/clsx)、[tailwind-merge](https://github.com/dcastil/tailwind-merge)、[react-markdown](https://github.com/remarkjs/react-markdown)

---

## 许可协议

本项目采用 **[Apache License 2.0](./LICENSE)** 开源协议，详见 [`LICENSE`](./LICENSE) 与 [`NOTICE`](./NOTICE)：

- 允许自由使用、修改、分发及商用，并附带明确的专利授权与商标边界保护（不授权直接使用原项目商标/名称冒名分发）；
- **必须署名与保留声明**：二次开发或再分发时须保留版权声明、[`LICENSE`](./LICENSE) 及 [`NOTICE`](./NOTICE) 署名信息，并在修改过的文件中注明变更说明。
