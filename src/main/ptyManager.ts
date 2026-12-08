import { execFile } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import type { IPty } from 'node-pty'
import type { PtySpawnOptions } from '@shared/types'

interface PtySession {
  id: string
  pty: IPty
  pendingChunks: Buffer[]
  flushTimer: NodeJS.Timeout | null
}

type DataCallback = (sessionId: string, data: Uint8Array) => void
type ExitCallback = (sessionId: string, exitCode: number, signal?: number) => void

function resolveDefaultShell(requested?: string): { file: string; args: string[] } {
  if (requested && requested.trim()) {
    return { file: requested.trim(), args: [] }
  }
  if (process.platform === 'win32') {
    const sysRoot = process.env.SystemRoot || 'C:\\Windows'
    const ps = `${sysRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
    if (fs.existsSync(ps)) {
      return { file: ps, args: ['-NoLogo'] }
    }
    return { file: process.env.COMSPEC || 'cmd.exe', args: [] }
  }
  return { file: process.env.SHELL || '/bin/bash', args: [] }
}

function killProcessTreeWindows(pid: number): void {
  if (!pid || pid <= 0) return
  try {
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {
      // Best-effort cleanup of nested agent/node child processes
    })
  } catch {
    // Ignore
  }
}

export interface PtyEnvOptions {
  getExtraEnv?: () => Record<string, string>
  getPrependPath?: () => string | null
}

export class PtyManager {
  private sessions = new Map<string, PtySession>()
  private seq = 0
  private onDataCb: DataCallback
  private onExitCb: ExitCallback
  private envOptions: PtyEnvOptions
  private ptyModule: typeof import('node-pty') | null = null

  constructor(onData: DataCallback, onExit: ExitCallback, envOptions: PtyEnvOptions = {}) {
    this.onDataCb = onData
    this.onExitCb = onExit
    this.envOptions = envOptions
  }

  private loadNodePty(): typeof import('node-pty') {
    if (!this.ptyModule) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      this.ptyModule = require('node-pty') as typeof import('node-pty')
    }
    return this.ptyModule
  }

  spawn(options: PtySpawnOptions): { sessionId: string; pid: number; shell: string } {
    const nodePty = this.loadNodePty()
    const { file, args } = resolveDefaultShell(options.shell)
    const cwd =
      options.cwd && fs.existsSync(options.cwd) ? options.cwd : os.homedir()
    const cols = Math.max(20, Math.min(400, Math.floor(options.cols || 80)))
    const rows = Math.max(6, Math.min(200, Math.floor(options.rows || 24)))

    const env: Record<string, string> = {}
    for (const [k, v] of Object.entries(process.env)) {
      if (v !== undefined) env[k] = v
    }
    env.TERM = 'xterm-256color'
    env.COLORTERM = 'truecolor'

    const extraEnv = this.envOptions.getExtraEnv?.()
    if (extraEnv) {
      for (const [k, v] of Object.entries(extraEnv)) {
        if (v !== undefined) env[k] = v
      }
    }

    const prependDir = this.envOptions.getPrependPath?.()
    if (prependDir) {
      const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH'
      const curPath = env[pathKey] ?? ''
      const segments = curPath.split(path.delimiter).filter(Boolean)
      const alreadyPresent = segments.some(
        (seg) => path.resolve(seg).toLowerCase() === path.resolve(prependDir).toLowerCase()
      )
      env[pathKey] = alreadyPresent
        ? curPath
        : curPath
          ? `${prependDir}${path.delimiter}${curPath}`
          : prependDir
    }

    const ptyProc = nodePty.spawn(file, args, {
      name: 'xterm-256color',
      cols,
      rows,
      cwd,
      env,
      useConpty: true
    })

    const sessionId = `pty-${++this.seq}`
    const session: PtySession = {
      id: sessionId,
      pty: ptyProc,
      pendingChunks: [],
      flushTimer: null
    }

    const flush = (): void => {
      session.flushTimer = null
      if (session.pendingChunks.length === 0) return
      const merged =
        session.pendingChunks.length === 1
          ? session.pendingChunks[0]
          : Buffer.concat(session.pendingChunks)
      session.pendingChunks = []
      this.onDataCb(sessionId, new Uint8Array(merged))
    }

    ptyProc.onData((chunk) => {
      session.pendingChunks.push(Buffer.from(chunk, 'utf8'))
      if (!session.flushTimer) {
        // Batch output in 8ms windows to keep renderer smooth under heavy TUI logs
        session.flushTimer = setTimeout(flush, 8)
      }
    })

    ptyProc.onExit(({ exitCode, signal }) => {
      if (session.flushTimer) {
        clearTimeout(session.flushTimer)
        flush()
      }
      this.sessions.delete(sessionId)
      this.onExitCb(sessionId, exitCode, signal)
    })

    this.sessions.set(sessionId, session)
    return { sessionId, pid: ptyProc.pid, shell: file }
  }

  write(sessionId: string, data: string): void {
    const session = this.sessions.get(sessionId)
    if (!session) return
    session.pty.write(data)
  }

  /**
   * Injects a single-line prompt safely into interactive CLI agents (agy/opencode/pi/claude),
   * optionally separating text payload and Enter (\r) so TUI input boxes don't swallow submit.
   */
  injectCommand(sessionId: string, text: string, submit = true): void {
    const session = this.sessions.get(sessionId)
    if (!session) return
    const singleLine = text.replace(/\r?\n+/g, ' ').trim()
    if (!singleLine) return
    session.pty.write(singleLine)
    if (submit) {
      setTimeout(() => {
        const alive = this.sessions.get(sessionId)
        if (alive) alive.pty.write('\r')
      }, 100)
    }
  }

  resize(sessionId: string, cols: number, rows: number): void {
    const session = this.sessions.get(sessionId)
    if (!session) return
    const safeCols = Math.max(20, Math.min(400, Math.floor(cols)))
    const safeRows = Math.max(6, Math.min(200, Math.floor(rows)))
    try {
      session.pty.resize(safeCols, safeRows)
    } catch {
      // Ignore transient resize errors while process exits
    }
  }

  kill(sessionId: string): void {
    const session = this.sessions.get(sessionId)
    if (!session) return
    if (session.flushTimer) {
      clearTimeout(session.flushTimer)
      session.flushTimer = null
    }
    const pid = session.pty.pid
    this.sessions.delete(sessionId)
    try {
      session.pty.kill()
    } catch {
      // Ignore
    }
    if (process.platform === 'win32') {
      killProcessTreeWindows(pid)
    }
  }

  killAll(): void {
    for (const id of [...this.sessions.keys()]) {
      this.kill(id)
    }
  }
}
