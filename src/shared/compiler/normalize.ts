import {
  CanvasDoc,
  CanvasEdgeRaw,
  CanvasNodeRaw,
  LEGACY_KIND_LABEL,
  allocateNextCid,
  compareCardCid,
  extractNodeTitleAndBody,
  isImageFilePath,
  normalizeCardCid,
  resolveLinkedFileAbsolutePath,
  type LegacyEdgeKind
} from '../types'
import {
  GroupRect,
  NormalizedDoc,
  NormalizedEdge,
  NormalizedNode,
  SubMarkerFormatter
} from './types'

/** English structural labels for legacy edge kinds (user labels always win). */
const LEGACY_EDGE_KIND_TEXT: Record<LegacyEdgeKind, string> = {
  flow: '',
  contains: 'contains',
  constrain: 'constrain',
  conflict: 'conflict',
  reference: 'reference'
}

export function resolveEdgeLabel(e: CanvasEdgeRaw): string {
  const rawLabel = (e.label ?? '').trim()
  if (rawLabel) return rawLabel
  const legacyKind = e['x-wb']?.kind
  if (legacyKind) {
    const mapped = LEGACY_EDGE_KIND_TEXT[legacyKind]
    if (mapped) return mapped
    return LEGACY_KIND_LABEL[legacyKind] ?? ''
  }
  return ''
}

/**
 * Strip `]` and replace CR/LF with spaces so linked file paths can never
 * break out of `[Sub...]` markers or inject extra Markdown lines.
 */
export function sanitizeSubLabel(raw: string): string {
  return raw
    .replace(/\r\n?|\n/g, ' ')
    .replace(/\]/g, '')
    .trim()
}

export function stripCanvasExtension(raw: string): string {
  return raw.replace(/\.canvas$/i, '')
}

/**
 * Last path segment of a file reference (works with both `/` and `\` separators).
 */
export function fileBasename(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const parts = trimmed.split(/[\\/]+/).filter(Boolean)
  return parts.length > 0 ? parts[parts.length - 1] : trimmed
}

export function formatSubStem(raw: string): string {
  return stripCanvasExtension(sanitizeSubLabel(raw))
}

export function extractLabeledGroups(nodes: CanvasNodeRaw[]): GroupRect[] {
  const groups: GroupRect[] = []
  for (const g of nodes) {
    if (g.type !== 'group') continue
    const rawLabel = (g.label ?? g['x-wb']?.title ?? '').trim()
    const label = sanitizeSubLabel(rawLabel)
    if (!label) continue
    const x = Number.isFinite(g.x) ? g.x : 0
    const y = Number.isFinite(g.y) ? g.y : 0
    const width = Number.isFinite(g.width) ? g.width : 0
    const height = Number.isFinite(g.height) ? g.height : 0
    if (width <= 0 || height <= 0) continue
    groups.push({ id: g.id, label, x, y, width, height, area: width * height })
  }
  groups.sort((a, b) => a.area - b.area || a.id.localeCompare(b.id))
  return groups
}

/**
 * Resolves the smallest-area labeled group frame whose rectangle contains the
 * card's center point `(x + width / 2, y + height / 2)`.
 */
export function findEnclosingGroupLabel(
  node: CanvasNodeRaw,
  groups: GroupRect[]
): string | undefined {
  if (groups.length === 0) return undefined
  const nx = Number.isFinite(node.x) ? node.x : 0
  const ny = Number.isFinite(node.y) ? node.y : 0
  const nw = Number.isFinite(node.width) ? node.width : 0
  const nh = Number.isFinite(node.height) ? node.height : 0
  const cx = nx + nw / 2
  const cy = ny + nh / 2

  for (const g of groups) {
    if (cx >= g.x && cx <= g.x + g.width && cy >= g.y && cy <= g.y + g.height) {
      return g.label
    }
  }
  return undefined
}

