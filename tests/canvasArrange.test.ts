import { describe, expect, it } from 'vitest'
import {
  alignNodes,
  distributeNodes,
  tidyNodes,
  type ArrangeBox,
  type ArrangeEdge
} from '@shared/canvasArrange'

const sampleBoxes: ArrangeBox[] = [
  { id: 'a', x: 100, y: 50, width: 200, height: 100 },
  { id: 'b', x: 250, y: 120, width: 100, height: 80 },
  { id: 'c', x: 420, y: 210, width: 160, height: 140 }
]

describe('alignNodes', () => {
  it('returns an empty map for fewer than 2 boxes', () => {
    expect(alignNodes([], 'left').size).toBe(0)
    expect(alignNodes([sampleBoxes[0]], 'centerX').size).toBe(0)
  })

  it('aligns left, centerX, and right accurately with integer rounding', () => {
    const left = alignNodes(sampleBoxes, 'left')
    expect(left.get('a')).toEqual({ x: 100, y: 50 })
    expect(left.get('b')).toEqual({ x: 100, y: 120 })
    expect(left.get('c')).toEqual({ x: 100, y: 210 })

    // minX = 100, maxRight = 420 + 160 = 580 => centerX = 340
    const centerX = alignNodes(sampleBoxes, 'centerX')
    expect(centerX.get('a')).toEqual({ x: 240, y: 50 })
    expect(centerX.get('b')).toEqual({ x: 290, y: 120 })
    expect(centerX.get('c')).toEqual({ x: 260, y: 210 })

    const right = alignNodes(sampleBoxes, 'right')
    expect(right.get('a')).toEqual({ x: 380, y: 50 })
    expect(right.get('b')).toEqual({ x: 480, y: 120 })
    expect(right.get('c')).toEqual({ x: 420, y: 210 })
  })

  it('aligns top, centerY, and bottom accurately', () => {
    const top = alignNodes(sampleBoxes, 'top')
    expect(top.get('a')).toEqual({ x: 100, y: 50 })
    expect(top.get('b')).toEqual({ x: 250, y: 50 })
    expect(top.get('c')).toEqual({ x: 420, y: 50 })

    // minY = 50, maxBottom = 210 + 140 = 350 => centerY = 200
    const centerY = alignNodes(sampleBoxes, 'centerY')
    expect(centerY.get('a')).toEqual({ x: 100, y: 150 })
    expect(centerY.get('b')).toEqual({ x: 250, y: 160 })
    expect(centerY.get('c')).toEqual({ x: 420, y: 130 })

    const bottom = alignNodes(sampleBoxes, 'bottom')
    expect(bottom.get('a')).toEqual({ x: 100, y: 250 })
    expect(bottom.get('b')).toEqual({ x: 250, y: 270 })
    expect(bottom.get('c')).toEqual({ x: 420, y: 210 })
  })
})

