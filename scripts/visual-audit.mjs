#!/usr/bin/env node
/**
 * Workhome headless visual audit launcher.
 *
 * Usage:
 *   node scripts/visual-audit.mjs
 *
 * Prerequisites:
 *   pnpm build            # produces out/renderer/index.html
 *
 * Spawns the local Electron binary with `scripts/visual-audit-main.cjs`,
 * which renders `out/renderer/` in an invisible window and writes six PNGs to
 * `misc/visual-audit/`. Exits with Electron's exit code.
 *
 * No new dependencies: Node built-ins only.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(scriptDir, '..')
const rendererIndex = path.join(repoRoot, 'out', 'renderer', 'index.html')
const mainScript = path.join(scriptDir, 'visual-audit-main.cjs')

function fail(message) {
  console.error(`[visual-audit] ${message}`)
  process.exit(1)
}

if (!fs.existsSync(rendererIndex)) {
  fail(
    `Missing ${rendererIndex}\n` +
      'Build the app first:  pnpm build\n' +
      'Then re-run:          node scripts/visual-audit.mjs'
  )
}

function resolveElectronBinary() {
  const candidates = [
    path.join(repoRoot, 'node_modules', 'electron', 'dist', 'electron.exe'),
    path.join(repoRoot, 'node_modules', 'electron', 'dist', 'electron'),
    path.join(repoRoot, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron')
  ]
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate
  }
  fail(
    'Could not find the Electron binary under node_modules/electron/dist.\n' +
      'Install dependencies first:  pnpm install'
  )
}

const electronBinary = resolveElectronBinary()

const env = { ...process.env }
// When the parent shell/CI sets this, Electron behaves as plain Node and the
// BrowserWindow API is unavailable.
delete env.ELECTRON_RUN_AS_NODE

console.log(`[visual-audit] electron: ${electronBinary}`)
console.log(`[visual-audit] renderer: ${rendererIndex}`)

const child = spawn(electronBinary, [mainScript], {
  cwd: repoRoot,
  env,
  stdio: 'inherit',
  windowsHide: false
})

child.on('error', (err) => {
  fail(`Failed to spawn Electron: ${err.message}`)
})

child.on('exit', (code, signal) => {
  if (signal) {
    console.error(`[visual-audit] Electron terminated by signal ${signal}`)
    process.exit(1)
  }
  process.exit(typeof code === 'number' ? code : 1)
})
