#!/usr/bin/env node
/**
 * Workhome headless real-main-process smoke test.
 *
 * Usage:
 *   node scripts/smoke-main.mjs
 *
 * Prerequisites:
 *   pnpm build
 *
 * Launches the local Electron binary with `scripts/smoke-main-runner.cjs`,
 * which runs the real `out/main/index.js`, `out/preload/index.js`, and
 * `out/renderer/index.html` against an isolated temp userData/documents dir.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(scriptDir, '..')
const mainBundle = path.join(repoRoot, 'out', 'main', 'index.js')
const preloadBundle = path.join(repoRoot, 'out', 'preload', 'index.js')
const rendererIndex = path.join(repoRoot, 'out', 'renderer', 'index.html')
const runnerScript = path.join(scriptDir, 'smoke-main-runner.cjs')

for (const required of [mainBundle, preloadBundle, rendererIndex]) {
  if (!fs.existsSync(required)) {
    console.error(`[smoke-main] Missing build artifact: ${required}\nRun \`pnpm build\` first.`)
    process.exit(1)
  }
}

const electronCandidates = [
  path.join(repoRoot, 'node_modules', 'electron', 'dist', 'electron.exe'),
  path.join(repoRoot, 'node_modules', 'electron', 'dist', 'electron')
]
const electronBinary = electronCandidates.find((p) => fs.existsSync(p))
if (!electronBinary) {
  console.error('[smoke-main] Could not find Electron binary in node_modules/electron/dist')
  process.exit(1)
}

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'workhome-smoke-'))
const tempUserData = path.join(tempRoot, 'userData')
const tempDocuments = path.join(tempRoot, 'Documents')
fs.mkdirSync(tempUserData, { recursive: true })
fs.mkdirSync(tempDocuments, { recursive: true })

const env = {
  ...process.env,
  WORKHOME_SMOKE_USER_DATA: tempUserData,
  WORKHOME_SMOKE_DOCUMENTS: tempDocuments
}
delete env.ELECTRON_RUN_AS_NODE

const child = spawn(electronBinary, [runnerScript], {
  cwd: repoRoot,
  env,
  stdio: 'inherit'
})

child.on('exit', (code, signal) => {
  try {
    fs.rmSync(tempRoot, { recursive: true, force: true })
  } catch {
    // Non-fatal temp cleanup
  }
  if (signal) {
    console.error(`[smoke-main] Terminated by signal ${signal}`)
    process.exit(1)
  }
  process.exit(code ?? 1)
})
