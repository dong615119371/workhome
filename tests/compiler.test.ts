import { describe, expect, it } from 'vitest'
import { compileCanvasDiffToMarkdown, compileCanvasToMarkdown } from '@shared/compiler'
import {
  allocateNextCid,
  compareCardCid,
  normalizeCardCid,
  type CanvasDoc,
  type SubCanvasBundle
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
    expect(res.markdown).toContain('- [A0] 硬约束: 不做节点编程')
    expect(res.markdown).toContain('  - (核心边界约束) [A1] 双栏工作台: 左画布右终端')
    expect(res.markdown).toContain('    - (包含) [B1] 画布模块: 空白卡片与自定义连线')
    expect(res.markdown).toContain('    - (整理后交付) [B2] 投喂闭环: 落盘再短引用')
    expect(res.markdown).toContain('## Unconnected')
    expect(res.markdown).toContain('- [Q1] 游离想法: 尚未归类')
    // Must not wrap plain prose in blanket blockquotes
    expect(res.markdown).not.toContain('> 不做节点编程')
    expect(res.markdown).not.toContain('> 尚未归类')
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
    expect(res.markdown).toContain('## Structure')
    expect(res.markdown).toContain('```mermaid')
    expect(res.markdown).toContain('flowchart LR')
    expect(res.markdown).toContain('B1 -->|联调| C1["C1 集成验收"]')
    expect(res.markdown).toContain('B2 -->|联调| C1')
    expect(res.markdown).toContain('## Cards')
    expect(res.markdown).toContain('### [C1] 集成验收\n只出现一次正文\n← [B1] (联调), [B2] (联调)')
    expect(res.markdown).toContain('### [A1] 需求目标\n统一入口\n→ [B1] (并行), [B2] (并行)')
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
    expect(res.markdown).toContain('## Flow 1')
    expect(res.markdown).toContain('## Flow 2')
  })

  it('uses English structural skeleton, default title, and truncation suffix', () => {
    const doc: CanvasDoc = {
      nodes: [
        {
          id: 'n1',
          type: 'text',
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          'x-wb': { cid: 'A1', title: 'Root', body: 'x'.repeat(50) }
        },
        { id: 'n2', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'A2' } }
      ],
      edges: [{ id: 'e1', fromNode: 'n1', toNode: 'n2', label: 'next' }]
    }

    const res = compileCanvasToMarkdown(doc, { mode: 'verbose', maxBodyChars: 10 })
    expect(res.markdown).toContain('# Canvas')
    expect(res.markdown).toContain('2 cards · 1 edges · 1 flows · Tree outline')
    expect(res.markdown).toContain('(Untitled)')
    expect(res.markdown).toContain('… (truncated 40 chars)')
    expect(res.markdown).toContain('## Relations')
    expect(res.markdown).not.toContain('(未命名卡片)')

    const emptyRes = compileCanvasToMarkdown({ nodes: [], edges: [] }, { mode: 'verbose' })
    expect(emptyRes.topology).toBe('empty')
    expect(emptyRes.markdown).toContain('(empty canvas)')
    expect(emptyRes.markdown).toContain('Empty')
  })

  it('preserves subject-body inline continuity in tree and unconnected modes without double colons', () => {
    const longBody = 'a'.repeat(141)
    const doc: CanvasDoc = {
      nodes: [
        {
          id: 'n1',
          type: 'text',
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          'x-wb': { cid: 'C1', title: '卡片的缩放大小', body: '四个角方块不贴合', tag: 'bug' }
        },
        {
          id: 'n2',
          type: 'text',
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          'x-wb': { cid: 'C2', title: '中文冒号结尾：', body: '直接空格续写' }
        },
        {
          id: 'n3',
          type: 'text',
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          'x-wb': { cid: 'C3', title: 'ASCII colon:', body: 'single space continuation' }
        },
        {
          id: 'n4',
          type: 'text',
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          'x-wb': { cid: 'C4', title: 'Long prose', body: longBody }
        },
        {
          id: 'n5',
          type: 'text',
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          'x-wb': { cid: 'C5', title: 'Ordered', body: '1. first step' }
        },
        {
          id: 'n6',
          type: 'text',
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          'x-wb': { cid: 'Q1', title: '游离标题：', body: '短正文内联' }
        }
      ],
      edges: [
        { id: 'e1', fromNode: 'n1', toNode: 'n2' },
        { id: 'e2', fromNode: 'n1', toNode: 'n3' },
        { id: 'e3', fromNode: 'n1', toNode: 'n4' },
        { id: 'e4', fromNode: 'n1', toNode: 'n5' }
      ]
    }

    const res = compileCanvasToMarkdown(doc, { canvasName: 'Readability' })
    expect(res.topology).toBe('tree')
    expect(res.markdown).toContain('- [C1] 卡片的缩放大小: 四个角方块不贴合 #bug')
    expect(res.markdown).toContain('  - [C2] 中文冒号结尾： 直接空格续写')
    expect(res.markdown).not.toContain('中文冒号结尾：:')
    expect(res.markdown).toContain('  - [C3] ASCII colon: single space continuation')
    expect(res.markdown).not.toContain('ASCII colon::')
    // > 140 chars goes on an indented plain line below bullet
    expect(res.markdown).toContain(`  - [C4] Long prose\n    ${longBody}`)
    // Starts with block syntax (`1. `) is not inlined
    expect(res.markdown).toContain('  - [C5] Ordered\n    1. first step')
    // Unconnected also uses inline continuation without double colon
    expect(res.markdown).toContain('## Unconnected\n- [Q1] 游离标题： 短正文内联')
  })

  it('guards only structurally unsafe lines while keeping plain prose and code fences readable', () => {
    const trickyBody = '- item one\n# heading two\n### subheading three\n(xxx)\n* star item\n+ plus item\n> quoted'

    const treeDoc: CanvasDoc = {
      nodes: [
        { id: 'n1', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'A1', title: 'Root', body: trickyBody } },
        { id: 'n2', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'A2', title: 'Child', body: '- nested item' } }
      ],
      edges: [{ id: 'e1', fromNode: 'n1', toNode: 'n2', label: 'rel' }]
    }

    const treeRes = compileCanvasToMarkdown(treeDoc, { canvasName: 'Tree' })
    expect(treeRes.markdown).toContain(
      '- [A1] Root\n  > - item one\n  > # heading two\n  > ### subheading three\n  (xxx)\n  > * star item\n  > + plus item\n  > > quoted'
    )
    expect(treeRes.markdown).toContain('  - (rel) [A2] Child\n    > - nested item')
    // No raw block-level markers escape at column 0
    expect(treeRes.markdown.split('\n').some((l) => l.startsWith('# '))).toBe(true)
    expect(treeRes.markdown).not.toContain('\n- item one')
    expect(treeRes.markdown).not.toContain('\n### subheading three')

    const dagDoc: CanvasDoc = {
      nodes: [
        { id: 'n1', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'A1', title: 'Root', body: 'root body' } },
        {
          id: 'n2',
          type: 'text',
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          'x-wb': {
            cid: 'B1',
            title: 'Left',
            body: 'plain intro\n# fake h1\n- real bullet\n← [FAKE]\n→ [FAKE2]'
          }
        },
        {
          id: 'n3',
          type: 'text',
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          'x-wb': {
            cid: 'B2',
            title: 'Right',
            body: '### fake h3\n```python\n# code comment\n← inside code\n```'
          }
        },
        { id: 'n4', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C1', title: 'Join', body: '- join bullet' } }
      ],
      edges: [
        { id: 'e1', fromNode: 'n1', toNode: 'n2', label: 'p' },
        { id: 'e2', fromNode: 'n1', toNode: 'n3', label: 'p' },
        { id: 'e3', fromNode: 'n2', toNode: 'n4', label: 'j' },
        { id: 'e4', fromNode: 'n3', toNode: 'n4', label: 'j' }
      ]
    }

    const dagRes = compileCanvasToMarkdown(dagDoc, { canvasName: 'Dag' })
    expect(dagRes.topology).toBe('dag')
    // Body appears immediately under heading, edges follow after body
    expect(dagRes.markdown).toContain(
      '### [B1] Left\nplain intro\n> # fake h1\n- real bullet\n> ← [FAKE]\n> → [FAKE2]\n← [A1] (p) | → [C1] (j)'
    )
    // Fenced code blocks keep `#` and `← ` intact while headings outside fences are guarded
    expect(dagRes.markdown).toContain(
      '### [B2] Right\n> ### fake h3\n```python\n# code comment\n← inside code\n```\n← [A1] (p) | → [C1] (j)'
    )
    expect(dagRes.markdown).not.toContain('\n# fake h1')
    expect(dagRes.markdown).not.toContain('\n### fake h3')

    const isoDoc: CanvasDoc = {
      nodes: [
        { id: 'q1', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'Q1', title: 'Lone', body: '- lone bullet\n# lone h\nplain line' } }
      ],
      edges: []
    }
    const isoRes = compileCanvasToMarkdown(isoDoc, { canvasName: 'Iso' })
    expect(isoRes.markdown).toContain('## Unconnected\n- [Q1] Lone\n  > - lone bullet\n  > # lone h\n  plain line')

    // Blank interior body lines stay clean without trailing whitespace
    const blankDoc: CanvasDoc = {
      nodes: [
        { id: 'z1', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'A1', title: 'Blank', body: 'top\n\nbottom' } }
      ],
      edges: []
    }
    const blankRes = compileCanvasToMarkdown(blankDoc, { canvasName: 'Blank' })
    expect(blankRes.markdown).toContain('- [A1] Blank\n  top\n\n  bottom')
    expect(blankRes.markdown).not.toContain('  \n')
  })

  it('compiles a selected subgraph with globally stable CIDs and both-endpoint edge filtering', () => {
    const doc: CanvasDoc = {
      nodes: [
        { id: 'n1', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'A1', title: 'Alpha' } },
        { id: 'n2', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C5', title: 'Dup CID 1' } },
        { id: 'n3', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'B1', title: 'Beta' } },
        { id: 'n4', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C5', title: 'Dup CID 2' } }
      ],
      edges: [
        { id: 'e1', fromNode: 'n1', toNode: 'n2', label: 'a' },
        { id: 'e2', fromNode: 'n2', toNode: 'n3', label: 'b' },
        { id: 'e3', fromNode: 'n1', toNode: 'n4', label: 'out-of-selection' }
      ]
    }

    // Full doc allocates a fresh CID to the duplicate card deterministically
    const full = compileCanvasToMarkdown(doc, { canvasName: 'Sel' })
    expect(full.cardCount).toBe(4)
    const fullMarkdown = full.markdown
    expect(fullMarkdown).toContain('[A1] Alpha')

    const partial = compileCanvasToMarkdown(doc, {
      canvasName: 'Sel',
      selectedNodeIds: ['n1', 'n2']
    })
    expect(partial.cardCount).toBe(2)
    expect(partial.edgeCount).toBe(1)
    expect(partial.markdown).toContain('# Sel (Selection: 2 cards)')
    // CIDs preserved from the full-canvas normalization
    expect(partial.markdown).toContain('[A1] Alpha')
    expect(partial.markdown).toContain('[C5] Dup CID 1')
    expect(partial.markdown).toContain('(a)')
    // Edges crossing the selection boundary are dropped
    expect(partial.markdown).not.toContain('out-of-selection')
    expect(partial.markdown).not.toContain('[B1] Beta')

    // Empty selection behaves like a full compile
    const emptySelection = compileCanvasToMarkdown(doc, {
      canvasName: 'Sel',
      selectedNodeIds: []
    })
    expect(emptySelection.cardCount).toBe(4)
    expect(emptySelection.markdown).not.toContain('Selection:')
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
    expect(r1.markdown).toContain('-->|constrain|')
    expect(r1.markdown).toContain('-->|依赖|')
    expect(r1.markdown).toContain('-->|反馈循环; cycle back-edge|')
    expect(r1.markdown).toContain('[C1] (反馈循环; cycle back-edge)')
    expect(r1.markdown.split('只渲染一次正文').length - 1).toBe(1)
  })

  it('marks linked sub-canvas file nodes after body and sanitizes ] and newlines', () => {
    const treeDoc: CanvasDoc = {
      nodes: [
        {
          id: 'n1',
          type: 'file',
          file: 'sub/child.canvas',
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          'x-wb': { cid: 'A1', title: 'Child canvas', body: 'open it' }
        },
        { id: 'n2', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'A2', title: 'Plain', body: 'plain body' } },
        { id: 'n3', type: 'file', file: 'notes.md', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'B1', title: 'Notes file' } },
        { id: 'n4', type: 'file', file: '  Deep.CANVAS  ', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'B2', title: 'Deep' } },
        {
          id: 'n5',
          type: 'file',
          file: 'sub/evil]\r\nline2\nline3.canvas',
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          'x-wb': { cid: 'B3', title: 'Sanitized', body: 'line a\nline b' }
        }
      ],
      edges: [{ id: 'e1', fromNode: 'n1', toNode: 'n2', label: 'child' }]
    }

    const treeRes = compileCanvasToMarkdown(treeDoc, { canvasName: 'Subs' })
    expect(treeRes.topology).toBe('tree')
    expect(treeRes.markdown).toContain(
      '- [A1] Child canvas: open it\n  [Sub: sub/child]'
    )
    // Normal text cards inline short single-line body
    expect(treeRes.markdown).toContain('  - (child) [A2] Plain: plain body')
    // Non-.canvas file nodes are never marked
    expect(treeRes.markdown).toContain('## Unconnected\n- [B1] Notes file')
    expect(treeRes.markdown).not.toContain('[Sub: notes.md]')
    // .canvas detection is case-insensitive and trims surrounding whitespace
    expect(treeRes.markdown).toContain('- [B2] Deep\n  [Sub: Deep]')
    // Strips `]` and collapses `\r`/`\n` to spaces, placed after multi-line body
    expect(treeRes.markdown).toContain(
      '- [B3] Sanitized\n  line a\n  line b\n  [Sub: sub/evil line2 line3]'
    )

    const dagDoc: CanvasDoc = {
      nodes: [
        { id: 'd1', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'A1', title: 'Root', body: 'root body' } },
        { id: 'd2', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'B1', title: 'Left', body: 'left body' } },
        {
          id: 'd3',
          type: 'file',
          file: 'sub/deep]name\npart.canvas',
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          'x-wb': { cid: 'B2', title: 'Right', body: 'right details' }
        },
        { id: 'd4', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C1', title: 'Join', body: 'join body' } }
      ],
      edges: [
        { id: 'e1', fromNode: 'd1', toNode: 'd2', label: 'p' },
        { id: 'e2', fromNode: 'd1', toNode: 'd3', label: 'p' },
        { id: 'e3', fromNode: 'd2', toNode: 'd4', label: 'j' },
        { id: 'e4', fromNode: 'd3', toNode: 'd4', label: 'j' }
      ]
    }

    const dagRes = compileCanvasToMarkdown(dagDoc, { canvasName: 'Dag' })
    expect(dagRes.topology).toBe('dag')
    // Body appears immediately after heading, followed by sanitized [Sub: ...] and incident edges
    expect(dagRes.markdown).toContain(
      '### [B2] Right\nright details\n[Sub: sub/deepname part]\n← [A1] (p) | → [C1] (j)'
    )
  })

  it('expands linked sub-canvases sequentially as Sub1/Sub2 and breaks mutual cycles cleanly', () => {
    const jinnDoc: CanvasDoc = {
      nodes: [
        {
          id: 'n1',
          type: 'file',
          file: 'jin.canvas',
          x: 0,
          y: 0,
          width: 260,
          height: 120,
          'x-wb': { cid: 'C1', title: 'jin', body: '' }
        },
        {
          id: 'n2',
          type: 'text',
          x: 0,
          y: -150,
          width: 260,
          height: 120,
          'x-wb': { cid: 'C2', title: '', body: '' }
        }
      ],
      edges: [{ id: 'e1', fromNode: 'n2', toNode: 'n1', label: 'hu' }]
    }

    const jinDoc: CanvasDoc = {
      nodes: [
        {
          id: 'm1',
          type: 'file',
          file: 'jinn.canvas',
          x: 0,
          y: 0,
          width: 260,
          height: 120,
          'x-wb': { cid: 'C1', title: 'jinn', body: '' }
        },
        {
          id: 'm2',
          type: 'text',
          x: 0,
          y: -150,
          width: 260,
          height: 120,
          'x-wb': { cid: 'C2', title: '', body: '' }
        }
      ],
      edges: [{ id: 'e2', fromNode: 'm1', toNode: 'm2', label: 'uh' }]
    }

    const bundle: SubCanvasBundle = {
      rootKey: 'jinn.canvas',
      entries: {
        'jin.canvas': { key: 'jin.canvas', name: 'jin', relName: 'jin', doc: jinDoc }
      },
      refMap: {
        'jinn.canvas::jin.canvas': 'jin.canvas',
        'jin.canvas::jinn.canvas': 'jinn.canvas'
      }
    }

    const res = compileCanvasToMarkdown(jinnDoc, { canvasName: 'jinn', subCanvases: bundle })
    expect(res.subCanvasCount).toBe(1)
    expect(res.markdown).toBe(
      [
        '# jinn',
        '',
        '- [C2] (Untitled)',
        '  - (hu) [C1] jin',
        '    [Sub1: jin]',
        '',
        '## Sub',
        '',
        '### Sub1: jin',
        '- [C1] jinn',
        '  [-> jinn (cycle)]',
        '  - (uh) [C2] (Untitled)',
        ''
      ].join('\n')
    )
  })

  it('handles nested lineage, duplicate-name disambiguation, diamond reuse, missing links and depth limits', () => {
    const rootDoc: CanvasDoc = {
      nodes: [
        { id: 'r1', type: 'file', file: 'a/plan.canvas', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'A1', title: 'Plan A' } },
        { id: 'r2', type: 'file', file: 'b/plan.canvas', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'A2', title: 'Plan B' } },
        { id: 'r3', type: 'file', file: 'ghost.canvas', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'A3', title: 'Ghost' } }
      ],
      edges: [
        { id: 'e1', fromNode: 'r1', toNode: 'r2' },
        { id: 'e2', fromNode: 'r2', toNode: 'r3' }
      ]
    }
    const planADoc: CanvasDoc = {
      nodes: [
        { id: 'pa1', type: 'file', file: 'shared.canvas', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C1', title: 'Shared' } }
      ],
      edges: []
    }
    const planBDoc: CanvasDoc = {
      nodes: [
        { id: 'pb1', type: 'file', file: 'shared.canvas', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C1', title: 'Shared again' } }
      ],
      edges: []
    }
    const sharedDoc: CanvasDoc = {
      nodes: [
        { id: 's1', type: 'file', file: 'deep.canvas', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C1', title: 'Deep' } }
      ],
      edges: []
    }

    const bundle: SubCanvasBundle = {
      rootKey: 'root.canvas',
      entries: {
        'a/plan.canvas': { key: 'a/plan.canvas', name: 'plan', relName: 'a/plan', doc: planADoc },
        'b/plan.canvas': { key: 'b/plan.canvas', name: 'plan', relName: 'b/plan', doc: planBDoc },
        'shared.canvas': { key: 'shared.canvas', name: 'shared', relName: 'shared', doc: sharedDoc }
      },
      refMap: {
        'root.canvas::a/plan.canvas': 'a/plan.canvas',
        'root.canvas::b/plan.canvas': 'b/plan.canvas',
        'a/plan.canvas::shared.canvas': 'shared.canvas',
        'b/plan.canvas::shared.canvas': 'shared.canvas',
        'shared.canvas::deep.canvas': 'deep.canvas'
      }
    }

    const res = compileCanvasToMarkdown(rootDoc, {
      canvasName: 'Root',
      subCanvases: bundle,
      maxSubDepth: 2
    })

    // Ambiguous "plan" disambiguated via relName
    expect(res.markdown).toContain('[Sub1: a/plan]')
    expect(res.markdown).toContain('[Sub2: b/plan]')
    expect(res.markdown).toContain('[Sub: ghost (missing)]')
    expect(res.markdown).toContain('### Sub1: a/plan')
    expect(res.markdown).toContain('### Sub2: b/plan')
    // Shared diamond referenced from both Sub1 and Sub2, expanded only once with parent lineage
    expect(res.markdown.match(/### Sub3: shared/g)?.length).toBe(1)
    expect(res.markdown).toContain("### Sub3: shared (a/plan's sub)")
    expect(res.markdown.match(/\[Sub3: shared\]/g)?.length).toBe(2)
    // Depth 3 link stops cleanly at maxSubDepth: 2
    expect(res.markdown).toContain('[Sub: deep (depth limit)]')
  })

  it('demotes headings inside DAG sub-canvases so they nest cleanly under ### Sub1', () => {
    const rootDoc: CanvasDoc = {
      nodes: [
        { id: 'r1', type: 'file', file: 'flow.canvas', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C1', title: 'Flow' } }
      ],
      edges: []
    }
    const dagSub: CanvasDoc = {
      nodes: [
        { id: 'a', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'A1', title: 'Start' } },
        { id: 'b', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'B1', title: 'Left' } },
        { id: 'c', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'B2', title: 'Right' } },
        { id: 'd', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C1', title: 'End' } }
      ],
      edges: [
        { id: 'e1', fromNode: 'a', toNode: 'b' },
        { id: 'e2', fromNode: 'a', toNode: 'c' },
        { id: 'e3', fromNode: 'b', toNode: 'd' },
        { id: 'e4', fromNode: 'c', toNode: 'd' }
      ]
    }
    const bundle: SubCanvasBundle = {
      rootKey: 'root.canvas',
      entries: {
        'flow.canvas': { key: 'flow.canvas', name: 'flow', relName: 'flow', doc: dagSub }
      },
      refMap: { 'root.canvas::flow.canvas': 'flow.canvas' }
    }

    const res = compileCanvasToMarkdown(rootDoc, { canvasName: 'Root', subCanvases: bundle })
    expect(res.markdown).toContain('### Sub1: flow')
    expect(res.markdown).toContain('#### Structure')
    expect(res.markdown).toContain('#### Cards')
    expect(res.markdown).toContain('##### [A1] Start')
  })
})

