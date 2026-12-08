import fs from 'fs'
import path from 'path'

export function resolveCliBundlePath(appPath: string): string | null {
  const candidates = [
    path.join(__dirname, 'cli.js'),
    path.join(appPath, 'out', 'main', 'cli.js')
  ]
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return path.resolve(candidate)
  }
  return null
}

/**
 * Generates session-scoped `workhome` CLI wrapper scripts inside `<userData>/cli-bin`
 * so built-in terminals can run `workhome ...` using Electron's embedded Node runtime
 * (`ELECTRON_RUN_AS_NODE=1`) without polluting global system PATH or requiring system Node.
 */
export function ensureCliBinDir(userDataDir: string, appPath: string): string | null {
  const cliBundlePath = resolveCliBundlePath(appPath)
  if (!cliBundlePath) return null

  const binDir = path.join(userDataDir, 'cli-bin')
  fs.mkdirSync(binDir, { recursive: true })

  const nodeExec = process.execPath
  const cmdPath = path.join(binDir, 'workhome.cmd')
  const cmdLines = [
    '@echo off',
    'setlocal',
    'chcp 65001 >nul',
    'set "ELECTRON_RUN_AS_NODE=1"',
    `"${nodeExec}" "${cliBundlePath}" %*`,
    'exit /b %ERRORLEVEL%',
    ''
  ]
  fs.writeFileSync(cmdPath, cmdLines.join('\r\n'), 'utf8')

  const shPath = path.join(binDir, 'workhome')
  const posixExec = nodeExec.replace(/\\/g, '/')
  const posixCli = cliBundlePath.replace(/\\/g, '/')
  const shLines = [
    '#!/bin/sh',
    `ELECTRON_RUN_AS_NODE=1 exec "${posixExec}" "${posixCli}" "$@"`,
    ''
  ]
  fs.writeFileSync(shPath, shLines.join('\n'), 'utf8')

  // Convenience alias `WorkHomeHelper` forwarding straight to `workhome guide`
  const helperCmdPath = path.join(binDir, 'WorkHomeHelper.cmd')
  const helperCmdLines = [
    '@echo off',
    'setlocal',
    'chcp 65001 >nul',
    'set "ELECTRON_RUN_AS_NODE=1"',
    `"${nodeExec}" "${cliBundlePath}" guide %*`,
    'exit /b %ERRORLEVEL%',
    ''
  ]
  fs.writeFileSync(helperCmdPath, helperCmdLines.join('\r\n'), 'utf8')

  const helperShPath = path.join(binDir, 'WorkHomeHelper')
  const helperShLines = [
    '#!/bin/sh',
    `ELECTRON_RUN_AS_NODE=1 exec "${posixExec}" "${posixCli}" guide "$@"`,
    ''
  ]
  fs.writeFileSync(helperShPath, helperShLines.join('\n'), 'utf8')

  if (process.platform !== 'win32') {
    for (const p of [shPath, helperShPath]) {
      try {
        fs.chmodSync(p, 0o755)
      } catch {
        // Ignore chmod error on non-POSIX filesystems
      }
    }
  }

  return binDir
}
