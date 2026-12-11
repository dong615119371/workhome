import { describe, expect, it } from 'vitest'
import {
  analyzeSelectionExtraction,
  buildClipboardFromSelection,
  buildExtractedSubCanvas,
  instantiateClipboard,
  type CanvasClipboardPayload
} from '@/lib/canvasSelection'
import type { CardNodeData, WorkbenchEdge, WorkbenchNode } from '@/store/types'

function makeNode(
  id: string,
  cid: string,
  x: number,
  y: number,
  data: Partial<CardNodeData> = {},
  size: { width?: number; height?: number; measuredWidth?: number; measuredHeight?: number } = {}
): WorkbenchNode {
  return {
    id,
    type: 'card',
    position: { x, y },
    width: size.width ?? 260,
    height: size.height ?? 130,
    ...(size.measuredWidth !== undefined || size.measuredHeight !== undefined
      ? {
          measured: {
            width: size.measuredWidth ?? 260,
            height: size.measuredHeight ?? 130
          }
        }
      : {}),
    data: {
      cid,
      title: '',
      body: '',
      colorPreset: 'none',
      ...data
    }
  }
}

function makeEdge(
  id: string,
  source: string,
  target: string,
  data: Partial<WorkbenchEdge['data']> & { label?: string } = {},
  handles: { sourceHandle?: string | null; targetHandle?: string | null } = {}
): WorkbenchEdge {
  return {
    id,
    source,
    target,
    sourceHandle: handles.sourceHandle ?? null,
    targetHandle: handles.targetHandle ?? null,
    type: 'semantic',
    data: { label: '', ...data }
  }
}

function sequentialIds(prefix = 'new'): () => string {
  let counter = 0
  return () => `${prefix}-${++counter}`
}

/** Shared graph: a (100,100, measured 300x150) -> b (450,260), plus an outsider. */
function clipboardFixture(): { nodes: WorkbenchNode[]; edges: WorkbenchEdge[] } {
  const a = makeNode(
    'n-a',
    'C2',
    100,
    100,
    {
      title: '卡片 A',
      body: '正文 A',
      tag: '重点',
      colorPreset: 'sage',
      collapsed: true,
      linkedCanvasFile: 'sub/a.canvas'
    },
    { measuredWidth: 300, measuredHeight: 150 }
  )
  const b = makeNode(
    'n-b',
    'A3',
    450,
    260,
    {
      title: '卡片 B',
      body: '正文 B',
      colorPreset: 'amber',
      rawNodeType: 'file',
      rawFile: 'assets/a.png'
    },
    { width: 260, height: 120 }
  )
  const outside = makeNode('n-out', 'C9', 900, 100, { title: '外部' })
  const edges: WorkbenchEdge[] = [
    makeEdge(
      'e-ab',
      'n-a',
      'n-b',
      { label: '推进', colorPreset: 'amber', strokePattern: 'dashed' },
      { sourceHandle: 'r', targetHandle: 'l' }
    ),
    makeEdge('e-out', 'n-b', 'n-out', { label: '不应复制' }),
    makeEdge('e-in', 'n-out', 'n-a', { label: '入边不应复制' })
  ]
  return { nodes: [a, b, outside], edges }
}

describe('buildClipboardFromSelection', () => {
  it('copies a single card with zero relative offset and measured size', () => {
    const { nodes, edges } = clipboardFixture()
    const clip = buildClipboardFromSelection(nodes, edges, ['n-a'])

    expect(clip).not.toBeNull()
    expect(clip?.cards).toHaveLength(1)
    expect(clip?.cards[0]).toMatchObject({
      sourceId: 'n-a',
      cidPrefix: 'C',
      relX: 0,
      relY: 0,
      width: 300,
      height: 150,
      title: '卡片 A',
      body: '正文 A',
      tag: '重点',
      colorPreset: 'sage',
      collapsed: true,
      linkedCanvasFile: 'sub/a.canvas'
    })
    expect(clip?.width).toBe(300)
    expect(clip?.height).toBe(150)
    // The only edge touching n-a is the external incoming one.
    expect(clip?.edges).toEqual([])
  })

  it('preserves relative offsets, bounding box, and internal edges only', () => {
    const { nodes, edges } = clipboardFixture()
    // Selection order intentionally reversed: collection follows node order.
    const clip = buildClipboardFromSelection(nodes, edges, new Set(['n-b', 'n-a']))

    expect(clip?.cards.map((c) => c.sourceId)).toEqual(['n-a', 'n-b'])
    expect(clip?.cards[1]).toMatchObject({
      sourceId: 'n-b',
      cidPrefix: 'A',
      relX: 350,
      relY: 160,
      rawNodeType: 'file',
      rawFile: 'assets/a.png'
    })
    // Bounds: min (100,100) -> max (450+260, 260+120) = (710,380).
    expect(clip?.width).toBe(610)
    expect(clip?.height).toBe(280)
    expect(clip?.edges).toEqual([
      {
        fromSourceId: 'n-a',
        toSourceId: 'n-b',
        sourceHandle: 'r',
        targetHandle: 'l',
        label: '推进',
        colorPreset: 'amber',
        strokePattern: 'dashed'
      }
    ])
  })

  it('returns null for an empty or unknown selection', () => {
    const { nodes, edges } = clipboardFixture()
    expect(buildClipboardFromSelection(nodes, edges, [])).toBeNull()
    expect(buildClipboardFromSelection(nodes, edges, ['missing'])).toBeNull()
  })
})

