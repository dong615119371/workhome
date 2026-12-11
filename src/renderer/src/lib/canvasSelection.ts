import {
  allocateNextCid,
  parseCardCid,
  type CanvasDoc,
  type CardColorPreset,
  type EdgeColorPreset,
  type EdgeStrokePattern
} from '@shared/types'
import { flowToRawDoc } from '../store/canvasCodec'
import type { WorkbenchEdge, WorkbenchNode } from '../store/types'

/**
 * Pure selection-clipboard and extract-to-subcanvas helpers.
 *
 * These functions operate only on in-memory ReactFlow nodes/edges and never
 * touch the filesystem, DOM, or Electron APIs, so they are safe to call from
 * the renderer store and trivial to unit-test.
 */

export interface CanvasClipboardCard {
  /** Original node id, used to remap internal edges on paste. */
  sourceId: string
  cidPrefix: string
  /** Offset from the selection bounding-box top-left. */
  relX: number
  relY: number
  width: number
  height: number
  title: string
  body: string
  tag?: string
  colorPreset: CardColorPreset
  collapsed?: boolean
  linkedCanvasFile?: string
  rawNodeType?: 'file' | 'link'
  rawFile?: string
  rawUrl?: string
}

export interface CanvasClipboardEdge {
  fromSourceId: string
  toSourceId: string
  sourceHandle?: string | null
  targetHandle?: string | null
  label: string
  colorPreset?: EdgeColorPreset
  strokePattern?: EdgeStrokePattern
}

export interface CanvasClipboardPayload {
  cards: CanvasClipboardCard[]
  edges: CanvasClipboardEdge[]
  /** Bounding box of the copied selection. */
  width: number
  height: number
}

export interface SelectionExtractionAnalysis {
  selectedCount: number
  internalEdgeCount: number
  externalEdgeCount: number
  /** Distinct outside nodes connected to the selection. */
  externalNeighborCount: number
  center: { x: number; y: number }
  bounds: { minX: number; minY: number; width: number; height: number }
  /**
   * Preferred sub-canvas name: title of a selected node receiving an
   * incoming external edge, else the first selected node with a non-empty
   * title, else `''`.
   */
  suggestedName: string
}

const DEFAULT_NODE_WIDTH = 260
const DEFAULT_NODE_HEIGHT = 130

function nodeWidth(node: WorkbenchNode): number {
  return Math.round(node.measured?.width ?? node.width ?? DEFAULT_NODE_WIDTH)
}

function nodeHeight(node: WorkbenchNode): number {
  return Math.round(node.measured?.height ?? node.height ?? DEFAULT_NODE_HEIGHT)
}

interface SelectionBounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
  width: number
  height: number
  center: { x: number; y: number }
}

function computeBounds(selectedNodes: WorkbenchNode[]): SelectionBounds {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const node of selectedNodes) {
    const x = node.position.x
    const y = node.position.y
    if (x < minX) minX = x
    if (y < minY) minY = y
    const right = x + nodeWidth(node)
    const bottom = y + nodeHeight(node)
    if (right > maxX) maxX = right
    if (bottom > maxY) maxY = bottom
  }
  const width = maxX - minX
  const height = maxY - minY
  return {
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
    center: { x: minX + width / 2, y: minY + height / 2 }
  }
}

/** Selected nodes in deterministic (input-array) order. */
function collectSelectedNodes(
  nodes: WorkbenchNode[],
  selectedIds: Iterable<string>
): WorkbenchNode[] {
  const wanted = new Set(selectedIds)
  if (wanted.size === 0) return []
  return nodes.filter((node) => wanted.has(node.id))
}

function nextCidAfter(nodes: WorkbenchNode[]): number {
  let maxCNum = 0
  for (const node of nodes) {
    const parsed = parseCardCid(node.data.cid)
    if (parsed && parsed.prefix === 'C' && parsed.num > maxCNum) {
      maxCNum = parsed.num
    }
  }
  return maxCNum + 1
}

let defaultIdCounter = 0

