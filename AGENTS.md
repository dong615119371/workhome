# Workhome Agent Guide

## Environment & Commands

- Stack: Electron + `electron-vite` + React 19 + `@xyflow/react` + Zustand 5 + `node-pty` + Vitest 3.
- Aliases: `@shared/*` -> `src/shared/*` (all targets & Vitest); `@/*` -> `src/renderer/src/*` (renderer & Vitest).
- Checks (run from repo root):
  - `pnpm typecheck` — runs `tsconfig.node.json` and `tsconfig.web.json`
  - `pnpm test` — runs `vitest run`
  - `pnpm build` — builds `main`, `preload`, and `renderer` bundles
  - `node scripts/visual-audit.mjs` — captures headless Electron (`show: false`) visual QA screenshots into gitignored `misc/visual-audit/`
  - `pnpm package:win` — builds and packages Windows x64 portable `.zip` into `release/` via `electron-builder.yml`

## Directory Map

- `src/shared/` — pure TypeScript (no DOM, Electron, or `fs`):
  - `types.ts` — JSON Canvas (`CanvasDoc`), CID helpers (`[A-Z](0..999)`), and settings types/defaults (feed templates live in `src/shared/i18n/index.ts`)
  - `compiler.ts` — adaptive Markdown compiler (pure trees -> indented outline; DAG/cycles -> Mermaid `flowchart LR` + Kahn layers + neighborhood); keeps subject-title -> body continuity (short single-line bodies inline in tree/unconnected; DAG/diff bodies immediately follow card headings with incident `← / →` edges and sanitized `[Sub-canvas: <file>]` placed after body; minimal structural guards preserve code fences), keeps the skeleton strictly English, and supports selection-scoped (`selectedNodeIds`) and diff (`compileCanvasDiffToMarkdown`, id-first/cid-fallback) compilation
  - `edgeRouter.ts` — pure edge router (port locking, port spreading, parallel separation, obstacle bypass)
  - `alignmentGuides.ts` — smart guide snapping with hysteresis detachment protection & snap-on-drop grid helpers
  - `canvasLayout.ts` — pure layered DAG/grid auto-layout, card size estimation, bounds, port inference, and visible-strip FitView math
  - `canvasMutation.ts` — strict non-destructive append-only canvas mutation engine & visual preset validators
  - `updater.ts` — pure semver comparison, GitHub repo slug parsing, GitHub web release JSON / `expanded_assets` HTML parsers, and release asset selection
  - `terminalThemes.ts` — pure xterm terminal color scheme presets (`campbell`, `one-dark`, `tokyo-night`, `solarized-dark`, `paper-light`) with swatch metadata and safe fallback
  - `i18n/` — pure zero-dependency UI localization core:
    - `zh-CN.ts` — authoritative flat Simplified Chinese dictionary (`MessageKey` source of truth)
    - `en.ts` — English dictionary typed `Record<MessageKey, string>` so TS enforces 100% key parity
    - `index.ts` — `resolveLocale`, `translate` (`{param}` interpolation), `getLocalizedInjectionTemplates`
- `src/cli/` — standalone AI Agent CLI (`workhome`, bundled to `out/main/cli.js`):
  - `index.ts` — Node CLI entrypoint (piped stdin + exit code wiring)
  - `commands.ts` — pure testable `runCli()` dispatcher (guide/read/compile/create/duplicate/propose/card/edge + destructive verb guard)
  - `argParser.ts` — zero-dependency argv parser
  - `docs.ts` — `--help`, `guide` one-shot Agent manual & machine-readable `schema` payload