describe('instantiateClipboard', () => {
  it('pastes a single card at the anchor with a fresh CID and no autofocus', () => {
    const { nodes, edges } = clipboardFixture()
    const clip = buildClipboardFromSelection(nodes, edges, ['n-a'])!
    const pasted = instantiateClipboard(clip, nodes, { x: 500, y: 600 }, sequentialIds())

    expect(pasted.nodes).toHaveLength(1)
    const node = pasted.nodes[0]
    expect(node.id).toBe('new-1')
    expect(node.id).not.toBe('n-a')
    expect(node.position).toEqual({ x: 500, y: 600 })
    expect(node.selected).toBe(true)
    expect(node.data.autoFocusTitle).toBe(false)
    expect(node.data.cid).not.toBe('C2')
    expect(node.data).toMatchObject({
      title: '卡片 A',
      body: '正文 A',
      tag: '重点',
      colorPreset: 'sage',
      collapsed: true,
      linkedCanvasFile: 'sub/a.canvas'
    })
    expect(node.width).toBe(300)
    expect(node.height).toBe(150)
    // New CID is a C-prefix card, so nextCCid follows it.
    const num = Number(node.data.cid.slice(1))
    expect(node.data.cid.startsWith('C')).toBe(true)
    expect(pasted.nextCCid).toBe(num + 1)
  })

  it('pastes multi-card selections across canvases preserving offsets, edges, linked and raw files', () => {
    const { nodes, edges } = clipboardFixture()
    const clip = buildClipboardFromSelection(nodes, edges, ['n-a', 'n-b'])!

    // Cross-canvas: target canvas only holds an unrelated C1 card.
    const targetCanvas = [makeNode('other-1', 'C1', 0, 0, { title: '目标画布' })]
    const pasted = instantiateClipboard(clip, targetCanvas, { x: 1000, y: 1000 }, sequentialIds('paste'))

    expect(pasted.nodes.map((n) => n.position)).toEqual([
      { x: 1000, y: 1000 },
      { x: 1350, y: 1160 }
    ])
    // a keeps the C prefix (C1 taken -> C2); b keeps the A prefix (A1 free).
    expect(pasted.nodes.map((n) => n.data.cid)).toEqual(['C2', 'A1'])
    expect(pasted.nodes[0].data.linkedCanvasFile).toBe('sub/a.canvas')
    expect(pasted.nodes[1].data).toMatchObject({
      rawNodeType: 'file',
      rawFile: 'assets/a.png',
      title: '卡片 B'
    })
    expect(pasted.nodes.every((n) => n.selected)).toBe(true)
    expect(pasted.nextCCid).toBe(3)

    expect(pasted.edges).toHaveLength(1)
    expect(pasted.edges[0]).toMatchObject({
      id: 'paste-3',
      source: 'paste-1',
      target: 'paste-2',
      sourceHandle: 'r',
      targetHandle: 'l',
      type: 'semantic',
      selected: false
    })
    expect(pasted.edges[0].data).toEqual({
      label: '推进',
      colorPreset: 'amber',
      strokePattern: 'dashed',
      isNew: false
    })
  })

  it('duplicates at an offset without CID duplicates across existing and newly pasted cards', () => {
    const nodes = [
      makeNode('n1', 'C1', 0, 0, { title: '一' }),
      makeNode('n2', 'C2', 400, 0, { title: '二' }),
      makeNode('n3', 'C3', 800, 0, { title: '三' }),
      makeNode('n4', 'C4', 1200, 0, { title: '四' })
    ]
    const edges: WorkbenchEdge[] = [
      makeEdge('e12', 'n1', 'n2', { label: '一二' }),
      makeEdge('e23', 'n2', 'n3', { label: '二三' })
    ]
    const clip = buildClipboardFromSelection(nodes, edges, ['n1', 'n2', 'n3'])!
    // Duplicate-style paste: originals shifted by (+36, +36).
    const pasted = instantiateClipboard(clip, nodes, { x: 36, y: 36 }, sequentialIds())

    expect(pasted.nodes.map((n) => n.position)).toEqual([
      { x: 36, y: 36 },
      { x: 436, y: 36 },
      { x: 836, y: 36 }
    ])
    const allCids = [...nodes, ...pasted.nodes].map((n) => n.data.cid)
    expect(new Set(allCids).size).toBe(allCids.length)
    expect(pasted.nodes.map((n) => n.data.cid)).toEqual(['C5', 'C6', 'C7'])
    expect(pasted.nextCCid).toBe(8)
    expect(pasted.edges.map((e) => [e.source, e.target])).toEqual([
      [pasted.nodes[0].id, pasted.nodes[1].id],
      [pasted.nodes[1].id, pasted.nodes[2].id]
    ])
  })

  it('handles an empty clipboard and skips edges pointing outside the pasted cards', () => {
    const empty: CanvasClipboardPayload = { cards: [], edges: [], width: 0, height: 0 }
    expect(instantiateClipboard(empty, [], { x: 0, y: 0 }, sequentialIds())).toEqual({
      nodes: [],
      edges: [],
      nextCCid: 1
    })

    const dangling: CanvasClipboardPayload = {
      cards: [
        {
          sourceId: 'ghost-src',
          cidPrefix: 'C',
          relX: 0,
          relY: 0,
          width: 260,
          height: 130,
          title: '孤儿',
          body: '',
          colorPreset: 'none'
        }
      ],
      edges: [
        { fromSourceId: 'ghost-src', toSourceId: 'not-copied', label: '悬空' }
      ],
      width: 260,
      height: 130
    }
    const pasted = instantiateClipboard(dangling, [], { x: 10, y: 20 }, sequentialIds())
    expect(pasted.nodes).toHaveLength(1)
    expect(pasted.edges).toEqual([])
  })

  it('allocates unique ids by default when no idFactory is provided', () => {
    const { nodes, edges } = clipboardFixture()
    const clip = buildClipboardFromSelection(nodes, edges, ['n-a', 'n-b'])!
    const pasted = instantiateClipboard(clip, nodes, { x: 0, y: 0 })
    const ids = [pasted.nodes[0].id, pasted.nodes[1].id, pasted.edges[0].id]
    expect(new Set(ids).size).toBe(3)
    expect(ids.some((id) => nodes.some((n) => n.id === id))).toBe(false)
  })
})

