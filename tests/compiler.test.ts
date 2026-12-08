import { describe, expect, it } from 'vitest'
import { compileCanvasToMarkdown } from '@shared/compiler'
import {
  allocateNextCid,
  compareCardCid,
  normalizeCardCid,
  type CanvasDoc
} from '@shared/types'

describe('card ID helpers (A0..Z999 & freed slot reuse)', () => {
  it('normalizes valid A0..Z999 IDs and rejects invalid formats', () => {
    expect(normalizeCardCid('a0')).toBe('A0')
    expect(normalizeCardCid(' b05 ')).toBe('B5')
    expect(normalizeCardCid('Z999')).toBe('Z999')
    expect(normalizeCardCid('C1000')).toBeNull()
    expect(normalizeCardCid('AB1')).toBeNull()
    expect(normalizeCardCid('12')).toBeNull()
  })

  it('reuses smallest freed numeric slot under preferred prefix', () => {
    expect(allocateNextCid(['C1', 'C3', 'C4'], 'C')).toBe('C2')
    expect(allocateNextCid(['A1', 'A2'], 'A')).toBe('A3')
    expect(allocateNextCid(['A0', 'A2'], 'A')).toBe('A1')
  })

  it('sorts card IDs by letter then numeric value', () => {
    const sorted = ['B10', 'A2', 'A0', 'B2', 'A10'].sort(compareCardCid)
    expect(sorted).toEqual(['A0', 'A2', 'A10', 'B2', 'B10'])
  })
})