function createDefaultId(usedIds: Set<string>): string {
  let id: string
  do {
    defaultIdCounter += 1
    id = `n-${Date.now().toString(36)}-${defaultIdCounter.toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  } while (usedIds.has(id))
  usedIds.add(id)
  return id
}

export function buildClipboardFromSelection(
  nodes: WorkbenchNode[],
  edges: WorkbenchEdge[],
  selectedIds: Iterable<string>
): CanvasClipboardPayload | null {
  const selectedNodes = collectSelectedNodes(nodes, selectedIds)
  if (selectedNodes.length === 0) return null

  const bounds = computeBounds(selectedNodes)
  const selectedSet = new Set(selectedNodes.map((node) => node.id))

  const cards: CanvasClipboardCard[] = selectedNodes.map((node) => {
    const parsed = parseCardCid(node.data.cid)
    return {
      sourceId: node.id,
      cidPrefix: parsed?.prefix ?? 'C',
      relX: node.position.x - bounds.minX,
      relY: node.position.y - bounds.minY,
      width: nodeWidth(node),
      height: nodeHeight(node),
      title: node.data.title ?? '',
      body: node.data.body ?? '',
      ...(node.data.tag !== undefined ? { tag: node.data.tag } : {}),
      colorPreset: node.data.colorPreset ?? 'none',
      ...(node.data.collapsed !== undefined ? { collapsed: node.data.collapsed } : {}),
      ...(node.data.linkedCanvasFile
        ? { linkedCanvasFile: node.data.linkedCanvasFile }
        : {}),
      ...(node.data.rawNodeType ? { rawNodeType: node.data.rawNodeType } : {}),
      ...(node.data.rawFile ? { rawFile: node.data.rawFile } : {}),
      ...(node.data.rawUrl ? { rawUrl: node.data.rawUrl } : {})
    }
  })

  const clipEdges: CanvasClipboardEdge[] = []
  for (const edge of edges) {
    if (!selectedSet.has(edge.source) || !selectedSet.has(edge.target)) continue
    clipEdges.push({
      fromSourceId: edge.source,
      toSourceId: edge.target,
      sourceHandle: edge.sourceHandle ?? null,
      targetHandle: edge.targetHandle ?? null,
      label: edge.data?.label ?? '',
      ...(edge.data?.colorPreset ? { colorPreset: edge.data.colorPreset } : {}),
      ...(edge.data?.strokePattern ? { strokePattern: edge.data.strokePattern } : {})
    })
  }

  return { cards, edges: clipEdges, width: bounds.width, height: bounds.height }
}

export function instantiateClipboard(
  clip: CanvasClipboardPayload,
  existingNodes: WorkbenchNode[],
  anchor: { x: number; y: number },
  idFactory?: () => string
): { nodes: WorkbenchNode[]; edges: WorkbenchEdge[]; nextCCid: number } {
  const usedIds = new Set(existingNodes.map((node) => node.id))
  const makeId = (): string => {
    if (idFactory) {
      const id = idFactory()
      usedIds.add(id)
      return id
    }
    return createDefaultId(usedIds)
  }

  // Track every CID already present plus every CID allocated during this
  // paste so multiple copied cards can never collide with existing nodes
  // or with each other.
  const usedCids: string[] = existingNodes.map((node) => node.data.cid)

  const idBySourceId = new Map<string, string>()
  const newNodes: WorkbenchNode[] = []
  let maxNewCNum = 0

  for (const card of clip.cards) {
    const cid = allocateNextCid(usedCids, card.cidPrefix)
    usedCids.push(cid)
    const parsed = parseCardCid(cid)
    if (parsed && parsed.prefix === 'C' && parsed.num > maxNewCNum) {
      maxNewCNum = parsed.num
    }

    const newId = makeId()
    idBySourceId.set(card.sourceId, newId)

    newNodes.push({
      id: newId,
      type: 'card',
      position: {
        x: Math.round(anchor.x + card.relX),
        y: Math.round(anchor.y + card.relY)
      },
      width: Math.round(card.width),
      height: Math.round(card.height),
      selected: true,
      data: {
        cid,
        title: card.title,
        body: card.body,
        ...(card.tag !== undefined ? { tag: card.tag } : {}),
        colorPreset: card.colorPreset ?? 'none',
        collapsed: card.collapsed ?? false,
        autoFocusTitle: false,
        ...(card.linkedCanvasFile ? { linkedCanvasFile: card.linkedCanvasFile } : {}),
        ...(card.rawNodeType ? { rawNodeType: card.rawNodeType } : {}),
        ...(card.rawFile ? { rawFile: card.rawFile } : {}),
        ...(card.rawUrl ? { rawUrl: card.rawUrl } : {})
      }
    })
  }

  const newEdges: WorkbenchEdge[] = []
  for (const edge of clip.edges) {
    const source = idBySourceId.get(edge.fromSourceId)
    const target = idBySourceId.get(edge.toSourceId)
    if (!source || !target) continue
    newEdges.push({
      id: makeId(),
      source,
      target,
      sourceHandle: edge.sourceHandle ?? null,
      targetHandle: edge.targetHandle ?? null,
      type: 'semantic',
      selected: false,
      data: {
        label: edge.label ?? '',
        ...(edge.colorPreset ? { colorPreset: edge.colorPreset } : {}),
        ...(edge.strokePattern ? { strokePattern: edge.strokePattern } : {}),
        isNew: false
      }
    })
  }

  return {
    nodes: newNodes,
    edges: newEdges,
    nextCCid: maxNewCNum > 0 ? maxNewCNum + 1 : 1
  }
}

export function analyzeSelectionExtraction(
  nodes: WorkbenchNode[],
  edges: WorkbenchEdge[],
  selectedIds: Iterable<string>
): SelectionExtractionAnalysis | null {
  const selectedNodes = collectSelectedNodes(nodes, selectedIds)
  if (selectedNodes.length === 0) return null

  const bounds = computeBounds(selectedNodes)
  const selectedSet = new Set(selectedNodes.map((node) => node.id))
  const nodeById = new Map(nodes.map((node) => [node.id, node]))

  let internalEdgeCount = 0
  let externalEdgeCount = 0
  const externalNeighbors = new Set<string>()
  const incomingExternalTargets: string[] = []

  for (const edge of edges) {
    const sourceInside = selectedSet.has(edge.source)
    const targetInside = selectedSet.has(edge.target)
    if (sourceInside && targetInside) {
      internalEdgeCount += 1
    } else if (sourceInside !== targetInside) {
      externalEdgeCount += 1
      const outsideId = sourceInside ? edge.target : edge.source
      externalNeighbors.add(outsideId)
      if (!sourceInside && targetInside) {
        incomingExternalTargets.push(edge.target)
      }
    }
  }

  let suggestedName = ''
  for (const targetId of incomingExternalTargets) {
    const title = nodeById.get(targetId)?.data.title ?? ''
    if (title.trim()) {
      suggestedName = title
      break
    }
  }
  if (!suggestedName) {
    for (const node of selectedNodes) {
      const title = node.data.title ?? ''
      if (title.trim()) {
        suggestedName = title
        break
      }
    }
  }

  return {
    selectedCount: selectedNodes.length,
    internalEdgeCount,
    externalEdgeCount,
    externalNeighborCount: externalNeighbors.size,
    center: bounds.center,
    bounds: {
      minX: bounds.minX,
      minY: bounds.minY,
      width: bounds.width,
      height: bounds.height
    },
    suggestedName
  }
}

export function buildExtractedSubCanvas(params: {
  nodes: WorkbenchNode[]
  edges: WorkbenchEdge[]
  selectedIds: Iterable<string>
  subCanvasFileName: string
  subCanvasTitle: string
  portalNodeId?: string
}): {
  subDoc: CanvasDoc
  remainingNodes: WorkbenchNode[]
  remainingEdges: WorkbenchEdge[]
  portalNode: WorkbenchNode
  nextCCid: number
} | null {
  const { nodes, edges, selectedIds, subCanvasFileName, subCanvasTitle, portalNodeId } = params

  const selectedNodes = collectSelectedNodes(nodes, selectedIds)
  if (selectedNodes.length === 0) return null

  const bounds = computeBounds(selectedNodes)
  const selectedSet = new Set(selectedNodes.map((node) => node.id))

  // Sub-canvas document: selected cards shifted so the selection top-left
  // sits cleanly at (80, 80), keeping only internal edges.
  const shiftedSelectedNodes: WorkbenchNode[] = selectedNodes.map((node) => ({
    ...node,
    position: {
      x: Math.round(80 + (node.position.x - bounds.minX)),
      y: Math.round(80 + (node.position.y - bounds.minY))
    },
    selected: false
  }))
  const internalEdges = edges.filter(
    (edge) => selectedSet.has(edge.source) && selectedSet.has(edge.target)
  )
  const subDoc = flowToRawDoc(
    shiftedSelectedNodes,
    internalEdges,
    nextCidAfter(selectedNodes)
  )

  const remainingNodes = nodes.filter((node) => !selectedSet.has(node.id))

  const usedIds = new Set(nodes.map((node) => node.id))
  const portalId = portalNodeId ?? createDefaultId(usedIds)
  usedIds.add(portalId)

  const portalCid = allocateNextCid(
    remainingNodes.map((node) => node.data.cid),
    'C'
  )
  const portalNode: WorkbenchNode = {
    id: portalId,
    type: 'card',
    position: {
      x: Math.round(bounds.center.x - 260 / 2),
      y: Math.round(bounds.center.y - 130 / 2)
    },
    width: 260,
    height: 130,
    selected: true,
    data: {
      cid: portalCid,
      title: subCanvasTitle,
      body: '',
      colorPreset: 'none',
      collapsed: false,
      autoFocusTitle: false,
      linkedCanvasFile: subCanvasFileName
    }
  }

  // Remaining graph: untouched outside-to-outside edges stay intact, and
  // every boundary edge is rewired onto the portal card. The outside
  // handle is preserved; the inside handle is cleared so edge routing can
  // pick a clean side on the portal. Identical (source, target, label)
  // rewired edges are deduplicated so multi-edge merges stay clean.
  const remainingEdges: WorkbenchEdge[] = []
  const usedEdgeIds = new Set<string>()
  for (const edge of edges) {
    if (!selectedSet.has(edge.source) && !selectedSet.has(edge.target)) {
      remainingEdges.push(edge)
      usedEdgeIds.add(edge.id)
    }
  }

  const seenBoundaryKeys = new Set<string>()
  for (const edge of edges) {
    const sourceInside = selectedSet.has(edge.source)
    const targetInside = selectedSet.has(edge.target)
    if (sourceInside === targetInside) continue

    const source = sourceInside ? portalId : edge.source
    const target = targetInside ? portalId : edge.target
    const label = edge.data?.label ?? ''
    const boundaryKey = JSON.stringify([source, target, label])
    if (seenBoundaryKeys.has(boundaryKey)) continue
    seenBoundaryKeys.add(boundaryKey)

    let rewiredId = edge.id
    if (usedEdgeIds.has(rewiredId)) {
      rewiredId = createDefaultId(usedIds)
      // Edge ids share the `n-` factory namespace only as a uniqueness
      // fallback; keep looping until the id is free among edges too.
      while (usedEdgeIds.has(rewiredId)) {
        rewiredId = createDefaultId(usedIds)
      }
    }
    usedEdgeIds.add(rewiredId)

    remainingEdges.push({
      id: rewiredId,
      source,
      target,
      // Preserve the outside handle; clear the inside (portal) handle.
      sourceHandle: sourceInside ? null : (edge.sourceHandle ?? null),
      targetHandle: targetInside ? null : (edge.targetHandle ?? null),
      type: 'semantic',
      selected: false,
      data: {
        label,
        ...(edge.data?.colorPreset ? { colorPreset: edge.data.colorPreset } : {}),
        ...(edge.data?.strokePattern ? { strokePattern: edge.data.strokePattern } : {}),
        isNew: false
      }
    })
  }

  const nextCCid = nextCidAfter([...remainingNodes, portalNode])

  return { subDoc, remainingNodes, remainingEdges, portalNode, nextCCid }
}
