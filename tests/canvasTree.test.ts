import { describe, expect, it } from 'vitest'
import type { CanvasFileSummary } from '@shared/types'
import {
  MAX_CANVAS_TREE_DEPTH,
  buildCanvasTree,
  normalizeCanvasFileKey,
  type CanvasTreeNode
} from '@/lib/canvasTree'

function makeCanvas(fileName: string, linkedCanvasFiles: string[] = []): CanvasFileSummary {
  const base = fileName.replace(/\\/g, '/').split('/').pop() ?? fileName
  return {
    name: base.replace(/\.canvas$/i, ''),
    fileName,
    fullPath: `/ws/${fileName}`,
    updatedAt: 1,
    nodeCount: 1,
    linkedCanvasFiles
  }
}

function flatten(nodes: CanvasTreeNode[]): CanvasTreeNode[] {
  const out: CanvasTreeNode[] = []
  const walk = (list: CanvasTreeNode[]): void => {
    for (const node of list) {
      out.push(node)
      walk(node.children)
    }
  }
  walk(nodes)
  return out
}

function maxDepth(nodes: CanvasTreeNode[]): number {
  return flatten(nodes).reduce((max, node) => Math.max(max, node.depth), 0)
}

describe('normalizeCanvasFileKey', () => {
  it('normalizes slashes, ./ prefix, case and trailing slashes', () => {
    expect(normalizeCanvasFileKey('./sub\\B.Canvas')).toBe('sub/b.canvas')
    expect(normalizeCanvasFileKey('sub//b.canvas/')).toBe('sub/b.canvas')
    expect(normalizeCanvasFileKey(' ././a.CANVAS ')).toBe('a.canvas')
    expect(normalizeCanvasFileKey('')).toBe('')
  })
})