describe('linked external documents & images', () => {
  const BASE_DIR = 'D:\\Projects\\demo'

  const fileCard = (
    id: string,
    cid: string,
    title: string,
    file: string,
    body = ''
  ): CanvasDoc['nodes'][number] => ({
    id,
    type: 'file',
    file,
    x: 0,
    y: 0,
    width: 200,
    height: 100,
    'x-wb': { cid, title, body }
  })

  it('resolves a relative document link into an absolute path in tree mode', () => {
    const doc: CanvasDoc = {
      nodes: [
        fileCard('n1', 'A1', 'Spec card', 'docs/spec.md', 'read me'),
        { id: 'n2', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'A2', title: 'Plain' } }
      ],
      edges: [{ id: 'e1', fromNode: 'n1', toNode: 'n2', label: 'child' }]
    }

    const res = compileCanvasToMarkdown(doc, { canvasName: 'Docs', baseDir: BASE_DIR })
    expect(res.topology).toBe('tree')
    expect(res.markdown).toContain(
      '- [A1] Spec card: read me\n  [File: D:\\Projects\\demo\\docs\\spec.md]'
    )
    expect(res.markdown).not.toContain('[Sub: docs/spec.md]')
  })

  it('marks absolute image links with the Image label', () => {
    const doc: CanvasDoc = {
      nodes: [
        fileCard('n1', 'A1', 'Screenshot', 'C:\\Users\\lenovo\\Desktop\\shot.png', 'shot body')
      ],
      edges: []
    }

    const res = compileCanvasToMarkdown(doc, { canvasName: 'Media', baseDir: BASE_DIR })
    expect(res.markdown).toContain('[Image: C:\\Users\\lenovo\\Desktop\\shot.png]')
    expect(res.markdown).not.toContain('[File: C:\\Users\\lenovo\\Desktop\\shot.png]')
    // Absolute refs are not re-joined onto baseDir
    expect(res.markdown).not.toContain('D:\\Projects\\demo\\C:\\')
  })

  it('renders linked documents in DAG card sections', () => {
    const doc: CanvasDoc = {
      nodes: [
        { id: 'n1', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'A1', title: 'Root', body: 'root body' } },
        fileCard('n2', 'B1', 'Left', 'docs/left.md', 'left body'),
        { id: 'n3', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C1', title: 'Join', body: 'join body' } }
      ],
      edges: [
        { id: 'e1', fromNode: 'n1', toNode: 'n2', label: 'p' },
        { id: 'e2', fromNode: 'n1', toNode: 'n3', label: 'p' },
        { id: 'e3', fromNode: 'n2', toNode: 'n3', label: 'j' }
      ]
    }

    const res = compileCanvasToMarkdown(doc, { canvasName: 'Dag', baseDir: BASE_DIR })
    expect(res.topology).toBe('dag')
    expect(res.markdown).toContain(
      '### [B1] Left\nleft body\n[File: D:\\Projects\\demo\\docs\\left.md]\n'
    )
  })

  it('renders linked documents in the unconnected section', () => {
    const doc: CanvasDoc = {
      nodes: [
        fileCard('n1', 'A1', 'Lone doc', 'docs/lonely.md'),
        fileCard('n2', 'B1', 'Lone image', 'C:\\Users\\lenovo\\Desktop\\pic.png')
      ],
      edges: []
    }

    const res = compileCanvasToMarkdown(doc, { canvasName: 'Iso', baseDir: BASE_DIR })
    expect(res.markdown).toContain(
      '## Unconnected\n- [A1] Lone doc\n  [File: D:\\Projects\\demo\\docs\\lonely.md]'
    )
    expect(res.markdown).toContain('- [B1] Lone image\n  [Image: C:\\Users\\lenovo\\Desktop\\pic.png]')
  })

  it('detects added / updated / removed linked documents in incremental diffs', () => {
    const before: CanvasDoc = {
      nodes: [fileCard('n1', 'A1', 'Doc card', 'docs/old.md', 'body')],
      edges: []
    }

    const unchanged = compileCanvasDiffToMarkdown(before, before, {
      canvasName: 'Diff',
      baseDir: BASE_DIR
    })
    expect(unchanged.hasChanges).toBe(false)

    const after: CanvasDoc = {
      nodes: [fileCard('n1', 'A1', 'Doc card', 'docs/new.md', 'body')],
      edges: []
    }
    const res = compileCanvasDiffToMarkdown(before, after, { canvasName: 'Diff', baseDir: BASE_DIR })
    expect(res.hasChanges).toBe(true)
    expect(res.updatedCount).toBe(1)
    expect(res.markdown).toContain('## Updated Cards')
    expect(res.markdown).toContain(
      '### [A1] Doc card\nbody\n[File: D:\\Projects\\demo\\docs\\new.md]'
    )
    expect(res.markdown).not.toContain('[File: D:\\Projects\\demo\\docs\\old.md]')

    // Adding a document link to a plain card is also an update
    const plain: CanvasDoc = {
      nodes: [
        { id: 'n1', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'A1', title: 'Plain', body: 'body' } }
      ],
      edges: []
    }
    const linked: CanvasDoc = {
      nodes: [fileCard('n1', 'A1', 'Plain', 'docs/spec.md', 'body')],
      edges: []
    }
    const linkedRes = compileCanvasDiffToMarkdown(plain, linked, {
      canvasName: 'Diff',
      baseDir: BASE_DIR
    })
    expect(linkedRes.hasChanges).toBe(true)
    expect(linkedRes.updatedCount).toBe(1)
    expect(linkedRes.markdown).toContain('[File: D:\\Projects\\demo\\docs\\spec.md]')

    // Newly added card carrying a document link renders the marker too
    const addedRes = compileCanvasDiffToMarkdown(plain, { nodes: [...plain.nodes, fileCard('n2', 'B1', 'New', 'docs/new.md')], edges: [] }, {
      canvasName: 'Diff',
      baseDir: BASE_DIR
    })
    expect(addedRes.addedCount).toBe(1)
    expect(addedRes.markdown).toContain('## Added Cards')
    expect(addedRes.markdown).toContain('[File: D:\\Projects\\demo\\docs\\new.md]')
  })

  it('sanitizes ] and newlines inside linked document paths', () => {
    const doc: CanvasDoc = {
      nodes: [fileCard('n1', 'A1', 'Evil', 'docs/evil].md\r\nsecond')],
      edges: []
    }

    const res = compileCanvasToMarkdown(doc, { canvasName: 'Sanitize', baseDir: BASE_DIR })
    expect(res.markdown).toContain('[File: D:\\Projects\\demo\\docs\\evil.md second]')
    expect(res.markdown).not.toContain('evil]')
  })

  it('renders linked documents inside expanded sub-canvases', () => {
    const rootDoc: CanvasDoc = {
      nodes: [
        { id: 'r1', type: 'file', file: 'child.canvas', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'A1', title: 'Child' } }
      ],
      edges: []
    }
    const childDoc: CanvasDoc = {
      nodes: [fileCard('c1', 'C1', 'Nested doc', 'docs/nested.md')],
      edges: []
    }
    const bundle: SubCanvasBundle = {
      rootKey: 'root.canvas',
      entries: {
        'child.canvas': { key: 'child.canvas', name: 'child', relName: 'child', doc: childDoc }
      },
      refMap: { 'root.canvas::child.canvas': 'child.canvas' }
    }

    const res = compileCanvasToMarkdown(rootDoc, {
      canvasName: 'Root',
      subCanvases: bundle,
      baseDir: BASE_DIR
    })
    expect(res.markdown).toContain('### Sub1: child')
    expect(res.markdown).toContain('[File: D:\\Projects\\demo\\docs\\nested.md]')
  })

  it('leaves .canvas sub-canvas markers untouched', () => {
    const doc: CanvasDoc = {
      nodes: [
        { id: 'n1', type: 'file', file: 'sub/child.canvas', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'A1', title: 'Child canvas' } }
      ],
      edges: []
    }

    const res = compileCanvasToMarkdown(doc, { canvasName: 'Subs', baseDir: BASE_DIR })
    expect(res.markdown).toContain('[Sub: sub/child]')
    expect(res.markdown).not.toContain('[File:')
    expect(res.markdown).not.toContain('[Image:')
  })
})

