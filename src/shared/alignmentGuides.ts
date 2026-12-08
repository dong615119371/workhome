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

export interface SnapAxisLock {
  /** Snapped top-left coordinate of the dragging node */
  snappedCoord: number
  /** World-space guide line position */
  guidePos: number
  /** Reference box ID used for guide line span */
  otherId: string
}

export interface SmartSnapLockState {
  x: SnapAxisLock | null
  y: SnapAxisLock | null
}

export interface SmartGuidesOptions {
  /** Distance required to detach from an already-locked guide (must be >= attachThreshold) */
  detachThreshold?: number
  /** Active lock state from the previous drag frame for hysteresis protection */
  prevLock?: SmartSnapLockState | null
}

export interface SmartSnapResult {
  snappedX: number
  snappedY: number
  guides: AlignmentGuide[]
  lock: SmartSnapLockState
}

export const EMPTY_SNAP_LOCK: SmartSnapLockState = { x: null, y: null }

export function snapCoordToGrid(value: number, gridSize: number): number {
  const step = Math.round(gridSize)
  if (!Number.isFinite(step) || step <= 1) return Math.round(value)
  return Math.round(value / step) * step
}

/**
 * Snaps a dropped node position to the grid on axes not currently locked to a smart guide,
 * so drop-grid rounding never breaks an active card-to-card alignment.
 */
export function applyDropGridSnap(
  pos: { x: number; y: number },
  gridSize: number,
  lock?: SmartSnapLockState | null
): { x: number; y: number } {
  return {
    x: lock?.x ? lock.x.snappedCoord : snapCoordToGrid(pos.x, gridSize),
    y: lock?.y ? lock.y.snappedCoord : snapCoordToGrid(pos.y, gridSize)
  }
}

/**
 * Pure-function smart alignment guides (Figma-style edge & center snapping)
 * with optional hysteresis detachment protection (e.g. attach <= 5px, detach > 9px)
 * to eliminate mouse-up micro-jitter.
 */
export function computeSmartGuides(
  dragging: AlignmentBox,
  others: AlignmentBox[],
  attachThreshold = 5,
  options: SmartGuidesOptions = {}
): SmartSnapResult {
  const detachThreshold = Math.max(attachThreshold, options.detachThreshold ?? attachThreshold)
  const prevLock = options.prevLock ?? EMPTY_SNAP_LOCK
  const otherById = new Map<string, AlignmentBox>(
    others.filter((o) => o.id !== dragging.id).map((o) => [o.id, o])
  )

  let snappedX = dragging.x
  let nextLockX: SnapAxisLock | null = null
  let snapXOther: AlignmentBox | null = null

  // X-axis hysteresis: keep previous alignment lock until cursor pulls beyond detachThreshold
  if (prevLock.x && otherById.has(prevLock.x.otherId)) {
    if (Math.abs(dragging.x - prevLock.x.snappedCoord) <= detachThreshold) {
      snappedX = prevLock.x.snappedCoord
      nextLockX = prevLock.x
      snapXOther = otherById.get(prevLock.x.otherId)!
    }
  }

  if (!nextLockX) {
    let bestDx = Number.POSITIVE_INFINITY
    let bestGuidePos: number | null = null
    let bestOther: AlignmentBox | null = null
    const dXAnchors = [dragging.x, dragging.x + dragging.width / 2, dragging.x + dragging.width]

    for (const other of otherById.values()) {
      const oXs = [other.x, other.x + other.width / 2, other.x + other.width]
      for (const da of dXAnchors) {
        for (const ox of oXs) {
          const diff = ox - da
          if (Math.abs(diff) <= attachThreshold && Math.abs(diff) < Math.abs(bestDx)) {
            bestDx = diff
            bestGuidePos = ox
            bestOther = other
          }
        }
      }
    }

    if (Number.isFinite(bestDx) && bestGuidePos !== null && bestOther !== null) {
      snappedX = Math.round(dragging.x + bestDx)
      snapXOther = bestOther
      nextLockX = {
        snappedCoord: snappedX,
        guidePos: bestGuidePos,
        otherId: bestOther.id
      }
    }
  }

  let snappedY = dragging.y
  let nextLockY: SnapAxisLock | null = null
  let snapYOther: AlignmentBox | null = null

  // Y-axis hysteresis: keep previous alignment lock until cursor pulls beyond detachThreshold
  if (prevLock.y && otherById.has(prevLock.y.otherId)) {
    if (Math.abs(dragging.y - prevLock.y.snappedCoord) <= detachThreshold) {
      snappedY = prevLock.y.snappedCoord
      nextLockY = prevLock.y
      snapYOther = otherById.get(prevLock.y.otherId)!
    }
  }

  if (!nextLockY) {
    let bestDy = Number.POSITIVE_INFINITY
    let bestGuidePos: number | null = null
    let bestOther: AlignmentBox | null = null
    const dYAnchors = [dragging.y, dragging.y + dragging.height / 2, dragging.y + dragging.height]

    for (const other of otherById.values()) {
      const oYs = [other.y, other.y + other.height / 2, other.y + other.height]
      for (const da of dYAnchors) {
        for (const oy of oYs) {
          const diff = oy - da
          if (Math.abs(diff) <= attachThreshold && Math.abs(diff) < Math.abs(bestDy)) {
            bestDy = diff
            bestGuidePos = oy
            bestOther = other
          }
        }
      }
    }

    if (Number.isFinite(bestDy) && bestGuidePos !== null && bestOther !== null) {
      snappedY = Math.round(dragging.y + bestDy)
      snapYOther = bestOther
      nextLockY = {
        snappedCoord: snappedY,
        guidePos: bestGuidePos,
        otherId: bestOther.id
      }
    }
  }

  const guides: AlignmentGuide[] = []
  const pad = 18

  if (nextLockX && snapXOther) {
    guides.push({
      orientation: 'vertical',
      pos: nextLockX.guidePos,
      start: Math.min(snappedY, snapXOther.y) - pad,
      end: Math.max(snappedY + dragging.height, snapXOther.y + snapXOther.height) + pad
    })
  }

  if (nextLockY && snapYOther) {
    guides.push({
      orientation: 'horizontal',
      pos: nextLockY.guidePos,
      start: Math.min(snappedX, snapYOther.x) - pad,
      end: Math.max(snappedX + dragging.width, snapYOther.x + snapYOther.width) + pad
    })
  }

  return {
    snappedX,
    snappedY,
    guides,
    lock: { x: nextLockX, y: nextLockY }
  }
}
