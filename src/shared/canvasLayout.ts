import type { CanvasNodeRaw, CanvasSide } from './types'

export type LayoutDirection = 'lr' | 'tb' | 'grid'

export interface RectBox {
  x: number
  y: number
  width: number
  height: number
}

export interface CanvasBounds {
  empty: boolean
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export interface LayoutCardInput {
  key: string
  title: string
  body?: string
  collapsed?: boolean
  width?: number
  height?: number
  x?: number
  y?: number
}

export interface LayoutEdgeInput {
  fromKey: string
  toKey: string
}

const MIN_WIDTH = 180
const MIN_HEIGHT = 88

function visualColumns(line: string): number {
  let cols = 0
  for (const ch of line) {
    // Count CJK / fullwidth chars as 2 columns for realistic card wrapping estimates
    cols += ch.charCodeAt(0) > 0x7f ? 2 : 1
  }
  return cols
}

export function estimateCardSize(
  title: string,
  body = '',
  collapsed = false,
  override?: { width?: number; height?: number }
): { width: number; height: number } {
  const cleanTitle = title.trim()
  const cleanBody = body.trim()
  const titleCols = visualColumns(cleanTitle)
  const bodyLines = cleanBody ? cleanBody.replace(/\r\n/g, '\n').split('\n') : []
  const maxBodyCols = bodyLines.reduce((m, l) => Math.max(m, visualColumns(l)), 0)

  const autoWidth =
    maxBodyCols > 42 || titleCols > 30 || cleanBody.length > 160
      ? 320
      : maxBodyCols > 28 || titleCols > 22
        ? 280
        : 260

  const width = Math.max(MIN_WIDTH, Math.round(override?.width ?? autoWidth))

  if (collapsed) {
    return {
      width,
      height: Math.max(MIN_HEIGHT, Math.round(override?.height ?? 92))
    }
  }

  const charsPerLine = Math.max(20, Math.floor((width - 36) / 7.2))
  const wrappedTitleLines = Math.max(1, Math.ceil(Math.max(1, titleCols) / charsPerLine))
  let wrappedBodyLines = 0
  for (const line of bodyLines) {
    const c = visualColumns(line)
    wrappedBodyLines += Math.max(1, Math.ceil(Math.max(1, c) / charsPerLine))
  }

  const autoHeight = Math.min(
    360,
    Math.max(116, 56 + wrappedTitleLines * 22 + wrappedBodyLines * 20)
  )
  const height = Math.max(MIN_HEIGHT, Math.round(override?.height ?? autoHeight))
  return { width, height }
}

export function computeCanvasBounds(nodes: CanvasNodeRaw[]): CanvasBounds {
  const cards = nodes.filter((n) => n.type !== 'group')
  if (cards.length === 0) {
    return { empty: true, minX: 0, minY: 0, maxX: 0, maxY: 0 }
  }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const n of cards) {
    const x = Number.isFinite(n.x) ? n.x : 0
    const y = Number.isFinite(n.y) ? n.y : 0
    const w = Math.max(MIN_WIDTH, Number.isFinite(n.width) ? n.width : 260)
    const h = Math.max(MIN_HEIGHT, Number.isFinite(n.height) ? n.height : 130)
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x + w > maxX) maxX = x + w
    if (y + h > maxY) maxY = y + h
  }
  return {
    empty: false,
    minX: Math.round(minX),
    minY: Math.round(minY),
    maxX: Math.round(maxX),
    maxY: Math.round(maxY)
  }
}

export function inferEdgeSides(fromBox: RectBox, toBox: RectBox): {
  fromSide: CanvasSide
  toSide: CanvasSide
} {
  const fx = fromBox.x + fromBox.width / 2
  const fy = fromBox.y + fromBox.height / 2
  const tx = toBox.x + toBox.width / 2
  const ty = toBox.y + toBox.height / 2
  const dx = tx - fx
  const dy = ty - fy

  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? { fromSide: 'right', toSide: 'left' }
      : { fromSide: 'left', toSide: 'right' }
  }
  return dy >= 0
    ? { fromSide: 'bottom', toSide: 'top' }
    : { fromSide: 'top', toSide: 'bottom' }
}

export function rectsOverlap(a: RectBox, b: RectBox, margin = 24): boolean {
  return !(
    a.x + a.width + margin <= b.x ||
    b.x + b.width + margin <= a.x ||
    a.y + a.height + margin <= b.y ||
    b.y + b.height + margin <= a.y
  )
}

