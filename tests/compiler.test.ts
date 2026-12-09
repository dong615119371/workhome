import { describe, expect, it } from 'vitest'
import { compileCanvasDiffToMarkdown, compileCanvasToMarkdown } from '@shared/compiler'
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
      '- [A1] Child canvas: open it\n  [Sub-canvas: sub/child.canvas]'
    )
    // Normal text cards inline short single-line body
    expect(treeRes.markdown).toContain('  - (child) [A2] Plain: plain body')
    // Non-.canvas file nodes are never marked
    expect(treeRes.markdown).toContain('## Unconnected\n- [B1] Notes file')
    expect(treeRes.markdown).not.toContain('[Sub-canvas: notes.md]')
    // .canvas detection is case-insensitive and trims surrounding whitespace
    expect(treeRes.markdown).toContain('- [B2] Deep\n  [Sub-canvas: Deep.CANVAS]')
    // Strips `]` and collapses `\r`/`\n` to spaces, placed after multi-line body
    expect(treeRes.markdown).toContain(
      '- [B3] Sanitized\n  line a\n  line b\n  [Sub-canvas: sub/evil line2 line3.canvas]'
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
    // Body appears immediately after heading, followed by sanitized [Sub-canvas: ...] and incident edges
    expect(dagRes.markdown).toContain(
      '### [B2] Right\nright details\n[Sub-canvas: sub/deepname part.canvas]\n← [A1] (p) | → [C1] (j)'
    )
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
    expect(res.markdown).toContain('### [B1] Sub\nsub body\n[Sub-canvas: b.canvas]')
    expect(res.markdown).not.toContain('[Sub-canvas: a.canvas]')

    // Adding a sub-canvas link to a plain text card also counts as an update (and sanitizes `]` / newlines)
    const plainBefore: CanvasDoc = { nodes: [card('n1', 'A1', 'Root', 'body')], edges: [] }
    const linkedAfter: CanvasDoc = {
      nodes: [{ ...card('n1', 'A1', 'Root', 'body'), type: 'file', file: 'x]\ny.canvas' }],
      edges: []
    }
    const linkedRes = compileCanvasDiffToMarkdown(plainBefore, linkedAfter, { canvasName: 'Plan' })
    expect(linkedRes.hasChanges).toBe(true)
    expect(linkedRes.updatedCount).toBe(1)
    expect(linkedRes.markdown).toContain('### [A1] Root\nbody\n[Sub-canvas: x y.canvas]')
  })
})