export function normalizeDoc(doc: CanvasDoc): NormalizedDoc {
  const allNodes = doc.nodes ?? []
  const groups = extractLabeledGroups(allNodes)
  const rawCards: CanvasNodeRaw[] = allNodes.filter((n) => n.type !== 'group')

  const usedCids = new Set<string>()
  const assignedCidByNodeId = new Map<string, string>()

  // First pass: preserve valid unique A0..Z999 card IDs deterministically
  const sortedRaw = [...rawCards].sort((a, b) => a.id.localeCompare(b.id))
  for (const n of sortedRaw) {
    const norm = normalizeCardCid(n['x-wb']?.cid)
    if (norm && !usedCids.has(norm)) {
      usedCids.add(norm)
      assignedCidByNodeId.set(n.id, norm)
    }
  }

  // Second pass: allocate smallest free IDs for missing/invalid/duplicate ones
  const nodes: NormalizedNode[] = sortedRaw.map((n) => {
    let cid = assignedCidByNodeId.get(n.id)
    if (!cid) {
      cid = allocateNextCid(usedCids, 'C')
      usedCids.add(cid)
      assignedCidByNodeId.set(n.id, cid)
    }

    const { title, body } = extractNodeTitleAndBody(n)
    const rawFile = n.type === 'file' && typeof n.file === 'string' ? n.file.trim() : ''
    const isCanvasFile = rawFile.toLowerCase().endsWith('.canvas')
    const linkedCanvasFile = isCanvasFile ? rawFile : undefined
    const linkedFile = n.type === 'file' && rawFile && !isCanvasFile ? rawFile : undefined

    // `.canvas` links keep their historical fallback title (the raw reference),
    // while plain document / image links fall back to a readable file basename.
    const fileFallbackTitle = isCanvasFile
      ? (n.file ?? '')
      : linkedFile
        ? fileBasename(linkedFile) || (n.file ?? '')
        : ''

    const fallbackTitle =
      title ||
      fileFallbackTitle ||
      (n.type === 'link' && n.url ? n.url : '') ||
      '(Untitled)'

    return {
      id: n.id,
      cid,
      title: fallbackTitle,
      body: body.replace(/\r\n?/g, '\n').trim(),
      tag: n['x-wb']?.tag?.trim() || undefined,
      groupLabel: findEnclosingGroupLabel(n, groups),
      ...(n['x-wb']?.aiEditable === true ? { aiEditable: true } : {}),
      ...(n['x-wb']?.subCanvasReadOnly === true ? { subCanvasReadOnly: true } : {}),
      linkedCanvasFile,
      linkedFile
    }
  })

  nodes.sort((a, b) => compareCardCid(a.cid, b.cid) || a.id.localeCompare(b.id))
  const nodeById = new Map<string, NormalizedNode>(nodes.map((n) => [n.id, n]))

  const seen = new Set<string>()
  const edges: NormalizedEdge[] = []

  for (const e of doc.edges ?? []) {
    if (!nodeById.has(e.fromNode) || !nodeById.has(e.toNode)) continue
    if (e.fromNode === e.toNode) continue

    const label = resolveEdgeLabel(e)
    const dedupKey = `${e.fromNode}::${e.toNode}::${label}`
    if (seen.has(dedupKey)) continue
    seen.add(dedupKey)

    edges.push({
      id: e.id,
      from: e.fromNode,
      to: e.toNode,
      label
    })
  }

  edges.sort((a, b) => {
    const fa = nodeById.get(a.from)!
    const fb = nodeById.get(b.from)!
    const fromCmp = compareCardCid(fa.cid, fb.cid)
    if (fromCmp !== 0) return fromCmp
    const ta = nodeById.get(a.to)!
    const tb = nodeById.get(b.to)!
    const toCmp = compareCardCid(ta.cid, tb.cid)
    if (toCmp !== 0) return toCmp
    return a.label.localeCompare(b.label)
  })

  return { nodes, nodeById, edges }
}

/**
 * Appends inline card metadata (`#tag`, `[editable]`, and optional `[Group: <label>]`)
 * to card headings in tree, DAG, and diff outputs.
 */
export function formatCardMetaSuffix(node: NormalizedNode, includeGroup = true): string {
  const tag = node.tag ? ` #${node.tag}` : ''
  const editable = node.aiEditable ? ' [editable]' : ''
  const group = includeGroup && node.groupLabel ? ` [Group: ${node.groupLabel}]` : ''
  return `${tag}${editable}${group}`
}

export const defaultSubMarkerFormatter: SubMarkerFormatter = (node) => {
  if (!node.linkedCanvasFile) return null
  const stem = formatSubStem(node.linkedCanvasFile)
  if (!stem) return null
  return node.subCanvasReadOnly ? `[Sub: ${stem} (read-only)]` : `[Sub: ${stem}]`
}

/**
 * Emit `[Sub...]` marker line for a card linking to a `.canvas` sub-graph.
 */
export function subCanvasLine(
  node: NormalizedNode,
  indent = '',
  formatSubMarker: SubMarkerFormatter = defaultSubMarkerFormatter
): string[] {
  const marker = formatSubMarker(node)
  return marker ? [`${indent}${marker}`] : []
}

/**
 * Emit `[File: <abs path>]` / `[Image: <abs path>]` marker line for a card
 * linking to an external document or image (non-`.canvas` file nodes).
 */
export function linkedFileLine(node: NormalizedNode, indent = '', baseDir?: string): string[] {
  if (!node.linkedFile) return []
  const absPath = sanitizeSubLabel(resolveLinkedFileAbsolutePath(node.linkedFile, baseDir))
  if (!absPath) return []
  const label = isImageFilePath(absPath) ? 'Image' : 'File'
  return [`${indent}[${label}: ${absPath}]`]
}