- `src/main/` — Electron main process:
  - `index.ts` — window creation, `<webview>` hardening, IPC handler wiring, workspace watcher lifecycle
  - `cliShim.ts` — generates session-scoped `<userData>/cli-bin/workhome(.cmd)` & `WorkHomeHelper(.cmd)` wrappers (`ELECTRON_RUN_AS_NODE=1`)
  - `fs/` — workspace filesystem services:
    - `pathGuard.ts` — `assertInsideWorkspace` (lexical + realpath/symlink/junction escape guard), `atomicWriteFileSync` (with `.tmp` cleanup), `withFileLockSync` (atomic lockfile with ownership token & stale reclaim), filename sanitizers
    - `starterCanvas.ts` — starter & empty `CanvasDoc` builders
    - `canvasFiles.ts` — `.canvas` CRUD, duplicate/rename, live continuous `.workbench/out/<canvas>.md` compilation with parent-canvas cascade & delete/rename cleanup, variant-split diff/selected outputs (`.diff.md` / `.selected.md`), `latest.md` mirror & snapshot rotation
    - `workspaceFiles.ts` — workspace directory listing, bounded BFS search, text/image/binary read & file CRUD
    - `gitService.ts` — `git status` summary & per-file/untracked diff
    - `sessionState.ts` — `.workbench/state.json` live active-canvas state for CLI discovery
    - `workspaceWatcher.ts` — debounced `.canvas` `fs.watch` with self-write suppression
    - `index.ts` — barrel re-export
  - `ptyManager.ts` — `node-pty` ConPTY sessions & Windows process-tree cleanup
  - `localPreviewServer.ts` — `127.0.0.1` workspace static preview HTTP server
  - `updaterService.ts` — GitHub Releases check, streaming download, and packaged Windows portable `.zip` self-update helper
- `src/preload/index.ts` — `contextBridge` API exposed at `window.workbench`
- `src/renderer/src/`:
  - `App.tsx` — dual-layer shell (Layer 0 full-bleed canvas + Layer 1 floating sidebar/dock with 100% maximize & left/right swap), global shortcuts, quick-feed orchestration
  - `store/`:
    - `workbenchStore.ts` — Zustand store combiner & public type/codec re-exports
    - `types.ts` — slice & node/edge/tab TypeScript interfaces
    - `canvasCodec.ts` — pure `.canvas` <-> ReactFlow converter & history snapshot cloner
    - `slices/workspaceSlice.ts` — workspace lifecycle, canvas CRUD, debounced autosave
    - `slices/canvasSlice.ts` — graph mutations, clipboard, undo/redo (50-step stack)
    - `slices/dockSlice.ts` — right-dock multi-tab state
    - `slices/uiSettingsSlice.ts` — theme, settings persistence (via `lib/storage.ts` Tier-1 global keys), modals, toasts
    - `terminalDraftStore.ts` — per-terminal-tab composer drafts & independent floating composer geometry (`expanded`, orb/bar coordinates, custom bar width) persisted in `sessionStorage` via `lib/storage.ts` Tier-3 keys + newest-first recall history (cap 30, consecutive dedupe); `reconcileTabs()` purges closed tabs
    - `i18n.ts` — store-safe `tIn(locale, key, params)` translator (imports only `@shared/i18n`, never `workbenchStore`, so store slices stay free of ESM cycles)
  - `components/`:
    - `CanvasView.tsx` — ReactFlow host, smart-guide drag interception, focus/fitView effects; clickable sub-canvas breadcrumb pill fed by `canvasBreadcrumbs`
    - `canvas/` — `CanvasContextMenu.tsx`, `CanvasFloatingToolbar.tsx`, `CanvasEdgeMarkers.tsx`, `CanvasAlignmentGuides.tsx`, `SubCanvasDialog.tsx`, `useCanvasShortcuts.ts`
    - `CardNode.tsx`, `SemanticEdge.tsx` — custom node and routed edge components; cards may carry a `linkedCanvasFile` sub-canvas link row (open via `openLinkedCanvas`)
    - `WorkspaceSidebar.tsx`, `TerminalPane.tsx`, `TerminalComposer.tsx`, `SettingsDialog.tsx`, `CommandPalette.tsx`
    - `ui/primitives.tsx` — shared `Button` / `Tooltip` / `Toggle` primitives
    - `right-dock/` — `RightDock.tsx`, `FileExplorerPane.tsx`, `FileViewerPane.tsx`, `BrowserPane.tsx`, `CompilePreviewPane.tsx`, `GitReviewPane.tsx`, `NewTabLauncher.tsx`
  - `lib/ime.ts` — CJK IME composition guard
  - `lib/storage.ts` — canonical 3-tier persistence key registry (`STORAGE_KEYS.global` in `localStorage`, workspace FS in `src/main/fs`, `STORAGE_KEYS.session` in `sessionStorage`) & safe non-throwing helpers
  - `lib/utils.ts` — `cn()` class-name merge helper
  - `lib/compileFeed.ts` — shared `normalizePathKey`, `makeFedBaselineKey`, `formatPathForPrompt`, `resolveEffectiveFeedTerminalId`, `toCompileOptions`, and `formatDiffSummary` helpers used by quick-feed and the compile preview
  - `lib/i18n.ts` — renderer i18n helper: `getActiveLocale()`, imperative `t()`, and the `useT()` hook that subscribes to `settings.locale` so switching language re-renders the whole UI instantly
  - `lib/terminalFocus.ts` — pure helpers for defaulting idle focus and unfocused keyboard input to the visible terminal when no modal/menu/canvas text input is open