describe('compileCanvasToMarkdown', () => {
  it('compiles pure tree with inline relation labels and zero layout/style noise', () => {
    const doc: CanvasDoc = {
      'x-wb': { version: 1, nextCid: 6 },
      nodes: [
        {
          id: 'n4',
          type: 'text',
          x: 999,
          y: 888,
          width: 300,
          height: 200,
          color: '#ff0000',
          'x-wb': { cid: 'A0', title: '硬约束', body: '不做节点编程', colorPreset: 'glow' }
        },
        {
          id: 'n1',
          type: 'text',
          x: 10,
          y: 20,
          width: 280,
          height: 140,
          'x-wb': { cid: 'A1', title: '双栏工作台', body: '左画布右终端' }
        },
        {
          id: 'n2',
          type: 'text',
          x: 350,
          y: 20,
          width: 280,
          height: 140,
          'x-wb': { cid: 'B1', title: '画布模块', body: '空白卡片与自定义连线' }
        },
        {
          id: 'n3',
          type: 'text',
          x: 680,
          y: 20,
          width: 280,
          height: 140,
          'x-wb': { cid: 'B2', title: '投喂闭环', body: '落盘再短引用' }
        },
        {
          id: 'n5',
          type: 'text',
          x: 700,
          y: 500,
          width: 220,
          height: 100,
          'x-wb': { cid: 'Q1', title: '游离想法', body: '尚未归类' }
        }
      ],
      edges: [
        {
          id: 'e1',
          fromNode: 'n1',
          toNode: 'n2',
          label: '包含',
          'x-wb': { colorPreset: 'rust', strokePattern: 'dashed' }
        },
        {
          id: 'e2',
          fromNode: 'n1',
          toNode: 'n3',
          label: '整理后交付',
          'x-wb': { colorPreset: 'glow', strokePattern: 'dotted' }
        },
        { id: 'e3', fromNode: 'n4', toNode: 'n1', label: '核心边界约束' }
      ]
    }

    const res = compileCanvasToMarkdown(doc, { canvasName: '架构草图' })
    expect(res.topology).toBe('tree')
    expect(res.cardCount).toBe(5)
    expect(res.edgeCount).toBe(3)
    expect(res.isolatedCount).toBe(1)
    expect(res.componentCount).toBe(1)

    expect(res.markdown).toContain('# 架构草图')
    expect(res.markdown).toContain('- [A0] 硬约束')
    expect(res.markdown).toContain('  - (核心边界约束) [A1] 双栏工作台')
    expect(res.markdown).toContain('    - (包含) [B1] 画布模块')
    expect(res.markdown).toContain('    - (整理后交付) [B2] 投喂闭环')
    expect(res.markdown).toContain('## 未连接')
    expect(res.markdown).toContain('- [Q1] 游离想法')
    // Must not leak layout coordinates, card/edge colors, stroke patterns, or glow styling
    expect(res.markdown).not.toContain('999')
    expect(res.markdown).not.toContain('#ff0000')
    expect(res.markdown).not.toContain('glow')
    expect(res.markdown).not.toContain('dashed')
    expect(res.markdown).not.toContain('dotted')
    expect(res.markdown).not.toContain('rust')
  })

  it('switches to Mermaid overview + layered incident cards for parallel converging DAGs', () => {
    const doc: CanvasDoc = {
      nodes: [
        { id: 'n1', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'A1', title: '需求目标', body: '统一入口' } },
        { id: 'n2', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'B1', title: '前端交互', body: 'React画布' } },
        { id: 'n3', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'B2', title: '后端接口', body: 'IPC协议' } },
        { id: 'n4', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C1', title: '集成验收', body: '只出现一次正文' } }
      ],
      edges: [
        { id: 'e1', fromNode: 'n1', toNode: 'n2', label: '并行' },
        { id: 'e2', fromNode: 'n1', toNode: 'n3', label: '并行' },
        { id: 'e3', fromNode: 'n2', toNode: 'n4', label: '联调' },
        { id: 'e4', fromNode: 'n3', toNode: 'n4', label: '联调' }
      ]
    }

    const res = compileCanvasToMarkdown(doc, { canvasName: '并行开发' })
    expect(res.topology).toBe('dag')
    expect(res.markdown).toContain('## 结构总览')
    expect(res.markdown).toContain('```mermaid')
    expect(res.markdown).toContain('flowchart LR')
    expect(res.markdown).toContain('B1 -->|联调| C1["C1 集成验收"]')
    expect(res.markdown).toContain('B2 -->|联调| C1')
    expect(res.markdown).toContain('## 卡片内容')
    expect(res.markdown).toContain('### [C1] 集成验收\n← [B1]（联调）, [B2]（联调）')
    // Zero body duplication
    expect(res.markdown.split('只出现一次正文').length - 1).toBe(1)
    // Topological ordering: A1 before B1/B2 before C1
    expect(res.markdown.indexOf('### [A1]')).toBeLessThan(res.markdown.indexOf('### [B1]'))
    expect(res.markdown.indexOf('### [B2]')).toBeLessThan(res.markdown.indexOf('### [C1]'))
  })

  it('separates multiple independent components cleanly', () => {
    const doc: CanvasDoc = {
      nodes: [
        { id: 'a1', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'A1', title: '轨道A起点' } },
        { id: 'a2', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'A2', title: '轨道A终点' } },
        { id: 'b1', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'B1', title: '轨道B起点' } },
        { id: 'b2', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'B2', title: '轨道B终点' } }
      ],
      edges: [
        { id: 'e1', fromNode: 'a1', toNode: 'a2', label: '推进' },
        { id: 'e2', fromNode: 'b1', toNode: 'b2', label: '验证' }
      ]
    }
    const res = compileCanvasToMarkdown(doc)
    expect(res.topology).toBe('tree')
    expect(res.componentCount).toBe(2)
    expect(res.markdown).toContain('## 脉络 1')
    expect(res.markdown).toContain('## 脉络 2')
  })

  it('handles cycles, duplicate edges, legacy kind migration, and deterministic ordering', () => {
    const doc: CanvasDoc = {
      'x-wb': { version: 1, nextCid: 4 },
      nodes: [
        { id: 'a', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C1', title: '模块A' } },
        { id: 'b', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C2', title: '模块B' } },
        { id: 'c', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C3', title: '共享子项', body: '只渲染一次正文' } }
      ],
      edges: [
        { id: 'legacy', fromNode: 'a', toNode: 'b', 'x-wb': { kind: 'constrain' } },
        { id: 'p1', fromNode: 'a', toNode: 'c', label: '依赖' },
        { id: 'p1-dup', fromNode: 'a', toNode: 'c', label: '依赖' },
        { id: 'p2', fromNode: 'b', toNode: 'c' },
        { id: 'cyc', fromNode: 'c', toNode: 'a', label: '反馈循环' }
      ]
    }

    const r1 = compileCanvasToMarkdown(doc)
    const r2 = compileCanvasToMarkdown({ ...doc, nodes: [...doc.nodes].reverse() })
    expect(r1.markdown).toBe(r2.markdown)
    expect(r1.topology).toBe('dag')
    expect(r1.edgeCount).toBe(4)
    expect(r1.cycleEdgeCount).toBe(1)
    expect(r1.markdown).toContain('-->|约束|')
    expect(r1.markdown).toContain('-->|依赖|')
    expect(r1.markdown).toContain('-->|反馈循环；环路回边|')
    expect(r1.markdown).toContain('[C1]（反馈循环；环路回边）')
    expect(r1.markdown.split('只渲染一次正文').length - 1).toBe(1)
  })
})
