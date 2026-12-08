import { describe, expect, it } from 'vitest'
import { computeSmartGuides, type AlignmentBox } from '@shared/alignmentGuides'

describe('computeSmartGuides', () => {
  it('snaps left edge and top edge within threshold and emits both guide lines', () => {
    const others: AlignmentBox[] = [{ id: 'a', x: 100, y: 200, width: 200, height: 100 }]
    const dragging: AlignmentBox = { id: 'b', x: 104, y: 196, width: 220, height: 120 }

    const res = computeSmartGuides(dragging, others, 6)
    expect(res.snappedX).toBe(100)
    expect(res.snappedY).toBe(200)
    expect(res.guides).toHaveLength(2)
    expect(res.guides.some((g) => g.orientation === 'vertical' && g.pos === 100)).toBe(true)
    expect(res.guides.some((g) => g.orientation === 'horizontal' && g.pos === 200)).toBe(true)
  })

  it('snaps center-to-center alignment for cards with different sizes', () => {
    const others: AlignmentBox[] = [{ id: 'a', x: 100, y: 50, width: 200, height: 100 }] // centerX=200
    const dragging: AlignmentBox = { id: 'b', x: 153, y: 260, width: 100, height: 80 } // centerX=203

    const res = computeSmartGuides(dragging, others, 6)
    expect(res.snappedX).toBe(150) // new centerX = 200
    expect(res.snappedY).toBe(260)
    expect(res.guides).toHaveLength(1)
    expect(res.guides[0].orientation).toBe('vertical')
    expect(res.guides[0].pos).toBe(200)
  })

  it('does not snap when distance exceeds threshold', () => {
    const others: AlignmentBox[] = [{ id: 'a', x: 100, y: 100, width: 200, height: 100 }]
    const dragging: AlignmentBox = { id: 'b', x: 420, y: 340, width: 200, height: 100 }

    const res = computeSmartGuides(dragging, others, 6)
    expect(res.snappedX).toBe(420)
    expect(res.snappedY).toBe(340)
    expect(res.guides).toHaveLength(0)
  })
})