export function nodeToRectBox(node: CanvasNodeRaw): RectBox {
  return {
    x: Number.isFinite(node.x) ? Math.round(node.x) : 0,
    y: Number.isFinite(node.y) ? Math.round(node.y) : 0,
    width: Math.max(MIN_WIDTH, Number.isFinite(node.width) ? Math.round(node.width) : 260),
    height: Math.max(MIN_HEIGHT, Number.isFinite(node.height) ? Math.round(node.height) : 130)
  }
}

/**
 * Checks every newly laid-out box against all `existingBoxes` using `margin`
 * clearance. Non-overlapping boxes keep their exact coordinates; any box that
 * overlaps an existing node is relocated into the safe right-hand zone starting
 * at `(safeOriginX, safeOriginY)` and stacked vertically with `rowGap` so
 * relocated boxes never overlap existing nodes, kept new boxes, or each other.
 */
export function resolveNonOverlappingBoxes(
  boxes: Map<string, RectBox>,
  existingBoxes: RectBox[],
  options: {
    safeOriginX: number
    safeOriginY: number
    margin?: number
    rowGap?: number
  }
): Map<string, RectBox> {
  const result = new Map<string, RectBox>()
  if (existingBoxes.length === 0 || boxes.size === 0) {
    for (const [k, b] of boxes) result.set(k, { ...b })
    return result
  }

  const margin = options.margin ?? 24
  const rowGap = Math.max(margin, Math.round(options.rowGap ?? 64))
  const safeX = Math.round(options.safeOriginX)
  let curY = Math.round(options.safeOriginY)

  const needsRelocation: string[] = []
  const occupied: RectBox[] = existingBoxes.map((b) => ({ ...b }))

  for (const [key, box] of boxes) {
    if (existingBoxes.some((existing) => rectsOverlap(box, existing, margin))) {
      needsRelocation.push(key)
    } else {
      const kept = { ...box }
      result.set(key, kept)
      occupied.push(kept)
    }
  }

  for (const key of needsRelocation) {
    const orig = boxes.get(key)!
    let candidateY = curY
    let candidate: RectBox = {
      x: safeX,
      y: candidateY,
      width: orig.width,
      height: orig.height
    }

    while (true) {
      const collisions = occupied.filter((occ) => rectsOverlap(candidate, occ, margin))
      if (collisions.length === 0) break
      const maxBottom = collisions.reduce((m, c) => Math.max(m, c.y + c.height), candidateY)
      candidateY = maxBottom + rowGap
      candidate = {
        x: safeX,
        y: candidateY,
        width: orig.width,
        height: orig.height
      }
    }

    result.set(key, candidate)
    occupied.push(candidate)
    curY = candidate.y + candidate.height + rowGap
  }

  return result
}

export function findFreeSpot(
  existingNodes: CanvasNodeRaw[],
  size: { width: number; height: number },
  options?: { nearNode?: CanvasNodeRaw; gap?: number }
): { x: number; y: number } {
  const existingBoxes: RectBox[] = existingNodes
    .filter((n) => n.type !== 'group')
    .map((n) => ({
      x: Math.round(n.x ?? 0),
      y: Math.round(n.y ?? 0),
      width: Math.max(MIN_WIDTH, Math.round(n.width ?? 260)),
      height: Math.max(MIN_HEIGHT, Math.round(n.height ?? 130))
    }))

  if (existingBoxes.length === 0) {
    return { x: 60, y: 60 }
  }

  const gap = options?.gap ?? 64
  let startX: number
  let startY: number

  if (options?.nearNode) {
    const nearW = Math.max(MIN_WIDTH, Math.round(options.nearNode.width ?? 260))
    startX = Math.round((options.nearNode.x ?? 0) + nearW + gap)
    startY = Math.round(options.nearNode.y ?? 0)
  } else {
    const bounds = computeCanvasBounds(existingNodes)
    startX = bounds.maxX + (options?.gap ?? 140)
    startY = bounds.minY
  }

  const stepY = size.height + 36
  for (let row = 0; row < 40; row += 1) {
    const candidate: RectBox = {
      x: startX,
      y: startY + row * stepY,
      width: size.width,
      height: size.height
    }
    if (!existingBoxes.some((b) => rectsOverlap(candidate, b, 24))) {
      return { x: candidate.x, y: candidate.y }
    }
  }

  const bounds = computeCanvasBounds(existingNodes)
  return { x: bounds.maxX + 140, y: bounds.minY }
}

/**
 * Deterministic layered auto-layout for a batch of cards and internal edges.
 * Cards with explicit (x, y) keep their coordinates; all other cards are placed cleanly
 * using Kahn topological layering ('lr' / 'tb') or a compact grid ('grid').
 */
