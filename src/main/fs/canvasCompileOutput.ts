import fs from 'fs'
import path from 'path'
import type {
  CanvasDoc,
  CompiledSnapshotItem,
  CompiledWriteResult
} from '@shared/types'
import { compileCanvasToMarkdown } from '@shared/compiler'
import {
  assertInsideWorkspace,
  atomicWriteFileSync,
  sanitizeCanvasBaseName
} from './pathGuard'
import { ensureWorkbenchGitignore } from './sessionState'
import { getWorkspaceCanvasesDir, readCanvasFile } from './canvasFiles'
import {
  canonicalCanvasKey,
  canvasNameFromPath,
  collectWorkspaceCanvasPaths,
  loadSubCanvasBundle
} from './canvasQuery'

/**
 * Compiled markdown output variants.
 *
 * - `full`     -> `.workbench/out/<canvas>.md` (persistent full mirror)
 * - `diff`     -> `.workbench/out/<canvas>.diff.md`
 * - `selected` -> `.workbench/out/<canvas>.selected.md`
 */
export type CompiledMarkdownVariant = 'full' | 'diff' | 'selected'

const COMPILED_VARIANT_SUFFIX: Record<CompiledMarkdownVariant, string> = {
  full: '.md',
  diff: '.diff.md',
  selected: '.selected.md'
}

function pathsEqual(a: string, b: string): boolean {
  const ra = path.resolve(a)
  const rb = path.resolve(b)
  return process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb
}

/**
 * Resolve the on-disk path of a compiled markdown output for a given canvas
 * name and variant. Always guarded by the workspace path boundary.
 */
export function getCompiledMarkdownPath(
  workspaceFolder: string,
  canvasName: string,
  variant: CompiledMarkdownVariant = 'full'
): string {
  const safeCanvas = sanitizeCanvasBaseName(canvasName).replace(/\s+/g, '_')
  const suffix = COMPILED_VARIANT_SUFFIX[variant] ?? COMPILED_VARIANT_SUFFIX.full
  const target = path.join(workspaceFolder, '.workbench', 'out', `${safeCanvas}${suffix}`)
  return assertInsideWorkspace(workspaceFolder, target)
}

export function writeCompiledMarkdown(
  workspaceFolder: string,
  canvasName: string,
  markdown: string,
  variant: CompiledMarkdownVariant = 'full'
): CompiledWriteResult {
  const outDir = path.join(workspaceFolder, '.workbench', 'out')
  const historyDir = path.join(outDir, 'history')
  fs.mkdirSync(historyDir, { recursive: true })
  ensureWorkbenchGitignore(workspaceFolder)

  // Ensure UTF-8 without BOM and LF newlines
  const normalized = markdown.replace(/\r\n/g, '\n')
  // Normalize whitespace to '_' so @.workbench/out/<name>.md never splits on spaces in terminal agents
  const safeCanvas = sanitizeCanvasBaseName(canvasName).replace(/\s+/g, '_')

  // Per-canvas output so multiple canvases never overwrite each other.
  // `diff` / `selected` variants write their own files and never clobber the
  // persistent full mirror `<safeCanvas>.md`.
  const latestPath = getCompiledMarkdownPath(workspaceFolder, canvasName, variant)
  atomicWriteFileSync(latestPath, normalized)

  // Backward-compatible mirror of the most recent compile
  const mirrorLatestPath = path.join(outDir, 'latest.md')
  if (path.resolve(latestPath).toLowerCase() !== path.resolve(mirrorLatestPath).toLowerCase()) {
    atomicWriteFileSync(mirrorLatestPath, normalized)
  }

  const now = new Date()
  const pad = (n: number): string => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  let snapshotFile = `${stamp}_${safeCanvas}.md`
  let collisionIdx = 2
  while (fs.existsSync(path.join(historyDir, snapshotFile))) {
    snapshotFile = `${stamp}-${collisionIdx}_${safeCanvas}.md`
    collisionIdx += 1
  }
  const snapshotPath = path.join(historyDir, snapshotFile)
  atomicWriteFileSync(snapshotPath, normalized)

  // Keep at most 20 history snapshots
  try {
    const snapshots = fs
      .readdirSync(historyDir)
      .filter((f) => f.endsWith('.md'))
      .sort()
    if (snapshots.length > 20) {
      for (const old of snapshots.slice(0, snapshots.length - 20)) {
        fs.unlinkSync(path.join(historyDir, old))
      }
    }
  } catch {
    // Non-fatal cleanup error
  }

  const latestRelPath = path.relative(workspaceFolder, latestPath).replace(/\\/g, '/')
  const mirrorLatestRelPath = path.relative(workspaceFolder, mirrorLatestPath).replace(/\\/g, '/')
  return {
    latestPath,
    latestRelPath,
    snapshotPath,
    mirrorLatestPath,
    mirrorLatestRelPath
  }
}