describe('analyzeSelectionExtraction', () => {
  it('counts a single external entry and suggests the entry card title', () => {
    const nodes = [
      makeNode('o1', 'C1', -400, 0, { title: '上游' }),
      makeNode('a', 'C2', 0, 0, { title: '入口卡' }),
      makeNode('b', 'C3', 400, 0, { title: 'follow' })
    ]
    const edges = [
      makeEdge('e-in', 'o1', 'a', { label: '进入' }),
      makeEdge('e-ab', 'a', 'b', { label: '内部' })
    ]

    const analysis = analyzeSelectionExtraction(nodes, edges, ['a', 'b'])
    expect(analysis).toMatchObject({
      selectedCount: 2,
      internalEdgeCount: 1,
      externalEdgeCount: 1,
      externalNeighborCount: 1,
      suggestedName: '入口卡'
    })
    // Bounds span (0,0) -> (660,130).
    expect(analysis?.bounds).toEqual({ minX: 0, minY: 0, width: 660, height: 130 })
    expect(analysis?.center).toEqual({ x: 330, y: 65 })
  })

  it('counts multiple external neighbors and prefers the incoming-edge entry over node order', () => {
    // b appears first in the node array, but a receives the incoming edge.
    const nodes = [
      makeNode('b', 'C3', 400, 0, { title: '先出现但不是入口' }),
      makeNode('a', 'C2', 0, 0, { title: '真正的入口' }),
      makeNode('o1', 'C1', -400, 0, { title: '甲' }),
      makeNode('o2', 'C4', 400, 400, { title: '乙' }),
      makeNode('o3', 'C5', -400, 400, { title: '丙' })
    ]
    const edges = [
      makeEdge('e1', 'o1', 'a', { label: '入' }),
      makeEdge('e2', 'o2', 'b', { label: '入' }),
      makeEdge('e3', 'a', 'o3', { label: '出' }),
      makeEdge('e4', 'a', 'b', { label: '内部' }),
      makeEdge('e5', 'o1', 'o2', { label: '外部之间' })
    ]

    const analysis = analyzeSelectionExtraction(nodes, edges, ['a', 'b'])
    expect(analysis).toMatchObject({
      selectedCount: 2,
      internalEdgeCount: 1,
      externalEdgeCount: 3,
      externalNeighborCount: 3,
      suggestedName: '真正的入口'
    })
  })

  it('falls back to the first titled selected card, then to an empty string', () => {
    const untitled = makeNode('a', 'C1', 0, 0, { title: '' })
    const titled = makeNode('b', 'C2', 400, 0, { title: '兜底标题' })
    expect(analyzeSelectionExtraction([untitled, titled], [], ['a', 'b'])?.suggestedName).toBe(
      '兜底标题'
    )
    expect(
      analyzeSelectionExtraction([untitled], [], ['a'])?.suggestedName
    ).toBe('')
    expect(analyzeSelectionExtraction([untitled], [], [])).toBeNull()
    expect(analyzeSelectionExtraction([untitled], [], ['missing'])).toBeNull()
  })
})

