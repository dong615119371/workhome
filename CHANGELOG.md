# Changelog

All notable changes to **Workhome（工作屋）** are documented in this file.

## [0.4.8] - 2026-12-11

### Hotfix & Verification
- **Fixed Main-Process Startup Crash in `v0.4.7`**:
  - Fixed an accidental self-recursion inside `handleMainIpc` in `src/main/index.ts` (`handleMainIpc(...)` -> `ipcMain.handle(...)`) that caused `RangeError: Maximum call stack size exceeded` during `registerIpc()` at startup.
- **Added Headless Real-Main-Process Smoke Test**:
  - Added `scripts/smoke-main.mjs` and `scripts/smoke-main-runner.cjs` to run the real production `out/main/index.js`, `out/preload/index.js`, and `out/renderer/index.html` headlessly against an isolated temporary `userData`/`Documents` directory, verifying `sandbox: true`, IPC sender guard (`assertTrustedIpcSender`), default workspace + canvas mount, and ConPTY spawn/kill.

## [0.4.7] - 2026-12-11

### Security & Data Integrity
- **Main Window Navigation Lock, CSP & Safe Markdown Links**:
  - Locked `mainWindow.webContents` with `will-navigate` (allowing only self origin/`file://`) and `setWindowOpenHandler` (`deny`, routing `http(s):` to system browser), added a strict Content-Security-Policy meta tag in `src/renderer/index.html`, and routed all `<ReactMarkdown>` links in `CardNode` and `FileViewerPane` through `SafeMarkdown` (`openExternalUrl`).
  - Wrapped all 37 main-process IPC handlers in `assertTrustedIpcSender(event)` and added payload/session guards (`16 MB` max for `fs:saveFile`, max `16` concurrent PTY sessions).
- **Hardened In-App Updater (`updaterService.ts` / `updater.ts`)**:
  - Pinned release download URLs and redirect hops strictly to `github.com/dong615119371/workhome/releases/download/` and GitHub release CDN hosts, enforced a `300 MB` streaming size cap, added SHA-256 digest verification when reported by GitHub Releases, added Zip Slip path traversal validation prior to `Expand-Archive`, and guarded `app.quit()` on confirmed helper spawn.
- **Hardened Local Preview Server (`localPreviewServer.ts`)**:
  - Added per-session random 32-hex token URL prefix, strict `Host` header check, `assertInsideWorkspace` realpath/symlink guard, dotfile/internal-directory blocking (`.env`, `.git`, `.workbench`), and an explicit static preview extension allowlist (covered by `tests/localPreviewServer.test.ts`).
- **GUI / CLI Concurrent Write Protection**:
  - Made `withFileLockSync` process-reentrant and wrapped `saveCanvasFile` so GUI saves and CLI writes never race on disk.
  - Upgraded `handleExternalFsChange` to non-destructively merge newly appended external CLI nodes/edges even when local edits are in-flight during the autosave debounce window.

### Architecture, Refactoring & Performance
- **Modularized Oversized Core Files (Zero Behavior Change)**:
  - Split `src/shared/compiler.ts` (1,689 lines) into a strict zero-cycle DAG under `src/shared/compiler/{types,normalize,topology,renderMarkdown,diff}.ts`.
  - Split `src/cli/commands.ts` (1,339 -> 137 lines) into `src/cli/context.ts` and `src/cli/handlers/{workspace,canvas,card,edge}.ts`, and aligned `src/cli/docs.ts` (`workhome helper`, `--version`, `canvas inspect`, complete `schema`).
  - Split `src/main/fs/canvasFiles.ts` (1,132 lines) into `canvasFiles.ts`, `canvasCompileOutput.ts`, and `canvasQuery.ts`.
  - Cleaned `workspaceSlice` / `dockSlice` boundary (`closeFileViewTabs`), guarded `CanvasContextMenu` so zero store subscriptions mount when closed, removed dead composer/Sheet code, split renderer vendor chunks in `electron.vite.config.ts` (`vendor-xyflow`, `vendor-xterm`, `vendor-markdown`, `vendor-ui`, `vendor-react`), and synchronized `AGENTS.md`.

