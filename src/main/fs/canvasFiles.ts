import fs from 'fs'
import path from 'path'
import type {
  CanvasDoc,
  CanvasFileSummary,
  CompiledSnapshotItem,
  CompiledWriteResult,
  SubCanvasBundle,
  SubCanvasBundleEntry,
  WorkspaceCardSearchHit,
  WorkspaceInfo
} from '@shared/types'
import {
  assertInsideWorkspace,
  atomicWriteFileSync,
  sanitizeCanvasBaseName
} from './pathGuard'
import { createEmptyCanvasDoc, createStarterCanvasDoc } from './starterCanvas'
import {
  ensureWorkbenchGitignore,
  readWorkspaceSessionState,
  writeWorkspaceSessionState
} from './sessionState'
import { compileCanvasToMarkdown } from '@shared/compiler'

/**
 * Compiled markdown output variants.
 *
 * - `full`     -> `.workbench/out/<canvas>.md` (persistent full mirror)
 * - `diff`     -> `.workbench/out/<canvas>.diff.md`
 * - `selected` -> `.workbench/out/<canvas>.selected.md`
 */
export type CompiledMarkdownVariant = 'full' | 'diff' | 'selected'

/**
 * Collect raw, direct `.canvas` file references from a parsed canvas doc.
 * Only `file` nodes with a non-empty `.canvas` `file` value are considered,
 * and duplicate references are collapsed while preserving first-seen order.
 */
function extractLinkedCanvasFiles(doc: Partial<CanvasDoc>): string[] {
  const linked: string[] = []
  const seen = new Set<string>()
  const nodes = Array.isArray(doc.nodes) ? doc.nodes : []
  for (const node of nodes) {
    if (!node || node.type !== 'file' || typeof node.file !== 'string') continue
    const ref = node.file.trim()
    if (!ref || !ref.toLowerCase().endsWith('.canvas')) continue
    const normalized = ref.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '')
    const dedupeKey = process.platform === 'win32' ? normalized.toLowerCase() : normalized
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)
    linked.push(ref)
  }
  return linked
}

export function getWorkspaceCanvasesDir(workspaceFolder: string): string {
  return assertInsideWorkspace(
    workspaceFolder,
    path.join(workspaceFolder, '.workbench', 'canvases')
  )
}

/**
 * Auto-migrate any `.canvas` files sitting directly in the workspace root into
 * `.workbench/canvases/`, keeping the user's project root clean.
 *
 * Idempotent & non-destructive:
 * - No-op (without creating directories) when root has no `.canvas` files.
 * - Collision-safe: if `.workbench/canvases/<name>.canvas` already exists,
 *   allocates `<name>-migrated.canvas` (never overwrites).
 * - Updates `.workbench/state.json` `activeCanvasPath` if it pointed to a
 *   migrated root file, and rewrites sibling links on collision renames.
 */
