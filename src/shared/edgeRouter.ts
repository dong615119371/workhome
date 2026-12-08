import type { CanvasSide, EdgePortMode, EdgeStyle } from './types'

export interface RouterNodeBox {
  id: string
  x: number
  y: number
  width: number
  height: number
}

export interface RouterEdgeSpec {
  id: string
  source: string
  target: string
  fromSide?: CanvasSide
  toSide?: CanvasSide
}

export interface RoutedEdgeResult {
  path: string
  labelX: number
  labelY: number
  sourceX: number
  sourceY: number
  targetX: number
  targetY: number
  sourceSide: CanvasSide
  targetSide: CanvasSide
  avoidedObstacle: boolean
}

interface Point {
  x: number
  y: number
}

interface Rect {
  left: number
  right: number
  top: number
  bottom: number
}

export function handleIdToSide(handleId?: string | null): CanvasSide | undefined {
  switch (handleId) {
    case 't':
    case 'top':
      return 'top'
    case 'r':
    case 'right':
      return 'right'
    case 'b':
    case 'bottom':
      return 'bottom'
    case 'l':
    case 'left':
      return 'left'
    default:
      return undefined
  }
}

export function sideToHandleId(side?: CanvasSide): string | undefined {
  switch (side) {
    case 'top':
      return 't'
    case 'right':
      return 'r'
    case 'bottom':
      return 'b'
    case 'left':
      return 'l'
    default:
      return undefined
  }
}

function sideNormal(side: CanvasSide): Point {
  switch (side) {
    case 'top':
      return { x: 0, y: -1 }
    case 'right':
      return { x: 1, y: 0 }
    case 'bottom':
      return { x: 0, y: 1 }
    case 'left':
      return { x: -1, y: 0 }
  }
}

function boxCenter(n: RouterNodeBox): Point {
  return { x: n.x + n.width / 2, y: n.y + n.height / 2 }
}

function pickAutoSides(src: RouterNodeBox, tgt: RouterNodeBox): {
  sourceSide: CanvasSide
  targetSide: CanvasSide
} {
  const sc = boxCenter(src)
  const tc = boxCenter(tgt)
  const dx = tc.x - sc.x
  const dy = tc.y - sc.y

  // Normalize by combined half-extents so wide cards prefer horizontal edges naturally
  const halfW = (src.width + tgt.width) / 2 || 1
  const halfH = (src.height + tgt.height) / 2 || 1

  if (Math.abs(dx) / halfW >= Math.abs(dy) / halfH) {
    return dx >= 0
      ? { sourceSide: 'right', targetSide: 'left' }
      : { sourceSide: 'left', targetSide: 'right' }
  }
  return dy >= 0
    ? { sourceSide: 'bottom', targetSide: 'top' }
    : { sourceSide: 'top', targetSide: 'bottom' }
}

function resolveSides(
  edge: RouterEdgeSpec,
  src: RouterNodeBox,
  tgt: RouterNodeBox,
  portMode: EdgePortMode
): { sourceSide: CanvasSide; targetSide: CanvasSide } {
  const auto = pickAutoSides(src, tgt)
  if (portMode === 'auto') return auto
  return {
    sourceSide: edge.fromSide ?? auto.sourceSide,
    targetSide: edge.toSide ?? auto.targetSide
  }
}

function anchorAtFraction(node: RouterNodeBox, side: CanvasSide, fraction: number): Point {
  const clamped = Math.max(0.12, Math.min(0.88, fraction))
  switch (side) {
    case 'top':
      return { x: node.x + node.width * clamped, y: node.y }
    case 'bottom':
      return { x: node.x + node.width * clamped, y: node.y + node.height }
    case 'left':
      return { x: node.x, y: node.y + node.height * clamped }
    case 'right':
      return { x: node.x + node.width, y: node.y + node.height * clamped }
  }
}

/**
 * Spread multiple edges attached to the same side of a node evenly along that edge,
 * ordered by the opposite node's coordinate to avoid unnecessary edge crossings.
 */
