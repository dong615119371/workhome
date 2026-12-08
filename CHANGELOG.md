# Changelog

All notable changes to **Workhome（工作屋）** are documented in this file.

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
