import { describe, expect, it } from 'vitest'
import type { CanvasDoc } from '@shared/types'
import {
  computeCanvasBounds,
  computeVisibleFitViewport,
  layoutSubgraph
} from '@shared/canvasLayout'
import { appendCardToDoc, appendSubgraphToDoc } from '@shared/canvasMutation'

function makeHumanDoc(): CanvasDoc {
  return {
    'x-wb': { version: 1, nextCid: 3 },
    nodes: [
      {
        id: 'human-1',
        type: 'text',
        x: 60,
        y: 80,
        width: 260,
        height: 130,
        text: '# 人类目标\n\n原始想法正文',
        'x-wb': { cid: 'C1', title: '人类目标', body: '原始想法正文', colorPreset: 'glow' }
      },
      {
        id: 'human-2',
        type: 'text',
        x: 400,
        y: 80,
        width: 260,
        height: 130,
        text: '# 人类约束',
        'x-wb': { cid: 'C2', title: '人类约束', body: '', colorPreset: 'rust' }
      }
    ],
    edges: [
      {
        id: 'human-edge-1',
        fromNode: 'human-2',
        fromSide: 'left',
        toNode: 'human-1',
        toSide: 'right',
        fromEnd: 'none',
        toEnd: 'arrow',
        label: '约束'
      }
    ]
  }
}

describe('canvasLayout & canvasMutation', () => {
  it('lays out a layered DAG left-to-right without overlapping boxes and handles cycles', () => {
    const boxes = layoutSubgraph(
      [
        { key: 'a', title: '起点' },
        { key: 'b', title: '分支 1' },
        { key: 'c', title: '分支 2' },
        { key: 'd', title: '汇总' }
      ],
      [
        { fromKey: 'a', toKey: 'b' },
        { fromKey: 'a', toKey: 'c' },
        { fromKey: 'b', toKey: 'd' },
        { fromKey: 'c', toKey: 'd' }
      ],
      { direction: 'lr', originX: 100, originY: 100 }
    )

    expect(boxes.get('a')!.x).toBeLessThan(boxes.get('b')!.x)
    expect(boxes.get('b')!.x).toBe(boxes.get('c')!.x)
    expect(boxes.get('b')!.x).toBeLessThan(boxes.get('d')!.x)
    // Vertical stacking without overlap in middle layer
    expect(boxes.get('b')!.y + boxes.get('b')!.height).toBeLessThan(boxes.get('c')!.y)

    // Cycles do not infinite-loop and every node receives finite coordinates
    const cyclic = layoutSubgraph(
      [
        { key: 'x', title: 'X' },
        { key: 'y', title: 'Y' }
      ],
      [
        { fromKey: 'x', toKey: 'y' },
        { fromKey: 'y', toKey: 'x' }
      ]
    )
    expect(Number.isFinite(cyclic.get('x')!.x)).toBe(true)
    expect(Number.isFinite(cyclic.get('y')!.y)).toBe(true)
  })

  it('appends AI side-by-side proposal to the right without modifying any human card or edge', () => {
    const base = makeHumanDoc()
    const baseSnapshot = JSON.stringify(base)
    const oldBounds = computeCanvasBounds(base.nodes)

    const res = appendSubgraphToDoc(
      base,
      {
        cards: [
          { ref: 'root', title: 'AI 理解方案', body: '并排落图方便对照', color: 'sage' },
          { ref: 'note', title: '批注疑问', body: '需要确认离线场景', color: 'amber', collapsed: true }
        ],
        edges: [
          { from: 'root', to: 'note', label: '拆分', color: 'sage', pattern: 'solid' },
          { from: 'note', to: 'C1', label: '批注', color: 'amber', pattern: 'dashed' }
        ]
      },
      { gap: 180 }
    )

    // Base object untouched
    expect(JSON.stringify(base)).toBe(baseSnapshot)
    // Pre-existing nodes & edges preserved byte-for-byte at the prefix
    expect(res.nextDoc.nodes.slice(0, 2)).toEqual(base.nodes)
    expect(res.nextDoc.edges.slice(0, 1)).toEqual(base.edges)

    // Distinct letter prefix picked automatically (human used C -> AI picks B)
    expect(res.addedCards.map((c) => c.cid)).toEqual(['B1', 'B2'])
    expect(res.addedCards.every((c) => c.x >= oldBounds.maxX + 180)).toBe(true)
    expect(res.addedEdges).toHaveLength(2)
    expect(res.addedEdges[1].toCid).toBe('C1')
    expect(res.addedEdges[1].color).toBe('amber')
    expect(res.addedEdges[1].pattern).toBe('dashed')
  })

  it('rejects CID collisions, invalid visual presets, missing endpoints, and self-loops', () => {
    const base = makeHumanDoc()

    expect(() =>
      appendSubgraphToDoc(base, { cards: [{ cid: 'C1', title: '覆盖尝试' }] })
    ).toThrow('already exists')

    expect(() =>
      appendSubgraphToDoc(base, {
        cards: [{ title: '非法色标', color: 'neon-pink' as never }]
      })
    ).toThrow('Invalid card color')

    expect(() =>
      appendSubgraphToDoc(base, {
        edges: [{ from: 'C1', to: 'Z99', label: '断链' }]
      })
    ).toThrow('not found')

    expect(() =>
      appendSubgraphToDoc(base, {
        edges: [{ from: 'C1', to: 'C1', label: '自环' }]
      })
    ).toThrow('Self-loop')
  })

  it('places a single card cleanly near a target card without colliding with existing cards', () => {
    const base = makeHumanDoc()
    // C1 is at x=60..320, y=80..210; C2 occupies x=400..660, y=80..210
    const res = appendCardToDoc(base, {
      title: 'C1 旁边的批注',
      near: 'C1',
      color: 'amber'
    })
    // Must step down to avoid overlapping C2 at (400, 80)
    expect(res.card.y).toBeGreaterThan(210)
    expect(res.nextDoc.nodes.slice(0, 2)).toEqual(base.nodes)
  })

  it('computeVisibleFitViewport centers graph inside unobscured strip between left and right overlays', () => {
    const boxes = [
      { x: 0, y: 0, width: 200, height: 100 },
      { x: 200, y: 0, width: 200, height: 100 }
    ]
    // Container 1400×900, left sidebar 200px, right dock 600px -> visible strip is [200..800], center X = 500
    const vp = computeVisibleFitViewport(boxes, 1400, 900, {
      insetLeft: 200,
      insetRight: 600,
      padding: 0.2,
      maxZoom: 1
    })
    expect(vp).not.toBeNull()
    // Graph center X = 200 -> screen center X = vp.x + 200 * vp.zoom must equal 500
    expect(Math.round(vp!.x + 200 * vp!.zoom)).toBe(500)
    // Graph center Y = 50 -> screen center Y = vp.y + 50 * vp.zoom must equal 450
    expect(Math.round(vp!.y + 50 * vp!.zoom)).toBe(450)
  })
})