- `scripts/visual-audit*.{mjs,cjs}` — zero-dependency headless Electron (`show: false`) visual QA screenshot runner outputting PNGs into `misc/visual-audit/`
- `tests/` — Vitest suites: `alignmentGuides`, `canvasCodec`, `canvasMutation`, `cli`, `compileFeed`, `compiler`, `edgeRouter`, `i18n`, `storage`, `terminalFocus`, `terminalThemes`, `updater`, `workspaceFs`
- `build/portable/` & `electron-builder.yml` — Windows x64 portable `.zip` packaging config, root `workhome.cmd` / `WorkHomeHelper.cmd` wrappers, and portable quickstart (`使用说明.txt`)
- `README.md`, `README.en.md`, `docs/assets/`, `LICENSE`, `NOTICE`, `CHANGELOG.md` — bilingual project documentation, adaptive dark/light README screenshots & demo GIF, Apache-2.0 license & attribution notice, and release changelog

## Change-to-File Index

| Task | Inspect & Edit |
| --- | --- |
| `.canvas` schema, CID format, node/edge serialization | `src/shared/types.ts`, `src/renderer/src/store/canvasCodec.ts`, `src/main/fs/canvasFiles.ts` |
| AI Agent CLI (`workhome`), auto-layout, non-destructive append | `src/cli/*`, `src/shared/canvasLayout.ts`, `src/shared/canvasMutation.ts`, `src/main/cliShim.ts` |
| Live external `.canvas` hot-reload & active-canvas sync | `src/main/fs/workspaceWatcher.ts`, `src/main/fs/sessionState.ts`, `src/main/index.ts`, `src/renderer/src/store/slices/workspaceSlice.ts` |
| Graph edits, undo/redo, copy/paste, card/edge mutations | `src/renderer/src/store/slices/canvasSlice.ts`, `src/renderer/src/components/CardNode.tsx`, `SemanticEdge.tsx` |
| Canvas right-click menu, bottom toolbar, shortcuts, arrow markers | `src/renderer/src/components/canvas/*`, `src/renderer/src/components/CanvasView.tsx` |
| Edge routing or smart alignment guides | `src/shared/edgeRouter.ts`, `src/shared/alignmentGuides.ts`, `SemanticEdge.tsx`, `CanvasView.tsx` |
| Markdown compilation or quick-feed templates | `src/shared/compiler.ts`, `src/shared/i18n/index.ts` (feed templates), `src/renderer/src/lib/compileFeed.ts`, `src/renderer/src/App.tsx`, `src/renderer/src/components/right-dock/CompilePreviewPane.tsx` |
| UI localization, adding a message, language switch | `src/shared/i18n/zh-CN.ts`, `src/shared/i18n/en.ts`, `src/shared/i18n/index.ts`, `src/renderer/src/lib/i18n.ts`, `src/renderer/src/store/i18n.ts` (store-safe `tIn`), `SettingsDialog.tsx` |
| `.canvas` sub-canvas link cards & breadcrumb navigation | `src/renderer/src/store/canvasCodec.ts`, `src/renderer/src/store/slices/workspaceSlice.ts`, `src/main/fs/canvasFiles.ts`, `CardNode.tsx`, `CanvasView.tsx`, `src/renderer/src/components/canvas/SubCanvasDialog.tsx` |
| Terminal floating composer (voice/IME input, per-tab drafts & independent geometry/width) | `src/renderer/src/components/TerminalComposer.tsx`, `src/renderer/src/store/terminalDraftStore.ts`, `src/renderer/src/lib/storage.ts`, `TerminalPane.tsx`, `SettingsDialog.tsx` |
| Persistence keys & 3-tier storage helpers | `src/renderer/src/lib/storage.ts`, `src/renderer/src/store/slices/uiSettingsSlice.ts`, `src/renderer/src/store/terminalDraftStore.ts`, `src/renderer/src/App.tsx` |
| Headless visual regression screenshot audit | `scripts/visual-audit.mjs`, `scripts/visual-audit-main.cjs`, `scripts/visual-audit-preload.cjs` |
| Workspace files, search, Git diff, IPC channels | `src/main/fs/*`, `src/main/index.ts`, `src/preload/index.ts` |
| Right dock tabs, built-in browser, file viewer, terminal (palettes & right-click modes) | `src/shared/terminalThemes.ts`, `src/renderer/src/store/slices/dockSlice.ts`, `src/renderer/src/components/right-dock/*`, `TerminalPane.tsx`, `src/main/ptyManager.ts` |
| Layout, CSS tokens, themes, persisted settings | `src/renderer/src/App.tsx`, `src/renderer/src/index.css`, `src/renderer/src/store/slices/uiSettingsSlice.ts`, `SettingsDialog.tsx` |
| App version display & GitHub Releases in-app updater | `package.json`, `src/shared/updater.ts`, `src/main/updaterService.ts`, `src/main/index.ts`, `src/preload/index.ts`, `SettingsDialog.tsx`, `WorkspaceSidebar.tsx` |
| Windows portable `.zip` packaging & bundled CLI shims | `electron-builder.yml`, `build/portable/*`, `src/main/cliShim.ts`, `package.json` |