describe('distributeNodes', () => {
  it('returns an empty map for fewer than 3 boxes', () => {
    expect(distributeNodes([], 'horizontal').size).toBe(0)
    expect(distributeNodes(sampleBoxes.slice(0, 2), 'vertical').size).toBe(0)
  })

  it('distributes horizontally with equal edge-to-edge gaps and keeps ends fixed', () => {
    // span = (600 + 100) - 0 = 700, totalWidth = 100 + 200 + 100 = 400 => gap = 150
    const boxes: ArrangeBox[] = [
      { id: 'c', x: 600, y: 20, width: 100, height: 80 },
      { id: 'a', x: 0, y: 10, width: 100, height: 80 },
      { id: 'b', x: 120, y: 30, width: 200, height: 80 }
    ]
    const res = distributeNodes(boxes, 'horizontal')
    expect(res.get('a')).toEqual({ x: 0, y: 10 })
    expect(res.get('b')).toEqual({ x: 250, y: 30 })
    expect(res.get('c')).toEqual({ x: 600, y: 20 })
  })

  it('distributes vertically with equal edge-to-edge gaps', () => {
    // span = (400 + 100) - 0 = 500, totalHeight = 100 + 100 + 100 = 300 => gap = 100
    const boxes: ArrangeBox[] = [
      { id: 'a', x: 10, y: 0, width: 120, height: 100 },
      { id: 'b', x: 20, y: 110, width: 120, height: 100 },
      { id: 'c', x: 30, y: 400, width: 120, height: 100 }
    ]
    const res = distributeNodes(boxes, 'vertical')
    expect(res.get('a')).toEqual({ x: 10, y: 0 })
    expect(res.get('b')).toEqual({ x: 20, y: 200 })
    expect(res.get('c')).toEqual({ x: 30, y: 400 })
  })

  it('falls back to 24px minimum gap when total widths or heights exceed span', () => {
    const overlappingH: ArrangeBox[] = [
      { id: 'a', x: 50, y: 10, width: 200, height: 100 },
      { id: 'b', x: 80, y: 20, width: 200, height: 100 },
      { id: 'c', x: 100, y: 30, width: 200, height: 100 }
    ]
    const resH = distributeNodes(overlappingH, 'horizontal')
    expect(resH.get('a')).toEqual({ x: 50, y: 10 })
    expect(resH.get('b')).toEqual({ x: 274, y: 20 })
    expect(resH.get('c')).toEqual({ x: 498, y: 30 })

    const overlappingV: ArrangeBox[] = [
      { id: 'a', x: 10, y: 40, width: 100, height: 150 },
      { id: 'b', x: 20, y: 60, width: 100, height: 150 },
      { id: 'c', x: 30, y: 80, width: 100, height: 150 }
    ]
    const resV = distributeNodes(overlappingV, 'vertical')
    expect(resV.get('a')).toEqual({ x: 10, y: 40 })
    expect(resV.get('b')).toEqual({ x: 20, y: 214 })
    expect(resV.get('c')).toEqual({ x: 30, y: 388 })
  })
})

describe('tidyNodes', () => {
  it('returns an empty map for fewer than 2 boxes', () => {
    expect(tidyNodes([], []).size).toBe(0)
    expect(tidyNodes([sampleBoxes[0]], []).size).toBe(0)
  })

  it('lays out connected nodes left-to-right anchored at selection top-left and ignores external edges', () => {
    const boxes: ArrangeBox[] = [
      { id: 'n1', x: 300, y: 200, width: 240, height: 120 },
      { id: 'n2', x: 120, y: 450, width: 260, height: 140 },
      { id: 'n3', x: 500, y: 300, width: 220, height: 110 }
    ]
    const edges: ArrangeEdge[] = [
      { source: 'n1', target: 'n2' },
      { source: 'n2', target: 'n3' },
      { source: 'external', target: 'n1' },
      { source: 'n3', target: 'external' }
    ]

    const res = tidyNodes(boxes, edges)
    expect(res.size).toBe(3)
    const p1 = res.get('n1')!
    const p2 = res.get('n2')!
    const p3 = res.get('n3')!

    // Anchored at (minX=120, minY=200)
    expect(p1.x).toBe(120)
    expect(p1.x).toBeLessThan(p2.x)
    expect(p2.x).toBeLessThan(p3.x)
    expect(Math.min(p1.y, p2.y, p3.y)).toBeGreaterThanOrEqual(200)
  })

  it('lays out disconnected selected nodes in a clean non-overlapping grid', () => {
    const boxes: ArrangeBox[] = [
      { id: 'g1', x: 40, y: 80, width: 200, height: 100 },
      { id: 'g2', x: 40, y: 80, width: 200, height: 100 },
      { id: 'g3', x: 40, y: 80, width: 200, height: 100 }
    ]
    const res = tidyNodes(boxes, [])
    expect(res.get('g1')).toEqual({ x: 40, y: 80 })
    expect(res.get('g2')!.x).toBeGreaterThan(240)
    expect(res.get('g2')!.y).toBe(80)
    expect(res.get('g3')!.x).toBe(40)
    expect(res.get('g3')!.y).toBeGreaterThan(180)
  })
})