function computeSpreadAnchor(
  node: RouterNodeBox,
  side: CanvasSide,
  edgeId: string,
  role: 'source' | 'target',
  allEdges: RouterEdgeSpec[],
  nodeMap: Map<string, RouterNodeBox>,
  resolvedSidesByEdge: Map<string, { sourceSide: CanvasSide; targetSide: CanvasSide }>
): Point {
  const attached: { edgeId: string; role: 'source' | 'target'; sortCoord: number }[] = []

  for (const e of allEdges) {
    const sides = resolvedSidesByEdge.get(e.id)
    if (!sides) continue
    if (e.source === node.id && sides.sourceSide === side) {
      const other = nodeMap.get(e.target)
      const oc = other ? boxCenter(other) : boxCenter(node)
      attached.push({
        edgeId: e.id,
        role: 'source',
        sortCoord: side === 'left' || side === 'right' ? oc.y : oc.x
      })
    }
    if (e.target === node.id && sides.targetSide === side) {
      const other = nodeMap.get(e.source)
      const oc = other ? boxCenter(other) : boxCenter(node)
      attached.push({
        edgeId: e.id,
        role: 'target',
        sortCoord: side === 'left' || side === 'right' ? oc.y : oc.x
      })
    }
  }

  if (attached.length <= 1) {
    return anchorAtFraction(node, side, 0.5)
  }

  attached.sort((a, b) => {
    if (Math.abs(a.sortCoord - b.sortCoord) > 1) return a.sortCoord - b.sortCoord
    if (a.edgeId !== b.edgeId) return a.edgeId.localeCompare(b.edgeId)
    return a.role.localeCompare(b.role)
  })

  const idx = attached.findIndex((item) => item.edgeId === edgeId && item.role === role)
  if (idx < 0) return anchorAtFraction(node, side, 0.5)

  const span = Math.min(0.56, 0.18 * (attached.length - 1))
  const start = 0.5 - span / 2
  const fraction = start + (span * idx) / (attached.length - 1)
  return anchorAtFraction(node, side, fraction)
}

/**
 * Liang-Barsky segment vs axis-aligned bounding box intersection test.
 */
function segmentIntersectsRect(a: Point, b: Point, r: Rect): boolean {
  const dx = b.x - a.x
  const dy = b.y - a.y
  let t0 = 0
  let t1 = 1

  const checks: [number, number][] = [
    [-dx, a.x - r.left],
    [dx, r.right - a.x],
    [-dy, a.y - r.top],
    [dy, r.bottom - a.y]
  ]

  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-8) {
      if (q < 0) return false
    } else {
      const t = q / p
      if (p < 0) {
        if (t > t1) return false
        if (t > t0) t0 = t
      } else {
        if (t < t0) return false
        if (t < t1) t1 = t
      }
    }
  }
  return t0 <= t1
}

function findBlockingRect(
  start: Point,
  end: Point,
  obstacles: RouterNodeBox[],
  padding = 14
): Rect | null {
  let union: Rect | null = null
  for (const obs of obstacles) {
    const r: Rect = {
      left: obs.x - padding,
      right: obs.x + obs.width + padding,
      top: obs.y - padding,
      bottom: obs.y + obs.height + padding
    }
    if (segmentIntersectsRect(start, end, r)) {
      if (!union) {
        union = { ...r }
      } else {
        union.left = Math.min(union.left, r.left)
        union.right = Math.max(union.right, r.right)
        union.top = Math.min(union.top, r.top)
        union.bottom = Math.max(union.bottom, r.bottom)
      }
    }
  }
  return union
}

function evalCubicBezierMidpoint(p0: Point, c1: Point, c2: Point, p3: Point): Point {
  return {
    x: 0.125 * p0.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * p3.x,
    y: 0.125 * p0.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * p3.y
  }
}

