# Workhome

> A local desktop workbench that wires an infinite canvas and a terminal-based AI Agent together in both directions.

[中文](./README.md) | English

Workhome folds an infinite canvas, multi-tab terminals, a file explorer, a built-in browser, and Git diff review into a single desktop environment. Sketch out complex architectures and constraints on the canvas, compile them into structured context for the Agent running in your terminal, then let that Agent write its proposals straight back onto the canvas through a CLI.

**Workhome is not tied to any Agent or model ecosystem.** The integrated terminal is always open, so you can run Claude Code, Codex, Antigravity, or any command-line tool you already prefer.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/hero-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/hero-light.png">
    <img alt="Workhome bidirectional thinking canvas with live Markdown compile preview" src="./docs/assets/hero-light.png" width="100%">
  </picture>
</p>

## Why Workhome?

Running complex engineering work through a CLI Agent runs into three recurring problems:

- **Long conversations lose constraints.** The further a session drifts, the more likely the AI forgets the architectural boundaries you set early on — and refactors things it was never supposed to touch.
- **Plain text cannot show a graph.** Requirement breakdowns, module dependencies, and competing proposals are naturally graph-shaped. Crammed into a linear chat log or a long Markdown file, the big picture stops being visible at a glance.
- **The whiteboard lives apart from where the work happens.** Draw the diagram in a generic whiteboard tool and you still have to transcribe it by hand into the terminal, while whatever the AI produces never makes it back into the diagram for the next round.

Workhome takes the opposite route: draw the structure, dependencies, and boundaries on the canvas first, then let the AI read that structure and write its understanding back onto the canvas.

## The Core Workflow

### 1. Give the structure a shape on an infinite canvas

Break requirements, constraints, open questions, and candidate solutions into nodes, and use edges to express dependencies, conflicts, or priority. Free dragging, visual grouping frames, sub-canvas hierarchies, collapse/expand, document and image links (paste a screenshot directly), and continuous restructuring keep the project's thread of reasoning in view.

### 2. Compile it into semantic context without the noise

One click compiles the canvas — plus any linked sub-canvases — into structured Markdown:

- Tree-shaped structure becomes an indented outline automatically;
- Complex directed graphs become Mermaid flowcharts together with a description of the relationships;
- Coordinates, colors, and other purely visual noise are stripped away, leaving only the semantic information an AI actually needs. The result is written to disk continuously and handed directly to the Agent in your terminal.

### 3. Write back to the canvas through the CLI — zero config, zero pollution

With the bundled Workhome CLI, an external Agent can not only read the current canvas, but also create a new one, or append proposals and nodes into the empty area of an existing canvas (it can also revise in place on cards you have explicitly whitelisted as "allow AI editing"). What the AI produces is no longer a wall of scrolling terminal logs, but real nodes on the canvas that you can review, annotate, and edit directly.

**No elaborate MCP setup, and no global Skill shoved into your environment.** All usage guidance lives inside the CLI itself: before reading or touching a canvas, an Agent just runs `workhome helper` once (`workhome guide` or `WorkHomeHelper` work too) to get the full instructions — available on demand, with zero environmental footprint.

### 4. Think and execute in one window

The everyday tools sit right next to the canvas, so you switch windows less:

- **Multi-tab terminals**: run Claude Code, Codex, Antigravity, or any other command-line tool, with automatic tab naming, in-terminal search (`Ctrl+F`), several light/dark color schemes, and right-click modes;
- **File explorer and viewer**: browse workspace files, text, and images directly;
- **Git diff review**: check code changes whenever you need to;
- **Built-in browser and Markdown preview**: look things up and verify the compiled canvas output.

<p align="center">
  <img alt="Workhome live demo: compile the canvas into the terminal Agent and hot-reload proposal cards side by side" src="./docs/assets/demo-bidirectional.gif" width="100%">
</p>

## Design Principles

- **No ecosystem lock-in — your choice stays yours**: the integrated terminal is completely open, so whatever Agent you are used to is the one you run. A GUI-wrapped command-line Agent is also under consideration, giving users who dislike a bare terminal window an out-of-the-box option.
- **Zero intrusion, no global pollution**: no forcing global Skills or fiddly MCP configuration into your local environment. As long as an Agent can drive a terminal, one run of `workhome helper` is enough to get going.
- **Humans set the boundaries; AI works inside them**: architecture and constraints that must not move are stated explicitly (protected by default, plus a read-only canvas lock), while specific local cards can be opened to autonomous AI revision through explicit whitelisting — fewer wasted exchanges, fewer edits that overstep.

## Quick Start

### Option 1: Windows Portable `.zip` (Recommended)