## [0.4.6] - 2026-12-11

### Highlights
- **Direct Terminal Input (Floating Composer Removed) & 3-Layer IME Fix**:
  - Permanently removed `TerminalComposer` and `terminalDraftStore` so all typing goes straight into xterm.js without dual input surfaces.
  - Added 3-layer Windows TSF / voice IME double-input protection (`src/renderer/src/lib/terminalImeGuard.ts`), `Shift+Enter` newline (`\x1b\r`), zero-dependency `Ctrl+F` in-terminal buffer search (`terminalSearch.ts`), smart tab auto-naming (duplicate indexing + first command capture), `120px` tab width cap, and horizontal tab-bar scrolling.
- **Canvas Consolidation (`.workbench/canvases/`) & Sidebar Folder Tree**:
  - Consolidated `.canvas` files into `.workbench/canvases/` with collision-safe automatic migration of legacy workspace-root canvases (keeping `.workbench/.gitignore` cleanly ignored).
  - Upgraded the left sidebar into a collapsible parent/sub-canvas folder tree with right-click **New sub-canvas** inline creation, **Mark read-only**, and a **Recent workspaces** quick switcher (main-process authorized).
- **Explicit Permission Boundaries (`aiEditable`, `locked`, `readOnly`)**:
  - Cards and multi-selections support **Allow AI editing** (`aiEditable`, compiled as `[editable]`) and **Lock card** (`locked`, blocking drag/resize/delete/edits).
  - Added `workhome card edit <cid>` strictly gated to `aiEditable && !locked` cards, `workhome helper` alias for `workhome guide`, and non-inheriting `readOnly` canvas / `subCanvasReadOnly` portal protections (exit code `2` on unauthorized writes).
- **Canvas Ergonomics, Visual Groups, Screenshot Paste & Cross-Canvas Jump**:
  - Added JSON Canvas `type: 'group'` visual frames (drag moves enclosed cards/inner groups together; compiler groups cards spatially without emitting blank cards).
  - Added multi-card + internal-edge clipboard, selection context menu, **Extract selection to sub-canvas** with external edge rewiring, selection **Align / Distribute / Auto tidy**, external document & image link cards (with inline thumbnails & absolute-path compilation), and direct `Ctrl+V` clipboard screenshot paste into `.workbench/assets/`.
  - Added external CLI update highlighting (`wb-card-ai-fresh`) with a floating **Locate** pill, `Ctrl+K` cross-workspace card search & jump, card click/resize hit-testing fixes, `React.lazy` code-splitting for heavy secondary panes, updated `AGENTS.md`, and refreshed bilingual `README.md` / `README.en.md`.

## [0.4.5] - 2026-12-10

### Fixes
- **Global Idle Focus & Keystroke Redirection to Terminal**:
  - Whenever the terminal tab is visible and no modal, menu, embedded webview, or canvas/UI text input is active, idle focus automatically returns to the terminal (or its expanded floating composer) after exiting card/input editing, clicking/panning empty canvas, or refocusing the window.
  - Added capture-phase global keystroke redirection (`src/renderer/src/lib/terminalFocus.ts` + `TerminalPane.tsx`) so typing printable characters or triggering IME composition while focus sits on the canvas or app chrome immediately focuses the terminal and forwards the first keystroke without dropping characters, while preserving canvas selection shortcuts (`Delete`, `Backspace`, `Ctrl+C`/`D`/`Z`).

## [0.4.4] - 2026-12-10

### Highlights
- **Live Continuous Markdown Compilation & Variant-Split Outputs**:
  - Saving, creating, duplicating, or externally editing a `.canvas` silently keeps `.workbench/out/<name>.md` up to date without generating `history/` snapshot noise, and single-pass BFS cascades updates to all parent canvases linking it (cycle-safe).
  - Renaming (from sidebar or file explorer) and trashing `.canvas` files automatically sync/clean derived `.md` outputs while preserving colliding sibling mirrors.
  - Separated incremental and selection feed outputs into `.workbench/out/<name>.diff.md` and `.workbench/out/<name>.selected.md` so background autosave never overwrites a just-fed diff before an Agent reads it.
