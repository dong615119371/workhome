import { describe, expect, it } from 'vitest'
import {
  applyDropGridSnap,
  computeSmartGuides,
  snapCoordToGrid,
  type AlignmentBox
} from '@shared/alignmentGuides'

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

  it('holds alignment lock via hysteresis until drag exceeds detachThreshold', () => {
    const others: AlignmentBox[] = [{ id: 'a', x: 100, y: 200, width: 200, height: 100 }]

    // Frame 1: attach within 5px (x=104 -> locks to 100)
    const frame1 = computeSmartGuides(
      { id: 'b', x: 104, y: 360, width: 200, height: 100 },
      others,
      5,
      { detachThreshold: 9 }
    )
    expect(frame1.snappedX).toBe(100)
    expect(frame1.lock.x?.snappedCoord).toBe(100)

    // Frame 2: micro-jitter to x=108 (>5px attach, <=9px detach) stays locked at 100
    const frame2 = computeSmartGuides(
      { id: 'b', x: 108, y: 360, width: 200, height: 100 },
      others,
      5,
      { detachThreshold: 9, prevLock: frame1.lock }
    )
    expect(frame2.snappedX).toBe(100)
    expect(frame2.lock.x?.snappedCoord).toBe(100)
    expect(frame2.guides).toHaveLength(1)

    // Frame 3: deliberate pull to x=110 (>9px detach) releases lock cleanly
    const frame3 = computeSmartGuides(
      { id: 'b', x: 110, y: 360, width: 200, height: 100 },
      others,
      5,
      { detachThreshold: 9, prevLock: frame2.lock }
    )
    expect(frame3.snappedX).toBe(110)
    expect(frame3.lock.x).toBeNull()
    expect(frame3.guides).toHaveLength(0)
  })

  it('applyDropGridSnap rounds free axes to grid while preserving smart-guide-locked axes', () => {
    expect(snapCoordToGrid(113, 20)).toBe(120)
    expect(snapCoordToGrid(107, 20)).toBe(100)

    // X is aligned to a neighbor card at x=107 (not on 20px grid); Y is free at 213 -> snaps to 220
    const dropped = applyDropGridSnap(
      { x: 107, y: 213 },
      20,
      {
        x: { snappedCoord: 107, guidePos: 107, otherId: 'a' },
        y: null
      }
    )
    expect(dropped).toEqual({ x: 107, y: 220 })
  })
})
