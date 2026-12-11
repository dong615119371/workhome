import { describe, expect, it } from 'vitest'
import type { CanvasDoc } from '@shared/types'
import {
  computeCanvasBounds,
  computeVisibleFitViewport,
  layoutSubgraph,
  nodeToRectBox,
  rectsOverlap
} from '@shared/canvasLayout'
import {
  appendCardToDoc,
  appendSubgraphToDoc,
  editAuthorizedCardInDoc,
  isCanvasReadOnly
} from '@shared/canvasMutation'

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

  it('relocates explicit-coordinate cards that overlap existing cards while keeping non-overlapping explicit coords', () => {
    const base = makeHumanDoc()
    // C1 occupies x=60..320, y=80..210; C2 occupies x=400..660, y=80..210 (maxX=660, minY=80)
    const oldBounds = computeCanvasBounds(base.nodes)
    const existingBoxes = base.nodes.map(nodeToRectBox)

    const res = appendSubgraphToDoc(
      base,
      {
        cards: [
          // Auto-placed card lands at (bounds.maxX + 200, bounds.minY) = (860, 80)
          { ref: 'auto', title: '自动排版卡片', body: '默认落右侧安全区' },
          // Directly overlaps C1 -> must be relocated to right safe zone without overlapping `auto`
          { ref: 'overlap1', title: '重叠显式卡片 1', x: 80, y: 90 },
          // Violates 24px clearance margin below C1 (210 + 15 = 225 < 234) -> must be relocated and stacked
          { ref: 'overlap2', title: '边界不足 24px', x: 60, y: 225 },
          // Exact 24px clearance below C1 (210 + 24 = 234) -> must stay untouched
          { ref: 'exactClear', title: '精确 24px 间距', x: 60, y: 234 },
          // Far below existing cards -> must stay untouched
          { ref: 'farClear', title: '远端显式卡片', x: 100, y: 520 }
        ]
      },
      { gap: 200 }
    )

    // Pre-existing human cards & edges remain byte-for-byte untouched
    expect(res.nextDoc.nodes.slice(0, 2)).toEqual(base.nodes)
    expect(res.nextDoc.edges.slice(0, 1)).toEqual(base.edges)

    const byRef = new Map(res.addedCards.map((c) => [c.ref!, c]))
    const auto = byRef.get('auto')!
    const overlap1 = byRef.get('overlap1')!
    const overlap2 = byRef.get('overlap2')!
    const exactClear = byRef.get('exactClear')!
    const farClear = byRef.get('farClear')!

    // Non-overlapping explicit coordinates remain untouched
    expect({ x: exactClear.x, y: exactClear.y }).toEqual({ x: 60, y: 234 })
    expect({ x: farClear.x, y: farClear.y }).toEqual({ x: 100, y: 520 })

    // Overlapping explicit coordinates are relocated to safe right-hand zone (>= maxX + gap)
    expect(overlap1.x).toBe(oldBounds.maxX + 200)
    expect(overlap2.x).toBe(oldBounds.maxX + 200)

    // Every newly added card has >= 24px clearance from every existing node
    for (const added of res.addedCards) {
      for (const existing of existingBoxes) {
        expect(rectsOverlap(added, existing, 24)).toBe(false)
      }
    }

    // Relocated cards do not overlap each other or the auto-placed card in the safe zone
    expect(rectsOverlap(overlap1, auto, 24)).toBe(false)
    expect(rectsOverlap(overlap2, auto, 24)).toBe(false)
    expect(rectsOverlap(overlap1, overlap2, 24)).toBe(false)
    expect(overlap2.y).toBeGreaterThanOrEqual(overlap1.y + overlap1.height + 24)
  })

  it('also checks group nodes when relocating overlapping explicit coordinates', () => {
    const docWithGroup: CanvasDoc = {
      'x-wb': { version: 1, nextCid: 1 },
      nodes: [
        {
          id: 'grp-1',
          type: 'group',
          label: 'Existing Group',
          x: 0,
          y: 0,
          width: 500,
          height: 300
        }
      ],
      edges: []
    }

    const res = appendSubgraphToDoc(
      docWithGroup,
      { cards: [{ ref: 'a', title: 'Inside Group', x: 40, y: 40 }] },
      { gap: 180 }
    )

    expect(res.nextDoc.nodes.slice(0, 1)).toEqual(docWithGroup.nodes)
    expect(res.addedCards[0].x).toBe(500 + 180)
    expect(rectsOverlap(res.addedCards[0], nodeToRectBox(docWithGroup.nodes[0]), 24)).toBe(false)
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

  it('editAuthorizedCardInDoc edits AI-editable unlocked cards immutably while preserving geometry and permissions', () => {
    const doc: CanvasDoc = {
      'x-wb': { version: 1, nextCid: 4, viewport: { x: 10, y: 20, zoom: 1.2 } },
      nodes: [
        {
          id: 'n-auth',
          type: 'text',
          x: 120,
          y: 140,
          width: 300,
          height: 160,
          text: '# 原标题\n\n原正文',
          'x-wb': {
            cid: 'C1',
            title: '原标题',
            body: '原正文',
            tag: 'old',
            colorPreset: 'stone',
            collapsed: true,
            aiEditable: true
          }
        },
        {
          id: 'n-file',
          type: 'file',
          file: 'sub/spec.canvas',
          x: 500,
          y: 140,
          width: 240,
          height: 120,
          'x-wb': {
            cid: 'C2',
            title: '子画布入口',
            body: '',
            aiEditable: true,
            subCanvasReadOnly: true
          }
        }
      ],
      edges: [{ id: 'e1', fromNode: 'n-auth', toNode: 'n-file', label: 'links' }]
    }
    const beforeSnapshot = JSON.stringify(doc)

    const res = editAuthorizedCardInDoc(doc, 'c1', {
      title: '  更新后标题  ',
      body: '更新后正文',
      tag: 'v2',
      color: 'sage',
      collapsed: false
    })

    expect(JSON.stringify(doc)).toBe(beforeSnapshot)
    expect(res.updatedCard).toEqual({
      id: 'n-auth',
      cid: 'C1',
      title: '更新后标题',
      color: 'sage'
    })
    const edited = res.nextDoc.nodes[0]
    expect(edited.id).toBe('n-auth')
    expect(edited.x).toBe(120)
    expect(edited.y).toBe(140)
    expect(edited.width).toBe(300)
    expect(edited.height).toBe(160)
    expect(edited.text).toBe('# 更新后标题\n\n更新后正文')
    expect(edited['x-wb']).toEqual({
      cid: 'C1',
      title: '更新后标题',
      body: '更新后正文',
      tag: 'v2',
      colorPreset: 'sage',
      collapsed: false,
      aiEditable: true
    })
    // Other nodes, edges, and doc viewport remain untouched
    expect(res.nextDoc.nodes[1]).toEqual(doc.nodes[1])
    expect(res.nextDoc.edges).toEqual(doc.edges)
    expect(res.nextDoc['x-wb']).toEqual(doc['x-wb'])

    // File/link nodes keep their type & file ref without injecting `text`, and preserve subCanvasReadOnly
    const fileEdit = editAuthorizedCardInDoc(res.nextDoc, 'C2', { body: '备注补充', tag: '' })
    const editedFileNode = fileEdit.nextDoc.nodes[1]
    expect(editedFileNode.type).toBe('file')
    expect(editedFileNode.file).toBe('sub/spec.canvas')
    expect(editedFileNode.text).toBeUndefined()
    expect(editedFileNode['x-wb']?.subCanvasReadOnly).toBe(true)
    expect(editedFileNode['x-wb']?.aiEditable).toBe(true)
    expect(editedFileNode['x-wb']?.body).toBe('备注补充')
    expect(editedFileNode['x-wb']?.tag).toBeUndefined()
  })

  it('editAuthorizedCardInDoc enforces read-only canvas, AI-editable whitelist, lock, and patch validation', () => {
    expect(isCanvasReadOnly({ nodes: [], edges: [] })).toBe(false)
    expect(isCanvasReadOnly({ 'x-wb': { version: 1, nextCid: 1, readOnly: true }, nodes: [], edges: [] })).toBe(true)

    const base: CanvasDoc = {
      'x-wb': { version: 1, nextCid: 4 },
      nodes: [
        {
          id: 'n-protected',
          type: 'text',
          x: 0,
          y: 0,
          width: 240,
          height: 120,
          'x-wb': { cid: 'C1', title: '受保护卡片' }
        },
        {
          id: 'n-locked',
          type: 'text',
          x: 300,
          y: 0,
          width: 240,
          height: 120,
          'x-wb': { cid: 'C2', title: '锁定卡片', aiEditable: true, locked: true }
        },
        {
          id: 'n-ok',
          type: 'text',
          x: 600,
          y: 0,
          width: 240,
          height: 120,
          'x-wb': { cid: 'C3', title: '可改卡片', aiEditable: true }
        }
      ],
      edges: []
    }

    expect(() => editAuthorizedCardInDoc(base, 'C1', { title: 'hack' })).toThrow(/protected.*propose/i)
    expect(() => editAuthorizedCardInDoc(base, 'C2', { title: 'hack' })).toThrow(/locked/i)
    expect(() => editAuthorizedCardInDoc(base, 'Z99', { title: 'hack' })).toThrow(/not found/i)
    expect(() => editAuthorizedCardInDoc(base, 'C3', {})).toThrow(/No editable fields/i)
    expect(() => editAuthorizedCardInDoc(base, 'C3', { color: 'invalid' as never })).toThrow(
      'Invalid card color'
    )

    const readOnlyDoc: CanvasDoc = {
      ...base,
      'x-wb': { version: 1, nextCid: 4, readOnly: true }
    }
    expect(() => editAuthorizedCardInDoc(readOnlyDoc, 'C3', { title: 'hack' })).toThrow(/read-only/i)
  })
})
