# Workhome

> **A whiteboard helps you clarify your own thoughts; a bidirectional whiteboard lets both human and AI make their thinking transparent to each other.**

[中文](./README.md) | English

Workhome is a local-first desktop workbench (Electron + React + JSON Canvas + integrated ConPTY terminal) that combines an **infinite freeform canvas** with a **multi-tab work dock** (terminal, file explorer, code/image viewer, built-in browser, Markdown compile preview, and Git diff review)—purpose-built for **bidirectional human-AI thinking alignment**.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/hero-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/hero-light.png">
    <img alt="Workhome bidirectional whiteboard and live Markdown compile preview" src="./docs/assets/hero-light.png" width="100%">
  </picture>
</p>

---

## Why Workhome

Linear chat threads break down when organizing complex architectures, plans, or trade-offs, while traditional whiteboards are human-only—AI can neither parse the structure cleanly nor draw its own understanding back onto the board.

Workhome closes the loop in two steps:

1. **Human draws -> Compile cleanly for AI**: Arrange cards and semantic edges on the canvas. Workhome compiles the graph into clean semantic Markdown (pure trees -> indented outlines; DAGs/cycles -> Mermaid `flowchart LR` + topological layers + neighborhoods), stripping visual noise like coordinates and colors, and feeds it directly to any terminal AI Agent (Claude Code, Codex, Gemini CLI, Aider, etc.).
2. **AI draws back -> Non-destructive side-by-side layout**: Through the bundled `workhome` CLI, Agents can read/compile canvases, create new canvases, or append auto-laid-out proposals into the empty area to the right of your existing cards. The CLI enforces strict **non-destructive append-only** rules in code—pre-existing human cards and edges are never modified or deleted—while the GUI hot-reloads live without shifting your viewport.

<p align="center">
  <img alt="Workhome bidirectional human-AI whiteboard demo: compile to terminal Agent and live hot-reload side-by-side proposal cards" src="./docs/assets/demo-bidirectional.gif" width="100%">
</p>

---

## Key Features

- **Bidirectional Human-AI Canvas (Non-Destructive CLI + Live Hot Reload)**
  - Built-in terminals automatically receive session-scoped `workhome` and `WorkHomeHelper` shims with zero global `PATH` pollution; portable releases also ship `workhome.cmd` and `WorkHomeHelper.cmd` in the root folder so external Agents can invoke them with zero system Node.js required.
  - Supports `guide` (one-shot context, rules, full commands, and copy-paste JSON examples), `read`, `compile`, `canvas create / duplicate / propose`, `card add`, and `edge add`.
  - Zero-chrome annotations: drop a highlighted card and connect an edge labeled `annotation` / `question` / `suggestion`—readable by both humans and Agents.
- **Dual-Layer Zero-Jitter Shell**
  - Layer 0 is a permanent `100% x 100%` infinite canvas; Layer 1 hosts GPU-translated floating sidebar and multi-tab work dock (Terminal, File Explorer, File/Image Viewer, Lightweight Browser, Compile Preview, Git Review) with zero canvas resize jitter.
  - Drag the work dock all the way to **100% fullscreen** (`Ctrl+Shift+J` maximize/restore; `Ctrl+J` flicks instantly between fullscreen terminal and unobstructed canvas), swap sidebar/dock sides in one click, and enjoy visible-strip `FitView` centering.
- **Tactile Alignment & Grid Ergonomics**
  - Cards and routed edges support 7 color presets, collapse/expand, obstacle avoidance, and anti-overlap port spreading.
  - Smart alignment guides use **hysteresis detachment protection** (`<= 5px` attach, `> 9px` detach) to prevent mouse-up micro-jitter; grid snapping defaults to **Snap on Drop** (60fps free drag, gentle snap on release; hold `Alt` to bypass).
- **Local-First Plaintext Storage & Safety Guardrails**
  - Standard JSON Canvas (`.canvas`) files stored directly in your chosen workspace folder, with 50-step undo/redo, compiled snapshots, workspace boundary enforcement, and Recycle-Bin-only deletion.
- **In-App Version Display & Portable Updater**
  - Quiet sidebar version badge and Settings -> About & Updates powered by a zero-dependency GitHub Releases checker, streaming downloader, and one-click Windows portable `.zip` swap-and-restart helper.

---

## Quick Start

### Option 1: Windows Portable `.zip` (Recommended)

