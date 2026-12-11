import { describe, expect, it } from 'vitest'
import {
  extractTerminalBufferLines,
  findTerminalMatches,
  stepSearchMatchIndex,
  type TerminalBufferLike
} from '@/lib/terminalSearch'

describe('findTerminalMatches', () => {
  it('returns empty array for empty query or non-positive maxMatches', () => {
    expect(findTerminalMatches(['hello world'], '')).toEqual([])
    expect(findTerminalMatches(['hello world'], 'hello', { maxMatches: 0 })).toEqual([])
  })

  it('finds case-insensitive non-overlapping matches by default', () => {
    const lines = ['Error: failed', 'warn: ok', 'ERROR again and error!']
    expect(findTerminalMatches(lines, 'error')).toEqual([
      { row: 0, col: 0, length: 5 },
      { row: 2, col: 0, length: 5 },
      { row: 2, col: 16, length: 5 }
    ])

    // Non-overlapping: 'aa' in 'aaaa' yields col 0 and col 2
    expect(findTerminalMatches(['aaaa'], 'aa')).toEqual([
      { row: 0, col: 0, length: 2 },
      { row: 0, col: 2, length: 2 }
    ])
  })

  it('supports caseSensitive matching and Unicode/CJK offsets', () => {
    const lines = ['Error', 'error', '构建成功: 编译完成']
    expect(findTerminalMatches(lines, 'Error', { caseSensitive: true })).toEqual([
      { row: 0, col: 0, length: 5 }
    ])
    expect(findTerminalMatches(lines, '编译')).toEqual([
      { row: 2, col: 6, length: 2 }
    ])
  })

  it('stops at maxMatches limit', () => {
    const lines = ['x x x', 'x x x']
    const matches = findTerminalMatches(lines, 'x', { maxMatches: 4 })
    expect(matches).toHaveLength(4)
    expect(matches[3]).toEqual({ row: 1, col: 0, length: 1 })
  })
})

describe('extractTerminalBufferLines', () => {
  it('collects trimmed lines from an xterm-like buffer', () => {
    const raw = ['first   ', 'second', undefined]
    const buffer: TerminalBufferLike = {
      length: raw.length,
      getLine: (y) =>
        raw[y] === undefined
          ? undefined
          : { translateToString: (trimRight) => (trimRight ? raw[y]!.trimEnd() : raw[y]!) }
    }
    expect(extractTerminalBufferLines(buffer)).toEqual(['first', 'second', ''])
  })
})

describe('stepSearchMatchIndex', () => {
  it('returns -1 when total <= 0', () => {
    expect(stepSearchMatchIndex(0, 0, 'next')).toBe(-1)
    expect(stepSearchMatchIndex(-1, -3, 'prev')).toBe(-1)
  })

  it('handles out-of-range indices and wraps around cleanly', () => {
    expect(stepSearchMatchIndex(-1, 5, 'next')).toBe(0)
    expect(stepSearchMatchIndex(-1, 5, 'prev')).toBe(4)
    expect(stepSearchMatchIndex(5, 5, 'next')).toBe(0)
    expect(stepSearchMatchIndex(5, 5, 'prev')).toBe(4)

    expect(stepSearchMatchIndex(0, 3, 'prev')).toBe(2)
    expect(stepSearchMatchIndex(2, 3, 'next')).toBe(0)
    expect(stepSearchMatchIndex(1, 3, 'next')).toBe(2)
    expect(stepSearchMatchIndex(1, 3, 'prev')).toBe(0)
  })
})