function simplifyCollinear(points: Point[]): Point[] {
  const dedup: Point[] = []
  for (const p of points) {
    const prev = dedup[dedup.length - 1]
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 0.5) {
      dedup.push(p)
    }
  }
  if (dedup.length <= 2) return dedup

  const out: Point[] = [dedup[0]]
  for (let i = 1; i < dedup.length - 1; i++) {
    const a = out[out.length - 1]
    const b = dedup[i]
    const c = dedup[i + 1]
    const sameX = Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - c.x) < 0.5
    const sameY = Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - c.y) < 0.5
    if (!sameX && !sameY) {
      out.push(b)
    }
  }
  out.push(dedup[dedup.length - 1])
  return out
}

function buildRoundedPolylinePath(rawPoints: Point[], cornerRadius = 12): {
  path: string
  labelX: number
  labelY: number
} {
  const pts = simplifyCollinear(rawPoints)
  if (pts.length < 2) {
    const p = pts[0] ?? { x: 0, y: 0 }
    return { path: `M ${p.x} ${p.y}`, labelX: p.x, labelY: p.y }
  }

  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1]
    const curr = pts[i]
    const next = pts[i + 1]

    const v1x = curr.x - prev.x
    const v1y = curr.y - prev.y
    const len1 = Math.hypot(v1x, v1y)
    const v2x = next.x - curr.x
    const v2y = next.y - curr.y
    const len2 = Math.hypot(v2x, v2y)

    const r = Math.min(cornerRadius, len1 / 2, len2 / 2)
    if (r < 0.5) {
      d += ` L ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`
      continue
    }

    const pBeforeX = curr.x - (v1x / len1) * r
    const pBeforeY = curr.y - (v1y / len1) * r
    const pAfterX = curr.x + (v2x / len2) * r
    const pAfterY = curr.y + (v2y / len2) * r

    d += ` L ${pBeforeX.toFixed(1)} ${pBeforeY.toFixed(1)}`
    d += ` Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${pAfterX.toFixed(1)} ${pAfterY.toFixed(1)}`
  }
  const last = pts[pts.length - 1]
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`

  // Place label on the longest interior segment (or longest segment overall)
  let bestIdx = 0
  let bestScore = -1
  for (let i = 0; i < pts.length - 1; i++) {
    const segLen = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y)
    const isInterior = i > 0 && i < pts.length - 2
    const score = segLen * (isInterior ? 1.35 : 1)
    if (score > bestScore) {
      bestScore = score
      bestIdx = i
    }
  }
  const a = pts[bestIdx]
  const b = pts[bestIdx + 1]
  return {
    path: d,
    labelX: (a.x + b.x) / 2,
    labelY: (a.y + b.y) / 2
  }
}

function chooseBypassLane(
  start: Point,
  end: Point,
  sourceSide: CanvasSide,
  targetSide: CanvasSide,
  blockRect: Rect,
  parallelShift: number
): { axis: 'horizontal' | 'vertical'; lane: number } {
  const clearance = 26
  const horizontalSpan = Math.abs(end.x - start.x) >= Math.abs(end.y - start.y)

  if (horizontalSpan) {
    const topLane = blockRect.top - clearance - Math.abs(parallelShift) * 0.4
    const bottomLane = blockRect.bottom + clearance + Math.abs(parallelShift) * 0.4
    if (sourceSide === 'top' || targetSide === 'top') {
      return { axis: 'horizontal', lane: topLane }
    }
    if (sourceSide === 'bottom' || targetSide === 'bottom') {
      return { axis: 'horizontal', lane: bottomLane }
    }
    const avgY = (start.y + end.y) / 2
    const costTop = Math.abs(avgY - topLane)
    const costBottom = Math.abs(avgY - bottomLane)
    if (Math.abs(costTop - costBottom) < 8 && parallelShift !== 0) {
      return { axis: 'horizontal', lane: parallelShift < 0 ? topLane : bottomLane }
    }
    return { axis: 'horizontal', lane: costTop <= costBottom ? topLane : bottomLane }
  }

  const leftLane = blockRect.left - clearance - Math.abs(parallelShift) * 0.4
  const rightLane = blockRect.right + clearance + Math.abs(parallelShift) * 0.4
  if (sourceSide === 'left' || targetSide === 'left') {
    return { axis: 'vertical', lane: leftLane }
  }
  if (sourceSide === 'right' || targetSide === 'right') {
    return { axis: 'vertical', lane: rightLane }
  }
  const avgX = (start.x + end.x) / 2
  const costLeft = Math.abs(avgX - leftLane)
  const costRight = Math.abs(avgX - rightLane)
  if (Math.abs(costLeft - costRight) < 8 && parallelShift !== 0) {
    return { axis: 'vertical', lane: parallelShift < 0 ? leftLane : rightLane }
  }
  return { axis: 'vertical', lane: costLeft <= costRight ? leftLane : rightLane }
}

function buildBezierRoute(
  start: Point,
  end: Point,
  sourceSide: CanvasSide,
  targetSide: CanvasSide,
  parallelShift: number,
  canonicalNormal: Point,
  blockRect: Rect | null
): { path: string; labelX: number; labelY: number } {
  const sn = sideNormal(sourceSide)
  const tn = sideNormal(targetSide)
  const dist = Math.hypot(end.x - start.x, end.y - start.y)
  const handleLen = Math.max(42, Math.min(160, dist * 0.42))

  let c1: Point = { x: start.x + sn.x * handleLen, y: start.y + sn.y * handleLen }
  let c2: Point = { x: end.x + tn.x * handleLen, y: end.y + tn.y * handleLen }

  if (blockRect) {
    const bypass = chooseBypassLane(start, end, sourceSide, targetSide, blockRect, parallelShift)
    if (bypass.axis === 'horizontal') {
      // Solve cubic Bezier midpoint y(0.5) = lane so the arch clears the blocking cards cleanly
      const targetCtrlY = (bypass.lane - 0.125 * (start.y + end.y)) / 0.75
      const spanX = Math.max(48, Math.min(140, Math.abs(end.x - start.x) * 0.28))
      const dirX = end.x >= start.x ? 1 : -1
      c1 = { x: start.x + (sn.x !== 0 ? sn.x * spanX : dirX * spanX * 0.5), y: targetCtrlY }
      c2 = { x: end.x + (tn.x !== 0 ? tn.x * spanX : -dirX * spanX * 0.5), y: targetCtrlY }
    } else {
      const targetCtrlX = (bypass.lane - 0.125 * (start.x + end.x)) / 0.75
      const spanY = Math.max(48, Math.min(140, Math.abs(end.y - start.y) * 0.28))
      const dirY = end.y >= start.y ? 1 : -1
      c1 = { x: targetCtrlX, y: start.y + (sn.y !== 0 ? sn.y * spanY : dirY * spanY * 0.5) }
      c2 = { x: targetCtrlX, y: end.y + (tn.y !== 0 ? tn.y * spanY : -dirY * spanY * 0.5) }
    }
  } else if (Math.abs(parallelShift) > 0.1) {
    // Symmetric normal offset separates bidirectional/parallel edges cleanly
    const curvePush = parallelShift * 1.45
    c1 = { x: c1.x + canonicalNormal.x * curvePush, y: c1.y + canonicalNormal.y * curvePush }
    c2 = { x: c2.x + canonicalNormal.x * curvePush, y: c2.y + canonicalNormal.y * curvePush }
  }

  const mid = evalCubicBezierMidpoint(start, c1, c2, end)
  const path = `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} C ${c1.x.toFixed(1)} ${c1.y.toFixed(1)}, ${c2.x.toFixed(1)} ${c2.y.toFixed(1)}, ${end.x.toFixed(1)} ${end.y.toFixed(1)}`
  return { path, labelX: mid.x, labelY: mid.y }
}

function buildSmoothStepRoute(
  start: Point,
  end: Point,
  sourceSide: CanvasSide,
  targetSide: CanvasSide,
  parallelShift: number,
  blockRect: Rect | null
): { path: string; labelX: number; labelY: number } {
  const stub = 24
  const sn = sideNormal(sourceSide)
  const tn = sideNormal(targetSide)
  const p1: Point = { x: start.x + sn.x * stub, y: start.y + sn.y * stub }
  const p2: Point = { x: end.x + tn.x * stub, y: end.y + tn.y * stub }

  if (blockRect) {
    const bypass = chooseBypassLane(start, end, sourceSide, targetSide, blockRect, parallelShift)
    if (bypass.axis === 'horizontal') {
      const yLane = bypass.lane
      return buildRoundedPolylinePath([
        start,
        p1,
        { x: p1.x, y: yLane },
        { x: p2.x, y: yLane },
        p2,
        end
      ])
    }
    const xLane = bypass.lane
    return buildRoundedPolylinePath([
      start,
      p1,
      { x: xLane, y: p1.y },
      { x: xLane, y: p2.y },
      p2,
      end
    ])
  }

  const srcHoriz = sourceSide === 'left' || sourceSide === 'right'
  const tgtHoriz = targetSide === 'left' || targetSide === 'right'

  if (srcHoriz && tgtHoriz) {
    // Same side U-turn vs facing Z-turn
    if (sourceSide === targetSide) {
      const outerX =
        sourceSide === 'right'
          ? Math.max(p1.x, p2.x) + Math.abs(parallelShift) * 0.5
          : Math.min(p1.x, p2.x) - Math.abs(parallelShift) * 0.5
      return buildRoundedPolylinePath([
        start,
        { x: outerX, y: start.y },
        { x: outerX, y: end.y },
        end
      ])
    }
    const facing =
      (sourceSide === 'right' && p2.x >= p1.x) || (sourceSide === 'left' && p2.x <= p1.x)
    if (facing) {
      const midX = (p1.x + p2.x) / 2 + parallelShift * 0.75
      return buildRoundedPolylinePath([
        start,
        p1,
        { x: midX, y: p1.y },
        { x: midX, y: p2.y },
        p2,
        end
      ])
    }
    // Wrap around vertically when source faces away from target
    const midY = (start.y + end.y) / 2 + parallelShift
    return buildRoundedPolylinePath([
      start,
      p1,
      { x: p1.x, y: midY },
      { x: p2.x, y: midY },
      p2,
      end
    ])
  }

  if (!srcHoriz && !tgtHoriz) {
    if (sourceSide === targetSide) {
      const outerY =
        sourceSide === 'bottom'
          ? Math.max(p1.y, p2.y) + Math.abs(parallelShift) * 0.5
          : Math.min(p1.y, p2.y) - Math.abs(parallelShift) * 0.5
      return buildRoundedPolylinePath([
        start,
        { x: start.x, y: outerY },
        { x: end.x, y: outerY },
        end
      ])
    }
    const facing =
      (sourceSide === 'bottom' && p2.y >= p1.y) || (sourceSide === 'top' && p2.y <= p1.y)
    if (facing) {
      const midY = (p1.y + p2.y) / 2 + parallelShift * 0.75
      return buildRoundedPolylinePath([
        start,
        p1,
        { x: p1.x, y: midY },
        { x: p2.x, y: midY },
        p2,
        end
      ])
    }
    const midX = (start.x + end.x) / 2 + parallelShift
    return buildRoundedPolylinePath([
      start,
      p1,
      { x: midX, y: p1.y },
      { x: midX, y: p2.y },
      p2,
      end
    ])
  }

  // Perpendicular ports (one horizontal, one vertical): crisp L-bend
  if (srcHoriz) {
    return buildRoundedPolylinePath([start, p1, { x: p2.x, y: p1.y }, p2, end])
  }
  return buildRoundedPolylinePath([start, p1, { x: p1.x, y: p2.y }, p2, end])
}

/**
 * Pure-function lightweight edge router:
 * 1. Respects user-dragged sides (locked mode) or auto-picks nearest sides
 * 2. Spreads multiple edges on the same node side evenly (Port Spreading)
 * 3. Separates bidirectional & parallel edges symmetrically along a canonical normal
 * 4. Runs obstacle bypass ONLY when another card blocks the direct span (routeOnlyWhenBlocked)
 */
export function routeCanvasEdge(
  edge: RouterEdgeSpec,
  allNodes: RouterNodeBox[],
  allEdges: RouterEdgeSpec[],
  options: { style?: EdgeStyle; portMode?: EdgePortMode } = {}
): RoutedEdgeResult | null {
  const style: EdgeStyle = options.style ?? 'bezier'
  const portMode: EdgePortMode = options.portMode ?? 'locked'

  const nodeMap = new Map<string, RouterNodeBox>(allNodes.map((n) => [n.id, n]))
  const src = nodeMap.get(edge.source)
  const tgt = nodeMap.get(edge.target)
  if (!src || !tgt) return null

  const resolvedSidesByEdge = new Map<
    string,
    { sourceSide: CanvasSide; targetSide: CanvasSide }
  >()
  for (const e of allEdges) {
    const s = nodeMap.get(e.source)
    const t = nodeMap.get(e.target)
    if (s && t) {
      resolvedSidesByEdge.set(e.id, resolveSides(e, s, t, portMode))
    }
  }

  const currentSides = resolvedSidesByEdge.get(edge.id) ?? resolveSides(edge, src, tgt, portMode)
  const { sourceSide, targetSide } = currentSides

  const start = computeSpreadAnchor(
    src,
    sourceSide,
    edge.id,
    'source',
    allEdges,
    nodeMap,
    resolvedSidesByEdge
  )
  const end = computeSpreadAnchor(
    tgt,
    targetSide,
    edge.id,
    'target',
    allEdges,
    nodeMap,
    resolvedSidesByEdge
  )

  // Parallel / bidirectional group separation using canonical unordered pair normal
  const pairA = edge.source < edge.target ? edge.source : edge.target
  const pairB = edge.source < edge.target ? edge.target : edge.source
  const siblings = allEdges
    .filter(
      (e) =>
        (e.source === pairA && e.target === pairB) || (e.source === pairB && e.target === pairA)
    )
    .sort((a, b) => a.id.localeCompare(b.id))

  let parallelShift = 0
  if (siblings.length > 1) {
    const idx = siblings.findIndex((e) => e.id === edge.id)
    const centered = idx >= 0 ? idx - (siblings.length - 1) / 2 : 0
    parallelShift = centered * 44
  }

  const nodeA = nodeMap.get(pairA)!
  const nodeB = nodeMap.get(pairB)!
  const ca = boxCenter(nodeA)
  const cb = boxCenter(nodeB)
  const pdx = cb.x - ca.x
  const pdy = cb.y - ca.y
  const plen = Math.hypot(pdx, pdy) || 1
  const canonicalNormal: Point = { x: -pdy / plen, y: pdx / plen }

  // Obstacle detection (routeOnlyWhenBlocked): ignore source & target cards themselves
  const obstacles = allNodes.filter((n) => n.id !== edge.source && n.id !== edge.target)
  const blockRect = findBlockingRect(start, end, obstacles, 14)

  const routed =
    style === 'smoothstep'
      ? buildSmoothStepRoute(start, end, sourceSide, targetSide, parallelShift, blockRect)
      : buildBezierRoute(
          start,
          end,
          sourceSide,
          targetSide,
          parallelShift,
          canonicalNormal,
          blockRect
        )

  return {
    path: routed.path,
    labelX: routed.labelX,
    labelY: routed.labelY,
    sourceX: start.x,
    sourceY: start.y,
    targetX: end.x,
    targetY: end.y,
    sourceSide,
    targetSide,
    avoidedObstacle: blockRect !== null
  }
}
