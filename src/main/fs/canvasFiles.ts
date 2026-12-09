import fs from 'fs'
import path from 'path'
import type {
  CanvasDoc,
  CanvasFileSummary,
  CompiledSnapshotItem,
  CompiledWriteResult,
  SubCanvasBundle,
  SubCanvasBundleEntry,
  WorkspaceInfo
} from '@shared/types'
import {
  assertInsideWorkspace,
  atomicWriteFileSync,
  sanitizeCanvasBaseName
} from './pathGuard'
import { createEmptyCanvasDoc, createStarterCanvasDoc } from './starterCanvas'
import { ensureWorkbenchGitignore } from './sessionState'

export function ensureWorkspaceReady(folderPath: string, seedIfEmpty = false): WorkspaceInfo {
  fs.mkdirSync(folderPath, { recursive: true })
  const entries = fs.readdirSync(folderPath, { withFileTypes: true })
  const canvasFiles = entries.filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.canvas'))

  if (seedIfEmpty && canvasFiles.length === 0) {
    const starterPath = path.join(folderPath, '灵感起步.canvas')
    atomicWriteFileSync(starterPath, JSON.stringify(createStarterCanvasDoc(), null, 2))
  }

  return listWorkspaceCanvases(folderPath)
}

export function listWorkspaceCanvases(folderPath: string): WorkspaceInfo {
  fs.mkdirSync(folderPath, { recursive: true })
  const entries = fs.readdirSync(folderPath, { withFileTypes: true })
  const canvases: CanvasFileSummary[] = []

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.canvas')) continue
    const fullPath = path.join(folderPath, entry.name)
    try {
      const stat = fs.statSync(fullPath)
      let nodeCount = 0
      try {
        const raw = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as Partial<CanvasDoc>
        nodeCount = Array.isArray(raw.nodes)
          ? raw.nodes.filter((n) => n?.type !== 'group').length
          : 0
      } catch {
        nodeCount = 0
      }
      canvases.push({
        name: entry.name.replace(/\.canvas$/i, ''),
        fileName: entry.name,
        fullPath,
        updatedAt: stat.mtimeMs,
        nodeCount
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
}

export function createCanvasInWorkspace(
  folderPath: string,
  desiredName: string
): { summary: CanvasFileSummary; doc: CanvasDoc } {
  fs.mkdirSync(folderPath, { recursive: true })
  const base = sanitizeCanvasBaseName(desiredName)
  let candidate = `${base}.canvas`
  let suffix = 2
  while (fs.existsSync(path.join(folderPath, candidate))) {
    candidate = `${base}-${suffix}.canvas`
    suffix += 1
  }
  const fullPath = path.join(folderPath, candidate)
  const doc = createEmptyCanvasDoc()
  saveCanvasFile(fullPath, doc)
  const stat = fs.statSync(fullPath)
  return {
    summary: {
      name: candidate.replace(/\.canvas$/i, ''),
      fileName: candidate,
      fullPath,
      updatedAt: stat.mtimeMs,
      nodeCount: 0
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
  const resolvesToOldFromWorkspace = workspaceFolder
    ? pathsEqual(path.resolve(workspaceFolder, rawRef), safeOldPath)
    : false

  if (!resolvesToOldFromScanDir && !resolvesToOldFromWorkspace) {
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
  onModifiedPath?: (filePath: string) => void
): void {
  const dirsToScan = [renamedDir]
  if (workspaceFolder && !pathsEqual(workspaceFolder, renamedDir)) {
    dirsToScan.push(workspaceFolder)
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

  const stat = fs.statSync(targetPath)
  const doc = readCanvasFile(targetPath, workspaceFolder)
  return {
    name: targetName.replace(/\.canvas$/i, ''),
    fileName: targetName,
    fullPath: targetPath,
    updatedAt: stat.mtimeMs,
    nodeCount: doc.nodes.filter((n) => n.type !== 'group').length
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
      nodeCount: doc.nodes.filter((n) => n.type !== 'group').length
    },
    doc
  }
}

export function writeCompiledMarkdown(
  workspaceFolder: string,
  canvasName: string,
  markdown: string
): CompiledWriteResult {
  const outDir = path.join(workspaceFolder, '.workbench', 'out')
  const historyDir = path.join(outDir, 'history')
  fs.mkdirSync(historyDir, { recursive: true })
  ensureWorkbenchGitignore(workspaceFolder)

  // Ensure UTF-8 without BOM and LF newlines
  const normalized = markdown.replace(/\r\n/g, '\n')
  // Normalize whitespace to '_' so @.workbench/out/<name>.md never splits on spaces in terminal agents
  const safeCanvas = sanitizeCanvasBaseName(canvasName).replace(/\s+/g, '_')

  // Per-canvas output so multiple canvases never overwrite each other
  const latestPath = path.join(outDir, `${safeCanvas}.md`)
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
    : [path.resolve(fromDir, trimmed), path.resolve(workspaceFolder, trimmed)]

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
        const relPosix = path
          .relative(path.resolve(workspaceFolder), path.resolve(targetPath))
          .replace(/\\/g, '/')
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
