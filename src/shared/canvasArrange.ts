import { layoutSubgraph, type LayoutCardInput, type LayoutEdgeInput } from './canvasLayout'

export interface ArrangeBox {
  id: string
  x: number
  y: number
  width: number
  height: number
}

export interface ArrangeEdge {
  source: string
  target: string
}

export type AlignMode = 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom'
export type DistributeAxis = 'horizontal' | 'vertical'

const MIN_DISTRIBUTE_GAP = 24

/**
 * Aligns 2 or more selected boxes along the requested edge or center axis.
 * Returns an empty Map when fewer than 2 boxes are provided.
 */
export function alignNodes(
  boxes: ArrangeBox[],
  mode: AlignMode
): Map<string, { x: number; y: number }> {
  const result = new Map<string, { x: number; y: number }>()
  if (boxes.length < 2) return result

  let minX = Infinity
  let maxRight = -Infinity
  let minY = Infinity
  let maxBottom = -Infinity

  for (const b of boxes) {
    if (b.x < minX) minX = b.x
    if (b.x + b.width > maxRight) maxRight = b.x + b.width
    if (b.y < minY) minY = b.y
    if (b.y + b.height > maxBottom) maxBottom = b.y + b.height
  }

  const centerX = (minX + maxRight) / 2
  const centerY = (minY + maxBottom) / 2

  for (const b of boxes) {
    let x = b.x
    let y = b.y

    switch (mode) {
      case 'left':
        x = minX
        break
      case 'right':
        x = maxRight - b.width
        break
      case 'centerX':
        x = centerX - b.width / 2
        break
      case 'top':
        y = minY
        break
      case 'bottom':
        y = maxBottom - b.height
        break
      case 'centerY':
        y = centerY - b.height / 2
        break
    }

    result.set(b.id, {
      x: Math.round(x),
      y: Math.round(y)
    })
  }

  return result
}

/**
 * Distributes 3 or more selected boxes with equal edge-to-edge spacing along
 * the given axis. Falls back to a minimum 24px gap starting from the first
 * box when total box sizes exceed the available span.
 */
export function distributeNodes(
  boxes: ArrangeBox[],
  axis: DistributeAxis
): Map<string, { x: number; y: number }> {
  const result = new Map<string, { x: number; y: number }>()
  if (boxes.length < 3) return result

  if (axis === 'horizontal') {
    const sorted = [...boxes].sort(
      (a, b) => a.x - b.x || a.y - b.y || a.id.localeCompare(b.id)
    )
    const first = sorted[0]
    const last = sorted[sorted.length - 1]
    const span = last.x + last.width - first.x
    const totalWidth = sorted.reduce((sum, b) => sum + b.width, 0)

    if (totalWidth > span) {
      let curX = first.x
      for (const b of sorted) {
        result.set(b.id, { x: Math.round(curX), y: Math.round(b.y) })
        curX += b.width + MIN_DISTRIBUTE_GAP
      }
      return result
    }

    const gap = (span - totalWidth) / (sorted.length - 1)
    let curX = first.x
    for (let i = 0; i < sorted.length; i += 1) {
      const b = sorted[i]
      if (i === 0) {
        result.set(b.id, { x: Math.round(first.x), y: Math.round(b.y) })
      } else if (i === sorted.length - 1) {
        result.set(b.id, { x: Math.round(last.x), y: Math.round(b.y) })
      } else {
        result.set(b.id, { x: Math.round(curX), y: Math.round(b.y) })
      }
      curX += b.width + gap
    }
    return result
  }

  const sorted = [...boxes].sort(
    (a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id)
  )
  const first = sorted[0]
  const last = sorted[sorted.length - 1]
  const span = last.y + last.height - first.y
  const totalHeight = sorted.reduce((sum, b) => sum + b.height, 0)

  if (totalHeight > span) {
    let curY = first.y
    for (const b of sorted) {
      result.set(b.id, { x: Math.round(b.x), y: Math.round(curY) })
      curY += b.height + MIN_DISTRIBUTE_GAP
    }
    return result
  }

  const gap = (span - totalHeight) / (sorted.length - 1)
  let curY = first.y
  for (let i = 0; i < sorted.length; i += 1) {
    const b = sorted[i]
    if (i === 0) {
      result.set(b.id, { x: Math.round(first.x), y: Math.round(b.y) })
    } else if (i === sorted.length - 1) {
      result.set(b.id, { x: Math.round(b.x), y: Math.round(last.y) })
    } else {
      result.set(b.id, { x: Math.round(b.x), y: Math.round(curY) })
    }
    curY += b.height + gap
  }
  return result
}

/**
 * Re-lays out 2 or more selected boxes using layered DAG / grid placement
 * anchored at the selection's current top-left bounding box, preserving each
 * box's width and height.
 */
export function tidyNodes(
  boxes: ArrangeBox[],
  edges: ArrangeEdge[]
): Map<string, { x: number; y: number }> {
  const result = new Map<string, { x: number; y: number }>()
  if (boxes.length < 2) return result

  let minX = Infinity
  let minY = Infinity
  const idSet = new Set<string>()
  for (const b of boxes) {
    idSet.add(b.id)
    if (b.x < minX) minX = b.x
    if (b.y < minY) minY = b.y
  }

  const sortedBoxes = [...boxes].sort(
    (a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id)
  )
  const layoutCards: LayoutCardInput[] = sortedBoxes.map((b) => ({
    key: b.id,
    title: '',
    width: b.width,
    height: b.height
  }))

  const internalEdges: LayoutEdgeInput[] = edges
    .filter((e) => idSet.has(e.source) && idSet.has(e.target) && e.source !== e.target)
    .map((e) => ({ fromKey: e.source, toKey: e.target }))

  const laidOut = layoutSubgraph(layoutCards, internalEdges, {
    direction: 'lr',
    originX: minX,
    originY: minY
  })

  for (const [id, rect] of laidOut) {
    result.set(id, { x: Math.round(rect.x), y: Math.round(rect.y) })
  }
  return result
}
