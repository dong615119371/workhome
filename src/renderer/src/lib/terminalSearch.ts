export interface TerminalSearchMatch {
  /** 0-based buffer line index (passed to xterm `term.select(col, row, length)` / `scrollToLine(row)`). */
  row: number
  /** 0-based column index within the line. */
  col: number
  /** Character length of the match. */
  length: number
}

export interface TerminalSearchOptions {
  caseSensitive?: boolean
  maxMatches?: number
}

export interface TerminalBufferLineLike {
  translateToString(trimRight?: boolean): string
}

export interface TerminalBufferLike {
  readonly length: number
  getLine(y: number): TerminalBufferLineLike | undefined
}

const DEFAULT_MAX_MATCHES = 2000

/**
 * Extracts trimmed line strings from an xterm-like terminal buffer.
 */
export function extractTerminalBufferLines(buffer: TerminalBufferLike): string[] {
  const lines: string[] = []
  const count = Math.max(0, buffer.length)
  for (let i = 0; i < count; i += 1) {
    lines.push(buffer.getLine(i)?.translateToString(true) ?? '')
  }
  return lines
}

/**
 * Finds all non-overlapping occurrences of `query` across `lines` using
 * UTF-16 code-unit offsets (matching xterm `translateToString(true)` indices).
 */
export function findTerminalMatches(
  lines: readonly string[],
  query: string,
  options: TerminalSearchOptions = {}
): TerminalSearchMatch[] {
  if (!query) return []
  const caseSensitive = options.caseSensitive ?? false
  const maxMatches = options.maxMatches ?? DEFAULT_MAX_MATCHES
  if (maxMatches <= 0) return []

  const needle = caseSensitive ? query : query.toLowerCase()
  const step = query.length
  const matches: TerminalSearchMatch[] = []

  for (let row = 0; row < lines.length; row += 1) {
    const rawLine = lines[row]
    if (!rawLine) continue
    const haystack = caseSensitive ? rawLine : rawLine.toLowerCase()

    let searchFrom = 0
    while (searchFrom <= haystack.length - needle.length) {
      const col = haystack.indexOf(needle, searchFrom)
      if (col === -1) break
      matches.push({ row, col, length: step })
      if (matches.length >= maxMatches) return matches
      searchFrom = col + step
    }
  }

  return matches
}

/**
 * Steps the active match index forward or backward with wrap-around.
 */
export function stepSearchMatchIndex(
  currentIndex: number,
  total: number,
  direction: 'next' | 'prev'
): number {
  if (total <= 0) return -1
  if (currentIndex < 0 || currentIndex >= total) {
    return direction === 'next' ? 0 : total - 1
  }
  return direction === 'next'
    ? (currentIndex + 1) % total
    : (currentIndex - 1 + total) % total
}