## Invariants

1. **Keep pure modules pure**: do not import DOM, Electron, or `fs` into `src/shared/*` or `src/renderer/src/store/canvasCodec.ts`.
2. **Never emit visual metadata into Markdown**: card coordinates, colors, collapse flags, and edge colors/stroke patterns stay in `x-wb` and ReactFlow state; `src/shared/compiler.ts` outputs only semantic IDs, titles, bodies, and edge labels.
3. **Enforce workspace path boundary**: pass every main-process filesystem target through `assertInsideWorkspace()` (`src/main/fs/pathGuard.ts`). Never allow trashing the workspace root.
4. **Delete via Recycle Bin only**: delete user files and canvases through IPC `fs:trashPath` (`shell.trashItem`). When deleting the active canvas, call `cancelPendingSave()` and set `activeCanvasPath: null` before trashing so debounced autosave cannot write the file back.
5. **Write atomically**: persist `.canvas`, compiled Markdown, and edited workspace files via `atomicWriteFileSync()` (temp file + `fs.renameSync`).
6. **Guard CJK IME input**: check `isImeEvent(e, composingRef.current)` (`src/renderer/src/lib/ime.ts`) on `Enter` / `Escape` handlers inside card/edge/dialog text inputs.
7. **Keep window & `<webview>` hardened**: preserve `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true` on both the main window and embedded `<webview>` tags, plus `http(s)`-only URL checks in `src/main/index.ts`.
8. **Keep CLI strictly non-destructive**: `src/cli/*` and `src/shared/canvasMutation.ts` only create new canvases or append new cards/edges; never mutate or delete pre-existing canvases, cards, or edges via CLI.
9. **Scope boundaries**: keep `src/shared/*` zero-dependency; leave gitignored `misc/` untouched unless explicitly asked.

## Completion Criteria

- Update `AGENTS.md` (`Directory Map` and `Change-to-File Index`) whenever files or modules are added, removed, moved, renamed, or change responsibility.
- Run `pnpm typecheck` and `pnpm test`; both exit 0 with zero failing tests.
- Run `pnpm build` after changes touching build config, `src/main/`, `src/preload/`, or cross-module imports; exits 0.
- Do not launch Electron GUI windows during automated verification.