describe('buildCanvasTree', () => {
  it('returns an empty tree for empty input', () => {
    expect(buildCanvasTree([])).toEqual([])
  })

  it('treats unlinked canvases as top-level roots in input order', () => {
    const roots = buildCanvasTree([makeCanvas('a.canvas'), makeCanvas('b.canvas')])
    expect(roots.map((node) => node.canvas.fileName)).toEqual(['a.canvas', 'b.canvas'])
    expect(roots.map((node) => node.treeKey)).toEqual(['root::a.canvas', 'root::b.canvas'])
    expect(roots.every((node) => node.depth === 0 && !node.isSubCanvasRef)).toBe(true)
    expect(roots.every((node) => node.children.length === 0)).toBe(true)
  })

  it('nests linked canvases and keeps input ordering of natural roots', () => {
    const roots = buildCanvasTree([
      makeCanvas('a.canvas', ['b.canvas']),
      makeCanvas('b.canvas', ['c.canvas']),
      makeCanvas('c.canvas'),
      makeCanvas('z.canvas')
    ])

    expect(roots.map((node) => node.canvas.fileName)).toEqual(['a.canvas', 'z.canvas'])
    const a = roots[0]
    const b = a.children[0]
    const c = b.children[0]

    expect(b.canvas.fileName).toBe('b.canvas')
    expect(b.depth).toBe(1)
    expect(b.isSubCanvasRef).toBe(true)
    expect(b.treeKey).toBe('a.canvas>b.canvas')

    expect(c.canvas.fileName).toBe('c.canvas')
    expect(c.depth).toBe(2)
    expect(c.treeKey).toBe('a.canvas>b.canvas>c.canvas')
    expect(c.children).toEqual([])
  })

  it('preserves the parent link order of children', () => {
    const roots = buildCanvasTree([
      makeCanvas('parent.canvas', ['c.canvas', 'b.canvas']),
      makeCanvas('b.canvas'),
      makeCanvas('c.canvas')
    ])
    expect(roots).toHaveLength(1)
    expect(roots[0].children.map((node) => node.canvas.fileName)).toEqual([
      'c.canvas',
      'b.canvas'
    ])
  })

  it('resolves links case-insensitively and ignores self/missing/duplicate/blank refs', () => {
    const roots = buildCanvasTree([
      makeCanvas('A.Canvas', [
        './sub\\B.CANVAS',
        'sub/b.canvas',
        'missing.canvas',
        'a.canvas',
        '',
        '   '
      ]),
      makeCanvas('./sub/b.canvas')
    ])

    expect(roots).toHaveLength(1)
    expect(roots[0].canvas.fileName).toBe('A.Canvas')
    expect(roots[0].children).toHaveLength(1)
    expect(roots[0].children[0].canvas.fileName).toBe('./sub/b.canvas')
  })

  it('promotes one canvas of a pure cycle so nothing is lost', () => {
    const roots = buildCanvasTree([
      makeCanvas('a.canvas', ['b.canvas']),
      makeCanvas('b.canvas', ['a.canvas'])
    ])

    expect(roots).toHaveLength(1)
    expect(roots[0].canvas.fileName).toBe('a.canvas')
    expect(roots[0].treeKey).toBe('root::a.canvas')
    expect(roots[0].children).toHaveLength(1)
    expect(roots[0].children[0].canvas.fileName).toBe('b.canvas')
    // b -> a is cut by the ancestor set
    expect(roots[0].children[0].children).toEqual([])

    const keys = flatten(roots).map((node) => node.treeKey)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('cuts a back-edge inside a larger tree without hiding the component', () => {
    const roots = buildCanvasTree([
      makeCanvas('root.canvas', ['a.canvas']),
      makeCanvas('a.canvas', ['b.canvas']),
      makeCanvas('b.canvas', ['a.canvas', 'root.canvas'])
    ])

    expect(roots).toHaveLength(1)
    expect(roots[0].canvas.fileName).toBe('root.canvas')
    const a = roots[0].children[0]
    const b = a.children[0]
    expect(b.canvas.fileName).toBe('b.canvas')
    expect(b.children).toEqual([])
  })

  it('keeps a diamond sub-canvas under every parent with unique tree keys', () => {
    const roots = buildCanvasTree([
      makeCanvas('root.canvas', ['x.canvas', 'y.canvas']),
      makeCanvas('x.canvas', ['z.canvas']),
      makeCanvas('y.canvas', ['z.canvas']),
      makeCanvas('z.canvas')
    ])

    expect(roots).toHaveLength(1)
    const [x, y] = roots[0].children
    expect(x.canvas.fileName).toBe('x.canvas')
    expect(y.canvas.fileName).toBe('y.canvas')
    expect(x.children[0].canvas.fileName).toBe('z.canvas')
    expect(y.children[0].canvas.fileName).toBe('z.canvas')
    expect(x.children[0].treeKey).toBe('root.canvas>x.canvas>z.canvas')
    expect(y.children[0].treeKey).toBe('root.canvas>y.canvas>z.canvas')

    const keys = flatten(roots).map((node) => node.treeKey)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('caps recursion at MAX_CANVAS_TREE_DEPTH', () => {
    const canvases: CanvasFileSummary[] = []
    for (let index = 0; index <= 12; index += 1) {
      const next = index === 12 ? [] : [`c${index + 1}.canvas`]
      canvases.push(makeCanvas(`c${index}.canvas`, next))
    }

    const roots = buildCanvasTree(canvases)
    expect(maxDepth(roots)).toBe(MAX_CANVAS_TREE_DEPTH)
    // Canvases beyond the depth cap are promoted to roots instead of being lost.
    expect(roots.map((node) => node.canvas.fileName)).toEqual(['c0.canvas', 'c9.canvas'])
    const covered = new Set(
      flatten(roots).map((node) => normalizeCanvasFileKey(node.canvas.fileName))
    )
    expect(covered.size).toBe(canvases.length)
  })

  it('emits each duplicate canvas file only once as a root', () => {
    const roots = buildCanvasTree([makeCanvas('a.canvas'), makeCanvas('a.canvas')])
    expect(roots).toHaveLength(1)
    expect(flatten(roots)).toHaveLength(1)
  })

  it('never loses canvases across mixed independent components', () => {
    const roots = buildCanvasTree([
      makeCanvas('standalone.canvas'),
      makeCanvas('p.canvas', ['q.canvas']),
      makeCanvas('q.canvas'),
      makeCanvas('x.canvas', ['y.canvas']),
      makeCanvas('y.canvas', ['x.canvas'])
    ])

    const rootFiles = roots.map((node) => node.canvas.fileName)
    expect(rootFiles).toEqual(['standalone.canvas', 'p.canvas', 'x.canvas'])

    const covered = new Set(flatten(roots).map((node) => normalizeCanvasFileKey(node.canvas.fileName)))
    expect(covered.has('q.canvas')).toBe(true)
    expect(covered.has('y.canvas')).toBe(true)
    expect(covered.has('x.canvas')).toBe(true)
    expect(covered.has('p.canvas')).toBe(true)
    expect(covered.has('standalone.canvas')).toBe(true)
  })
})
