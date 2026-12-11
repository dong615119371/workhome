import { compareCardCid } from '../types'
import { ComponentGraph, NormalizedEdge, NormalizedNode } from './types'

export function splitConnectedComponents(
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
export function orderNodesLayered(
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