export function layoutSubgraph(
  cards: LayoutCardInput[],
  edges: LayoutEdgeInput[],
  options: {
    direction?: LayoutDirection
    originX?: number
    originY?: number
    colGap?: number
    rowGap?: number
  } = {}
): Map<string, RectBox> {
  const direction = options.direction ?? 'lr'
  const originX = Math.round(options.originX ?? 60)
  const originY = Math.round(options.originY ?? 60)

  const result = new Map<string, RectBox>()
  const sizeByKey = new Map<string, { width: number; height: number }>()
  const autoKeys: string[] = []

  for (const card of cards) {
    const size = estimateCardSize(card.title, card.body ?? '', card.collapsed ?? false, {
      width: card.width,
      height: card.height
    })
    sizeByKey.set(card.key, size)
    if (typeof card.x === 'number' && Number.isFinite(card.x) && typeof card.y === 'number' && Number.isFinite(card.y)) {
      result.set(card.key, {
        x: Math.round(card.x),
        y: Math.round(card.y),
        width: size.width,
        height: size.height
      })
    } else {
      autoKeys.push(card.key)
    }
  }

  if (autoKeys.length === 0) return result

  const autoSet = new Set(autoKeys)
  const internalEdges = edges.filter(
    (e) => autoSet.has(e.fromKey) && autoSet.has(e.toKey) && e.fromKey !== e.toKey
  )

  // Generous spacing with adaptive expansion when graphs have dense branching/edges
  const outCounts = new Map<string, number>()
  const inCounts = new Map<string, number>()
  for (const e of internalEdges) {
    outCounts.set(e.fromKey, (outCounts.get(e.fromKey) ?? 0) + 1)
    inCounts.set(e.toKey, (inCounts.get(e.toKey) ?? 0) + 1)
  }
  const maxDegree = Math.max(0, ...outCounts.values(), ...inCounts.values())
  const isDense = internalEdges.length >= 6 || maxDegree >= 3 || autoKeys.length >= 7
  const colGap = options.colGap ?? (isDense ? 168 : 136)
  const rowGap = options.rowGap ?? (isDense ? 80 : 64)

  if (direction === 'grid' || internalEdges.length === 0) {
    const cols = autoKeys.length <= 2 ? autoKeys.length : Math.min(3, Math.ceil(Math.sqrt(autoKeys.length)))
    const colWidths: number[] = Array.from({ length: cols }, () => 0)
    const rowHeights: number[] = []

    autoKeys.forEach((key, idx) => {
      const col = idx % cols
      const row = Math.floor(idx / cols)
      const sz = sizeByKey.get(key)!
      colWidths[col] = Math.max(colWidths[col], sz.width)
      rowHeights[row] = Math.max(rowHeights[row] ?? 0, sz.height)
    })

    const colX: number[] = []
    let curX = originX
    for (let c = 0; c < cols; c += 1) {
      colX[c] = curX
      curX += colWidths[c] + colGap
    }

    const rowY: number[] = []
    let curY = originY
    for (let r = 0; r < rowHeights.length; r += 1) {
      rowY[r] = curY
      curY += rowHeights[r] + rowGap
    }

    autoKeys.forEach((key, idx) => {
      const col = idx % cols
      const row = Math.floor(idx / cols)
      const sz = sizeByKey.get(key)!
      result.set(key, {
        x: colX[col],
        y: rowY[row],
        width: sz.width,
        height: sz.height
      })
    })
    return result
  }

  // Kahn layered topological assignment with graceful cycle handling
  const inDegree = new Map<string, number>()
  const outgoing = new Map<string, string[]>()
  for (const k of autoKeys) {
    inDegree.set(k, 0)
    outgoing.set(k, [])
  }
  for (const e of internalEdges) {
    outgoing.get(e.fromKey)!.push(e.toKey)
    inDegree.set(e.toKey, (inDegree.get(e.toKey) ?? 0) + 1)
  }

  const layerOf = new Map<string, number>()
  const queue: string[] = autoKeys.filter((k) => (inDegree.get(k) ?? 0) === 0)
  for (const k of queue) layerOf.set(k, 0)

  const visited = new Set<string>()
  let head = 0
  while (head < queue.length) {
    const cur = queue[head++]
    visited.add(cur)
    const curLayer = layerOf.get(cur) ?? 0
    for (const next of outgoing.get(cur) ?? []) {
      layerOf.set(next, Math.max(layerOf.get(next) ?? 0, curLayer + 1))
      const deg = (inDegree.get(next) ?? 1) - 1
      inDegree.set(next, deg)
      if (deg === 0) {
        queue.push(next)
      }
    }
  }

  // Any remaining cyclic nodes get deterministic subsequent layers in input order
  let fallbackLayer = 0
  for (const lv of layerOf.values()) {
    if (lv > fallbackLayer) fallbackLayer = lv
  }
  for (const k of autoKeys) {
    if (!visited.has(k)) {
      if (!layerOf.has(k)) {
        layerOf.set(k, visited.size === 0 ? 0 : fallbackLayer + 1)
      }
    }
  }

  const layers = new Map<number, string[]>()
  for (const k of autoKeys) {
    const lv = layerOf.get(k) ?? 0
    const bucket = layers.get(lv) ?? []
    bucket.push(k)
    layers.set(lv, bucket)
  }
  const sortedLayerNums = [...layers.keys()].sort((a, b) => a - b)

  if (direction === 'lr') {
    const layerMeta = sortedLayerNums.map((lv) => {
      const keys = layers.get(lv)!
      const maxW = keys.reduce((m, k) => Math.max(m, sizeByKey.get(k)!.width), 0)
      const totalH =
        keys.reduce((sum, k) => sum + sizeByKey.get(k)!.height, 0) +
        Math.max(0, keys.length - 1) * rowGap
      return { keys, maxW, totalH }
    })
    const maxTotalH = layerMeta.reduce((m, l) => Math.max(m, l.totalH), 0)

    let curX = originX
    for (const layer of layerMeta) {
      let curY = originY + Math.round((maxTotalH - layer.totalH) / 2)
      for (const k of layer.keys) {
        const sz = sizeByKey.get(k)!
        result.set(k, {
          x: curX,
          y: curY,
          width: sz.width,
          height: sz.height
        })
        curY += sz.height + rowGap
      }
      curX += layer.maxW + colGap
    }
  } else {
    // Top-to-bottom ('tb')
    const layerMeta = sortedLayerNums.map((lv) => {
      const keys = layers.get(lv)!
      const maxH = keys.reduce((m, k) => Math.max(m, sizeByKey.get(k)!.height), 0)
      const totalW =
        keys.reduce((sum, k) => sum + sizeByKey.get(k)!.width, 0) +
        Math.max(0, keys.length - 1) * colGap
      return { keys, maxH, totalW }
    })
    const maxTotalW = layerMeta.reduce((m, l) => Math.max(m, l.totalW), 0)

    let curY = originY
    for (const layer of layerMeta) {
      let curX = originX + Math.round((maxTotalW - layer.totalW) / 2)
      for (const k of layer.keys) {
        const sz = sizeByKey.get(k)!
        result.set(k, {
          x: curX,
          y: curY,
          width: sz.width,
          height: sz.height
        })
        curX += sz.width + colGap
      }
      curY += layer.maxH + rowGap
    }
  }

  return result
}