export function migrateRootCanvasesToWorkbench(workspaceFolder: string): {
  migrated: Array<{ from: string; to: string }>
} {
  if (!fs.existsSync(workspaceFolder)) return { migrated: [] }
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(workspaceFolder, { withFileTypes: true })
  } catch {
    return { migrated: [] }
  }

  const rootCanvases = entries.filter(
    (e) => e.isFile() && e.name.toLowerCase().endsWith('.canvas')
  )
  if (rootCanvases.length === 0) return { migrated: [] }

  const canvasesDir = getWorkspaceCanvasesDir(workspaceFolder)
  fs.mkdirSync(canvasesDir, { recursive: true })
  ensureWorkbenchGitignore(workspaceFolder)

  const migrated: Array<{ from: string; to: string }> = []
  for (const entry of rootCanvases) {
    const srcPath = assertInsideWorkspace(workspaceFolder, path.join(workspaceFolder, entry.name))
    const base = entry.name.replace(/\.canvas$/i, '')
    let targetName = entry.name
    let destPath = assertInsideWorkspace(workspaceFolder, path.join(canvasesDir, targetName))
    let suffix = 1
    while (fs.existsSync(destPath)) {
      targetName = suffix === 1 ? `${base}-migrated.canvas` : `${base}-migrated-${suffix}.canvas`
      destPath = assertInsideWorkspace(workspaceFolder, path.join(canvasesDir, targetName))
      suffix += 1
    }
    try {
      fs.renameSync(srcPath, destPath)
      migrated.push({ from: srcPath, to: destPath })
    } catch {
      // Leave unreadable/locked file untouched rather than failing workspace load
    }
  }

  if (migrated.length > 0) {
    const session = readWorkspaceSessionState(workspaceFolder)
    if (session?.activeCanvasPath) {
      const hit = migrated.find((m) => pathsEqual(m.from, session.activeCanvasPath!))
      if (hit) {
        try {
          writeWorkspaceSessionState(workspaceFolder, hit.to, canvasNameFromPath(hit.to))
        } catch {
          // Non-fatal
        }
      }
    }

    // Only rewrite sibling links inside the newly migrated root canvases so
    // pre-existing `.workbench/canvases/<name>.canvas` references are never hijacked.
    const migratedPaths = new Set(migrated.map((m) => path.resolve(m.to).toLowerCase()))
    for (const m of migrated) {
      const oldName = path.basename(m.from)
      const newName = path.basename(m.to)
      if (!namesEqual(oldName, newName)) {
        syncRenamedCanvasReferences(
          canvasesDir,
          oldName,
          newName,
          m.from,
          workspaceFolder,
          undefined,
          migratedPaths
        )
      }
    }
  }

  return { migrated }
}

export function ensureWorkspaceReady(folderPath: string, seedIfEmpty = false): WorkspaceInfo {
  fs.mkdirSync(folderPath, { recursive: true })
  migrateRootCanvasesToWorkbench(folderPath)
  const canvasesDir = getWorkspaceCanvasesDir(folderPath)
  const existingCanvases = fs.existsSync(canvasesDir)
    ? fs
        .readdirSync(canvasesDir, { withFileTypes: true })
        .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.canvas'))
    : []

  if (seedIfEmpty && existingCanvases.length === 0) {
    fs.mkdirSync(canvasesDir, { recursive: true })
    ensureWorkbenchGitignore(folderPath)
    const starterPath = path.join(canvasesDir, '灵感起步.canvas')
    atomicWriteFileSync(starterPath, JSON.stringify(createStarterCanvasDoc(), null, 2))
  }

  return listWorkspaceCanvases(folderPath)
}

export function listWorkspaceCanvases(folderPath: string): WorkspaceInfo {
  fs.mkdirSync(folderPath, { recursive: true })
  migrateRootCanvasesToWorkbench(folderPath)
  const canvasesDir = getWorkspaceCanvasesDir(folderPath)
  if (!fs.existsSync(canvasesDir)) {
    return { folderPath, canvases: [] }
  }
  const entries = fs.readdirSync(canvasesDir, { withFileTypes: true })
  const canvases: CanvasFileSummary[] = []

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.canvas')) continue
    const fullPath = path.join(canvasesDir, entry.name)
    try {
      const stat = fs.statSync(fullPath)
      let nodeCount = 0
      let linkedCanvasFiles: string[] = []
      let readOnly = false
      try {
        const raw = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as Partial<CanvasDoc>
        nodeCount = Array.isArray(raw.nodes)
          ? raw.nodes.filter((n) => n?.type !== 'group').length
          : 0
        linkedCanvasFiles = extractLinkedCanvasFiles(raw)
        readOnly = raw['x-wb']?.readOnly === true
      } catch {
        nodeCount = 0
        linkedCanvasFiles = []
        readOnly = false
      }
      canvases.push({
        name: entry.name.replace(/\.canvas$/i, ''),
        fileName: entry.name,
        fullPath,
        updatedAt: stat.mtimeMs,
        nodeCount,
        linkedCanvasFiles,
        ...(readOnly ? { readOnly: true } : {})
      })
    } catch {
      // Skip unreadable entries
    }
  }

  canvases.sort((a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name, 'zh-CN'))
  return { folderPath, canvases }
}

