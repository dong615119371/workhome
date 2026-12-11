import { describe, expect, it } from 'vitest'
import type { CanvasDoc } from '@shared/types'
import { cloneSnapshot, flowToRawDoc, rawDocToFlow } from '@/store/canvasCodec'

describe('canvasCodec', () => {
  it('round-trips cards, custom CIDs, ports, and edge visuals without loss', () => {
    const raw: CanvasDoc = {
      'x-wb': { version: 1, nextCid: 4 },
      nodes: [
        {
          id: 'n1',
          type: 'text',
          x: 100.4,
          y: 200.6,
          width: 300,
          height: 150,
          text: '# 核心架构\n\n保持纯函数可测',
          'x-wb': {
            cid: 'A0',
            title: '核心架构',
            body: '保持纯函数可测',
            colorPreset: 'glow',
            collapsed: true
          }
        },
        {
          id: 'n2',
          type: 'text',
          x: 480,
          y: 220,
          width: 260,
          height: 120,
          text: '# 目标落地',
          'x-wb': {
            cid: 'C3',
            title: '目标落地',
            body: '',
            colorPreset: 'sage'
          }
        }
      ],
      edges: [
        {
          id: 'e1',
          fromNode: 'n1',
          fromSide: 'right',
          toNode: 'n2',
          toSide: 'left',
          fromEnd: 'none',
          toEnd: 'arrow',
          label: '推进',
          'x-wb': {
            colorPreset: 'amber',
            strokePattern: 'dashed'
          }
        }
      ]
    }

    const flow = rawDocToFlow(raw)
    expect(flow.nodes).toHaveLength(2)
    expect(flow.edges).toHaveLength(1)
    expect(flow.nextCid).toBe(4)
    expect(flow.nodes[0].data.cid).toBe('A0')
    expect(flow.nodes[0].data.collapsed).toBe(true)
    expect(flow.edges[0].sourceHandle).toBe('r')
    expect(flow.edges[0].targetHandle).toBe('l')

    const roundTripped = flowToRawDoc(flow.nodes, flow.edges, flow.nextCid)
    expect(roundTripped.nodes[0].x).toBe(100)
    expect(roundTripped.nodes[0].y).toBe(201)
    expect(roundTripped.nodes[0].text).toBe('# 核心架构\n\n保持纯函数可测')
    expect(roundTripped.nodes[0]['x-wb']?.cid).toBe('A0')
    expect(roundTripped.nodes[0]['x-wb']?.colorPreset).toBe('glow')
    expect(roundTripped.nodes[0]['x-wb']?.collapsed).toBe(true)
    expect(roundTripped.edges[0].fromSide).toBe('right')
    expect(roundTripped.edges[0].toSide).toBe('left')
    expect(roundTripped.edges[0].label).toBe('推进')
    expect(roundTripped.edges[0]['x-wb']).toEqual({
      colorPreset: 'amber',
      strokePattern: 'dashed'
    })
  })

  it('round-trips .canvas file link nodes while preserving x-wb metadata', () => {
    const raw: CanvasDoc = {
      nodes: [
        {
          id: 'sub1',
          type: 'file',
          file: '子方案.canvas',
          x: 40,
          y: 80,
          width: 280,
          height: 140,
          'x-wb': {
            cid: 'B2',
            title: '子方案',
            body: '这里是子画布链接说明',
            colorPreset: 'slate',
            collapsed: false
          }
        },
        {
          id: 'sub2',
          type: 'file',
          file: 'orphan.canvas',
          x: 360,
          y: 80,
          width: 260,
          height: 120
        }
      ],
      edges: []
    }

    const flow = rawDocToFlow(raw)
    expect(flow.nodes).toHaveLength(2)
    expect(flow.nodes[0].data.linkedCanvasFile).toBe('子方案.canvas')
    expect(flow.nodes[0].data.title).toBe('子方案')
    expect(flow.nodes[1].data.linkedCanvasFile).toBe('orphan.canvas')
    // Default title derives from filename when x-wb title is absent
    expect(flow.nodes[1].data.title).toBe('orphan')

    const saved = flowToRawDoc(flow.nodes, flow.edges, flow.nextCid)
    expect(saved.nodes[0].type).toBe('file')
    expect(saved.nodes[0].file).toBe('子方案.canvas')
    expect(saved.nodes[0].text).toBeUndefined()
    expect(saved.nodes[0]['x-wb']).toMatchObject({
      cid: 'B2',
      title: '子方案',
      body: '这里是子画布链接说明',
      colorPreset: 'slate',
      collapsed: false
    })

    const roundTripped = rawDocToFlow(saved)
    expect(roundTripped.nodes[0].data.linkedCanvasFile).toBe('子方案.canvas')
    expect(roundTripped.nodes[0].data.cid).toBe('B2')
    expect(roundTripped.nodes[0].data.body).toBe('这里是子画布链接说明')
    expect(roundTripped.nodes[0].data.colorPreset).toBe('slate')
    expect(roundTripped.nodes[0].data.title).toBe('子方案')
  })

  it('round-trips non-.canvas file and link nodes without flattening them to text', () => {
    const raw: CanvasDoc = {
      nodes: [
        {
          id: 'img1',
          type: 'file',
          file: 'assets/a.png',
          x: 20,
          y: 30,
          width: 300,
          height: 200
        },
        {
          id: 'link1',
          type: 'link',
          url: 'https://example.com',
          x: 380,
          y: 30,
          width: 260,
          height: 120
        }
      ],
      edges: []
    }

    const flow = rawDocToFlow(raw)
    expect(flow.nodes[0].data.rawNodeType).toBe('file')
    expect(flow.nodes[0].data.rawFile).toBe('assets/a.png')
    expect(flow.nodes[0].data.title).toBe('a.png')
    expect(flow.nodes[1].data.rawNodeType).toBe('link')
    expect(flow.nodes[1].data.rawUrl).toBe('https://example.com')
    expect(flow.nodes[1].data.title).toBe('https://example.com')

    const saved = flowToRawDoc(flow.nodes, flow.edges, flow.nextCid)
    expect(saved.nodes[0].type).toBe('file')
    expect(saved.nodes[0].file).toBe('assets/a.png')
    expect(saved.nodes[0].text).toBeUndefined()
    expect(saved.nodes[1].type).toBe('link')
    expect(saved.nodes[1].url).toBe('https://example.com')
    expect(saved.nodes[1].text).toBeUndefined()

    const roundTripped = rawDocToFlow(saved)
    expect(roundTripped.nodes[0].data.rawFile).toBe('assets/a.png')
    expect(roundTripped.nodes[1].data.rawUrl).toBe('https://example.com')
  })

  it('round-trips group nodes behind cards, drops group/dangling edges, and deduplicates invalid or conflicting CIDs', () => {
    const raw: CanvasDoc = {
      nodes: [
        { id: 'g1', type: 'group', x: 0, y: 0, width: 400, height: 400, label: '分组' },
        { id: 'n1', type: 'text', x: 10, y: 10, width: 120, height: 50, text: '# 卡片一', 'x-wb': { cid: 'c2' } },
        { id: 'n2', type: 'text', x: 200, y: 10, width: 240, height: 110, text: '# 卡片二', 'x-wb': { cid: 'C2' } },
        { id: 'n3', type: 'text', x: 400, y: 10, width: 240, height: 110, text: '# 卡片三', 'x-wb': { cid: 'bad-id' } }
      ],
      edges: [
        { id: 'e-valid', fromNode: 'n1', toNode: 'n2', label: '依赖' },
        { id: 'e-group', fromNode: 'g1', toNode: 'n1', label: '应被过滤' },
        { id: 'e-missing', fromNode: 'n1', toNode: 'does-not-exist', label: '孤立边' }
      ]
    }

    const { nodes, edges, nextCid } = rawDocToFlow(raw)
    expect(nodes.map((n) => n.id)).toEqual(['g1', 'n1', 'n2', 'n3'])
    expect(nodes[0].type).toBe('group')
    expect(nodes[0].zIndex).toBe(-1)
    expect(nodes[0].data.title).toBe('分组')
    expect(nodes[0].data.cid).toBe('')
    // Minimum card dimensions enforced
    expect(nodes[1].width).toBe(180)
    expect(nodes[1].height).toBe(88)
    // Unique normalized CIDs allocated for non-group cards
    const cids = nodes.slice(1).map((n) => n.data.cid)
    expect(cids[0]).toBe('C2')
    expect(new Set(cids).size).toBe(3)
    expect(nextCid).toBeGreaterThanOrEqual(4)
    expect(edges.map((e) => e.id)).toEqual(['e-valid'])

    const saved = flowToRawDoc(nodes, edges, nextCid)
    expect(saved.nodes[0]).toMatchObject({
      id: 'g1',
      type: 'group',
      label: '分组',
      x: 0,
      y: 0,
      width: 400,
      height: 400
    })
  })

  it('maps legacy edge kind labels when label is empty and omits default x-wb edge metadata on save', () => {
    const raw: CanvasDoc = {
      nodes: [
        { id: 'n1', type: 'text', x: 0, y: 0, width: 260, height: 120, text: '# A' },
        { id: 'n2', type: 'text', x: 320, y: 0, width: 260, height: 120, text: '# B' }
      ],
      edges: [
        { id: 'e1', fromNode: 'n1', toNode: 'n2', 'x-wb': { kind: 'constrain' } },
        { id: 'e2', fromNode: 'n2', toNode: 'n1', label: '自定义说明', 'x-wb': { kind: 'conflict' } }
      ]
    }

    const flow = rawDocToFlow(raw)
    expect(flow.edges[0].data?.label).toBe('约束')
    expect(flow.edges[1].data?.label).toBe('自定义说明')

    const saved = flowToRawDoc(flow.nodes, flow.edges, flow.nextCid)
    expect(saved.edges[0]['x-wb']).toBeUndefined()
    expect(saved.edges[1]['x-wb']).toBeUndefined()
  })

  it('cloneSnapshot isolates positions/data and clears transient edit flags', () => {
    const flow = rawDocToFlow({
      nodes: [{ id: 'n1', type: 'text', x: 10, y: 20, width: 260, height: 120, text: '# 标题' }],
      edges: []
    })
    flow.nodes[0].data.autoFocusTitle = true

    const snap = cloneSnapshot(flow.nodes, [
      {
        id: 'e1',
        source: 'n1',
        target: 'n1',
        type: 'semantic',
        data: { label: '说明', isNew: true }
      }
    ])

    flow.nodes[0].position.x = 999
    flow.nodes[0].data.title = '已修改'

    expect(snap.nodes[0].position.x).toBe(10)
    expect(snap.nodes[0].data.title).toBe('标题')
    expect(snap.nodes[0].data.autoFocusTitle).toBe(false)
    expect(snap.edges[0].data?.isNew).toBe(false)
  })

  it('round-trips card aiEditable/locked/subCanvasReadOnly flags and canvas readOnly state', () => {
    const raw: CanvasDoc = {
      'x-wb': { version: 1, nextCid: 3, readOnly: true },
      nodes: [
        {
          id: 'n1',
          type: 'text',
          x: 0,
          y: 0,
          width: 260,
          height: 120,
          text: '# Editable card',
          'x-wb': { cid: 'A1', title: 'Editable card', aiEditable: true }
        },
        {
          id: 'n2',
          type: 'file',
          file: 'spec.canvas',
          x: 320,
          y: 0,
          width: 260,
          height: 120,
          'x-wb': { cid: 'A2', title: 'Spec', locked: true, subCanvasReadOnly: true }
        }
      ],
      edges: []
    }

    const flow = rawDocToFlow(raw)
    expect(flow.readOnly).toBe(true)
    expect(flow.nodes[0].data.aiEditable).toBe(true)
    expect(flow.nodes[0].draggable).toBe(true)
    expect(flow.nodes[0].deletable).toBe(true)
    expect(flow.nodes[1].data.locked).toBe(true)
    expect(flow.nodes[1].data.subCanvasReadOnly).toBe(true)
    expect(flow.nodes[1].draggable).toBe(false)
    expect(flow.nodes[1].deletable).toBe(false)

    const saved = flowToRawDoc(flow.nodes, flow.edges, flow.nextCid, { readOnly: flow.readOnly })
    expect(saved['x-wb']?.readOnly).toBe(true)
    expect(saved.nodes[0]['x-wb']?.aiEditable).toBe(true)
    expect(saved.nodes[0]['x-wb']?.locked).toBeUndefined()
    expect(saved.nodes[1]['x-wb']?.locked).toBe(true)
    expect(saved.nodes[1]['x-wb']?.subCanvasReadOnly).toBe(true)
  })
})
