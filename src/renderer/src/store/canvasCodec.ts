import { handleIdToSide, sideToHandleId } from '@shared/edgeRouter'
import {
  LEGACY_KIND_LABEL,
  allocateNextCid,
  extractNodeTitleAndBody,
  normalizeCardCid,
  parseCardCid,
  serializeNodeMarkdownText,
  type CanvasDoc,
  type CanvasEdgeRaw,
  type CanvasNodeRaw
} from '@shared/types'
import type { GraphSnapshot, WorkbenchEdge, WorkbenchNode } from './types'

export function cloneSnapshot(nodes: WorkbenchNode[], edges: WorkbenchEdge[]): GraphSnapshot {
  return {
    nodes: nodes.map((n) => ({
      ...n,
      position: { ...n.position },
      data: { ...n.data, autoFocusTitle: false }
    })),
    edges: edges.map((e) => ({
      ...e,
      data: e.data ? { ...e.data, isNew: false } : { label: '' }
    }))
  }
}

export function rawDocToFlow(doc: CanvasDoc): {
  nodes: WorkbenchNode[]
  edges: WorkbenchEdge[]
  nextCid: number
} {
  const rawNodes = (doc.nodes ?? []).filter((n) => n.type !== 'group')
  const usedCids = new Set<string>()
  let maxCNum = 0

  const nodes: WorkbenchNode[] = rawNodes.map((n) => {
    const norm = normalizeCardCid(n['x-wb']?.cid)
    let cid: string
    if (norm && !usedCids.has(norm)) {
      cid = norm
    } else {
      cid = allocateNextCid(usedCids, 'C')
    }
    usedCids.add(cid)
    const parsed = parseCardCid(cid)
    if (parsed && parsed.prefix === 'C' && parsed.num > maxCNum) {
      maxCNum = parsed.num
    }

    const { title, body } = extractNodeTitleAndBody(n)
    return {
      id: n.id,
      type: 'card',
      position: { x: Math.round(n.x ?? 0), y: Math.round(n.y ?? 0) },
      width: Math.max(180, Math.round(n.width ?? 260)),
      height: Math.max(88, Math.round(n.height ?? 130)),
      data: {
        cid,
        title,
        body,
        tag: n['x-wb']?.tag,
        colorPreset: n['x-wb']?.colorPreset ?? 'none',
        collapsed: n['x-wb']?.collapsed ?? false
      }
    }
  })

  const alloc = Math.max(doc['x-wb']?.nextCid ?? 1, maxCNum + 1)

  const nodeIds = new Set(nodes.map((n) => n.id))
  const edges: WorkbenchEdge[] = (doc.edges ?? [])
    .filter((e) => nodeIds.has(e.fromNode) && nodeIds.has(e.toNode))
    .map((e) => {
      const legacyKind = e['x-wb']?.kind
      const fallbackLabel = legacyKind ? LEGACY_KIND_LABEL[legacyKind] ?? '' : ''
      return {
        id: e.id,
        source: e.fromNode,
        target: e.toNode,
        sourceHandle: sideToHandleId(e.fromSide),
        targetHandle: sideToHandleId(e.toSide),
        type: 'semantic',
        data: {
          label: e.label ?? fallbackLabel,
          colorPreset: e['x-wb']?.colorPreset ?? 'default',
          strokePattern: e['x-wb']?.strokePattern ?? 'solid'
        }
      }
    })

  return { nodes, edges, nextCid: alloc }
}

export function flowToRawDoc(
  nodes: WorkbenchNode[],
  edges: WorkbenchEdge[],
  nextCid: number
): CanvasDoc {
  const rawNodes: CanvasNodeRaw[] = nodes.map((n) => {
    const w = Math.round(n.measured?.width ?? n.width ?? 260)
    const h = Math.round(n.measured?.height ?? n.height ?? 130)
    return {
      id: n.id,
      type: 'text',
      x: Math.round(n.position.x),
      y: Math.round(n.position.y),
      width: w,
      height: h,
      text: serializeNodeMarkdownText(n.data.title, n.data.body),
      'x-wb': {
        cid: n.data.cid,
        title: n.data.title,
        body: n.data.body,
        tag: n.data.tag,
        colorPreset: n.data.colorPreset,
        collapsed: n.data.collapsed
      }
    }
  })

  const rawEdges: CanvasEdgeRaw[] = edges.map((e) => {
    const colorPreset = e.data?.colorPreset
    const strokePattern = e.data?.strokePattern
    const hasWbExt =
      (colorPreset && colorPreset !== 'default') ||
      (strokePattern && strokePattern !== 'solid')
    return {
      id: e.id,
      fromNode: e.source,
      fromSide: handleIdToSide(e.sourceHandle),
      toNode: e.target,
      toSide: handleIdToSide(e.targetHandle),
      fromEnd: 'none',
      toEnd: 'arrow',
      label: e.data?.label || undefined,
      ...(hasWbExt
        ? {
            'x-wb': {
              colorPreset: colorPreset && colorPreset !== 'default' ? colorPreset : undefined,
              strokePattern:
                strokePattern && strokePattern !== 'solid' ? strokePattern : undefined
            }
          }
        : {})
    }
  })

  return {
    'x-wb': {
      version: 1,
      nextCid
    },
    nodes: rawNodes,
    edges: rawEdges
  }
}