export function readCanvasFile(filePath: string, workspaceFolder?: string): CanvasDoc {
  const safePath = workspaceFolder ? assertInsideWorkspace(workspaceFolder, filePath) : filePath
  if (!safePath.toLowerCase().endsWith('.canvas')) {
    throw new Error('Only .canvas files can be read')
  }
  const raw = fs.readFileSync(safePath, 'utf8')
  const parsed = JSON.parse(raw) as Partial<CanvasDoc>
  return {
    nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
    edges: Array.isArray(parsed.edges) ? parsed.edges : [],
    'x-wb': parsed['x-wb']
  }
}

export function saveCanvasFile(
  filePath: string,
  doc: CanvasDoc,
  workspaceFolder?: string
): void {
  const safePath = workspaceFolder ? assertInsideWorkspace(workspaceFolder, filePath) : filePath
  if (!safePath.toLowerCase().endsWith('.canvas')) {
    throw new Error('Only .canvas files can be saved')
  }
  atomicWriteFileSync(safePath, JSON.stringify(doc, null, 2))
  if (workspaceFolder) {
    // Live continuous compilation: keep `.workbench/out/<canvas>.md` in sync.
    // Never let a compile edge case break the user's save.
    try {
      syncLiveCompiledMarkdown(workspaceFolder, safePath, doc)
    } catch {
      // Non-fatal: the `.canvas` file is already persisted.
    }
  }
}

export function createCanvasInWorkspace(
  folderPath: string,
  desiredName: string
): { summary: CanvasFileSummary; doc: CanvasDoc } {
  const canvasesDir = getWorkspaceCanvasesDir(folderPath)
  fs.mkdirSync(canvasesDir, { recursive: true })
  ensureWorkbenchGitignore(folderPath)
  const base = sanitizeCanvasBaseName(desiredName)
  let candidate = `${base}.canvas`
  let suffix = 2
  while (fs.existsSync(path.join(canvasesDir, candidate))) {
    candidate = `${base}-${suffix}.canvas`
    suffix += 1
  }
  const fullPath = path.join(canvasesDir, candidate)
  const doc = createEmptyCanvasDoc()
  saveCanvasFile(fullPath, doc, folderPath)
  const stat = fs.statSync(fullPath)
  return {
    summary: {
      name: candidate.replace(/\.canvas$/i, ''),
      fileName: candidate,
      fullPath,
      updatedAt: stat.mtimeMs,
      nodeCount: 0,
      linkedCanvasFiles: []
    },
    doc
  }
}

function namesEqual(a: string, b: string): boolean {
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

function pathsEqual(a: string, b: string): boolean {
  return namesEqual(path.resolve(a), path.resolve(b))
}

function rewriteRenamedCanvasFileRef(
  rawRef: string,
  oldFileName: string,
  newFileName: string,
  safeOldPath: string,
  scanDir: string,
  renamedDir: string,
  workspaceFolder?: string
): string | null {
  if (!rawRef) return null
  const lastSlashIdx = Math.max(rawRef.lastIndexOf('/'), rawRef.lastIndexOf('\\'))
  const prefix = lastSlashIdx >= 0 ? rawRef.slice(0, lastSlashIdx + 1) : ''
  const refBaseName = lastSlashIdx >= 0 ? rawRef.slice(lastSlashIdx + 1) : rawRef

  if (!namesEqual(refBaseName, oldFileName)) return null

  const resolvesToOldFromScanDir = pathsEqual(path.resolve(scanDir, rawRef), safeOldPath)
  const resolvesToOldFromCanvasesDir = workspaceFolder
    ? pathsEqual(path.resolve(getWorkspaceCanvasesDir(workspaceFolder), rawRef), safeOldPath)
    : false
  const resolvesToOldFromWorkspace = workspaceFolder
    ? pathsEqual(path.resolve(workspaceFolder, rawRef), safeOldPath)
    : false

  if (!resolvesToOldFromScanDir && !resolvesToOldFromCanvasesDir && !resolvesToOldFromWorkspace) {
    return null
  }

  return `${prefix}${newFileName}`
}

function syncRenamedCanvasReferences(
  renamedDir: string,
  oldFileName: string,
  newFileName: string,
  safeOldPath: string,
  workspaceFolder?: string,
  onModifiedPath?: (filePath: string) => void,
  onlyPathsLower?: Set<string>
): void {
  const dirsToScan: string[] = [renamedDir]
  if (workspaceFolder) {
    const canvasesDir = getWorkspaceCanvasesDir(workspaceFolder)
    if (!dirsToScan.some((d) => pathsEqual(d, canvasesDir))) {
      dirsToScan.push(canvasesDir)
    }
    if (!dirsToScan.some((d) => pathsEqual(d, workspaceFolder))) {
      dirsToScan.push(workspaceFolder)
    }
  }

  for (const scanDir of dirsToScan) {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(scanDir, { withFileTypes: true })
    } catch {
      continue
    }

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.canvas')) continue
      const candidatePath = path.join(scanDir, entry.name)
      if (onlyPathsLower && !onlyPathsLower.has(path.resolve(candidatePath).toLowerCase())) {
        continue
      }
      try {
        const doc = readCanvasFile(candidatePath, workspaceFolder)
        let modified = false
        for (const node of doc.nodes) {
          if (node.type !== 'file' || typeof node.file !== 'string') continue
          const nextFile = rewriteRenamedCanvasFileRef(
            node.file,
            oldFileName,
            newFileName,
            safeOldPath,
            scanDir,
            renamedDir,
            workspaceFolder
          )
          if (nextFile !== null && nextFile !== node.file) {
            node.file = nextFile
            modified = true
          }
        }
        if (modified) {
          onModifiedPath?.(candidatePath)
          saveCanvasFile(candidatePath, doc, workspaceFolder)
        }
      } catch {
        // Skip unreadable or invalid sibling .canvas files
      }
    }
  }
}