export interface FitViewportResult {
  x: number
  y: number
  zoom: number
}

/**
 * Computes a ReactFlow viewport { x, y, zoom } that centers the given graph bounding box
 * inside the unobscured visible canvas strip [insetLeft, containerWidth - insetRight].
 */
export function computeVisibleFitViewport(
  boxes: RectBox[],
  containerWidth: number,
  containerHeight: number,
  options: {
    insetLeft?: number
    insetRight?: number
    padding?: number
    minZoom?: number
    maxZoom?: number
  } = {}
): FitViewportResult | null {
  if (boxes.length === 0 || containerWidth <= 0 || containerHeight <= 0) return null

  const insetLeft = Math.max(0, options.insetLeft ?? 0)
  const insetRight = Math.max(0, options.insetRight ?? 0)
  const visibleWidth = containerWidth - insetLeft - insetRight
  const visibleHeight = containerHeight
  if (visibleWidth < 80 || visibleHeight < 80) return null

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const b of boxes) {
    if (b.x < minX) minX = b.x
    if (b.y < minY) minY = b.y
    if (b.x + b.width > maxX) maxX = b.x + b.width
    if (b.y + b.height > maxY) maxY = b.y + b.height
  }

  const graphW = Math.max(1, maxX - minX)
  const graphH = Math.max(1, maxY - minY)
  const padding = Math.min(0.45, Math.max(0, options.padding ?? 0.22))
  const minZoom = options.minZoom ?? 0.2
  const maxZoom = options.maxZoom ?? 1

  const usableW = visibleWidth * (1 - padding)
  const usableH = visibleHeight * (1 - padding)
  const rawZoom = Math.min(usableW / graphW, usableH / graphH)
  const zoom = Math.max(minZoom, Math.min(maxZoom, rawZoom))

  const visibleCenterX = insetLeft + visibleWidth / 2
  const visibleCenterY = visibleHeight / 2
  const graphCenterX = minX + graphW / 2
  const graphCenterY = minY + graphH / 2

  return {
    x: visibleCenterX - graphCenterX * zoom,
    y: visibleCenterY - graphCenterY * zoom,
    zoom
  }
}