describe('buildExtractedSubCanvas', () => {
  function extractionFixture(): { nodes: WorkbenchNode[]; edges: WorkbenchEdge[] } {
    const nodes = [
      makeNode('o1', 'C1', 0, 100, { title: '左侧外部' }),
      makeNode('a', 'C2', 400, 100, { title: '入口卡', body: 'A 正文' }),
      makeNode('b', 'C3', 800, 100, { title: '下一卡', body: 'B 正文' }),
      makeNode('o2', 'C4', 1200, 400, { title: '右下外部' })
    ]
    const edges: WorkbenchEdge[] = [
      makeEdge(
        'e-in-1',
        'o1',
        'a',
        { label: '输入', colorPreset: 'amber', strokePattern: 'dashed' },
        { sourceHandle: 'r', targetHandle: 'l' }
      ),
      // Rewires to the same (o1 -> portal, 输入) and must merge away.
      makeEdge('e-in-2', 'o1', 'b', { label: '输入' }, { sourceHandle: 'b', targetHandle: 't' }),
      makeEdge('e-bypass', 'o1', 'o2', { label: '旁路' }),
      makeEdge('e-inner', 'a', 'b', { label: '内部边' }),
      makeEdge(
        'e-out-1',
        'b',
        'o2',
        { label: '输出', colorPreset: 'sage', strokePattern: 'dotted' },
        { sourceHandle: 'r', targetHandle: 'l' }
      ),
      // Rewires to the same (portal -> o2, 输出) and must merge away.
      makeEdge('e-out-2', 'a', 'o2', { label: '输出' })
    ]
    return { nodes, edges }
  }

  it('builds the shifted sub-document and replaces the selection with a centered portal', () => {
    const { nodes, edges } = extractionFixture()
    const result = buildExtractedSubCanvas({
      nodes,
      edges,
      selectedIds: ['a', 'b'],
      subCanvasFileName: 'sub/extracted.canvas',
      subCanvasTitle: '提取子画布',
      portalNodeId: 'portal-1'
    })

    expect(result).not.toBeNull()
    const { subDoc, remainingNodes, remainingEdges, portalNode, nextCCid } = result!

    // Sub-document: selection top-left moved to (80,80), internal edge only.
    expect(subDoc.nodes.map((n) => n.id)).toEqual(['a', 'b'])
    expect(subDoc.nodes.map((n) => [n.x, n.y])).toEqual([
      [80, 80],
      [480, 80]
    ])
    expect(subDoc.nodes.map((n) => n['x-wb']?.cid)).toEqual(['C2', 'C3'])
    expect(subDoc.nodes.map((n) => n['x-wb']?.title)).toEqual(['入口卡', '下一卡'])
    expect(subDoc.edges).toHaveLength(1)
    expect(subDoc.edges[0]).toMatchObject({
      id: 'e-inner',
      fromNode: 'a',
      toNode: 'b',
      label: '内部边'
    })
    expect(subDoc['x-wb']?.nextCid).toBe(4)

    // Remaining graph keeps only the outside cards (portal returned separately).
    expect(remainingNodes.map((n) => n.id)).toEqual(['o1', 'o2'])

    // Portal: 260x130 centered on the selection bounds center (730,165).
    expect(portalNode).toMatchObject({
      id: 'portal-1',
      type: 'card',
      position: { x: 600, y: 100 },
      width: 260,
      height: 130,
      selected: true
    })
    expect(portalNode.data).toMatchObject({
      title: '提取子画布',
      body: '',
      colorPreset: 'none',
      linkedCanvasFile: 'sub/extracted.canvas'
    })
    // Smallest C-prefix CID unused by the remaining cards (C1, C4 present).
    expect(portalNode.data.cid).toBe('C2')
    expect(remainingNodes.some((n) => n.data.cid === portalNode.data.cid)).toBe(false)
    expect(nextCCid).toBe(5)

    // Boundary edges rewired, duplicates merged, labels/handles preserved.
    expect(remainingEdges).toHaveLength(3)
    const incoming = remainingEdges.find((e) => e.target === 'portal-1')!
    expect(incoming).toMatchObject({
      id: 'e-in-1',
      source: 'o1',
      target: 'portal-1',
      sourceHandle: 'r',
      targetHandle: null
    })
    expect(incoming.data).toEqual({
      label: '输入',
      colorPreset: 'amber',
      strokePattern: 'dashed',
      isNew: false
    })

    const outgoing = remainingEdges.find((e) => e.source === 'portal-1')!
    expect(outgoing).toMatchObject({
      id: 'e-out-1',
      source: 'portal-1',
      target: 'o2',
      sourceHandle: null,
      targetHandle: 'l'
    })
    expect(outgoing.data).toEqual({
      label: '输出',
      colorPreset: 'sage',
      strokePattern: 'dotted',
      isNew: false
    })

    // Untouched outside-to-outside edge survives verbatim.
    const bypass = remainingEdges.find((e) => e.id === 'e-bypass')!
    expect(bypass).toMatchObject({ source: 'o1', target: 'o2' })
    expect(bypass?.data?.label).toBe('旁路')
  })

  it('extracts a single-card selection and centers the portal on it', () => {
    const nodes = [
      makeNode('a', 'C1', 200, 200, { title: '孤岛' }),
      makeNode('o1', 'C2', 800, 200, { title: '外部' })
    ]
    const edges = [makeEdge('e-out', 'a', 'o1', { label: '其实有出边' })]
    const result = buildExtractedSubCanvas({
      nodes,
      edges: [edges[0]],
      selectedIds: ['a'],
      subCanvasFileName: 'solo.canvas',
      subCanvasTitle: 'Solo',
      portalNodeId: 'portal-solo'
    })

    expect(result?.subDoc.nodes).toHaveLength(1)
    expect(result?.subDoc.nodes[0]).toMatchObject({ id: 'a', x: 80, y: 80 })
    expect(result?.subDoc.edges).toEqual([])
    expect(result?.remainingEdges).toHaveLength(1)
    expect(result?.remainingEdges[0]).toMatchObject({
      source: 'portal-solo',
      target: 'o1'
    })
    // Card center is (330, 265); portal top-left = center - (130, 65).
    expect(result?.portalNode.position).toEqual({ x: 200, y: 200 })
  })

  it('returns null when the selection contains no existing nodes', () => {
    const { nodes, edges } = extractionFixture()
    expect(
      buildExtractedSubCanvas({
        nodes,
        edges,
        selectedIds: [],
        subCanvasFileName: 'x.canvas',
        subCanvasTitle: 'X'
      })
    ).toBeNull()
    expect(
      buildExtractedSubCanvas({
        nodes,
        edges,
        selectedIds: ['missing'],
        subCanvasFileName: 'x.canvas',
        subCanvasTitle: 'X'
      })
    ).toBeNull()
  })
})