/**
 * Resolve the candidate absolute paths a `file` node reference may point to.
 * Unlike `resolveLinkedCanvasTarget` this does NOT require the target to exist,
 * so it also detects references to already-deleted canvases.
 */
function resolveRefCandidates(
  workspaceFolder: string,
  fromCanvasPath: string,
  rawRef: string
): string[] {
  const trimmed = rawRef.trim()
  if (!trimmed || !trimmed.toLowerCase().endsWith('.canvas')) return []
  const fromDir = path.dirname(fromCanvasPath)
  if (path.isAbsolute(trimmed)) return [trimmed]
  return [
    path.resolve(fromDir, trimmed),
    path.resolve(getWorkspaceCanvasesDir(workspaceFolder), trimmed),
    path.resolve(workspaceFolder, trimmed)
  ]
}

/**
 * Parse every workspace canvas ONCE and build a reverse map
 * `targetKey -> parentCanvasPaths[]` (canvases whose `file` nodes reference
 * the target). Reference matching is name/path based, so it also works when
 * the referenced canvas no longer exists on disk. BFS cascade can then walk
 * this in-memory graph instead of rescanning the workspace per level.
 */
function buildReverseParentMap(workspaceFolder: string): Map<string, string[]> {
  const reverse = new Map<string, string[]>()

  for (const candidatePath of collectWorkspaceCanvasPaths(workspaceFolder)) {
    const parentKey = canonicalCanvasKey(workspaceFolder, candidatePath)

    let doc: CanvasDoc
    try {
      doc = readCanvasFile(candidatePath, workspaceFolder)
    } catch {
      continue
    }

    const targetKeys = new Set<string>()
    for (const node of doc.nodes) {
      if (node.type !== 'file' || typeof node.file !== 'string') continue
      for (const candidate of resolveRefCandidates(workspaceFolder, candidatePath, node.file)) {
        let key: string
        try {
          key = canonicalCanvasKey(
            workspaceFolder,
            assertInsideWorkspace(workspaceFolder, candidate)
          )
        } catch {
          continue
        }
        if (key !== parentKey) targetKeys.add(key)
      }
    }

    for (const key of targetKeys) {
      const parents = reverse.get(key)
      if (parents) parents.push(candidatePath)
      else reverse.set(key, [candidatePath])
    }
  }

  return reverse
}

/**
 * Find surviving canvases (excluding `excludeCanvasPaths`) whose compiled
 * `full` output path collides with `compiledFullPath` — happens when two
 * canvases in different folders share a basename (or sanitized name).
 */
export function findCollidingSurvivingCanvases(
  workspaceFolder: string,
  compiledFullPath: string,
  excludeCanvasPaths: string[]
): string[] {
  const excluded = new Set(
    excludeCanvasPaths.map((p) => canonicalCanvasKey(workspaceFolder, p))
  )
  const survivors: string[] = []
  for (const candidatePath of collectWorkspaceCanvasPaths(workspaceFolder)) {
    if (excluded.has(canonicalCanvasKey(workspaceFolder, candidatePath))) continue
    const otherFullPath = getCompiledMarkdownPath(
      workspaceFolder,
      canvasNameFromPath(candidatePath),
      'full'
    )
    if (pathsEqual(otherFullPath, compiledFullPath)) survivors.push(candidatePath)
  }
  return survivors
}

/**
 * Compile a canvas (including its resolved sub-canvas bundle) and write only
 * the persistent full mirror `.workbench/out/<canvas>.md`.
 */
export function compileAndWriteFullMarkdown(
  workspaceFolder: string,
  canvasPath: string,
  doc?: CanvasDoc
): string | null {
  try {
    const safePath = assertInsideWorkspace(workspaceFolder, canvasPath)
    const actualDoc = doc ?? readCanvasFile(safePath, workspaceFolder)
    const canvasName = canvasNameFromPath(safePath)
    const subCanvases = loadSubCanvasBundle(workspaceFolder, safePath, actualDoc)
    const compiled = compileCanvasToMarkdown(actualDoc, {
      mode: 'concise',
      canvasName,
      subCanvases,
      baseDir: workspaceFolder
    })
    const outDir = path.join(workspaceFolder, '.workbench', 'out')
    fs.mkdirSync(outDir, { recursive: true })
    ensureWorkbenchGitignore(workspaceFolder)
    const target = getCompiledMarkdownPath(workspaceFolder, canvasName, 'full')
    atomicWriteFileSync(target, compiled.markdown.replace(/\r\n/g, '\n'))
    return target
  } catch {
    return null
  }
}

/**
 * Refresh the compiled markdown of every workspace canvas that references
 * `changedCanvasPath` (transitively). A `visited` set prevents infinite loops
 * on mutual cycles such as `jinn <-> jin`.
 */
