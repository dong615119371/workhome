import fs from 'fs'
import path from 'path'
import type {
  CanvasDoc,
  CanvasFileSummary,
  WorkspaceInfo
} from '@shared/types'
import {
  assertInsideWorkspace,
  atomicWriteFileSync,
  sanitizeCanvasBaseName,
  withFileLockSync
} from './pathGuard'
import { createEmptyCanvasDoc, createStarterCanvasDoc } from './starterCanvas'
import {
  ensureWorkbenchGitignore,
  readWorkspaceSessionState,
  writeWorkspaceSessionState
} from './sessionState'
import {
  compileAndWriteFullMarkdown,
  findCollidingSurvivingCanvases,
  getCompiledMarkdownPath,
  syncLiveCompiledMarkdown,
  type CompiledMarkdownVariant
} from './canvasCompileOutput'
import {
  canvasNameFromPath,
  extractLinkedCanvasFiles
} from './canvasQuery'

export {
  cleanupCompiledMarkdownForCanvas,
  getCompiledMarkdownPath,
  listCompiledSnapshots,
  syncLiveCompiledMarkdown,
  writeCompiledMarkdown,
  type CompiledMarkdownVariant
} from './canvasCompileOutput'
export {
  buildSearchSnippet,
  loadSubCanvasBundle,
  resolveLinkedCanvasTarget,
  searchWorkspaceCards
} from './canvasQuery'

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
  withFileLockSync(safePath, () => {
    atomicWriteFileSync(safePath, JSON.stringify(doc, null, 2))
  })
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