export function renameCanvasFile(
  oldPath: string,
  newName: string,
  workspaceFolder?: string,
  onModifiedPath?: (filePath: string) => void
): CanvasFileSummary {
  const safeOldPath = workspaceFolder ? assertInsideWorkspace(workspaceFolder, oldPath) : oldPath
  if (!safeOldPath.toLowerCase().endsWith('.canvas')) {
    throw new Error('Only .canvas files can be renamed')
  }
  const dir = path.dirname(safeOldPath)
  const oldFileName = path.basename(safeOldPath)
  const base = sanitizeCanvasBaseName(newName)
  const targetName = `${base}.canvas`
  const targetPath = workspaceFolder
    ? assertInsideWorkspace(workspaceFolder, path.join(dir, targetName))
    : path.join(dir, targetName)

  const didRename = path.resolve(safeOldPath).toLowerCase() !== path.resolve(targetPath).toLowerCase()
  if (didRename) {
    if (fs.existsSync(targetPath)) {
      throw new Error(`A canvas named "${targetName}" already exists`)
    }
    fs.renameSync(safeOldPath, targetPath)
    syncRenamedCanvasReferences(
      dir,
      oldFileName,
      targetName,
      safeOldPath,
      workspaceFolder,
      onModifiedPath
    )
  }

  if (workspaceFolder) {
    // Remove the stale compiled outputs of the old canvas name and rebuild
    // the live markdown for the renamed canvas (plus refreshed parents).
    try {
      const oldCanvasName = oldFileName.replace(/\.canvas$/i, '')
      const newCanvasName = targetName.replace(/\.canvas$/i, '')
      const collidingSurvivors = findCollidingSurvivingCanvases(
        workspaceFolder,
        getCompiledMarkdownPath(workspaceFolder, oldCanvasName, 'full'),
        [targetPath]
      )
      for (const variant of ['full', 'diff', 'selected'] as CompiledMarkdownVariant[]) {
        const stale = getCompiledMarkdownPath(workspaceFolder, oldCanvasName, variant)
        // Sanitized old/new names may map to the same output (e.g. `a b` -> `a_b`).
        if (pathsEqual(stale, getCompiledMarkdownPath(workspaceFolder, newCanvasName, variant))) {
          continue
        }
        // Another surviving canvas in a subfolder shares this basename/output.
        if (collidingSurvivors.length > 0) continue
        if (fs.existsSync(stale)) {
          fs.unlinkSync(stale)
        }
      }
      for (const survivorPath of collidingSurvivors) {
        compileAndWriteFullMarkdown(workspaceFolder, survivorPath)
      }
    } catch {
      // Non-fatal cleanup error
    }
    try {
      syncLiveCompiledMarkdown(workspaceFolder, targetPath)
    } catch {
      // Non-fatal: rename already succeeded.
    }
  }

  const stat = fs.statSync(targetPath)
  const doc = readCanvasFile(targetPath, workspaceFolder)
  return {
    name: targetName.replace(/\.canvas$/i, ''),
    fileName: targetName,
    fullPath: targetPath,
    updatedAt: stat.mtimeMs,
    nodeCount: doc.nodes.filter((n) => n.type !== 'group').length,
    linkedCanvasFiles: extractLinkedCanvasFiles(doc),
    ...(doc['x-wb']?.readOnly ? { readOnly: true } : {})
  }
}

