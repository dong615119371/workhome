export interface AlignmentBox {
  id: string
  x: number
  y: number
  width: number
  height: number
}

export interface AlignmentGuide {
  orientation: 'vertical' | 'horizontal'
  /** World-space x (for vertical) or y (for horizontal) */
  pos: number
  /** World-space span start */
  start: number
  /** World-space span end */
  end: number
}

export interface SmartSnapResult {
  snappedX: number
  snappedY: number
  guides: AlignmentGuide[]
}

/**
 * Pure-function smart alignment guides (Figma-style edge & center snapping).
 * Checks left/center/right and top/center/bottom against all other cards within `threshold`.
 */
export function computeSmartGuides(
  dragging: AlignmentBox,
  others: AlignmentBox[],
  threshold = 6
): SmartSnapResult {
  let bestDx = Number.POSITIVE_INFINITY
  let snapXPos: number | null = null
  let snapXOther: AlignmentBox | null = null

  let bestDy = Number.POSITIVE_INFINITY
  let snapYPos: number | null = null
  let snapYOther: AlignmentBox | null = null

  const dXAnchors = [
    { val: dragging.x, offset: 0 },
    { val: dragging.x + dragging.width / 2, offset: dragging.width / 2 },
    { val: dragging.x + dragging.width, offset: dragging.width }
  ]

  const dYAnchors = [
    { val: dragging.y, offset: 0 },
    { val: dragging.y + dragging.height / 2, offset: dragging.height / 2 },
    { val: dragging.y + dragging.height, offset: dragging.height }
  ]

  for (const other of others) {
    if (other.id === dragging.id) continue

    const oXs = [other.x, other.x + other.width / 2, other.x + other.width]
    for (const da of dXAnchors) {
      for (const ox of oXs) {
        const diff = ox - da.val
        if (Math.abs(diff) <= threshold && Math.abs(diff) < Math.abs(bestDx)) {
          bestDx = diff
          snapXPos = ox
          snapXOther = other
        }
      }
    }

    const oYs = [other.y, other.y + other.height / 2, other.y + other.height]
    for (const da of dYAnchors) {
      for (const oy of oYs) {
        const diff = oy - da.val
        if (Math.abs(diff) <= threshold && Math.abs(diff) < Math.abs(bestDy)) {
          bestDy = diff
          snapYPos = oy
          snapYOther = other
        }
      }
    }
  }

  const snappedX = Number.isFinite(bestDx) ? Math.round(dragging.x + bestDx) : dragging.x
  const snappedY = Number.isFinite(bestDy) ? Math.round(dragging.y + bestDy) : dragging.y

  const guides: AlignmentGuide[] = []
  const pad = 18

  if (snapXPos !== null && snapXOther !== null) {
    guides.push({
      orientation: 'vertical',
      pos: snapXPos,
      start: Math.min(snappedY, snapXOther.y) - pad,
      end: Math.max(snappedY + dragging.height, snapXOther.y + snapXOther.height) + pad
    })
  }

  if (snapYPos !== null && snapYOther !== null) {
    guides.push({
      orientation: 'horizontal',
      pos: snapYPos,
      start: Math.min(snappedX, snapYOther.x) - pad,
      end: Math.max(snappedX + dragging.width, snapYOther.x + snapYOther.width) + pad
    })
  }

  return { snappedX, snappedY, guides }
}