- **Incremental Diff Semantic Clarity**:
  - Card CID renames (`C2 -> A1`) are explicitly annotated as `### [A1] (renamed from [C2]) ...` in `## Updated Cards`.
  - Sub-canvas diff sections annotate their linking root card(s) (`### Sub1: name (diff) (linked from [C1])`), and diff summary toasts include sub-canvas change counts.
- **Terminal Color Schemes, Right-Click Modes & Smart Auto-Focus**:
  - Added 5 live-switching terminal color schemes (`Campbell` deep black default, `One Dark`, `Tokyo Night`, `Solarized Dark`, and `Paper Light` with automatic xterm `minimumContrastRatio: 4.5` contrast guard).
  - Added 3 terminal right-click modes (`Context menu`, `Copy / Paste`, `Pass through (TUI)`), with `Shift + Right-click` always opening the menu and capture-phase `mousedown(2)` guarding against double delivery or selection clearing.
  - Opening the right dock or switching to a terminal tab now automatically focuses the terminal (or its expanded floating composer) whenever no modal or canvas/UI text input is active.
- **Streamlined Settings & Unified Absolute-Path Feed Templates**:
  - Consolidated Settings from 5 tabs to 4 (`Appearance & Canvas`, `Terminal`, `Compile & Feed`, `About`), removed 7 dead/low-value toggles and zombie state with safe legacy migration/validation in `loadSettings()`, and moved **Show hidden files** into a compact file-explorer header toggle.
  - Unified built-in feed templates on `{abs}` absolute paths (`Standard guide` / `Path only`), removed the legacy `@{rel}` preset, and added `Custom` quick-switching to the Compile Preview footer.
- **Enhanced `workhome` CLI Workspace Inspection**:
  - Enriched `workhome status` and `workhome canvas list` with absolute `.canvas` paths, live compiled `.md` paths, and `linkedSubCanvases`.
  - Added workspace-bounded read-only `workhome files [subpath] [--search] [--hidden] [--max]` and `workhome canvas links [canvas]` inspection commands.

## [0.4.3] - 2026-12-10

### Fixes
- **Recursive Sub-Canvas Compilation & Cycle Handling**:
  - Compiled Markdown (Live Preview, Feed Full/Selected/Diff, and `workhome canvas compile`) now recursively loads and expands linked `.canvas` sub-graphs under a dedicated `## Sub` section numbered sequentially (`[Sub1: name]`, `[Sub2: ...]`) instead of emitting bare filename stubs.
  - Added automatic mutual/ancestor cycle breaking (`[-> root (cycle)]` / `[-> Sub1: name (cycle)]`), parent lineage disambiguation for nested sub-graphs (`### Sub2: detail (jin's sub)`), relative-path disambiguation on duplicate basenames, diamond deduplication, DAG heading demotion, and depth/count/workspace-escape guards.
  - Extended Incremental Diff baselines to snapshot linked sub-canvases so edits inside a sub-canvas are detected and emitted as `### Sub1: name (diff)` even when the root canvas itself did not change.

## [0.4.2] - 2026-12-10

### Highlights
- **In-App Update Checker Web Fallback**:
  - Automatically falls back from `api.github.com` to GitHub web release JSON (`github.com/<repo>/releases/latest`) + `releases/expanded_assets/<tag>` when hitting anonymous `403 / 429` API rate limits or transient API failures, and exposes the **Open GitHub Releases** button on error states in Settings.
- **Portable Bundle Slimming & Terminal RAM Reduction**:
  - Trimmed unused frontend `node_modules`, non-`win32-x64` `node-pty` binaries/PDBs, and 53 unused Chromium locale packs (`electronLanguages: ['zh-CN', 'en-US']`) in `electron-builder.yml`, cutting unpacked portable size by ~90 MB with zero feature loss.
  - Released terminal `WebglAddon` contexts automatically when tabs are hidden or the work dock is collapsed (re-attaching on visible), and lowered default terminal `scrollback` from `6000` to `3000`.