export function duplicateCanvasFile(
  sourcePath: string,
  workspaceFolder: string
): { summary: CanvasFileSummary; doc: CanvasDoc } {
  const safeSrc = assertInsideWorkspace(workspaceFolder, sourcePath)
  if (!safeSrc.toLowerCase().endsWith('.canvas')) {
    throw new Error('Only .canvas files can be duplicated')
  }
  const dir = path.dirname(safeSrc)
  const baseName = path.basename(safeSrc, path.extname(safeSrc))
  let candidate = `${baseName}-副本.canvas`
  let suffix = 2
  while (fs.existsSync(path.join(dir, candidate))) {
    candidate = `${baseName}-副本${suffix}.canvas`
    suffix += 1
  }
  const targetPath = assertInsideWorkspace(workspaceFolder, path.join(dir, candidate))
  const doc = readCanvasFile(safeSrc, workspaceFolder)
  saveCanvasFile(targetPath, doc, workspaceFolder)
  const stat = fs.statSync(targetPath)
  return {
    summary: {
      name: candidate.replace(/\.canvas$/i, ''),
      fileName: candidate,
      fullPath: targetPath,
      updatedAt: stat.mtimeMs,
      nodeCount: doc.nodes.filter((n) => n.type !== 'group').length,
      linkedCanvasFiles: extractLinkedCanvasFiles(doc),
      ...(doc['x-wb']?.readOnly ? { readOnly: true } : {})
    },
    doc
  }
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

const COMPILED_VARIANT_SUFFIX: Record<CompiledMarkdownVariant, string> = {
  full: '.md',
  diff: '.diff.md',
  selected: '.selected.md'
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

function canvasNameFromPath(canvasPath: string): string {
  return path.basename(canvasPath).replace(/\.canvas$/i, '')
}

const SKIPPED_SCAN_DIRS = new Set(['.workbench', 'node_modules', '.git', '.svn'])

/**
 * Recursively collect every `.canvas` file inside the workspace (bounded).
 */
function collectWorkspaceCanvasPaths(
  workspaceFolder: string,
  maxDepth = 4,
  maxFiles = 800
): string[] {
  const results: string[] = []
  const seen = new Set<string>()
  const root = path.resolve(workspaceFolder)
  const canvasesDir = getWorkspaceCanvasesDir(root)

  const addFile = (full: string): void => {
    const key = canonicalCanvasKey(root, full)
    if (seen.has(key)) return
    seen.add(key)
    results.push(full)
  }

  const walk = (dir: string, depth: number): void => {
    if (depth > maxDepth || results.length >= maxFiles) return
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (results.length >= maxFiles) return
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (SKIPPED_SCAN_DIRS.has(entry.name)) continue
        if (entry.name.startsWith('.')) continue
        walk(full, depth + 1)
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.canvas')) {
        addFile(full)
      }
    }
  }

  // Primary location: `.workbench/canvases/`
  if (fs.existsSync(canvasesDir)) {
    walk(canvasesDir, 0)
  }
  // Also discover any `.canvas` files in non-dot workspace subfolders (e.g. legacy sub-canvases)
  walk(root, 0)
  return results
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
function findCollidingSurvivingCanvases(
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
function compileAndWriteFullMarkdown(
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
function refreshParentCanvases(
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

function canonicalCanvasKey(workspaceFolder: string, absPath: string): string {
  const rel = path
    .relative(path.resolve(workspaceFolder), path.resolve(absPath))
    .replace(/\\/g, '/')
  return process.platform === 'win32' ? rel.toLowerCase() : rel
}

function resolveLinkedCanvasTarget(
  workspaceFolder: string,
  fromCanvasPath: string,
  rawRef: string
): string | null {
  const trimmed = rawRef.trim()
  if (!trimmed || !trimmed.toLowerCase().endsWith('.canvas')) return null

  const fromDir = path.dirname(fromCanvasPath)
  const candidates = path.isAbsolute(trimmed)
    ? [trimmed]
    : [
        path.resolve(fromDir, trimmed),
        path.resolve(getWorkspaceCanvasesDir(workspaceFolder), trimmed),
        path.resolve(workspaceFolder, trimmed)
      ]

  for (const candidate of candidates) {
    try {
      const safe = assertInsideWorkspace(workspaceFolder, candidate)
      if (fs.existsSync(safe) && fs.statSync(safe).isFile()) {
        return safe
      }
    } catch {
      // Blocked by workspace path guard or unreadable
    }
  }
  return null
}

/**
 * Recursively resolve and load all `.canvas` sub-graphs reachable from
 * `rootCanvasPath` within `workspaceFolder`, enforcing workspace path guards
 * and cycle/depth/count limits.
 */
export function loadSubCanvasBundle(
  workspaceFolder: string,
  rootCanvasPath: string,
  rootDoc: CanvasDoc,
  maxDepth = 3,
  maxSubCanvases = 20
): SubCanvasBundle {
  const safeRoot = assertInsideWorkspace(workspaceFolder, rootCanvasPath)
  const rootKey = canonicalCanvasKey(workspaceFolder, safeRoot)
  const entries: Record<string, SubCanvasBundleEntry> = {}
  const refMap: Record<string, string> = {}

  const visited = new Set<string>([rootKey])
  const queue: { key: string; filePath: string; doc: CanvasDoc; depth: number }[] = [
    { key: rootKey, filePath: safeRoot, doc: rootDoc, depth: 0 }
  ]

  let cursor = 0
  while (cursor < queue.length) {
    const cur = queue[cursor++]
    const nodes = Array.isArray(cur.doc.nodes) ? cur.doc.nodes : []
    for (const node of nodes) {
      if (node.type !== 'file' || typeof node.file !== 'string') continue
      const trimmed = node.file.trim()
      if (!trimmed || !trimmed.toLowerCase().endsWith('.canvas')) continue

      const mapKey = `${cur.key}::${trimmed}`
      if (mapKey in refMap) continue

      const targetPath = resolveLinkedCanvasTarget(workspaceFolder, cur.filePath, trimmed)
      if (!targetPath) continue

      const targetKey = canonicalCanvasKey(workspaceFolder, targetPath)
      refMap[mapKey] = targetKey

      if (visited.has(targetKey)) continue
      if (cur.depth >= maxDepth) continue
      if (Object.keys(entries).length >= maxSubCanvases) continue

      try {
        const subDoc = readCanvasFile(targetPath, workspaceFolder)
        const canvasesDirAbs = path.resolve(getWorkspaceCanvasesDir(workspaceFolder))
        const targetAbs = path.resolve(targetPath)
        const relFromCanvases = path.relative(canvasesDirAbs, targetAbs).replace(/\\/g, '/')
        const insideCanvasesDir =
          relFromCanvases && !relFromCanvases.startsWith('..') && !path.isAbsolute(relFromCanvases)
        const relPosix = insideCanvasesDir
          ? relFromCanvases
          : path.relative(path.resolve(workspaceFolder), targetAbs).replace(/\\/g, '/')
        const relName = relPosix.replace(/\.canvas$/i, '')
        const name = path.basename(targetPath).replace(/\.canvas$/i, '')

        visited.add(targetKey)
        entries[targetKey] = {
          key: targetKey,
          name,
          relName,
          doc: subDoc
        }
        queue.push({
          key: targetKey,
          filePath: targetPath,
          doc: subDoc,
          depth: cur.depth + 1
        })
      } catch {
        // Ignore unreadable/corrupt sub-canvas files; compiler will surface `(missing)`
        delete refMap[mapKey]
      }
    }
  }

  return { rootKey, entries, refMap }
}

function buildSearchSnippet(body: string, qLower: string, maxLen = 90): string {
  if (!body) return ''
  const singleLine = body.replace(/\s+/g, ' ').trim()
  if (!singleLine) return ''
  if (singleLine.length <= maxLen) return singleLine

  const matchIdx = singleLine.toLowerCase().indexOf(qLower)
  if (matchIdx === -1) {
    return `${singleLine.slice(0, maxLen - 1).trimEnd()}…`
  }

  const half = Math.floor((maxLen - qLower.length) / 2)
  let start = Math.max(0, matchIdx - half)
  let end = start + maxLen
  if (end > singleLine.length) {
    end = singleLine.length
    start = Math.max(0, end - maxLen)
  }
  const prefix = start > 0 ? '…' : ''
  const suffix = end < singleLine.length ? '…' : ''
  return `${prefix}${singleLine.slice(start, end).trim()}${suffix}`
}

export function searchWorkspaceCards(
  workspaceFolder: string,
  query: string,
  limit = 50
): WorkspaceCardSearchHit[] {
  const trimmedQuery = typeof query === 'string' ? query.trim() : ''
  if (!trimmedQuery) return []

  const maxLimit = Math.max(1, Math.min(100, Number.isFinite(limit) ? Math.floor(limit) : 50))
  const qLower = trimmedQuery.toLowerCase()
  const { canvases } = listWorkspaceCanvases(workspaceFolder)

  interface RankedHit {
    rank: number
    hit: WorkspaceCardSearchHit
  }

  const rankedHits: RankedHit[] = []

  for (const summary of canvases) {
    let doc: CanvasDoc
    try {
      doc = readCanvasFile(summary.fullPath, workspaceFolder)
    } catch {
      continue
    }

    for (const node of doc.nodes) {
      if (!node || typeof node.id !== 'string') continue
      const cid = typeof node['x-wb']?.cid === 'string' ? node['x-wb'].cid : ''
      const firstTextLine =
        typeof node.text === 'string'
          ? node.text
              .split(/\r?\n/)
              .map((l) => l.trim())
              .find((l) => l.length > 0) || ''
          : ''
      const title =
        (typeof node['x-wb']?.title === 'string' && node['x-wb'].title.trim()) ||
        (typeof node.label === 'string' && node.label.trim()) ||
        (node.type === 'file' && typeof node.file === 'string' && node.file.trim()
          ? path.basename(node.file.trim())
          : '') ||
        firstTextLine
      const body =
        (typeof node['x-wb']?.body === 'string' ? node['x-wb'].body : '') ||
        (typeof node.text === 'string' ? node.text : '') ||
        (typeof node.file === 'string' ? node.file : '')

      const cidLower = cid.toLowerCase()
      const titleLower = title.toLowerCase()
      const bodyLower = body.toLowerCase()
      const fileLower = typeof node.file === 'string' ? node.file.toLowerCase() : ''

      const cidExact = cidLower !== '' && cidLower === qLower
      const cidPrefix = cidLower !== '' && cidLower.startsWith(qLower)
      const cidMatch = cidLower.includes(qLower)
      const titleMatch = titleLower.includes(qLower)
      const bodyMatch = bodyLower.includes(qLower)
      const fileMatch = fileLower.includes(qLower)

      if (!cidMatch && !titleMatch && !bodyMatch && !fileMatch) {
        continue
      }

      let rank = 4
      if (cidExact) rank = 0
      else if (cidPrefix) rank = 1
      else if (titleMatch) rank = 2
      else if (cidMatch || fileMatch) rank = 3

      const hit: WorkspaceCardSearchHit = {
        canvasPath: summary.fullPath,
        canvasName: summary.name,
        nodeId: node.id,
        cid,
        title,
        snippet: buildSearchSnippet(body, qLower),
        ...(node.type === 'group' ? { isGroup: true } : {})
      }

      rankedHits.push({ rank, hit })
    }
  }

  rankedHits.sort((a, b) => a.rank - b.rank)
  return rankedHits.slice(0, maxLimit).map((item) => item.hit)
}
