import {
  CanvasDoc,
  CanvasEdgeRaw,
  CanvasNodeRaw,
  CompileMode,
  CompileResult,
  LEGACY_KIND_LABEL,
  allocateNextCid,
  compareCardCid,
  extractNodeTitleAndBody,
  normalizeCardCid
} from './types'

interface NormalizedNode {
  id: string
  cid: string
  title: string
  body: string
  tag?: string
}

interface NormalizedEdge {
  id: string
  from: string
  to: string
  label: string
}

function resolveEdgeLabel(e: CanvasEdgeRaw): string {
  const rawLabel = (e.label ?? '').trim()
  if (rawLabel) return rawLabel
  const legacyKind = e['x-wb']?.kind
  if (legacyKind && LEGACY_KIND_LABEL[legacyKind]) {
    return LEGACY_KIND_LABEL[legacyKind]
  }
  return ''
}

function normalizeDoc(doc: CanvasDoc): {
  nodes: NormalizedNode[]
  nodeById: Map<string, NormalizedNode>
  edges: NormalizedEdge[]
} {
  const rawCards: CanvasNodeRaw[] = (doc.nodes ?? []).filter((n) => n.type !== 'group')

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
    const fallbackTitle =
      title ||
      (n.type === 'file' && n.file ? n.file : '') ||
      (n.type === 'link' && n.url ? n.url : '') ||
      '(未命名卡片)'

    return {
      id: n.id,
      cid,
      title: fallbackTitle,
      body: body.trim(),
      tag: n['x-wb']?.tag?.trim() || undefined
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
  return `${body.slice(0, maxChars).trimEnd()}…（省略${omitted}字）`
}

function indentMultiline(text: string, prefix: string): string {
  return text
    .split('\n')
    .map((line) => `${prefix}${line}`)
    .join('\n')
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
  maxBodyChars: number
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
    const tagSuffix = node.tag ? ` #${node.tag}` : ''
    lines.push(`${indent}- ${relPrefix}[${node.cid}] ${node.title}${tagSuffix}`)
    if (node.body) {
      lines.push(indentMultiline(truncateBody(node.body, maxBodyChars), `${indent}  `))
    }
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
      lines.push(`  subgraph G${idx + 1}["脉络 ${idx + 1}"]`)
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
        if (isCycle) notes.push('环路回边')
        const arrow = notes.length > 0 ? `-->|${notes.join('；')}|` : '-->'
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
  if (isCycle) notes.push('环路回边')
  return notes.length > 0 ? `${base}（${notes.join('；')}）` : base
}

function renderDagCardSections(
  components: ComponentGraph[],
  nodeById: Map<string, NormalizedNode>,
  maxBodyChars: number,
  verbose: boolean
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
      compLines.push(`### 脉络 ${idx + 1}`)
    }

    const headingPrefix = multi ? '####' : '###'
    for (const node of ordered) {
      const tagSuffix = node.tag ? ` #${node.tag}` : ''
      const cardLines: string[] = [`${headingPrefix} [${node.cid}] ${node.title}${tagSuffix}`]

      // Incident edge encoding (Talk like a Graph): localize immediate 1-hop neighborhood next to the card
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

      if (node.body) {
        cardLines.push(truncateBody(node.body, maxBodyChars))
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
}

export function compileCanvasToMarkdown(
  doc: CanvasDoc,
  options: CompileOptions = {}
): CompileResult {
  const maxBodyChars = options.maxBodyChars ?? 1200
  const mode: CompileMode = options.mode ?? 'concise'
  const verbose = mode === 'verbose'
  const { nodes, nodeById, edges } = normalizeDoc(doc)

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

  const title = options.canvasName?.trim() || '画布'
  const sections: string[] = []

  if (verbose) {
    const topoLabel =
      topology === 'dag' ? '图拓扑（含并行/汇聚）' : topology === 'tree' ? '树状大纲' : '空白'
    sections.push(
      `# ${title}\n> ${nodes.length} 张卡片 · ${edges.length} 条关系 · ${components.length} 组脉络 · ${topoLabel}`
    )
  } else {
    sections.push(`# ${title}`)
  }

  if (components.length > 0) {
    if (allPureTrees) {
      if (components.length === 1) {
        sections.push(renderPureTreeComponent(components[0], nodeById, maxBodyChars))
      } else {
        components.forEach((comp, idx) => {
          sections.push(
            `## 脉络 ${idx + 1}\n${renderPureTreeComponent(comp, nodeById, maxBodyChars)}`
          )
        })
      }
      if (verbose && edges.length > 0) {
        const relLines = edges.map((e) => {
          const f = nodeById.get(e.from)!
          const t = nodeById.get(e.to)!
          const suffix = e.label ? `：${e.label}` : ''
          return `- [${f.cid}] ${f.title} → [${t.cid}] ${t.title}${suffix}`
        })
        sections.push(`## 关系\n${relLines.join('\n')}`)
      }
    } else {
      // Adaptive DAG / parallel-branch mode: Mermaid topology header + layered cards with incident neighborhood
      sections.push(`## 结构总览\n${renderMermaidOverview(components, nodeById)}`)
      sections.push(
        `## 卡片内容\n${renderDagCardSections(components, nodeById, maxBodyChars, verbose)}`
      )
    }
  }

  if (isolatedNodes.length > 0) {
    const isoLines: string[] = []
    for (const node of isolatedNodes) {
      const tag = node.tag ? ` #${node.tag}` : ''
      isoLines.push(`- [${node.cid}] ${node.title}${tag}`)
      if (node.body) {
        isoLines.push(indentMultiline(truncateBody(node.body, maxBodyChars), '  '))
      }
    }
    sections.push(`## 未连接\n${isoLines.join('\n')}`)
  }

  if (nodes.length === 0) {
    sections.push('（空白画布）')
  }

  return {
    markdown: sections.join('\n\n') + '\n',
    cardCount: nodes.length,
    edgeCount: edges.length,
    isolatedCount: isolatedNodes.length,
    cycleEdgeCount: totalCycleEdges,
    componentCount: components.length,
    topology
  }
}