- **Multi-Agent Targeted Feed & Default Absolute Paths**:
  - Added double-click and context-menu terminal tab renaming (preserved across shell restarts), a compact target terminal switcher (`→ <tab>`) shown only when `>= 2` terminals are open, and per-`(canvas, terminalTab)` diff baseline isolation so multiple CLI Agents never collide.
  - Added `{abs}` placeholder (auto-quoted when paths contain spaces) as the default for standard and path-only feed templates while keeping `@{rel}` for `@`-mention agents and full `{rel}` backward compatibility.
  - Added atomic lockfile serialization (`withFileLockSync`) on CLI canvas write paths (`propose`, `card add`, `edge add`) to prevent concurrent same-canvas clobbering.
- **Readable Markdown Compilation & Complete Sub-Canvas UX**:
  - Reordered compiled cards so body text immediately follows the subject title (with `← / →` links and sanitized `[Sub-canvas: ...]` markers placed after the body), inlined short single-line continuations in tree/unconnected outlines, and replaced blanket `> ` quoting with minimal structural guards.
  - Added sub-canvas entrypoints in the bottom floating toolbar, `Ctrl+K` Command Palette, and card right-click menu (**Link / Change / Open / Unlink sub-canvas**), plus a unified create-or-link dialog (`SubCanvasDialog`) and automatic workspace-wide link rewriting when renaming `.canvas` files.
- **Security & Quality Guardrails**:
  - Enabled `sandbox: true` on the main Electron window and visual audit window.
  - Hardened `assertInsideWorkspace()` against symlink/junction (including dangling link) escapes and ensured `atomicWriteFileSync()` cleans up `.tmp` files on failure.
  - Prevented CLI `propose` explicit `x/y` coordinates from visually overlapping existing cards (relocating colliding cards to the right safe zone with 24px clearance).
  - Upgraded `scripts/visual-audit-main.cjs` into a real regression gate checking Electron 40 renderer errors and selected-card resize handle alignment (`<= 2.5px`).

## [0.4.1] - 2026-12-09

### Highlights
- **Card Handle Alignment & UI Polish**:
  - Fixed double-offset misalignment on selected card resize corner handles (`.react-flow__resize-control.handle`) and all four circular connection handles (`CardNode.tsx`), restoring crisp border-centered alignment with subtle `2px` edge hover indicators over a generous `10px` hit zone.
  - Reorganized the Settings dialog (`720×540`) into cohesive hairline-divided groups across all 5 tabs with unified controls and spacing.
  - Streamlined the Compile Preview top header into a single compact row and refined sub-canvas link chips and breadcrumb bar to match the floating canvas toolbar aesthetic.
- **Per-Tab Terminal Composer Geometry & Width Resize**:
  - Each terminal tab now independently remembers its floating orb coordinates, expanded state, vertical bar offset, and custom bar width/position without resetting on tab switches or sharing one global position across tabs.
  - Added left/right edge width-resize handles (`min 280px`, double-click to restore full width, 2D drag when narrowed) with non-destructive display clamping when the right dock narrows.
- **Multi-Canvas Isolated Compiled Output & Persistence Architecture**:
  - Compiled outputs now write to isolated per-canvas paths (`.workbench/out/<safeCanvas>.md`) while maintaining a backward-compatible `.workbench/out/latest.md` mirror and same-second history snapshot deduplication; linked `.canvas` file nodes emit `> [Sub-canvas: <file>]` markers and participate in incremental diff digests.
  - Consolidated local persistence into a typed 3-tier registry (`src/renderer/src/lib/storage.ts`) preserving all existing user preference keys.
  - Added a zero-dependency headless Electron visual regression screenshot runner (`scripts/visual-audit.mjs`) covering Paper and Graphite themes.

## [0.4.0] - 2026-12-09

### Highlights
- **Bilingual App UI (Chinese / English) + English Agent Protocol**:
  - Built zero-dependency type-safe `src/shared/i18n/` (`auto` / `zh-CN` / `en`) with instant live language switching across all panels, dialogs, menus, toasts, and localized quick-feed templates.
  - Standardized `workhome` CLI help/guide/errors and Markdown compiler structural skeleton to concise English for lower token overhead and universal Agent compatibility.
