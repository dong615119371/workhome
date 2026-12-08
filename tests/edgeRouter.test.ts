import { describe, expect, it } from 'vitest'
import {
  handleIdToSide,
  routeCanvasEdge,
  sideToHandleId,
  type RouterEdgeSpec,
  type RouterNodeBox
} from '@shared/edgeRouter'

describe('edgeRouter', () => {
  it('maps handle IDs and JSON Canvas sides bidirectionally', () => {
    expect(handleIdToSide('t')).toBe('top')
    expect(handleIdToSide('r')).toBe('right')
    expect(handleIdToSide('b')).toBe('bottom')
    expect(handleIdToSide('l')).toBe('left')
    expect(sideToHandleId('top')).toBe('t')
    expect(sideToHandleId('right')).toBe('r')
    expect(sideToHandleId('bottom')).toBe('b')
    expect(sideToHandleId('left')).toBe('l')
  })

  it('respects user-dragged ports in locked mode instead of snapping back to straight center', () => {
    const nodes: RouterNodeBox[] = [
      { id: 'a', x: 0, y: 100, width: 200, height: 100 },
      { id: 'b', x: 400, y: 100, width: 200, height: 100 }
    ]
    const edges: RouterEdgeSpec[] = [
      { id: 'e1', source: 'a', target: 'b', fromSide: 'top', toSide: 'top' }
    ]

    const locked = routeCanvasEdge(edges[0], nodes, edges, { portMode: 'locked' })!
    expect(locked.sourceSide).toBe('top')
    expect(locked.targetSide).toBe('top')
    expect(locked.sourceY).toBe(100)
    expect(locked.targetY).toBe(100)

    const auto = routeCanvasEdge(edges[0], nodes, edges, { portMode: 'auto' })!
    expect(auto.sourceSide).toBe('right')
    expect(auto.targetSide).toBe('left')
  })

  it('spreads multiple outgoing edges on the same side cleanly without overlap', () => {
    const nodes: RouterNodeBox[] = [
      { id: 'a', x: 0, y: 200, width: 200, height: 120 },
      { id: 'b1', x: 400, y: 40, width: 200, height: 100 },
      { id: 'b2', x: 400, y: 200, width: 200, height: 100 },
      { id: 'b3', x: 400, y: 360, width: 200, height: 100 }
    ]
    const edges: RouterEdgeSpec[] = [
      { id: 'e1', source: 'a', target: 'b1', fromSide: 'right', toSide: 'left' },
      { id: 'e2', source: 'a', target: 'b2', fromSide: 'right', toSide: 'left' },
      { id: 'e3', source: 'a', target: 'b3', fromSide: 'right', toSide: 'left' }
    ]

    const r1 = routeCanvasEdge(edges[0], nodes, edges)!
    const r2 = routeCanvasEdge(edges[1], nodes, edges)!
    const r3 = routeCanvasEdge(edges[2], nodes, edges)!

    // Ordered from top to bottom along node A's right edge
    expect(r1.sourceY).toBeLessThan(r2.sourceY)
    expect(r2.sourceY).toBeLessThan(r3.sourceY)
    expect(r2.sourceY).toBeCloseTo(260, 1)
  })

  it('separates bidirectional edges symmetrically so paths and labels never collide', () => {
    const nodes: RouterNodeBox[] = [
      { id: 'a', x: 0, y: 100, width: 200, height: 100 },
      { id: 'b', x: 400, y: 100, width: 200, height: 100 }
    ]
    const edges: RouterEdgeSpec[] = [
      { id: 'e-ab', source: 'a', target: 'b' },
      { id: 'e-ba', source: 'b', target: 'a' }
    ]

    for (const style of ['bezier', 'smoothstep'] as const) {
      const ab = routeCanvasEdge(edges[0], nodes, edges, { style })!
      const ba = routeCanvasEdge(edges[1], nodes, edges, { style })!
      expect(ab.path).not.toBe(ba.path)
      expect(Math.hypot(ab.labelX - ba.labelX, ab.labelY - ba.labelY)).toBeGreaterThan(15)
    }
  })

  it('bypasses middle blocking card when three cards are aligned in a row (routeOnlyWhenBlocked)', () => {
    const nodes: RouterNodeBox[] = [
      { id: 'a', x: 0, y: 100, width: 200, height: 100 },
      { id: 'mid', x: 300, y: 100, width: 200, height: 100 },
      { id: 'c', x: 600, y: 100, width: 200, height: 100 }
    ]
    const edges: RouterEdgeSpec[] = [
      { id: 'e-ab', source: 'a', target: 'mid' },
      { id: 'e-bc', source: 'mid', target: 'c' },
      { id: 'e-ac', source: 'a', target: 'c' }
    ]

    // Direct adjacent edge is unobstructed
    const ab = routeCanvasEdge(edges[0], nodes, edges)!
    expect(ab.avoidedObstacle).toBe(false)

    // Skipping edge A -> C must detect mid card and route outside its vertical bounds [100, 200]
    for (const style of ['bezier', 'smoothstep'] as const) {
      const ac = routeCanvasEdge(edges[2], nodes, edges, { style })!
      expect(ac.avoidedObstacle).toBe(true)
      const outsideMidY = ac.labelY < 90 || ac.labelY > 210
      expect(outsideMidY).toBe(true)
      expect(ac.path.startsWith('M ')).toBe(true)
    }
  })
})
