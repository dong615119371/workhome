import {
  CanvasDoc,
  CompileMode,
  CompileResult,
  SubCanvasBundle,
  SubCanvasBundleEntry
} from '../types'
import {
  CompileOptions,
  ComponentGraph,
  DEFAULT_MAX_SUB_CANVASES,
  DEFAULT_MAX_SUB_DEPTH,
  INLINE_BODY_MAX_CHARS,
  NormalizedEdge,
  NormalizedNode,
  QueuedSubGraph,
  RenderedBodyResult,
  SubMarkerFormatter
} from './types'
import {
  defaultSubMarkerFormatter,
  formatCardMetaSuffix,
  formatSubStem,
  linkedFileLine,
  normalizeDoc,
  sanitizeSubLabel,
  stripCanvasExtension,
  subCanvasLine
} from './normalize'
import { orderNodesLayered, splitConnectedComponents } from './topology'

export function truncateBody(body: string, maxChars: number): string {
  if (maxChars <= 0 || body.length <= maxChars) return body
  const omitted = body.length - maxChars
  return `${body.slice(0, maxChars).trimEnd()}… (truncated ${omitted} chars)`
}

export function mdHeading(baseLevel: number, offset: number): string {
  return '#'.repeat(Math.min(6, baseLevel + offset))
}

export class SubGraphTracker {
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
export function formatBodyLines(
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

export function renderDocumentBody(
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