1. Download the latest `Workhome-*-win-x64-portable.zip` from [GitHub Releases](https://github.com/dong615119371/workhome/releases/latest).
2. Extract to a stable folder (e.g., `D:\Apps\Workhome`) and launch `Workhome.exe`—no installer or system Node.js needed.
3. The extracted root contains:
   - `Workhome.exe` — desktop application
   - `workhome.cmd` / `WorkHomeHelper.cmd` — CLI entrypoints for external AI Agents
   - `使用说明.txt` — quick portable guide

### Option 2: Run & Package from Source

Prerequisites: Node.js 20+ and `pnpm` 9+ (verified on Windows).

```bash
git clone https://github.com/dong615119371/workhome.git
cd workhome
pnpm install
pnpm dev
```

Useful scripts:

```bash
pnpm typecheck     # Strict TypeScript checks (Node + Web tsconfigs)
pnpm test          # Run Vitest unit test suites
pnpm build         # Build main, CLI, preload, and renderer bundles
pnpm package:win   # Package Windows x64 portable .zip into release/
```

---

## AI Agent CLI Quick Reference

Inside Workhome's integrated terminal, run `WorkHomeHelper` (or `workhome guide`). From an external terminal or Agent, invoke `WorkHomeHelper.cmd` in the portable folder to print the active workspace, active canvas, safety rules, full command syntax, and ready-to-use JSON templates in one shot.

Common commands:

```bash
WorkHomeHelper                               # Print complete Agent guide + live workspace state
workhome canvas list                         # List all .canvas files in the active workspace
workhome canvas compile                      # Compile active canvas to Markdown on stdout
workhome canvas create --name "Review" --stdin < spec.json
workhome canvas propose --stdin < proposal.json   # Non-destructively append a side-by-side layout
workhome card add --title "Note" --body "..." --color amber
workhome edge add --from A1 --to C1 --label "suggestion"
```

> **Non-Destructive Invariant**: The CLI only permits reading, compiling, creating new canvases, and appending new cards/edges. Any destructive verb (`delete`, `update`, `rename`, `remove`, etc.) is rejected with exit code `2` (`FORBIDDEN_DESTRUCTIVE_OP`).

---

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl + K` | Open Command Palette (jump to cards, switch canvases, run actions) |
| `Ctrl + B` | Toggle workspace sidebar |
| `Ctrl + J` | Toggle work dock (flicks between 100% terminal and canvas when maximized) |
| `Ctrl + Shift + J` | Maximize (100% fullscreen) / restore work dock |
| `Ctrl + Enter` | Compile current canvas and quick-feed to the integrated terminal |
| `Ctrl + S` | Flush-save current canvas immediately |
| `Ctrl + ,` | Open Settings (alignment, dock side swap, compile templates, updates) |
| `Ctrl + Z` / `Ctrl + Y` | Undo / Redo canvas edits (`Ctrl + Shift + Z` also redoes) |
| `Ctrl + C` / `Ctrl + V` / `Ctrl + D` | Copy / Paste / Duplicate selected card |
| `Ctrl + +` / `Ctrl + -` / `Ctrl + 0` | Zoom in / Zoom out / Reset zoom to 100% |
| Hold `Alt` while dragging | Temporarily bypass smart alignment guides and grid snapping |

---

## Architecture & Agent Maintenance Guide

The repository is modularized for safe iteration by both humans and AI Agents. See [`AGENTS.md`](./AGENTS.md) for the full directory map, change-to-file index, and invariants:

- `src/shared/` — zero-dependency pure TypeScript (JSON Canvas schema, adaptive Markdown compiler, edge router, hysteresis alignment guides, layered auto-layout, non-destructive mutation engine, updater helpers)
- `src/cli/` — standalone AI Agent CLI (`workhome`, bundled to `out/main/cli.js`)
- `src/main/` — Electron main process (window & `<webview>` hardening, `fs/` workspace & Git services, `node-pty` ConPTY manager, local static preview server, GitHub Releases updater)
- `src/renderer/src/` — React 19 + `@xyflow/react` + Zustand 5 renderer (4 independent store slices, canvas components, multi-tab work dock)
- `tests/` — Vitest unit test suites

---

## Acknowledgments & Open-Source Projects

Workhome is built on top of the following open-source projects (used under their respective licenses):

- **Desktop & Frontend Core**: [Electron](https://www.electronjs.org/), [React](https://react.dev/), [Zustand](https://zustand-demo.pmnd.rs/), [electron-vite](https://electron-vite.org/), [Tailwind CSS](https://tailwindcss.com/)
- **Canvas & Format**: [React Flow](https://reactflow.dev/) (`@xyflow/react`), [JSON Canvas](https://jsoncanvas.org/)
- **Integrated Terminal**: [xterm.js](https://xtermjs.org/), [node-pty](https://github.com/microsoft/node-pty)
- **UI & Icons**: [Radix UI](https://www.radix-ui.com/), [Lucide](https://lucide.dev/)
- **Command Palette**: [cmdk](https://cmdk.paco.me/)
- **Styling & Markdown Utilities**: [class-variance-authority](https://cva.style/), [clsx](https://github.com/lukeed/clsx), [tailwind-merge](https://github.com/dcastil/tailwind-merge), [react-markdown](https://github.com/remarkjs/react-markdown)

---

## License

This project is licensed under the **[Apache License 2.0](./LICENSE)** — see [`LICENSE`](./LICENSE) and [`NOTICE`](./NOTICE):

- Free to use, modify, distribute, and use commercially, with explicit patent grant and trademark boundaries;
- **Attribution & Notice Required**: Any redistribution or derivative work must retain the copyright notice, [`LICENSE`](./LICENSE), and [`NOTICE`](./NOTICE) attribution, and state significant changes in modified files.
