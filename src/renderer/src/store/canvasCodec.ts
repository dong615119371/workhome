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

function fileNameTitle(file: string, stripExtension = false): string {
  const base = file.split(/[\\/]/).pop() ?? file
  return stripExtension ? base.replace(/\.[^./\\]+$/, '') : base
}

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
    const linkedCanvasFile =
      n.type === 'file' && n.file && /\.canvas$/i.test(n.file) ? n.file : undefined
    const rawFile =
      n.type === 'file' && n.file && n.file !== linkedCanvasFile ? n.file : undefined
    const rawUrl = n.type === 'link' ? n.url : undefined
    // Preserve non-.canvas Obsidian file & link nodes instead of flattening
    // them into plain text (data safety for interoperability).
    const fallbackTitle = linkedCanvasFile
      ? fileNameTitle(linkedCanvasFile, true)
      : rawFile
        ? fileNameTitle(rawFile)
        : (rawUrl ?? '')
    return {
      id: n.id,
      type: 'card',
      position: { x: Math.round(n.x ?? 0), y: Math.round(n.y ?? 0) },
      width: Math.max(180, Math.round(n.width ?? 260)),
      height: Math.max(88, Math.round(n.height ?? 130)),
      data: {
        cid,
        title: title || fallbackTitle,
        body,
        tag: n['x-wb']?.tag,
        colorPreset: n['x-wb']?.colorPreset ?? 'none',
        collapsed: n['x-wb']?.collapsed ?? false,
        ...(linkedCanvasFile ? { linkedCanvasFile } : {}),
        ...(rawFile ? { rawNodeType: 'file' as const, rawFile } : {}),
        ...(rawUrl ? { rawNodeType: 'link' as const, rawUrl } : {})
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
    const linkedCanvasFile = n.data.linkedCanvasFile
    const rawFile = n.data.rawNodeType === 'file' ? n.data.rawFile : undefined
    const rawUrl = n.data.rawNodeType === 'link' ? n.data.rawUrl : undefined
    let nodeType: CanvasNodeRaw['type'] = 'text'
    let file: string | undefined
    let url: string | undefined
    let text: string | undefined
    if (linkedCanvasFile) {
      nodeType = 'file'
      file = linkedCanvasFile
    } else if (rawFile) {
      nodeType = 'file'
      file = rawFile
    } else if (rawUrl) {
      nodeType = 'link'
      url = rawUrl
    } else {
      text = serializeNodeMarkdownText(n.data.title, n.data.body)
    }
    return {
      id: n.id,
      type: nodeType,
      ...(file ? { file } : {}),
      ...(url ? { url } : {}),
      x: Math.round(n.position.x),
      y: Math.round(n.position.y),
      width: w,
      height: h,
      ...(text !== undefined ? { text } : {}),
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
