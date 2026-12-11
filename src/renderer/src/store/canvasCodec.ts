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
  readOnly: boolean
} {
  const allRaw = doc.nodes ?? []
  const rawGroups = allRaw.filter((n) => n.type === 'group')
  const rawNodes = allRaw.filter((n) => n.type !== 'group')
  const usedCids = new Set<string>()
  let maxCNum = 0

  const groupNodes: WorkbenchNode[] = rawGroups.map((g) => {
    const locked = g['x-wb']?.locked === true
    return {
      id: g.id,
      type: 'group',
      zIndex: -1,
      position: { x: Math.round(g.x ?? 0), y: Math.round(g.y ?? 0) },
      width: Math.max(200, Math.round(g.width ?? 420)),
      height: Math.max(140, Math.round(g.height ?? 280)),
      draggable: !locked,
      deletable: !locked,
      data: {
        cid: '',
        title: g.label ?? g['x-wb']?.title ?? '',
        body: '',
        colorPreset: g['x-wb']?.colorPreset ?? 'stone',
        ...(locked ? { locked: true } : {})
      }
    }
  })

  const cardNodes: WorkbenchNode[] = rawNodes.map((n) => {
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
    const locked = n['x-wb']?.locked === true
    const aiEditable = n['x-wb']?.aiEditable === true
    const subCanvasReadOnly = n['x-wb']?.subCanvasReadOnly === true
    return {
      id: n.id,
      type: 'card',
      position: { x: Math.round(n.x ?? 0), y: Math.round(n.y ?? 0) },
      width: Math.max(180, Math.round(n.width ?? 260)),
      height: Math.max(88, Math.round(n.height ?? 130)),
      draggable: !locked,
      deletable: !locked,
      data: {
        cid,
        title: title || fallbackTitle,
        body,
        tag: n['x-wb']?.tag,
        colorPreset: n['x-wb']?.colorPreset ?? 'none',
        collapsed: n['x-wb']?.collapsed ?? false,
        ...(linkedCanvasFile ? { linkedCanvasFile } : {}),
        ...(rawFile ? { rawNodeType: 'file' as const, rawFile } : {}),
        ...(rawUrl ? { rawNodeType: 'link' as const, rawUrl } : {}),
        ...(aiEditable ? { aiEditable: true } : {}),
        ...(locked ? { locked: true } : {}),
        ...(subCanvasReadOnly ? { subCanvasReadOnly: true } : {})
      }
    }
  })

  const alloc = Math.max(doc['x-wb']?.nextCid ?? 1, maxCNum + 1)

  // Groups render behind cards; edges only connect card nodes (never groups)
  const nodes: WorkbenchNode[] = [...groupNodes, ...cardNodes]
  const cardIds = new Set(cardNodes.map((n) => n.id))
  const edges: WorkbenchEdge[] = (doc.edges ?? [])
    .filter((e) => cardIds.has(e.fromNode) && cardIds.has(e.toNode))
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

  return { nodes, edges, nextCid: alloc, readOnly: doc['x-wb']?.readOnly === true }
}

export function flowToRawDoc(
  nodes: WorkbenchNode[],
  edges: WorkbenchEdge[],
  nextCid: number,
  opts?: { readOnly?: boolean }
): CanvasDoc {
  const rawNodes: CanvasNodeRaw[] = nodes.map((n) => {
    if (n.type === 'group') {
      const w = Math.round(n.measured?.width ?? n.width ?? 420)
      const h = Math.round(n.measured?.height ?? n.height ?? 280)
      const label = n.data.title?.trim() ?? ''
      return {
        id: n.id,
        type: 'group',
        ...(label ? { label } : {}),
        x: Math.round(n.position.x),
        y: Math.round(n.position.y),
        width: w,
        height: h,
        'x-wb': {
          cid: '',
          title: label,
          colorPreset: n.data.colorPreset,
          ...(n.data.locked ? { locked: true } : {})
        }
      }
    }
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
        collapsed: n.data.collapsed,
        ...(n.data.aiEditable ? { aiEditable: true } : {}),
        ...(n.data.locked ? { locked: true } : {}),
        ...(n.data.subCanvasReadOnly ? { subCanvasReadOnly: true } : {})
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
      nextCid,
      ...(opts?.readOnly ? { readOnly: true } : {})
    },
    nodes: rawNodes,
    edges: rawEdges
  }
}