export function refreshParentCanvases(
  workspaceFolder: string,
  changedCanvasPath: string
): string[] {
  const refreshed: string[] = []
  const visited = new Set<string>([canonicalCanvasKey(workspaceFolder, changedCanvasPath)])
  const reverseParentMap = buildReverseParentMap(workspaceFolder)
  let frontier: string[] = [changedCanvasPath]

  while (frontier.length > 0) {
    const nextFrontier: string[] = []
    for (const childPath of frontier) {
      const parents =
        reverseParentMap.get(canonicalCanvasKey(workspaceFolder, childPath)) ?? []
      for (const parentPath of parents) {
        const key = canonicalCanvasKey(workspaceFolder, parentPath)
        if (visited.has(key)) continue
        visited.add(key)
        const written = compileAndWriteFullMarkdown(workspaceFolder, parentPath)
        if (written) refreshed.push(written)
        nextFrontier.push(parentPath)
      }
    }
    frontier = nextFrontier
  }

  return refreshed
}

/**
 * Live continuous compilation: (re)write `.workbench/out/<canvas>.md` for the
 * given canvas and cascade the refresh to every parent canvas referencing it.
 *
 * Only the persistent `full` mirror is touched here — `history/` snapshots and
 * the `.diff.md` / `.selected.md` variants are never modified.
 */
export function syncLiveCompiledMarkdown(
  workspaceFolder: string,
  canvasPath: string,
  doc?: CanvasDoc
): { fullPath: string; refreshedParents: string[] } {
  const safeCanvasPath = assertInsideWorkspace(workspaceFolder, canvasPath)
  const actualDoc = doc ?? readCanvasFile(safeCanvasPath, workspaceFolder)
  const canvasName = canvasNameFromPath(safeCanvasPath)
  const subCanvases = loadSubCanvasBundle(workspaceFolder, safeCanvasPath, actualDoc)
  const compiled = compileCanvasToMarkdown(actualDoc, {
    mode: 'concise',
    canvasName,
    subCanvases,
    baseDir: workspaceFolder
  })

  const outDir = path.join(workspaceFolder, '.workbench', 'out')
  fs.mkdirSync(outDir, { recursive: true })
  ensureWorkbenchGitignore(workspaceFolder)
  const fullPath = getCompiledMarkdownPath(workspaceFolder, canvasName, 'full')
  atomicWriteFileSync(fullPath, compiled.markdown.replace(/\r\n/g, '\n'))

  const refreshedParents = refreshParentCanvases(workspaceFolder, safeCanvasPath)
  return { fullPath, refreshedParents }
}

/**
 * Remove the derived compiled markdown outputs (`.md`, `.diff.md`,
 * `.selected.md`) of a canvas that has been trashed / deleted, and refresh the
 * markdown of every remaining canvas that referenced it.
 */
export function cleanupCompiledMarkdownForCanvas(
  workspaceFolder: string,
  canvasPath: string
): { removedPaths: string[]; refreshedParents: string[] } {
  const safeCanvasPath = assertInsideWorkspace(workspaceFolder, canvasPath)
  const canvasName = canvasNameFromPath(safeCanvasPath)
  const removedPaths: string[] = []

  // A surviving canvas in another folder may share this basename/output path;
  // unlinking here would delete its live markdown, so preserve + refresh it.
  const collidingSurvivors = findCollidingSurvivingCanvases(
    workspaceFolder,
    getCompiledMarkdownPath(workspaceFolder, canvasName, 'full'),
    [safeCanvasPath]
  )

  if (collidingSurvivors.length === 0) {
    for (const variant of ['full', 'diff', 'selected'] as CompiledMarkdownVariant[]) {
      const target = getCompiledMarkdownPath(workspaceFolder, canvasName, variant)
      try {
        if (fs.existsSync(target)) {
          fs.unlinkSync(target)
          removedPaths.push(target)
        }
      } catch {
        // Non-fatal cleanup error
      }
    }
  } else {
    for (const survivorPath of collidingSurvivors) {
      compileAndWriteFullMarkdown(workspaceFolder, survivorPath)
    }
  }

  const refreshedParents = refreshParentCanvases(workspaceFolder, safeCanvasPath)
  return { removedPaths, refreshedParents }
}

export function listCompiledSnapshots(workspaceFolder: string): CompiledSnapshotItem[] {
  const historyDir = path.join(workspaceFolder, '.workbench', 'out', 'history')
  if (!fs.existsSync(historyDir)) return []
  try {
    return fs
      .readdirSync(historyDir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.md'))
      .map((e) => {
        const fullPath = path.join(historyDir, e.name)
        const stat = fs.statSync(fullPath)
        return {
          fileName: e.name,
          fullPath,
          updatedAt: stat.mtimeMs
        }
      })
      .sort((a, b) => b.updatedAt - a.updatedAt)
  } catch {
    return []
  }
}