describe('compileCanvasDiffToMarkdown', () => {
  const card = (
    id: string,
    cid: string,
    title: string,
    body = '',
    tag?: string
  ): CanvasDoc['nodes'][number] => ({
    id,
    type: 'text',
    x: 0,
    y: 0,
    width: 200,
    height: 100,
    'x-wb': { cid, title, body, ...(tag ? { tag } : {}) }
  })

  const prevDoc: CanvasDoc = {
    nodes: [
      card('n1', 'A1', 'Root', 'old body'),
      card('n2', 'B1', 'Child'),
      card('n3', 'Q1', 'Lone idea')
    ],
    edges: [{ id: 'e1', fromNode: 'n1', toNode: 'n2', label: 'a' }]
  }

  it('returns a lean no-change marker when nothing changed', () => {
    const res = compileCanvasDiffToMarkdown(prevDoc, prevDoc, { canvasName: 'Plan' })
    expect(res.hasChanges).toBe(false)
    expect(res.addedCount).toBe(0)
    expect(res.updatedCount).toBe(0)
    expect(res.removedCount).toBe(0)
    expect(res.edgeDeltaCount).toBe(0)
    expect(res.markdown).toBe('# Plan (Incremental Diff)\n\n(no changes since last feed)\n')

    // Structural order changes alone must not count as a change
    const reordered: CanvasDoc = { ...prevDoc, nodes: [...prevDoc.nodes].reverse() }
    const r2 = compileCanvasDiffToMarkdown(prevDoc, reordered, { canvasName: 'Plan' })
    expect(r2.hasChanges).toBe(false)
    expect(r2.markdown).toBe('# Plan (Incremental Diff)\n\n(no changes since last feed)\n')
  })

  it('reports added / updated / removed cards plus edge deltas with 1-hop context', () => {
    const nextDoc: CanvasDoc = {
      nodes: [
        card('n1', 'A1', 'Root', 'new body\n- bullet', 'p0'),
        card('n2', 'B1', 'Child'),
        card('n4', 'C1', 'Fresh', '- fresh bullet')
      ],
      edges: [{ id: 'e2', fromNode: 'n1', toNode: 'n4', label: 'spawn' }]
    }

    const res = compileCanvasDiffToMarkdown(prevDoc, nextDoc, { canvasName: 'Plan' })
    expect(res.hasChanges).toBe(true)
    expect(res.addedCount).toBe(1)
    expect(res.updatedCount).toBe(1)
    expect(res.removedCount).toBe(1)
    expect(res.edgeDeltaCount).toBe(2)

    expect(res.markdown.startsWith('# Plan (Incremental Diff)\n\n> +1 added · ~1 updated · -1 removed · 2 edge changes')).toBe(true)
    expect(res.markdown).toContain('## Added Cards')
    expect(res.markdown).toContain('### [C1] Fresh\n- fresh bullet\n← [A1] (spawn)')
    expect(res.markdown).toContain('## Updated Cards')
    expect(res.markdown).toContain('### [A1] Root #p0\nnew body\n- bullet\n→ [C1] (spawn)')
    expect(res.markdown).toContain('## Removed Cards')
    expect(res.markdown).toContain('- [Q1] Lone idea')
    expect(res.markdown).toContain('## Edge Changes')
    expect(res.markdown).toContain('+ [A1] -> [C1] (spawn)')
    expect(res.markdown).toContain('- [A1] -> [B1] (a)')
    // Removed cards keep their old CID and are not re-rendered as body blocks
    expect(res.markdown).not.toContain('### [Q1]')
  })

  it('omits empty sections and truncates diff bodies via maxBodyChars', () => {
    const onlyCardChange: CanvasDoc = {
      nodes: [card('n1', 'A1', 'Root', 'abcdefghij'), card('n2', 'B1', 'Child')],
      edges: [{ id: 'e1', fromNode: 'n1', toNode: 'n2', label: 'a' }]
    }
    const res = compileCanvasDiffToMarkdown(
      { nodes: [card('n1', 'A1', 'Root', 'abcde'), card('n2', 'B1', 'Child')], edges: [{ id: 'e1', fromNode: 'n1', toNode: 'n2', label: 'a' }] },
      onlyCardChange,
      { canvasName: 'Lean', maxBodyChars: 5 }
    )
    expect(res.hasChanges).toBe(true)
    expect(res.updatedCount).toBe(1)
    expect(res.markdown).toContain('abcde… (truncated 5 chars)')

    const onlyTitleChange: CanvasDoc = {
      nodes: [card('n1', 'A1', 'Root renamed', 'abcdefghij'), card('n2', 'B1', 'Child')],
      edges: [{ id: 'e1', fromNode: 'n1', toNode: 'n2', label: 'a' }]
    }
    const r2 = compileCanvasDiffToMarkdown(onlyCardChange, onlyTitleChange, {
      canvasName: 'Lean',
      maxBodyChars: 5
    })
    expect(r2.hasChanges).toBe(true)
    expect(r2.updatedCount).toBe(1)
    expect(r2.edgeDeltaCount).toBe(0)
    expect(r2.markdown).toContain('### [A1] Root renamed\nabcde… (truncated 5 chars)\n→ [B1] (a)')
    expect(r2.markdown).not.toContain('## Added Cards')
    expect(r2.markdown).not.toContain('## Removed Cards')
    expect(r2.markdown).not.toContain('## Edge Changes')

    const edgeOnly = compileCanvasDiffToMarkdown(
      onlyTitleChange,
      { ...onlyTitleChange, edges: [...onlyTitleChange.edges, { id: 'e2', fromNode: 'n2', toNode: 'n1', label: 'back' }] },
      { canvasName: 'Lean' }
    )
    expect(edgeOnly.hasChanges).toBe(true)
    expect(edgeOnly.edgeDeltaCount).toBe(1)
    expect(edgeOnly.markdown).toContain('## Edge Changes\n+ [B1] -> [A1] (back)')
    expect(edgeOnly.markdown).not.toContain('## Added Cards')
    expect(edgeOnly.markdown).not.toContain('## Updated Cards')
  })

  it('treats linked sub-canvas changes as updated cards and renders the marker', () => {
    const subCard = (file: string, body = ''): CanvasDoc['nodes'][number] => ({
      id: 'n2',
      type: 'file',
      file,
      x: 0,
      y: 0,
      width: 200,
      height: 100,
      'x-wb': { cid: 'B1', title: 'Sub', body }
    })

    const before: CanvasDoc = {
      nodes: [card('n1', 'A1', 'Root', 'root body'), subCard('a.canvas', 'sub body')],
      edges: []
    }

    const unchanged = compileCanvasDiffToMarkdown(before, before, { canvasName: 'Plan' })
    expect(unchanged.hasChanges).toBe(false)

    const after: CanvasDoc = {
      nodes: [card('n1', 'A1', 'Root', 'root body'), subCard('b.canvas', 'sub body')],
      edges: []
    }
    const res = compileCanvasDiffToMarkdown(before, after, { canvasName: 'Plan' })
    expect(res.hasChanges).toBe(true)
    expect(res.addedCount).toBe(0)
    expect(res.updatedCount).toBe(1)
    expect(res.removedCount).toBe(0)
    expect(res.markdown).toContain('## Updated Cards')
    expect(res.markdown).toContain('### [B1] Sub\nsub body\n[Sub: b]')
    expect(res.markdown).not.toContain('[Sub: a]')

    // Adding a sub-canvas link to a plain text card also counts as an update (and sanitizes `]` / newlines)
    const plainBefore: CanvasDoc = { nodes: [card('n1', 'A1', 'Root', 'body')], edges: [] }
    const linkedAfter: CanvasDoc = {
      nodes: [{ ...card('n1', 'A1', 'Root', 'body'), type: 'file', file: 'x]\ny.canvas' }],
      edges: []
    }
    const linkedRes = compileCanvasDiffToMarkdown(plainBefore, linkedAfter, { canvasName: 'Plan' })
    expect(linkedRes.hasChanges).toBe(true)
    expect(linkedRes.updatedCount).toBe(1)
    expect(linkedRes.markdown).toContain('### [A1] Root\nbody\n[Sub: x y]')
  })

  it('detects edits inside a linked sub-canvas even when the root canvas is unchanged', () => {
    const rootDoc: CanvasDoc = {
      nodes: [
        {
          id: 'n1',
          type: 'file',
          file: 'jin.canvas',
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          'x-wb': { cid: 'C1', title: 'jin' }
        }
      ],
      edges: []
    }
    const prevJin: CanvasDoc = {
      nodes: [card('m1', 'C1', 'Old step', 'v1')],
      edges: []
    }
    const nextJin: CanvasDoc = {
      nodes: [card('m1', 'C1', 'Old step', 'v2'), card('m2', 'C2', 'New step', 'added')],
      edges: []
    }
    const makeBundle = (doc: CanvasDoc): SubCanvasBundle => ({
      rootKey: 'jinn.canvas',
      entries: { 'jin.canvas': { key: 'jin.canvas', name: 'jin', relName: 'jin', doc } },
      refMap: { 'jinn.canvas::jin.canvas': 'jin.canvas' }
    })

    const unchanged = compileCanvasDiffToMarkdown(rootDoc, rootDoc, {
      canvasName: 'jinn',
      prevSubCanvases: makeBundle(prevJin),
      subCanvases: makeBundle(prevJin)
    })
    expect(unchanged.hasChanges).toBe(false)

    const changed = compileCanvasDiffToMarkdown(rootDoc, rootDoc, {
      canvasName: 'jinn',
      prevSubCanvases: makeBundle(prevJin),
      subCanvases: makeBundle(nextJin)
    })
    expect(changed.hasChanges).toBe(true)
    expect(changed.subCanvasChangedCount).toBe(1)
    expect(changed.markdown).toContain('1 sub changes')
    expect(changed.markdown).toContain('## Sub')
    expect(changed.markdown).toContain('### Sub1: jin (diff)')
    expect(changed.markdown).toContain('#### Added Cards')
    expect(changed.markdown).toContain('##### [C2] New step')
    expect(changed.markdown).toContain('#### Updated Cards')
    expect(changed.markdown).toContain('##### [C1] Old step\nv2')
  })

  it('reports a CID-only rename as an updated card with the previous CID', () => {
    const before: CanvasDoc = {
      nodes: [card('n1', 'C2', 'Step', 'body'), card('n2', 'B1', 'Sibling')],
      edges: []
    }
    const after: CanvasDoc = {
      nodes: [card('n1', 'A1', 'Step', 'body'), card('n2', 'B1', 'Sibling')],
      edges: []
    }

    const res = compileCanvasDiffToMarkdown(before, after, { canvasName: 'Rename' })
    expect(res.hasChanges).toBe(true)
    expect(res.addedCount).toBe(0)
    expect(res.updatedCount).toBe(1)
    expect(res.removedCount).toBe(0)
    expect(res.markdown).toContain('## Updated Cards')
    expect(res.markdown).toContain('### [A1] (renamed from [C2]) Step\nbody')
    expect(res.markdown).not.toContain('## Added Cards')
    expect(res.markdown).not.toContain('## Removed Cards')
    // The renamed card must not be mistaken for a removal of the old CID
    expect(res.markdown).not.toContain('- [C2] Step')

    // Root card linked to a sub-canvas keeps its marker after a rename
    const linkedAfter: CanvasDoc = {
      nodes: [
        { ...card('n1', 'A1', 'Step', 'body'), type: 'file', file: 'jin.canvas' },
        card('n2', 'B1', 'Sibling')
      ],
      edges: []
    }
    const r2 = compileCanvasDiffToMarkdown(
      {
        nodes: [
          { ...card('n1', 'C2', 'Step', 'body'), type: 'file', file: 'jin.canvas' },
          card('n2', 'B1', 'Sibling')
        ],
        edges: []
      },
      linkedAfter,
      { canvasName: 'Rename' }
    )
    expect(r2.updatedCount).toBe(1)
    expect(r2.markdown).toContain('### [A1] (renamed from [C2]) Step\nbody\n[Sub: jin]')
  })

  it('keeps the rename note when a renamed card also changed title and body', () => {
    const before: CanvasDoc = {
      nodes: [card('n1', 'C2', 'Step', 'v1'), card('n2', 'B1', 'Sibling')],
      edges: [{ id: 'e1', fromNode: 'n1', toNode: 'n2', label: 'next' }]
    }
    const after: CanvasDoc = {
      nodes: [
        card('n1', 'A1', 'Step renamed', 'v2'),
        card('n2', 'B1', 'Sibling')
      ],
      edges: [{ id: 'e1', fromNode: 'n1', toNode: 'n2', label: 'next' }]
    }

    const res = compileCanvasDiffToMarkdown(before, after, { canvasName: 'Rename' })
    expect(res.hasChanges).toBe(true)
    expect(res.addedCount).toBe(0)
    expect(res.updatedCount).toBe(1)
    expect(res.removedCount).toBe(0)
    expect(res.markdown).toContain('## Updated Cards')
    expect(res.markdown).toContain('### [A1] (renamed from [C2]) Step renamed\nv2\n→ [B1] (next)')
    expect(res.markdown).not.toContain('### [A1] Step renamed')

    // Untagged rename + tag addition keeps both the note and the tag
    const tagged: CanvasDoc = {
      nodes: [card('n1', 'A1', 'Step renamed', 'v2', 'p0'), card('n2', 'B1', 'Sibling')],
      edges: [{ id: 'e1', fromNode: 'n1', toNode: 'n2', label: 'next' }]
    }
    const r2 = compileCanvasDiffToMarkdown(before, tagged, { canvasName: 'Rename' })
    expect(r2.markdown).toContain('### [A1] (renamed from [C2]) Step renamed #p0')
  })

  it('anchors changed sub-canvas diffs to their parent root card CIDs', () => {
    const fileCard = (
      id: string,
      cid: string,
      title: string,
      file: string
    ): CanvasDoc['nodes'][number] => ({
      id,
      type: 'file',
      file,
      x: 0,
      y: 0,
      width: 200,
      height: 100,
      'x-wb': { cid, title }
    })

    const rootDoc: CanvasDoc = {
      nodes: [fileCard('n1', 'C1', 'jin', 'jin.canvas')],
      edges: []
    }
    const prevJin: CanvasDoc = { nodes: [card('m1', 'C1', 'Old step', 'v1')], edges: [] }
    const nextJin: CanvasDoc = {
      nodes: [card('m1', 'C1', 'Old step', 'v2')],
      edges: []
    }
    const makeBundle = (doc: CanvasDoc): SubCanvasBundle => ({
      rootKey: 'jinn.canvas',
      entries: { 'jin.canvas': { key: 'jin.canvas', name: 'jin', relName: 'jin', doc } },
      refMap: { 'jinn.canvas::jin.canvas': 'jin.canvas' }
    })

    const changed = compileCanvasDiffToMarkdown(rootDoc, rootDoc, {
      canvasName: 'jinn',
      prevSubCanvases: makeBundle(prevJin),
      subCanvases: makeBundle(nextJin)
    })
    expect(changed.hasChanges).toBe(true)
    expect(changed.subCanvasChangedCount).toBe(1)
    expect(changed.addedCount).toBe(0)
    expect(changed.updatedCount).toBe(0)
    expect(changed.markdown).toContain('### Sub1: jin (diff) (linked from [C1])')
    expect(changed.markdown).toContain('##### [C1] Old step\nv2')

    // Several root cards linking the same sub-canvas list every parent CID in document order
    const multiRoot: CanvasDoc = {
      nodes: [
        fileCard('n1', 'C1', 'jin', 'jin.canvas'),
        fileCard('n2', 'C3', 'jin again', 'jin.canvas')
      ],
      edges: []
    }
    const multi = compileCanvasDiffToMarkdown(multiRoot, multiRoot, {
      canvasName: 'jinn',
      prevSubCanvases: makeBundle(prevJin),
      subCanvases: makeBundle(nextJin)
    })
    expect(multi.subCanvasChangedCount).toBe(1)
    expect(multi.markdown).toContain('### Sub1: jin (diff) (linked from [C1], [C3])')

    // A root card that lost its link contributes no parent CID to the heading
    const unlinked: CanvasDoc = {
      nodes: [card('n1', 'C1', 'jin', 'detached')],
      edges: []
    }
    const withoutLink = compileCanvasDiffToMarkdown(unlinked, unlinked, {
      canvasName: 'jinn',
      prevSubCanvases: makeBundle(prevJin),
      subCanvases: makeBundle(nextJin)
    })
    expect(withoutLink.hasChanges).toBe(false)
    expect(withoutLink.markdown).toContain('(no changes since last feed)')
  })

  it('annotates [editable] cards across tree, unconnected, DAG, and diff without breaking inline body', () => {
    const treeDoc: CanvasDoc = {
      nodes: [
        {
          id: 'n1',
          type: 'text',
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          'x-wb': { cid: 'A1', title: 'Root', body: 'inline text', tag: 'p0', aiEditable: true }
        },
        {
          id: 'n2',
          type: 'text',
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          'x-wb': { cid: 'A2', title: 'Colon：', body: 'next', aiEditable: true }
        },
        {
          id: 'n3',
          type: 'text',
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          'x-wb': { cid: 'Q1', title: 'Lone', body: 'line1\nline2', aiEditable: true }
        },
        {
          id: 'n4',
          type: 'text',
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          'x-wb': { cid: 'Q2', title: 'Plain lone', body: 'short' }
        }
      ],
      edges: [{ id: 'e1', fromNode: 'n1', toNode: 'n2', label: 'rel' }]
    }
    const treeRes = compileCanvasToMarkdown(treeDoc, { canvasName: 'EditableTree' })
    expect(treeRes.markdown).toContain('- [A1] Root: inline text #p0 [editable]')
    expect(treeRes.markdown).toContain('  - (rel) [A2] Colon： next [editable]')
    expect(treeRes.markdown).not.toContain('Colon： [editable]:')
    expect(treeRes.markdown).toContain('## Unconnected\n- [Q1] Lone [editable]\n  line1\n  line2')
    expect(treeRes.markdown).toContain('- [Q2] Plain lone: short\n')
    expect(treeRes.markdown).not.toContain('Plain lone: short [editable]')

    const dagDoc: CanvasDoc = {
      nodes: [
        { id: 'd1', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'A1', title: 'Start' } },
        { id: 'd2', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'B1', title: 'Left', tag: 'api', aiEditable: true, body: 'b1' } },
        { id: 'd3', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'B2', title: 'Right', body: 'b2' } },
        { id: 'd4', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C1', title: 'End' } }
      ],
      edges: [
        { id: 'e1', fromNode: 'd1', toNode: 'd2' },
        { id: 'e2', fromNode: 'd1', toNode: 'd3' },
        { id: 'e3', fromNode: 'd2', toNode: 'd4' },
        { id: 'e4', fromNode: 'd3', toNode: 'd4' }
      ]
    }
    const dagRes = compileCanvasToMarkdown(dagDoc, { canvasName: 'EditableDag' })
    expect(dagRes.markdown).toContain('### [B1] Left #api [editable]\nb1')
    expect(dagRes.markdown).toContain('### [B2] Right\nb2')
    expect(dagRes.markdown).not.toContain('Right [editable]')

    // Diff detects permission toggles (aiEditable / subCanvasReadOnly) via cardDigest
    const beforePerm: CanvasDoc = {
      nodes: [
        { id: 'p1', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C1', title: 'Card', body: 'same' } },
        { id: 'p2', type: 'file', file: 'sub.canvas', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C2', title: 'Sub' } }
      ],
      edges: []
    }
    const afterPerm: CanvasDoc = {
      nodes: [
        { id: 'p1', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C1', title: 'Card', body: 'same', aiEditable: true } },
        { id: 'p2', type: 'file', file: 'sub.canvas', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C2', title: 'Sub', subCanvasReadOnly: true } }
      ],
      edges: []
    }
    const permDiff = compileCanvasDiffToMarkdown(beforePerm, afterPerm, { canvasName: 'PermDiff' })
    expect(permDiff.hasChanges).toBe(true)
    expect(permDiff.updatedCount).toBe(2)
    expect(permDiff.markdown).toContain('### [C1] Card [editable]\nsame')
    expect(permDiff.markdown).toContain('### [C2] Sub\n[Sub: sub (read-only)]')
  })

  it('emits root read-only notice, sub-canvas (read-only) badges/headings, and never inherits aiEditable into sub-canvases', () => {
    const rootDoc: CanvasDoc = {
      'x-wb': { version: 1, nextCid: 3, readOnly: true },
      nodes: [
        {
          id: 'r1',
          type: 'file',
          file: 'portal-ro.canvas',
          x: 0,
          y: 0,
          width: 240,
          height: 120,
          'x-wb': { cid: 'C1', title: 'Portal RO', aiEditable: true, subCanvasReadOnly: true }
        },
        {
          id: 'r2',
          type: 'file',
          file: 'doc-ro.canvas',
          x: 300,
          y: 0,
          width: 240,
          height: 120,
          'x-wb': { cid: 'C2', title: 'Doc RO' }
        }
      ],
      edges: []
    }
    const portalRoSub: CanvasDoc = {
      nodes: [
        {
          id: 's1',
          type: 'text',
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          'x-wb': { cid: 'A1', title: 'Child uneditable', body: 'must not inherit' }
        },
        {
          id: 's2',
          type: 'text',
          x: 240,
          y: 0,
          width: 200,
          height: 100,
          'x-wb': { cid: 'A2', title: 'Child own editable', aiEditable: true }
        }
      ],
      edges: []
    }
    const docRoSub: CanvasDoc = {
      'x-wb': { version: 1, nextCid: 2, readOnly: true },
      nodes: [
        {
          id: 'd1',
          type: 'text',
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          'x-wb': { cid: 'B1', title: 'Frozen child' }
        }
      ],
      edges: []
    }
    const bundle: SubCanvasBundle = {
      rootKey: 'root.canvas',
      entries: {
        'portal-ro.canvas': { key: 'portal-ro.canvas', name: 'portal-ro', relName: 'portal-ro', doc: portalRoSub },
        'doc-ro.canvas': { key: 'doc-ro.canvas', name: 'doc-ro', relName: 'doc-ro', doc: docRoSub }
      },
      refMap: {
        'root.canvas::portal-ro.canvas': 'portal-ro.canvas',
        'root.canvas::doc-ro.canvas': 'doc-ro.canvas'
      }
    }

    const res = compileCanvasToMarkdown(rootDoc, {
      canvasName: 'RootRO',
      mode: 'verbose',
      subCanvases: bundle
    })

    // Root read-only notice appears right under the canvas heading (concise + verbose)
    expect(res.markdown).toContain('# RootRO\n> Read-only canvas (CLI writes blocked).\n> 2 cards')
    // Only ONE root read-only notice (sub-canvases use (read-only) badges/headings instead)
    expect(res.markdown.match(/> Read-only canvas \(CLI writes blocked\)\./g)?.length).toBe(1)

    // Portal card has [editable], and both portal-flag & child-doc read-only annotate badge + ### Sub heading
    expect(res.markdown).toContain('- [C1] Portal RO [editable]\n  [Sub1: portal-ro (read-only)]')
    expect(res.markdown).toContain('### Sub1: portal-ro (read-only)')
    expect(res.markdown).toContain('- [C2] Doc RO\n  [Sub2: doc-ro (read-only)]')
    expect(res.markdown).toContain('### Sub2: doc-ro (read-only)')

    // aiEditable NEVER inherits from C1 portal into portal-ro child cards
    expect(res.markdown).toContain('- [A1] Child uneditable: must not inherit\n')
    expect(res.markdown).not.toContain('Child uneditable: must not inherit [editable]')
    expect(res.markdown).toContain('- [A2] Child own editable [editable]')
  })

  it('excludes group frames as cards, associates cards with smallest enclosing group, and ignores group-only diffs', () => {
    const doc: CanvasDoc = {
      nodes: [
        // Outer & nested inner group frames
        { id: 'g-outer', type: 'group', label: 'Backend [Core]', x: 0, y: 0, width: 900, height: 600 },
        { id: 'g-inner', type: 'group', label: 'Auth\nService', x: 40, y: 40, width: 360, height: 260 },
        { id: 'g-empty', type: 'group', label: '   ', x: 0, y: 0, width: 999, height: 999 },
        // Tree cards: A1 inside inner group, A2 inside outer group only
        { id: 'n1', type: 'text', x: 80, y: 80, width: 200, height: 100, 'x-wb': { cid: 'A1', title: 'Login', body: 'JWT' } },
        { id: 'n2', type: 'text', x: 500, y: 80, width: 200, height: 100, 'x-wb': { cid: 'A2', title: 'Session', body: 'Redis' } },
        // Unconnected cards: U1 inside outer group, U2 outside all groups
        { id: 'u1', type: 'text', x: 500, y: 350, width: 200, height: 100, 'x-wb': { cid: 'U1', title: 'Metrics' } },
        { id: 'u2', type: 'text', x: 1100, y: 100, width: 200, height: 100, 'x-wb': { cid: 'U2', title: 'External Note' } }
      ],
      edges: [{ id: 'e1', fromNode: 'n1', toNode: 'n2', label: 'issues' }]
    }

    const treeRes = compileCanvasToMarkdown(doc, { canvasName: 'GroupedTree' })
    expect(treeRes.cardCount).toBe(4)
    expect(treeRes.isolatedCount).toBe(2)
    expect(treeRes.markdown).not.toContain('g-outer')
    expect(treeRes.markdown).not.toContain('g-inner')
    expect(treeRes.markdown).toContain('- [A1] Login: JWT [Group: Auth Service]')
    expect(treeRes.markdown).toContain('  - (issues) [A2] Session: Redis [Group: Backend [Core]')
    expect(treeRes.markdown).toContain('## Unconnected\n- [U2] External Note\n\n### Group: Backend [Core\n- [U1] Metrics')

    // DAG mode also annotates card headings with [Group: ...] and excludes group nodes
    const dagDoc: CanvasDoc = {
      nodes: [
        { id: 'g1', type: 'group', label: 'Pipeline', x: 0, y: 0, width: 700, height: 400 },
        { id: 'd1', type: 'text', x: 40, y: 100, width: 180, height: 90, 'x-wb': { cid: 'B1', title: 'Ingest' } },
        { id: 'd2', type: 'text', x: 260, y: 40, width: 180, height: 90, 'x-wb': { cid: 'B2', title: 'Parse' } },
        { id: 'd3', type: 'text', x: 260, y: 200, width: 180, height: 90, 'x-wb': { cid: 'B3', title: 'Validate' } },
        { id: 'd4', type: 'text', x: 480, y: 100, width: 180, height: 90, 'x-wb': { cid: 'B4', title: 'Store' } }
      ],
      edges: [
        { id: 'e1', fromNode: 'd1', toNode: 'd2' },
        { id: 'e2', fromNode: 'd1', toNode: 'd3' },
        { id: 'e3', fromNode: 'd2', toNode: 'd4' },
        { id: 'e4', fromNode: 'd3', toNode: 'd4' }
      ]
    }
    const dagRes = compileCanvasToMarkdown(dagDoc, { canvasName: 'GroupedDag' })
    expect(dagRes.topology).toBe('dag')
    expect(dagRes.cardCount).toBe(4)
    expect(dagRes.markdown).toContain('### [B1] Ingest [Group: Pipeline]')
    expect(dagRes.markdown).toContain('### [B4] Store [Group: Pipeline]')

    // Moving/resizing only the group frame produces no semantic diff
    const movedGroupDoc: CanvasDoc = {
      ...doc,
      nodes: doc.nodes.map((n) =>
        n.id === 'g-inner' ? { ...n, x: 50, y: 50, width: 320, height: 220 } : n
      )
    }
    const diffRes = compileCanvasDiffToMarkdown(doc, movedGroupDoc, { canvasName: 'GroupMoveDiff' })
    expect(diffRes.hasChanges).toBe(false)
    expect(diffRes.addedCount).toBe(0)
    expect(diffRes.updatedCount).toBe(0)
    expect(diffRes.removedCount).toBe(0)
  })
})
