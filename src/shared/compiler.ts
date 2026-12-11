import {
  CanvasDoc,
  CanvasEdgeRaw,
  CanvasNodeRaw,
  CompileMode,
  CompileResult,
  LEGACY_KIND_LABEL,
  SubCanvasBundle,
  SubCanvasBundleEntry,
  allocateNextCid,
  compareCardCid,
  extractNodeTitleAndBody,
  isImageFilePath,
  normalizeCardCid,
  resolveLinkedFileAbsolutePath,
  type LegacyEdgeKind
} from './types'

interface NormalizedNode {
  id: string
  cid: string
  title: string
  body: string
  tag?: string
  groupLabel?: string
  aiEditable?: boolean
  subCanvasReadOnly?: boolean
  /** Set when the node is a file node pointing at a `.canvas` sub-canvas. */
  linkedCanvasFile?: string
  /** Set when the node is a file node pointing at a non-`.canvas` document / image. */
  linkedFile?: string
}

interface NormalizedEdge {
  id: string
  from: string
  to: string
  label: string
}

/** English structural labels for legacy edge kinds (user labels always win). */
const LEGACY_EDGE_KIND_TEXT: Record<LegacyEdgeKind, string> = {
  flow: '',
  contains: 'contains',
  constrain: 'constrain',
  conflict: 'conflict',
  reference: 'reference'
}

