import fs from 'fs'
import path from 'path'

export interface FileLockOptions {
  timeoutMs?: number
  staleMs?: number
}

const lockSleepSignal = new Int32Array(new SharedArrayBuffer(4))
const heldLocks = new Set<string>()

function sleepSync(ms: number): void {
  if (ms <= 0) return
  Atomics.wait(lockSleepSignal, 0, 0, ms)
}

function isInsideRoot(root: string, candidate: string): boolean {
  const isWin = process.platform === 'win32'
  const normRoot = isWin ? root.toLowerCase() : root
  const normCandidate = isWin ? candidate.toLowerCase() : candidate
  const prefix = normRoot.endsWith(path.sep) ? normRoot : normRoot + path.sep
  return normCandidate === normRoot || normCandidate.startsWith(prefix)
}

function resolveCanonicalTarget(resolved: string): string {
  // Walk up using lstatSync (not existsSync) so dangling symlinks/junctions are detected too.
  let probe = resolved
  while (true) {
    try {
      const st = fs.lstatSync(probe)
      const tail = path.relative(probe, resolved)
      if (st.isSymbolicLink()) {
        try {
          const real = fs.realpathSync(probe)
          return path.join(real, tail)
        } catch {
          // Dangling symlink/junction: resolve its raw link target relative to its parent
          const linkTarget = fs.readlinkSync(probe)
          const parentReal = fs.existsSync(path.dirname(probe))
            ? fs.realpathSync(path.dirname(probe))
            : path.dirname(probe)
          const resolvedLink = path.resolve(parentReal, linkTarget)
          return path.join(resolvedLink, tail)
        }
      }
      const real = fs.realpathSync(probe)
      return path.join(real, tail)
    } catch {
      const parent = path.dirname(probe)
      if (parent === probe) return resolved
      probe = parent
    }
  }
}

export function assertInsideWorkspace(workspaceFolder: string, targetPath: string): string {
  const root = path.resolve(workspaceFolder)
  const resolved = path.resolve(targetPath)
  if (!isInsideRoot(root, resolved)) {
    throw new Error('Path escapes the current workspace')
  }

  if (fs.existsSync(root)) {
    const rootReal = fs.realpathSync(root)
    const canonicalTarget = resolveCanonicalTarget(resolved)
    if (!isInsideRoot(rootReal, canonicalTarget)) {
      throw new Error('Path escapes the current workspace')
    }
  }

  return resolved
}

export function atomicWriteFileSync(targetPath: string, content: string): void {
  const dir = path.dirname(targetPath)
  fs.mkdirSync(dir, { recursive: true })
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`
  try {
    fs.writeFileSync(tmpPath, content, { encoding: 'utf8' })
    fs.renameSync(tmpPath, targetPath)
  } catch (err) {
    try {
      fs.unlinkSync(tmpPath)
    } catch {
      // Ignore temp file cleanup errors
    }
    throw err
  }
}

export function withFileLockSync<T>(
  targetPath: string,
  fn: () => T,
  options: FileLockOptions = {}
): T {
  const lockKey = path.resolve(targetPath).toLowerCase()
  if (heldLocks.has(lockKey)) {
    return fn()
  }

  const timeoutMs = options.timeoutMs ?? 3000
  const staleMs = options.staleMs ?? 10_000
  const lockPath = `${targetPath}.wb.lock`
  fs.mkdirSync(path.dirname(lockPath), { recursive: true })

  const deadline = Date.now() + timeoutMs
  const token = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  let acquired = false
  let immediateRetries = 0

  while (!acquired) {
    try {
      const fd = fs.openSync(lockPath, 'wx')
      try {
        fs.writeSync(fd, JSON.stringify({ pid: process.pid, token, timestamp: Date.now() }))
      } catch (writeErr) {
        try {
          fs.closeSync(fd)
        } catch {
          // ignore
        }
        try {
          fs.unlinkSync(lockPath)
        } catch {
          // ignore
        }
        throw writeErr
      }
      fs.closeSync(fd)
      acquired = true
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code
      if (code !== 'EEXIST') {
        throw err
      }

      let reclaimedStale = false
      try {
        const stat = fs.statSync(lockPath)
        if (Date.now() - stat.mtimeMs > staleMs) {
          // Re-verify mtime right before unlinking to minimize TOCTOU window
          const stalePayload = fs.readFileSync(lockPath, 'utf8')
          const statAgain = fs.statSync(lockPath)
          if (Date.now() - statAgain.mtimeMs > staleMs && statAgain.mtimeMs === stat.mtimeMs) {
            try {
              if (fs.readFileSync(lockPath, 'utf8') === stalePayload) {
                fs.unlinkSync(lockPath)
                reclaimedStale = true
              }
            } catch {
              // Another process may have already cleaned or replaced the lock
            }
          }
        }
      } catch (statErr) {
        const statCode = (statErr as NodeJS.ErrnoException | undefined)?.code
        if (statCode === 'ENOENT') {
          reclaimedStale = true
        }
      }

      if (reclaimedStale && (Date.now() <= deadline || immediateRetries < 2)) {
        immediateRetries += 1
        continue
      }

      const remaining = deadline - Date.now()
      if (remaining <= 0) {
        throw new Error(`Timed out acquiring file lock "${lockPath}" after ${timeoutMs}ms`)
      }
      sleepSync(Math.min(25, remaining))
    }
  }

  heldLocks.add(lockKey)
  try {
    return fn()
  } finally {
    heldLocks.delete(lockKey)
    try {
      // Only release the lock if we still own it (protects a new holder after stale reclaim)
      const current = fs.readFileSync(lockPath, 'utf8')
      if (current.includes(`"token":"${token}"`)) {
        fs.unlinkSync(lockPath)
      }
    } catch {
      // Ignore lock cleanup errors
    }
  }
}

export function sanitizeCanvasBaseName(name: string): string {
  const trimmed = name.trim().replace(/\.canvas$/i, '')
  const cleaned = trimmed.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim()
  return cleaned || '未命名画布'
}

export function sanitizeEntryName(name: string): string {
  return name.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
}