1. Download the latest `Workhome-*-win-x64-portable.zip` from [GitHub Releases](https://github.com/dong615119371/workhome/releases/latest).
2. Extract to a stable folder (e.g., `D:\Apps\Workhome`) and launch `Workhome.exe` — no installer or system Node.js needed.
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

## AI Agent CLI Quick Reference

Inside Workhome's integrated terminal, run `workhome helper` (or the equivalent `workhome guide` / `WorkHomeHelper`). From an external terminal or Agent, invoke `WorkHomeHelper.cmd` in the portable folder to print the active workspace, active canvas, safety rules, the complete command list, and ready-to-use JSON templates in one shot.

Common commands:

```bash
workhome helper                              # Print the complete Agent guide + live workspace state
workhome status                              # Show workspace, active canvas, and canvas inventory
workhome canvas list                         # List all .canvas files in the active workspace
workhome canvas links                        # Audit file / sub-canvas references inside a canvas
workhome canvas read                         # Read full card and edge properties, permissions, and bounding box
workhome canvas compile                      # Compile active canvas to Markdown on stdout
workhome canvas create --name "Review" --stdin < spec.json
workhome canvas propose --stdin < proposal.json   # Non-destructively append a side-by-side layout
workhome card add --title "Note" --body "..." --color amber
workhome card edit A1 --body "..."           # In-place edit, only on cards whitelisted as "allow AI editing"
workhome edge add --from A1 --to C1 --label "suggestion"
workhome files --search spec --max 20        # List workspace files or search by name (read-only)
```

> **Safety invariant**: The CLI is strictly non-destructive by default — reading, compiling, creating new canvases, and appending new cards/edges are the only openings; existing human cards are never overwritten or deleted. The single in-place mutation path is `workhome card edit <cid>`, and it only takes effect on cards explicitly whitelisted as `aiEditable` (and not `locked`). Canvases marked read-only reject every CLI write (`CANVAS_READ_ONLY`). Anything that steps outside these rules is blocked hard and returns exit code `2` (`FORBIDDEN_DESTRUCTIVE_OP`).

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
| `Ctrl + C` / `Ctrl + V` / `Ctrl + D` | Copy / Paste / Duplicate selected cards (`Ctrl + V` also pastes a clipboard screenshot as an image card) |
| `Ctrl + F` | Search the scrollback buffer (inside a terminal tab) |
| `Shift + Enter` | Newline without submitting in the terminal (multi-line input) |
| `Ctrl + +` / `Ctrl + -` / `Ctrl + 0` | Zoom in / Zoom out / Reset zoom to 100% |
| Hold `Alt` while dragging | Temporarily bypass smart alignment guides and grid snapping |

## Project Layout & Agent Maintenance Guide

The repository is modularized for safe iteration by both humans and AI Agents. See [`AGENTS.md`](./AGENTS.md) for the full directory map, change-to-file index, and architecture invariants:

- `src/shared/` — zero-dependency pure TypeScript (JSON Canvas schema, adaptive Markdown compiler, edge router, hysteresis alignment guides, layered auto-layout, non-destructive mutation engine, updater helpers)
- `src/cli/` — standalone AI Agent CLI (`workhome`, bundled to `out/main/cli.js`)
- `src/main/` — Electron main process (window & `<webview>` hardening, `fs/` workspace & Git services, `node-pty` ConPTY manager, local static preview server, GitHub Releases updater)
- `src/renderer/src/` — React 19 + `@xyflow/react` + Zustand 5 renderer (4 independent store slices, canvas components, multi-tab work dock)
- `tests/` — Vitest unit test suites

## Acknowledgments & Open-Source Projects

Workhome is built on top of the following open-source projects (used under their respective licenses):

- **Desktop & Frontend Core**: [Electron](https://www.electronjs.org/), [React](https://react.dev/), [Zustand](https://zustand-demo.pmnd.rs/), [electron-vite](https://electron-vite.org/), [Tailwind CSS](https://tailwindcss.com/)
- **Canvas & Format**: [React Flow](https://reactflow.dev/) (`@xyflow/react`), [JSON Canvas](https://jsoncanvas.org/)
- **Integrated Terminal**: [xterm.js](https://xtermjs.org/), [node-pty](https://github.com/microsoft/node-pty)
- **UI & Icons**: [Radix UI](https://www.radix-ui.com/), [Lucide](https://lucide.dev/)
- **Command Palette**: [cmdk](https://cmdk.paco.me/)
- **Styling & Markdown Utilities**: [class-variance-authority](https://cva.style/), [clsx](https://github.com/lukeed/clsx), [tailwind-merge](https://github.com/dcastil/tailwind-merge), [react-markdown](https://github.com/remarkjs/react-markdown)

## License

This project is licensed under the **[Apache License 2.0](./LICENSE)** — see [`LICENSE`](./LICENSE) and [`NOTICE`](./NOTICE):

- Free to use, modify, distribute, and use commercially, with explicit patent grant and trademark boundaries;
- **Attribution & Notice Required**: Any redistribution or derivative work must retain the copyright notice, [`LICENSE`](./LICENSE), and [`NOTICE`](./NOTICE) attribution, and state significant changes in modified files.