function resolveEdgeLabel(e: CanvasEdgeRaw): string {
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

interface GroupRect {
  id: string
  label: string
  x: number
  y: number
  width: number
  height: number
  area: number
}

function extractLabeledGroups(nodes: CanvasNodeRaw[]): GroupRect[] {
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
function findEnclosingGroupLabel(node: CanvasNodeRaw, groups: GroupRect[]): string | undefined {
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

function normalizeDoc(doc: CanvasDoc): {
  nodes: NormalizedNode[]
  nodeById: Map<string, NormalizedNode>
  edges: NormalizedEdge[]
} {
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

function truncateBody(body: string, maxChars: number): string {
  if (maxChars <= 0 || body.length <= maxChars) return body
  const omitted = body.length - maxChars
  return `${body.slice(0, maxChars).trimEnd()}… (truncated ${omitted} chars)`
}

const INLINE_BODY_MAX_CHARS = 140
const DEFAULT_MAX_SUB_DEPTH = 3
const DEFAULT_MAX_SUB_CANVASES = 20

/**
 * Strip `]` and replace CR/LF with spaces so linked file paths can never
 * break out of `[Sub...]` markers or inject extra Markdown lines.
 */
function sanitizeSubLabel(raw: string): string {
  return raw
    .replace(/\r\n?|\n/g, ' ')
    .replace(/\]/g, '')
    .trim()
}

function stripCanvasExtension(raw: string): string {
  return raw.replace(/\.canvas$/i, '')
}

/**
 * Last path segment of a file reference (works with both `/` and `\` separators).
 */
function fileBasename(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const parts = trimmed.split(/[\\/]+/).filter(Boolean)
  return parts.length > 0 ? parts[parts.length - 1] : trimmed
}

function formatSubStem(raw: string): string {
  return stripCanvasExtension(sanitizeSubLabel(raw))
}

function mdHeading(baseLevel: number, offset: number): string {
  return '#'.repeat(Math.min(6, baseLevel + offset))
}

type SubMarkerFormatter = (node: NormalizedNode) => string | null

/**
 * Appends inline card metadata (`#tag`, `[editable]`, and optional `[Group: <label>]`)
 * to card headings in tree, DAG, and diff outputs.
 */
function formatCardMetaSuffix(node: NormalizedNode, includeGroup = true): string {
  const tag = node.tag ? ` #${node.tag}` : ''
  const editable = node.aiEditable ? ' [editable]' : ''
  const group = includeGroup && node.groupLabel ? ` [Group: ${node.groupLabel}]` : ''
  return `${tag}${editable}${group}`
}

interface QueuedSubGraph {
  id: string
  key: string
  entry: SubCanvasBundleEntry
  label: string
  parentLabel: string
  depth: number
  ancestors: Set<string>
  readOnly: boolean
}

class SubGraphTracker {
  private readonly bundle: SubCanvasBundle
  private readonly rootLabel: string
  private readonly maxDepth: number
  private readonly maxSubs: number
  private readonly ambiguousNames: Set<string>
  private readonly assignedByKey = new Map<string, QueuedSubGraph>()
  readonly queue: QueuedSubGraph[] = []
  private nextIndex = 1

  constructor(
    bundle: SubCanvasBundle,
    rootTitle: string,
    maxDepth = DEFAULT_MAX_SUB_DEPTH,
    maxSubs = DEFAULT_MAX_SUB_CANVASES
  ) {
    this.bundle = bundle
    this.rootLabel = sanitizeSubLabel(rootTitle) || 'Root'
    this.maxDepth = Math.max(0, maxDepth)
    this.maxSubs = Math.max(0, maxSubs)

    const counts = new Map<string, number>()
    const bump = (name: string): void => {
      const k = sanitizeSubLabel(name).toLowerCase()
      if (!k) return
      counts.set(k, (counts.get(k) ?? 0) + 1)
    }
    bump(this.rootLabel)
    for (const entry of Object.values(bundle.entries)) {
      bump(entry.name)
    }
    this.ambiguousNames = new Set(
      [...counts.entries()].filter(([, count]) => count > 1).map(([k]) => k)
    )
  }

  displayLabel(entry: SubCanvasBundleEntry): string {
    const useRel = this.ambiguousNames.has(sanitizeSubLabel(entry.name).toLowerCase())
    const raw = useRel ? entry.relName : entry.name
    return stripCanvasExtension(sanitizeSubLabel(raw)) || entry.key
  }

  formatHeading(
    item: QueuedSubGraph,
    suffix?: string,
    linkedFromCids?: readonly string[]
  ): string {
    const readOnlyNote = item.readOnly ? ' (read-only)' : ''
    const lineage = item.depth >= 2 ? ` (${item.parentLabel}'s sub)` : ''
    const extra = suffix ? ` ${suffix}` : ''
    const linkedFrom =
      linkedFromCids && linkedFromCids.length > 0
        ? ` (linked from ${linkedFromCids.map((cid) => `[${cid}]`).join(', ')})`
        : ''
    return `### ${item.id}: ${item.label}${readOnlyNote}${lineage}${extra}${linkedFrom}`
  }

  hasAssigned(key: string): boolean {
    return this.assignedByKey.has(key)
  }

  assignExternal(
    key: string,
    entry: SubCanvasBundleEntry,
    parentLabel: string,
    depth: number,
    ancestors: Set<string>,
    portalReadOnly = false
  ): QueuedSubGraph | null {
    const isReadOnly = portalReadOnly || entry.doc['x-wb']?.readOnly === true
    const existing = this.assignedByKey.get(key)
    if (existing) {
      if (isReadOnly) existing.readOnly = true
      return existing
    }
    if (depth > this.maxDepth || this.queue.length >= this.maxSubs) return null
    const id = `Sub${this.nextIndex++}`
    const nextAncestors = new Set(ancestors)
    nextAncestors.add(key)
    const item: QueuedSubGraph = {
      id,
      key,
      entry,
      label: this.displayLabel(entry),
      parentLabel,
      depth,
      ancestors: nextAncestors,
      readOnly: isReadOnly
    }
    this.assignedByKey.set(key, item)
    this.queue.push(item)
    return item
  }

  createFormatter(
    fromKey: string,
    fromLabel: string,
    fromDepth: number,
    ancestors: Set<string>
  ): SubMarkerFormatter {
    return (node: NormalizedNode): string | null => {
      if (!node.linkedCanvasFile) return null
      const rawRef = node.linkedCanvasFile.trim()
      if (!rawRef) return null

      const targetKey = this.bundle.refMap[`${fromKey}::${rawRef}`]
      if (!targetKey) {
        const stem = formatSubStem(rawRef)
        return stem ? `[Sub: ${stem} (missing)]` : null
      }

      if (targetKey === this.bundle.rootKey) {
        return `[-> ${this.rootLabel} (cycle)]`
      }

      const portalRo = node.subCanvasReadOnly === true
      const existing = this.assignedByKey.get(targetKey)
      if (existing) {
        if (ancestors.has(targetKey)) {
          return `[-> ${existing.id}: ${existing.label} (cycle)]`
        }
        if (portalRo) existing.readOnly = true
        const badgeRo =
          portalRo || existing.entry.doc['x-wb']?.readOnly === true ? ' (read-only)' : ''
        return `[${existing.id}: ${existing.label}${badgeRo}]`
      }

      const entry = this.bundle.entries[targetKey]
      const label = entry ? this.displayLabel(entry) : formatSubStem(rawRef)
      const nextDepth = fromDepth + 1
      if (nextDepth > this.maxDepth) {
        return `[Sub: ${label} (depth limit)]`
      }
      if (this.queue.length >= this.maxSubs) {
        return `[Sub: ${label} (limit reached)]`
      }
      if (!entry) {
        const stem = formatSubStem(rawRef)
        return stem ? `[Sub: ${stem} (missing)]` : null
      }

      const item = this.assignExternal(targetKey, entry, fromLabel, nextDepth, ancestors, portalRo)
      if (!item) {
        return `[Sub: ${label} (limit reached)]`
      }
      const badgeRo = item.readOnly ? ' (read-only)' : ''
      return `[${item.id}: ${item.label}${badgeRo}]`
    }
  }
}

const defaultSubMarkerFormatter: SubMarkerFormatter = (node) => {
  if (!node.linkedCanvasFile) return null
  const stem = formatSubStem(node.linkedCanvasFile)
  if (!stem) return null
  return node.subCanvasReadOnly ? `[Sub: ${stem} (read-only)]` : `[Sub: ${stem}]`
}

/**
 * Emit `[Sub...]` marker line for a card linking to a `.canvas` sub-graph.
 */
function subCanvasLine(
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
function linkedFileLine(node: NormalizedNode, indent = '', baseDir?: string): string[] {
  if (!node.linkedFile) return []
  const absPath = sanitizeSubLabel(resolveLinkedFileAbsolutePath(node.linkedFile, baseDir))
  if (!absPath) return []
  const label = isImageFilePath(absPath) ? 'Image' : 'File'
  return [`${indent}[${label}: ${absPath}]`]
}

/**
 * True when the truncated card body is a short single-line plain continuation
 * that reads naturally inline right after the card title in bullet lists.
 */
function isInlinePlainBody(body: string): boolean {
  if (!body || body.includes('\n') || body.length > INLINE_BODY_MAX_CHARS) return false
  if (/^(?:#|[-*+]\s|>|```|~~~|\d+\.\s)/.test(body)) return false
  return true
}

function joinInlineTitleAndBody(title: string, body: string): string {
  const trimmedTitle = title.trimEnd()
  const sep = /[:：]$/.test(trimmedTitle) ? ' ' : ': '
  return `${trimmedTitle}${sep}${body}`
}

/**
 * Render a card body with minimal structural guarding so plain prose reads
 * naturally without blanket `> ` prefixes:
 * - Keeps fenced code blocks (``` / ~~~) intact and auto-closes unclosed fences.
 * - Outside fences, only guards lines that could spoof outer structure:
 *   - `section` mode (DAG & Diff cards): ATX headings (`#`) and incident edge lines (`← ` / `→ `).
 *   - `bullet` mode (Tree & Unconnected): ATX headings (`#`), list markers (`- `, `* `, `+ `), and blockquotes (`>`).
 */
function formatBodyLines(
  text: string,
  mode: 'section' | 'bullet',
  indent = ''
): string[] {
  const guardPattern = mode === 'section' ? /^(?:#|← |→ )/ : /^(?:#|[-*+]\s|>)/
  const out: string[] = []
  let fenceChar: '`' | '~' | null = null
  let fenceLen = 0

  for (const rawLine of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (fenceChar) {
      out.push(rawLine === '' ? '' : `${indent}${rawLine}`)
      const closeMatch = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(rawLine)
      if (closeMatch && closeMatch[1][0] === fenceChar && closeMatch[1].length >= fenceLen) {
        fenceChar = null
        fenceLen = 0
      }
      continue
    }

    const openBacktick = /^ {0,3}(`{3,})[^`]*$/.exec(rawLine)
    const openTilde = openBacktick ? null : /^ {0,3}(~{3,}).*$/.exec(rawLine)
    const openMatch = openBacktick ?? openTilde
    if (openMatch) {
      fenceChar = openMatch[1][0] as '`' | '~'
      fenceLen = openMatch[1].length
      out.push(`${indent}${rawLine}`)
      continue
    }

    if (rawLine.trim() === '') {
      out.push('')
    } else if (guardPattern.test(rawLine.trimStart())) {
      out.push(`${indent}> ${rawLine}`)
    } else {
      out.push(`${indent}${rawLine}`)
    }
  }

  if (fenceChar) {
    out.push(`${indent}${fenceChar.repeat(fenceLen)}`)
  }

  return out
}

function escapeMermaidLabel(raw: string): string {
  return raw
    .replace(/\r?\n/g, ' ')
    .replace(/"/g, "'")
    .replace(/\|/g, '/')
    .replace(/[[\]<>]/g, '')
    .trim()
    .slice(0, 40)
}

interface ComponentGraph {
  nodes: NormalizedNode[]
  edges: NormalizedEdge[]
  isPureTree: boolean
  cycleEdgeIds: Set<string>
}

function splitConnectedComponents(
  connectedNodes: NormalizedNode[],
  edges: NormalizedEdge[],
  nodeById: Map<string, NormalizedNode>
): ComponentGraph[] {
  const undirected = new Map<string, Set<string>>()
  for (const n of connectedNodes) undirected.set(n.id, new Set())
  for (const e of edges) {
    undirected.get(e.from)?.add(e.to)
    undirected.get(e.to)?.add(e.from)
  }

  const visited = new Set<string>()
  const components: ComponentGraph[] = []

  for (const start of connectedNodes) {
    if (visited.has(start.id)) continue
    const compNodeIds = new Set<string>()
    const queue = [start.id]
    visited.add(start.id)

    while (queue.length > 0) {
      const cur = queue.shift()!
      compNodeIds.add(cur)
      for (const next of undirected.get(cur) ?? []) {
        if (!visited.has(next)) {
          visited.add(next)
          queue.push(next)
        }
      }
    }

    const compNodes = connectedNodes
      .filter((n) => compNodeIds.has(n.id))
      .sort((a, b) => compareCardCid(a.cid, b.cid))
    const compEdges = edges.filter((e) => compNodeIds.has(e.from) && compNodeIds.has(e.to))

    // Detect cycles & multi-parent convergence within this component
    const inDeg = new Map<string, number>()
    const outMap = new Map<string, NormalizedEdge[]>()
    for (const n of compNodes) {
      inDeg.set(n.id, 0)
      outMap.set(n.id, [])
    }
    for (const e of compEdges) {
      outMap.get(e.from)?.push(e)
      inDeg.set(e.to, (inDeg.get(e.to) ?? 0) + 1)
    }

    const color = new Map<string, 0 | 1 | 2>()
    const cycleEdgeIds = new Set<string>()
    const markCycles = (nid: string): void => {
      color.set(nid, 1)
      for (const e of outMap.get(nid) ?? []) {
        const c = color.get(e.to) ?? 0
        if (c === 0) markCycles(e.to)
        else if (c === 1) cycleEdgeIds.add(e.id)
      }
      color.set(nid, 2)
    }

    const roots = compNodes.filter((n) => (inDeg.get(n.id) ?? 0) === 0)
    for (const r of roots) {
      if ((color.get(r.id) ?? 0) === 0) markCycles(r.id)
    }
    for (const n of compNodes) {
      if ((color.get(n.id) ?? 0) === 0) markCycles(n.id)
    }

    let maxInDegree = 0
    for (const d of inDeg.values()) {
      if (d > maxInDegree) maxInDegree = d
    }

    const isPureTree =
      cycleEdgeIds.size === 0 &&
      maxInDegree <= 1 &&
      roots.length === 1 &&
      compEdges.length === compNodes.length - 1

    components.push({
      nodes: compNodes,
      edges: compEdges,
      isPureTree,
      cycleEdgeIds
    })
  }

  components.sort((a, b) => compareCardCid(a.nodes[0].cid, b.nodes[0].cid))
  void nodeById
  return components
}

/**
 * Kahn layered topological ordering so parallel branches at the same depth stay
 * grouped deterministically before downstream convergence nodes.
 */
function orderNodesLayered(
  compNodes: NormalizedNode[],
  compEdges: NormalizedEdge[],
  cycleEdgeIds: Set<string>
): NormalizedNode[] {
  const activeEdges = compEdges.filter((e) => !cycleEdgeIds.has(e.id))
  const inDeg = new Map<string, number>()
  const adj = new Map<string, string[]>()
  for (const n of compNodes) {
    inDeg.set(n.id, 0)
    adj.set(n.id, [])
  }
  for (const e of activeEdges) {
    adj.get(e.from)?.push(e.to)
    inDeg.set(e.to, (inDeg.get(e.to) ?? 0) + 1)
  }

  const nodeMap = new Map(compNodes.map((n) => [n.id, n]))
  let currentLayer = compNodes
    .filter((n) => (inDeg.get(n.id) ?? 0) === 0)
    .sort((a, b) => compareCardCid(a.cid, b.cid))

  const ordered: NormalizedNode[] = []
  const placed = new Set<string>()

  while (currentLayer.length > 0) {
    const nextLayerSet = new Set<string>()
    for (const node of currentLayer) {
      if (placed.has(node.id)) continue
      placed.add(node.id)
      ordered.push(node)
      for (const nxt of adj.get(node.id) ?? []) {
        const d = (inDeg.get(nxt) ?? 0) - 1
        inDeg.set(nxt, d)
        if (d <= 0 && !placed.has(nxt)) {
          nextLayerSet.add(nxt)
        }
      }
    }
    currentLayer = [...nextLayerSet]
      .map((id) => nodeMap.get(id)!)
      .sort((a, b) => compareCardCid(a.cid, b.cid))
  }

  // Fallback for any nodes locked in strongly connected cycles
  const remaining = compNodes
    .filter((n) => !placed.has(n.id))
    .sort((a, b) => compareCardCid(a.cid, b.cid))
  return [...ordered, ...remaining]
}

function renderPureTreeComponent(
  comp: ComponentGraph,
  nodeById: Map<string, NormalizedNode>,
  maxBodyChars: number,
  formatSubMarker: SubMarkerFormatter = defaultSubMarkerFormatter,
  baseDir?: string
): string {
  const outEdges = new Map<string, NormalizedEdge[]>()
  const inDeg = new Map<string, number>()
  for (const n of comp.nodes) {
    outEdges.set(n.id, [])
    inDeg.set(n.id, 0)
  }
  for (const e of comp.edges) {
    outEdges.get(e.from)?.push(e)
    inDeg.set(e.to, (inDeg.get(e.to) ?? 0) + 1)
  }

  const lines: string[] = []
  const root = comp.nodes.find((n) => (inDeg.get(n.id) ?? 0) === 0) ?? comp.nodes[0]

  const walk = (nodeId: string, depth: number, incomingLabel: string): void => {
    const node = nodeById.get(nodeId)
    if (!node) return
    const indent = '  '.repeat(depth)
    const relPrefix = incomingLabel ? `(${incomingLabel}) ` : ''
    const metaSuffix = formatCardMetaSuffix(node)
    const truncatedBody = node.body ? truncateBody(node.body, maxBodyChars) : ''

    if (truncatedBody && isInlinePlainBody(truncatedBody)) {
      lines.push(
        `${indent}- ${relPrefix}[${node.cid}] ${joinInlineTitleAndBody(node.title, truncatedBody)}${metaSuffix}`
      )
    } else {
      lines.push(`${indent}- ${relPrefix}[${node.cid}] ${node.title}${metaSuffix}`)
      if (truncatedBody) {
        lines.push(...formatBodyLines(truncatedBody, 'bullet', `${indent}  `))
      }
    }
    lines.push(...subCanvasLine(node, `${indent}  `, formatSubMarker))
    lines.push(...linkedFileLine(node, `${indent}  `, baseDir))

    for (const edge of outEdges.get(nodeId) ?? []) {
      walk(edge.to, depth + 1, edge.label)
    }
  }

  walk(root.id, 0, '')
  return lines.join('\n')
}

function renderMermaidOverview(
  components: ComponentGraph[],
  nodeById: Map<string, NormalizedNode>
): string {
  const lines: string[] = ['```mermaid', 'flowchart LR']
  const multi = components.length > 1

  components.forEach((comp, idx) => {
    const indent = multi ? '    ' : '  '
    if (multi) {
      lines.push(`  subgraph G${idx + 1}["Flow ${idx + 1}"]`)
    }
    const orderedNodes = orderNodesLayered(comp.nodes, comp.edges, comp.cycleEdgeIds)
    const declared = new Set<string>()
    const fmtNode = (nodeId: string): string => {
      const n = nodeById.get(nodeId)!
      if (declared.has(nodeId)) return n.cid
      declared.add(nodeId)
      return `${n.cid}["${n.cid} ${escapeMermaidLabel(n.title)}"]`
    }

    // Declare nodes in layered order via edges so Mermaid lays out upstream -> downstream cleanly
    const edgeByFrom = new Map<string, NormalizedEdge[]>()
    for (const e of comp.edges) {
      const list = edgeByFrom.get(e.from) ?? []
      list.push(e)
      edgeByFrom.set(e.from, list)
    }

    for (const n of orderedNodes) {
      for (const e of edgeByFrom.get(n.id) ?? []) {
        const isCycle = comp.cycleEdgeIds.has(e.id)
        const notes: string[] = []
        if (e.label) notes.push(escapeMermaidLabel(e.label))
        if (isCycle) notes.push('cycle back-edge')
        const arrow = notes.length > 0 ? `-->|${notes.join('; ')}|` : '-->'
        lines.push(`${indent}${fmtNode(e.from)} ${arrow} ${fmtNode(e.to)}`)
      }
    }

    if (multi) {
      lines.push('  end')
    }
  })

  lines.push('```')
  return lines.join('\n')
}

function formatIncidentEdgeRef(
  target: NormalizedNode,
  edge: NormalizedEdge,
  isCycle: boolean,
  verbose: boolean
): string {
  const base = verbose ? `[${target.cid}] ${target.title}` : `[${target.cid}]`
  const notes: string[] = []
  if (edge.label) notes.push(edge.label)
  if (isCycle) notes.push('cycle back-edge')
  return notes.length > 0 ? `${base} (${notes.join('; ')})` : base
}

function renderDagCardSections(
  components: ComponentGraph[],
  nodeById: Map<string, NormalizedNode>,
  maxBodyChars: number,
  verbose: boolean,
  headingOffset = 0,
  formatSubMarker: SubMarkerFormatter = defaultSubMarkerFormatter,
  baseDir?: string
): string {
  const multi = components.length > 1
  const blocks: string[] = []

  components.forEach((comp, idx) => {
    const incoming = new Map<string, NormalizedEdge[]>()
    const outgoing = new Map<string, NormalizedEdge[]>()
    for (const n of comp.nodes) {
      incoming.set(n.id, [])
      outgoing.set(n.id, [])
    }
    for (const e of comp.edges) {
      outgoing.get(e.from)?.push(e)
      incoming.get(e.to)?.push(e)
    }

    const ordered = orderNodesLayered(comp.nodes, comp.edges, comp.cycleEdgeIds)
    const compLines: string[] = []
    if (multi) {
      compLines.push(`${mdHeading(3, headingOffset)} Flow ${idx + 1}`)
    }

    const headingPrefix = mdHeading(multi ? 4 : 3, headingOffset)
    for (const node of ordered) {
      const metaSuffix = formatCardMetaSuffix(node)
      const cardLines: string[] = [`${headingPrefix} [${node.cid}] ${node.title}${metaSuffix}`]

      if (node.body) {
        cardLines.push(...formatBodyLines(truncateBody(node.body, maxBodyChars), 'section'))
      }
      cardLines.push(...subCanvasLine(node, '', formatSubMarker))
      cardLines.push(...linkedFileLine(node, '', baseDir))

      // Incident edge encoding (Talk like a Graph): localize immediate 1-hop neighborhood after body
      const inEdges = incoming.get(node.id) ?? []
      const outEdges = outgoing.get(node.id) ?? []
      const parts: string[] = []
      if (inEdges.length > 0) {
        const refs = inEdges.map((e) =>
          formatIncidentEdgeRef(nodeById.get(e.from)!, e, comp.cycleEdgeIds.has(e.id), verbose)
        )
        parts.push(`← ${refs.join(', ')}`)
      }
      if (outEdges.length > 0) {
        const refs = outEdges.map((e) =>
          formatIncidentEdgeRef(nodeById.get(e.to)!, e, comp.cycleEdgeIds.has(e.id), verbose)
        )
        parts.push(`→ ${refs.join(', ')}`)
      }
      if (parts.length > 0) {
        cardLines.push(parts.join(' | '))
      }

      compLines.push(cardLines.join('\n'))
    }

    blocks.push(compLines.join('\n\n'))
  })

  return blocks.join('\n\n')
}

export interface CompileOptions {
  canvasName?: string
  maxBodyChars?: number
  mode?: CompileMode
  selectedNodeIds?: Iterable<string>
  /** Pre-resolved workspace sub-canvases to expand inline under `## Sub`. */
  subCanvases?: SubCanvasBundle
  /** Previous feed's sub-canvas bundle (used by diff compilation to detect sub-graph edits). */
  prevSubCanvases?: SubCanvasBundle
  maxSubDepth?: number
  maxSubCanvases?: number
  /**
   * Directory used to resolve relative linked-document / image references into
   * absolute paths (usually the canvas file's folder or the workspace root).
   */
  baseDir?: string
}

export interface CompileDiffResult {
  markdown: string
  hasChanges: boolean
  addedCount: number
  updatedCount: number
  removedCount: number
  edgeDeltaCount: number
  subCanvasChangedCount?: number
}

interface RenderedBodyResult {
  sections: string[]
  cardCount: number
  edgeCount: number
  isolatedCount: number
  cycleEdgeCount: number
  componentCount: number
  topology: CompileResult['topology']
}

function renderDocumentBody(
  doc: CanvasDoc,
  opts: {
    maxBodyChars: number
    verbose: boolean
    selectedNodeIds?: Iterable<string>
    headingOffset: number
    formatSubMarker: SubMarkerFormatter
    emptyLabel: string
    baseDir?: string
  }
): RenderedBodyResult {
  const full = normalizeDoc(doc)
  const selected = opts.selectedNodeIds ? new Set(opts.selectedNodeIds) : null
  const partial = Boolean(selected && selected.size > 0)
  const nodes = partial ? full.nodes.filter((n) => selected!.has(n.id)) : full.nodes
  const edges = partial
    ? full.edges.filter((e) => selected!.has(e.from) && selected!.has(e.to))
    : full.edges
  const nodeById = partial
    ? new Map<string, NormalizedNode>(nodes.map((n) => [n.id, n]))
    : full.nodeById

  const connectedIds = new Set<string>()
  for (const e of edges) {
    connectedIds.add(e.from)
    connectedIds.add(e.to)
  }

  const connectedNodes = nodes.filter((n) => connectedIds.has(n.id))
  const isolatedNodes = nodes.filter((n) => !connectedIds.has(n.id))

  const components = splitConnectedComponents(connectedNodes, edges, nodeById)
  const totalCycleEdges = components.reduce((sum, c) => sum + c.cycleEdgeIds.size, 0)
  const allPureTrees = components.length > 0 && components.every((c) => c.isPureTree)
  const topology: CompileResult['topology'] =
    nodes.length === 0 ? 'empty' : connectedNodes.length === 0 || allPureTrees ? 'tree' : 'dag'

  const sections: string[] = []
  const h2 = mdHeading(2, opts.headingOffset)

  if (components.length > 0) {
    if (allPureTrees) {
      if (components.length === 1) {
        sections.push(
          renderPureTreeComponent(
            components[0],
            nodeById,
            opts.maxBodyChars,
            opts.formatSubMarker,
            opts.baseDir
          )
        )
      } else {
        components.forEach((comp, idx) => {
          sections.push(
            `${h2} Flow ${idx + 1}\n${renderPureTreeComponent(comp, nodeById, opts.maxBodyChars, opts.formatSubMarker, opts.baseDir)}`
          )
        })
      }
      if (opts.verbose && edges.length > 0) {
        const relLines = edges.map((e) => {
          const f = nodeById.get(e.from)!
          const t = nodeById.get(e.to)!
          const suffix = e.label ? `: ${e.label}` : ''
          return `- [${f.cid}] ${f.title} → [${t.cid}] ${t.title}${suffix}`
        })
        sections.push(`${h2} Relations\n${relLines.join('\n')}`)
      }
    } else {
      sections.push(`${h2} Structure\n${renderMermaidOverview(components, nodeById)}`)
      sections.push(
        `${h2} Cards\n${renderDagCardSections(components, nodeById, opts.maxBodyChars, opts.verbose, opts.headingOffset, opts.formatSubMarker, opts.baseDir)}`
      )
    }
  }

  if (isolatedNodes.length > 0) {
    const renderIsoCard = (node: NormalizedNode, includeGroup: boolean): string[] => {
      const metaSuffix = formatCardMetaSuffix(node, includeGroup)
      const truncatedBody = node.body ? truncateBody(node.body, opts.maxBodyChars) : ''
      const out: string[] = []
      if (truncatedBody && isInlinePlainBody(truncatedBody)) {
        out.push(`- [${node.cid}] ${joinInlineTitleAndBody(node.title, truncatedBody)}${metaSuffix}`)
      } else {
        out.push(`- [${node.cid}] ${node.title}${metaSuffix}`)
        if (truncatedBody) {
          out.push(...formatBodyLines(truncatedBody, 'bullet', '  '))
        }
      }
      out.push(...subCanvasLine(node, '  ', opts.formatSubMarker))
      out.push(...linkedFileLine(node, '  ', opts.baseDir))
      return out
    }

    const hasGroupedIso = isolatedNodes.some((n) => Boolean(n.groupLabel))
    if (!hasGroupedIso) {
      const isoLines: string[] = []
      for (const node of isolatedNodes) {
        isoLines.push(...renderIsoCard(node, false))
      }
      sections.push(`${h2} Unconnected\n${isoLines.join('\n')}`)
    } else {
      const ungrouped: NormalizedNode[] = []
      const grouped = new Map<string, NormalizedNode[]>()
      for (const node of isolatedNodes) {
        if (!node.groupLabel) {
          ungrouped.push(node)
        } else {
          const list = grouped.get(node.groupLabel) ?? []
          list.push(node)
          grouped.set(node.groupLabel, list)
        }
      }
      const blocks: string[] = []
      if (ungrouped.length > 0) {
        blocks.push(ungrouped.flatMap((n) => renderIsoCard(n, false)).join('\n'))
      }
      const h3 = mdHeading(3, opts.headingOffset)
      for (const [groupLabel, groupNodes] of grouped) {
        const groupBody = groupNodes.flatMap((n) => renderIsoCard(n, false)).join('\n')
        blocks.push(`${h3} Group: ${groupLabel}\n${groupBody}`)
      }
      sections.push(`${h2} Unconnected\n${blocks.join('\n\n')}`)
    }
  }

  if (nodes.length === 0) {
    sections.push(opts.emptyLabel)
  }

  return {
    sections,
    cardCount: nodes.length,
    edgeCount: edges.length,
    isolatedCount: isolatedNodes.length,
    cycleEdgeCount: totalCycleEdges,
    componentCount: components.length,
    topology
  }
}

export function compileCanvasToMarkdown(
  doc: CanvasDoc,
  options: CompileOptions = {}
): CompileResult {
  const maxBodyChars = options.maxBodyChars ?? 1200
  const mode: CompileMode = options.mode ?? 'concise'
  const verbose = mode === 'verbose'
  const title = options.canvasName?.trim() || 'Canvas'
  const selected = options.selectedNodeIds ? new Set(options.selectedNodeIds) : null
  const partial = Boolean(selected && selected.size > 0)

  const tracker = options.subCanvases
    ? new SubGraphTracker(
        options.subCanvases,
        title,
        options.maxSubDepth,
        options.maxSubCanvases
      )
    : null

  const rootFormatter = tracker
    ? tracker.createFormatter(
        options.subCanvases!.rootKey,
        sanitizeSubLabel(title) || 'Root',
        0,
        new Set([options.subCanvases!.rootKey])
      )
    : defaultSubMarkerFormatter

  const rendered = renderDocumentBody(doc, {
    maxBodyChars,
    verbose,
    selectedNodeIds: options.selectedNodeIds,
    headingOffset: 0,
    formatSubMarker: rootFormatter,
    emptyLabel: '(empty canvas)',
    baseDir: options.baseDir
  })

  const heading = partial ? `# ${title} (Selection: ${rendered.cardCount} cards)` : `# ${title}`
  const headerLines: string[] = [heading]
  if (doc['x-wb']?.readOnly === true) {
    headerLines.push('> Read-only canvas (CLI writes blocked).')
  }

  if (verbose) {
    const topoLabel =
      rendered.topology === 'dag'
        ? 'DAG (parallel/converging)'
        : rendered.topology === 'tree'
          ? 'Tree outline'
          : 'Empty'
    headerLines.push(
      `> ${rendered.cardCount} cards · ${rendered.edgeCount} edges · ${rendered.componentCount} flows · ${topoLabel}`
    )
  }

  const sections: string[] = [headerLines.join('\n')]

  sections.push(...rendered.sections)

  // Drain BFS queue of referenced sub-graphs and append under `## Sub`
  const subBlocks: string[] = []
  if (tracker) {
    let idx = 0
    while (idx < tracker.queue.length) {
      const item = tracker.queue[idx++]
      const subFormatter = tracker.createFormatter(
        item.key,
        item.label,
        item.depth,
        item.ancestors
      )
      const subBody = renderDocumentBody(item.entry.doc, {
        maxBodyChars,
        verbose,
        headingOffset: 2,
        formatSubMarker: subFormatter,
        emptyLabel: '(empty)',
        baseDir: options.baseDir
      })
      subBlocks.push(`${tracker.formatHeading(item)}\n${subBody.sections.join('\n\n')}`)
    }
  }

  if (subBlocks.length > 0) {
    sections.push(`## Sub\n\n${subBlocks.join('\n\n')}`)
  }

  return {
    markdown: sections.join('\n\n') + '\n',
    cardCount: rendered.cardCount,
    edgeCount: rendered.edgeCount,
    isolatedCount: rendered.isolatedCount,
    cycleEdgeCount: rendered.cycleEdgeCount,
    componentCount: rendered.componentCount,
    ...(subBlocks.length > 0 ? { subCanvasCount: subBlocks.length } : {}),
    topology: rendered.topology
  }
}

function formatDiffIncidentRef(target: NormalizedNode, edge: NormalizedEdge): string {
  return edge.label ? `[${target.cid}] (${edge.label})` : `[${target.cid}]`
}

function renderDiffCard(
  node: NormalizedNode,
  edges: NormalizedEdge[],
  nodeById: Map<string, NormalizedNode>,
  maxBodyChars: number,
  headingOffset = 0,
  formatSubMarker: SubMarkerFormatter = defaultSubMarkerFormatter,
  previousCid?: string,
  baseDir?: string
): string {
  // Card IDs can be renumbered while the internal node id stays put. Surface the old
  // ID right after the new one so Agents can still trace references from older feeds.
  const renameNote = previousCid ? ` (renamed from [${previousCid}])` : ''
  const lines: string[] = [
    `${mdHeading(3, headingOffset)} [${node.cid}]${renameNote} ${node.title}${formatCardMetaSuffix(node)}`
  ]

  if (node.body) {
    lines.push(...formatBodyLines(truncateBody(node.body, maxBodyChars), 'section'))
  }
  lines.push(...subCanvasLine(node, '', formatSubMarker))
  lines.push(...linkedFileLine(node, '', baseDir))

  const incoming = edges.filter((e) => e.to === node.id)
  const outgoing = edges.filter((e) => e.from === node.id)
  const parts: string[] = []
  if (incoming.length > 0) {
    parts.push(
      `← ${incoming.map((e) => formatDiffIncidentRef(nodeById.get(e.from)!, e)).join(', ')}`
    )
  }
  if (outgoing.length > 0) {
    parts.push(
      `→ ${outgoing.map((e) => formatDiffIncidentRef(nodeById.get(e.to)!, e)).join(', ')}`
    )
  }
  if (parts.length > 0) lines.push(parts.join(' | '))

  return lines.join('\n')
}

/** Content digest used to decide whether a card changed between two compiles. */
function cardDigest(node: NormalizedNode): string {
  return [
    node.cid,
    node.title,
    node.body,
    node.tag ?? '',
    node.linkedCanvasFile ?? '',
    node.linkedFile ?? '',
    node.aiEditable ? '1' : '0',
    node.subCanvasReadOnly ? '1' : '0'
  ].join('\u0000')
}

function edgeSignature(fromCid: string, toCid: string, label: string): string {
  return `${fromCid}::${toCid}::${label}`
}

interface SingleDocDiffResult {
  sections: string[]
  hasChanges: boolean
  addedCount: number
  updatedCount: number
  removedCount: number
  edgeDeltaCount: number
}

/** A card that changed in place between two documents. */
interface DiffCardChange {
  node: NormalizedNode
  /** CID the card carried in the previous document (only set on CID renames). */
  previousCid?: string
}

function computeSingleDocDiff(
  prevDoc: CanvasDoc,
  nextDoc: CanvasDoc,
  maxBodyChars: number,
  headingOffset: number,
  formatSubMarker: SubMarkerFormatter,
  baseDir?: string
): SingleDocDiffResult {
  const prev = normalizeDoc(prevDoc)
  const next = normalizeDoc(nextDoc)

  const prevById = new Map<string, NormalizedNode>(prev.nodes.map((n) => [n.id, n]))
  const prevByCid = new Map<string, NormalizedNode>(prev.nodes.map((n) => [n.cid, n]))
  const matchedPrev = new Set<NormalizedNode>()
  const added: NormalizedNode[] = []
  const updated: DiffCardChange[] = []

  for (const node of next.nodes) {
    const before = prevById.get(node.id) ?? prevByCid.get(node.cid)
    if (!before) {
      added.push(node)
      continue
    }
    matchedPrev.add(before)
    // A CID renumber on an otherwise identical card still counts as an update:
    // Agents holding the old ID need to learn the card now answers to a new one.
    const renamed = before.cid !== node.cid
    if (renamed || cardDigest(before) !== cardDigest(node)) {
      updated.push(renamed ? { node, previousCid: before.cid } : { node })
    }
  }

  const removed = prev.nodes.filter((n) => !matchedPrev.has(n))

  const prevCidById = new Map<string, string>(prev.nodes.map((n) => [n.id, n.cid]))
  const nextCidById = new Map<string, string>(next.nodes.map((n) => [n.id, n.cid]))
  const prevSignatures = new Set<string>(
    prev.edges.map((e) =>
      edgeSignature(prevCidById.get(e.from)!, prevCidById.get(e.to)!, e.label)
    )
  )
  const nextSignatures = new Set<string>(
    next.edges.map((e) =>
      edgeSignature(nextCidById.get(e.from)!, nextCidById.get(e.to)!, e.label)
    )
  )
  const addedEdges = next.edges.filter(
    (e) =>
      !prevSignatures.has(edgeSignature(nextCidById.get(e.from)!, nextCidById.get(e.to)!, e.label))
  )
  const removedEdges = prev.edges.filter(
    (e) =>
      !nextSignatures.has(edgeSignature(prevCidById.get(e.from)!, prevCidById.get(e.to)!, e.label))
  )

  const edgeDeltaCount = addedEdges.length + removedEdges.length
  const hasChanges =
    added.length > 0 || updated.length > 0 || removed.length > 0 || edgeDeltaCount > 0

  const h2 = mdHeading(2, headingOffset)
  const sections: string[] = []

  if (added.length > 0) {
    sections.push(
      `${h2} Added Cards\n${added
        .map((n) =>
          renderDiffCard(
            n,
            next.edges,
            next.nodeById,
            maxBodyChars,
            headingOffset,
            formatSubMarker,
            undefined,
            baseDir
          )
        )
        .join('\n\n')}`
    )
  }

  if (updated.length > 0) {
    sections.push(
      `${h2} Updated Cards\n${updated
        .map((change) =>
          renderDiffCard(
            change.node,
            next.edges,
            next.nodeById,
            maxBodyChars,
            headingOffset,
            formatSubMarker,
            change.previousCid,
            baseDir
          )
        )
        .join('\n\n')}`
    )
  }

  if (removed.length > 0) {
    sections.push(
      `${h2} Removed Cards\n${removed.map((n) => `- [${n.cid}] ${n.title}`).join('\n')}`
    )
  }

  if (edgeDeltaCount > 0) {
    const edgeLines: string[] = []
    for (const e of addedEdges) {
      const label = e.label ? ` (${e.label})` : ''
      edgeLines.push(`+ [${nextCidById.get(e.from)}] -> [${nextCidById.get(e.to)}]${label}`)
    }
    for (const e of removedEdges) {
      const label = e.label ? ` (${e.label})` : ''
      edgeLines.push(`- [${prevCidById.get(e.from)}] -> [${prevCidById.get(e.to)}]${label}`)
    }
    sections.push(`${h2} Edge Changes\n${edgeLines.join('\n')}`)
  }

  return {
    sections,
    hasChanges,
    addedCount: added.length,
    updatedCount: updated.length,
    removedCount: removed.length,
    edgeDeltaCount
  }
}

interface ReachableSubInfo {
  key: string
  entry: SubCanvasBundleEntry
  parentLabel: string
  depth: number
  ancestors: Set<string>
  readOnly: boolean
}

/**
 * Map sub-canvas key -> CIDs of the current root cards that link to it.
 * Used to anchor `### Sub<n>: <label> (diff)` sections back to their parent card.
 */
function collectRootLinkCids(
  rootDoc: CanvasDoc,
  bundle: SubCanvasBundle
): Map<string, string[]> {
  const result = new Map<string, string[]>()
  const normalized = normalizeDoc(rootDoc)
  for (const node of normalized.nodes) {
    if (!node.linkedCanvasFile) continue
    const targetKey = bundle.refMap[`${bundle.rootKey}::${node.linkedCanvasFile.trim()}`]
    if (!targetKey || targetKey === bundle.rootKey) continue
    const list = result.get(targetKey) ?? []
    if (!list.includes(node.cid)) list.push(node.cid)
    result.set(targetKey, list)
  }
  return result
}

function collectReachableSubCanvases(
  rootDoc: CanvasDoc,
  rootTitle: string,
  bundle: SubCanvasBundle,
  tracker: SubGraphTracker,
  maxDepth: number,
  maxSubs: number
): ReachableSubInfo[] {
  const result: ReachableSubInfo[] = []
  const byKey = new Map<string, ReachableSubInfo>()
  const seen = new Set<string>([bundle.rootKey])
  const queue: {
    key: string
    label: string
    doc: CanvasDoc
    depth: number
    ancestors: Set<string>
  }[] = [
    {
      key: bundle.rootKey,
      label: sanitizeSubLabel(rootTitle) || 'Root',
      doc: rootDoc,
      depth: 0,
      ancestors: new Set([bundle.rootKey])
    }
  ]

  let cursor = 0
  while (cursor < queue.length) {
    const cur = queue[cursor++]
    if (cur.depth >= maxDepth) continue
    const normalized = normalizeDoc(cur.doc)
    for (const node of normalized.nodes) {
      if (!node.linkedCanvasFile) continue
      const targetKey = bundle.refMap[`${cur.key}::${node.linkedCanvasFile.trim()}`]
      if (!targetKey) continue
      const entry = bundle.entries[targetKey]
      if (!entry) continue
      const isRo = node.subCanvasReadOnly === true || entry.doc['x-wb']?.readOnly === true
      const existing = byKey.get(targetKey)
      if (existing) {
        if (isRo) existing.readOnly = true
        continue
      }
      if (seen.has(targetKey) || result.length >= maxSubs) continue
      seen.add(targetKey)
      const nextAncestors = new Set(cur.ancestors)
      nextAncestors.add(targetKey)
      const info: ReachableSubInfo = {
        key: targetKey,
        entry,
        parentLabel: cur.label,
        depth: cur.depth + 1,
        ancestors: nextAncestors,
        readOnly: isRo
      }
      byKey.set(targetKey, info)
      result.push(info)
      queue.push({
        key: targetKey,
        label: tracker.displayLabel(entry),
        doc: entry.doc,
        depth: cur.depth + 1,
        ancestors: nextAncestors
      })
    }
  }

  return result
}

export function compileCanvasDiffToMarkdown(
  prevDoc: CanvasDoc,
  nextDoc: CanvasDoc,
  options: CompileOptions = {}
): CompileDiffResult {
  const maxBodyChars = options.maxBodyChars ?? 1200
  const mode: CompileMode = options.mode ?? 'concise'
  const verbose = mode === 'verbose'
  const title = options.canvasName?.trim() || 'Canvas'
  const maxSubDepth = options.maxSubDepth ?? DEFAULT_MAX_SUB_DEPTH
  const maxSubCanvases = options.maxSubCanvases ?? DEFAULT_MAX_SUB_CANVASES

  const tracker = options.subCanvases
    ? new SubGraphTracker(options.subCanvases, title, maxSubDepth, maxSubCanvases)
    : null

  const rootFormatter = tracker
    ? tracker.createFormatter(
        options.subCanvases!.rootKey,
        sanitizeSubLabel(title) || 'Root',
        0,
        new Set([options.subCanvases!.rootKey])
      )
    : defaultSubMarkerFormatter

  const rootDiff = computeSingleDocDiff(
    prevDoc,
    nextDoc,
    maxBodyChars,
    0,
    rootFormatter,
    options.baseDir
  )

  const subBlocks: string[] = []
  let subCanvasChangedCount = 0

  if (tracker && options.subCanvases) {
    // Root cards that link each sub-canvas, so diff blocks can name their parent card.
    const rootLinkCids = collectRootLinkCids(nextDoc, options.subCanvases)

    // 1. Expand any sub-canvases referenced by added/updated root cards (and their nested subs).
    let idx = 0
    while (idx < tracker.queue.length) {
      const item = tracker.queue[idx++]
      const subFormatter = tracker.createFormatter(
        item.key,
        item.label,
        item.depth,
        item.ancestors
      )
      const subBody = renderDocumentBody(item.entry.doc, {
        maxBodyChars,
        verbose,
        headingOffset: 2,
        formatSubMarker: subFormatter,
        emptyLabel: '(empty)',
        baseDir: options.baseDir
      })
      subBlocks.push(`${tracker.formatHeading(item)}\n${subBody.sections.join('\n\n')}`)
    }

    // 2. Detect edits inside already-linked sub-canvases even when the root card itself didn't change.
    if (options.prevSubCanvases) {
      const reachable = collectReachableSubCanvases(
        nextDoc,
        title,
        options.subCanvases,
        tracker,
        maxSubDepth,
        maxSubCanvases
      )
      for (const info of reachable) {
        if (tracker.hasAssigned(info.key)) continue
        const prevEntry = options.prevSubCanvases.entries[info.key]
        if (!prevEntry) {
          const item = tracker.assignExternal(
            info.key,
            info.entry,
            info.parentLabel,
            info.depth,
            info.ancestors,
            info.readOnly
          )
          if (!item) continue
          subCanvasChangedCount += 1
          // Drain newly assigned item (and any nested subs it links to)
          while (idx < tracker.queue.length) {
            const cur = tracker.queue[idx++]
            const subFormatter = tracker.createFormatter(
              cur.key,
              cur.label,
              cur.depth,
              cur.ancestors
            )
            const subBody = renderDocumentBody(cur.entry.doc, {
              maxBodyChars,
              verbose,
              headingOffset: 2,
              formatSubMarker: subFormatter,
              emptyLabel: '(empty)',
              baseDir: options.baseDir
            })
            const suffix = cur.key === info.key ? '(added)' : undefined
            subBlocks.push(`${tracker.formatHeading(cur, suffix)}\n${subBody.sections.join('\n\n')}`)
          }
          continue
        }

        // Compare prevEntry.doc vs info.entry.doc without pre-assigning an ID unless it actually changed.
        const probeDiff = computeSingleDocDiff(
          prevEntry.doc,
          info.entry.doc,
          maxBodyChars,
          2,
          defaultSubMarkerFormatter,
          options.baseDir
        )
        if (!probeDiff.hasChanges) continue

        const item = tracker.assignExternal(
          info.key,
          info.entry,
          info.parentLabel,
          info.depth,
          info.ancestors,
          info.readOnly
        )
        if (!item) continue
        subCanvasChangedCount += 1
        idx = tracker.queue.length // consume `item` itself as a diff block below
        const subFormatter = tracker.createFormatter(
          item.key,
          item.label,
          item.depth,
          item.ancestors
        )
        const subDiff = computeSingleDocDiff(
          prevEntry.doc,
          info.entry.doc,
          maxBodyChars,
          2,
          subFormatter,
          options.baseDir
        )
        subBlocks.push(
          `${tracker.formatHeading(item, '(diff)', rootLinkCids.get(info.key))}\n${subDiff.sections.join('\n\n')}`
        )

        // Any newly added/updated card inside the sub-canvas that points to a deeper sub gets expanded too.
        while (idx < tracker.queue.length) {
          const nested = tracker.queue[idx++]
          const nestedFormatter = tracker.createFormatter(
            nested.key,
            nested.label,
            nested.depth,
            nested.ancestors
          )
          const nestedBody = renderDocumentBody(nested.entry.doc, {
            maxBodyChars,
            verbose,
            headingOffset: 2,
            formatSubMarker: nestedFormatter,
            emptyLabel: '(empty)',
            baseDir: options.baseDir
          })
          subBlocks.push(`${tracker.formatHeading(nested)}\n${nestedBody.sections.join('\n\n')}`)
        }
      }
    }
  }

  const hasChanges = rootDiff.hasChanges || subCanvasChangedCount > 0
  const rootReadOnlyNotice =
    nextDoc['x-wb']?.readOnly === true ? '\n> Read-only canvas (CLI writes blocked).' : ''

  if (!hasChanges) {
    return {
      markdown: `# ${title} (Incremental Diff)${rootReadOnlyNotice}\n\n(no changes since last feed)\n`,
      hasChanges: false,
      addedCount: 0,
      updatedCount: 0,
      removedCount: 0,
      edgeDeltaCount: 0,
      ...(subCanvasChangedCount > 0 ? { subCanvasChangedCount } : {})
    }
  }

  const summaryParts = [
    `+${rootDiff.addedCount} added`,
    `~${rootDiff.updatedCount} updated`,
    `-${rootDiff.removedCount} removed`,
    `${rootDiff.edgeDeltaCount} edge changes`
  ]
  if (subCanvasChangedCount > 0) {
    summaryParts.push(`${subCanvasChangedCount} sub changes`)
  }

  const lines: string[] = [
    `# ${title} (Incremental Diff)${rootReadOnlyNotice}`,
    `> ${summaryParts.join(' · ')} (refer to full canvas file if broader context is needed)`,
    ...rootDiff.sections
  ]

  if (subBlocks.length > 0) {
    lines.push(`## Sub\n\n${subBlocks.join('\n\n')}`)
  }

  return {
    markdown: lines.join('\n\n') + '\n',
    hasChanges: true,
    addedCount: rootDiff.addedCount,
    updatedCount: rootDiff.updatedCount,
    removedCount: rootDiff.removedCount,
    edgeDeltaCount: rootDiff.edgeDeltaCount,
    ...(subCanvasChangedCount > 0 ? { subCanvasChangedCount } : {})
  }
}