- **Floating Draggable Native Terminal Input Bar (Voice Typing & CJK IME Friendly)**:
  - Added an optional floating orb inside the integrated terminal that expands into a full-width capsule `<textarea>` input bar (draggable 2D as orb, draggable vertically as bar) with side-by-side **Stage** and **Send** actions, per-tab persistent drafts, `↑/↓` recall history, and customizable send key (`Ctrl+Enter` / `Enter`) & stage-clear behavior in Settings.
  - Bypasses xterm's hidden textarea so Windows TSF voice typing and CJK IME work cleanly without duplicate commits or shrinking terminal height.
- **Incremental Diff Feed, Scoped Selection Feed & Lightweight Sub-Canvas Links**:
  - Added semantic graph-level incremental diff compiler (`compileCanvasDiffToMarkdown`) stripping visual noise and attaching 1-hop incident edges to added/updated cards, plus **Full / Diff / Selected** live scope switcher in Compile Preview and canvas selection toolbar.
  - Added standard JSON Canvas `type: "file"` sub-canvas link cards with one-click drill-in and top breadcrumb navigation (while preserving Obsidian image `file` and `link` nodes losslessly on round-trip).
- **Canvas Ergonomics & Compiler Hygiene**:
  - Card body/title focus now places the caret at the end of text (`focusAtEnd`).
  - Expanded card resize edge (`10px` with hover hint) and corner (`16px`) hit targets for effortless resizing.
  - Isolated all compiled card bodies with Markdown blockquotes (`> `) so lists/headings inside cards never interfere with outline or card hierarchy.

## [0.3.0] - 2026-12-09

### Highlights
- **Non-Destructive AI Agent CLI (`workhome` / `WorkHomeHelper`)**:
  - Added bundled zero-Node-dependency CLI (`out/main/cli.js`) with session-scoped `PATH` injection inside built-in terminals and portable root `workhome.cmd` / `WorkHomeHelper.cmd` wrappers.
  - Added `workhome guide` (`WorkHomeHelper`) one-shot Agent manual and `workhome schema` machine-readable contract.
  - Added pure layered DAG/grid auto-layout (`src/shared/canvasLayout.ts`) and strict append-only mutation guard (`src/shared/canvasMutation.ts`) blocking any destructive operation with exit code `2` (`FORBIDDEN_DESTRUCTIVE_OP`).
  - Added live workspace `.canvas` watcher (`src/main/fs/workspaceWatcher.ts`) and active-canvas discovery (`.workbench/state.json`) for viewport-preserving hot reload.
- **Dual-Layer Shell & Fullscreen Work Dock**:
  - Rebuilt `App.tsx` into Layer 0 permanent `100% × 100%` infinite canvas + Layer 1 GPU-translated floating sidebar and work dock (zero resize jitter).
  - Enabled dragging the right dock up to `100%` fullscreen with `Ctrl+Shift+J` maximize/restore, left/right dock swap, and unobscured visible-strip `FitView` centering.
- **Canvas Alignment Ergonomics**:
  - Added hysteresis detachment protection (`attach <= 5px`, `detach > 9px`) to smart alignment guides (`src/shared/alignmentGuides.ts`) to prevent drop-time micro-jitter.
  - Added `gridSnapMode` (`off` / `drop` / `live`), defaulting to Snap-on-Drop (`drop`) with `Alt` bypass.
- **Versioning, In-App Updater & Windows Portable Packaging**:
  - Added quiet sidebar version badge and Settings -> 「关于与更新」 panel backed by zero-dependency GitHub Releases checker/downloader (`src/shared/updater.ts`, `src/main/updaterService.ts`).
  - Added `electron-builder` Windows x64 portable `.zip` packaging (`pnpm package:win`) bundling `Workhome.exe`, `workhome.cmd`, `WorkHomeHelper.cmd`, `使用说明.txt`, and `LICENSE.txt`.
- **Modular Architecture & Guardrails**:
  - Split monolithic store, main filesystem service, and canvas view into modular slices/services with `AGENTS.md` index and Vitest test suites.
