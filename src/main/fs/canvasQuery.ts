import fs from 'fs'
import path from 'path'
import type {
  CanvasDoc,
  SubCanvasBundle,
  SubCanvasBundleEntry,
  WorkspaceCardSearchHit
} from '@shared/types'
import { assertInsideWorkspace } from './pathGuard'
import {
  getWorkspaceCanvasesDir,
  listWorkspaceCanvases,
  readCanvasFile
} from './canvasFiles'

const SKIPPED_SCAN_DIRS = new Set(['.workbench', 'node_modules', '.git', '.svn'])

export function canonicalCanvasKey(workspaceFolder: string, absPath: string): string {
  const rel = path
    .relative(path.resolve(workspaceFolder), path.resolve(absPath))
    .replace(/\\/g, '/')
  return process.platform === 'win32' ? rel.toLowerCase() : rel
}

export function canvasNameFromPath(canvasPath: string): string {
  return path.basename(canvasPath).replace(/\.canvas$/i, '')
}

/**
 * Collect raw, direct `.canvas` file references from a parsed canvas doc.
 * Only `file` nodes with a non-empty `.canvas` `file` value are considered,
 * and duplicate references are collapsed while preserving first-seen order.
 */
export function extractLinkedCanvasFiles(doc: Partial<CanvasDoc>): string[] {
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

/**
 * Recursively collect every `.canvas` file inside the workspace (bounded).
 */
export function collectWorkspaceCanvasPaths(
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

export function resolveLinkedCanvasTarget(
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

export function buildSearchSnippet(body: string, qLower: string, maxLen = 90): string {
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
