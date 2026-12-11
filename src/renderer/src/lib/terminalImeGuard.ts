/**
 * Pure guards against xterm.js + Windows TSF/IME double-input & residue bugs.
 *
 * Root causes addressed (verified against @xterm/xterm@6.0.0):
 * 1. IME sentinel keydowns during active composition (xtermjs/xterm.js#6398,
 *    PR #6349, PR #6399, microsoft/vscode#335425):
 *    Windows TSF voice IMEs (WeChat IME, Doubao, Win+H) emit virtual/sentinel
 *    keydown events (`Unidentified`, `Process`, `Dead`, `Compose`, keyCode 0/252)
 *    while refining a spoken sentence. xterm's `CompositionHelper.keydown()`
 *    prematurely finalizes and flushes the draft text, then `compositionend`
 *    flushes the final text a second time. Returning `false` from
 *    `attachCustomKeyEventHandler` runs *before* `CompositionHelper.keydown()`,
 *    blocking premature finalization cleanly.
 * 2. Narrow post-composition duplicate chunk guard (xtermjs/xterm.js#6060):
 *    Some third-party IMEs emit the exact same multi-character committed text
 *    through both `insertText` and `compositionend` within ~40ms. Dropping an
 *    identical multi-character non-control chunk inside a narrow window right
 *    after `compositionend` prevents double insertion without affecting rapid
 *    single-key typing or held keys.
 */

export interface ImeKeyEventLike {
  type: string
  key: string
  keyCode: number
  isComposing?: boolean
}

const IME_SENTINEL_KEYS = new Set(['Unidentified', 'Process', 'Dead', 'Compose'])

const CONTROL_ONLY_RE = /^[\x00-\x1f\x7f]+$/

/**
 * Returns true if a keydown event carries no real key identity and must NOT
 * prematurely finalize an active IME composition.
 *
 * Note: Named keys that happen to report keyCode 0 (e.g. `UIKeyInputLeftArrow`,
 * `Enter`) are intentionally NOT treated as sentinels.
 */
export function isImeSentinelKeydown(ev: Pick<ImeKeyEventLike, 'key' | 'keyCode'>): boolean {
  if (IME_SENTINEL_KEYS.has(ev.key)) return true
  if (ev.keyCode === 252) return true
  return ev.keyCode === 0 && !ev.key
}

export interface TerminalImeGuardOptions {
  /** Max gap (ms) between two identical chunks to treat the 2nd as a duplicate. */
  dedupeWindowMs?: number
  /** How long after `compositionend` (ms) the duplicate guard stays armed. */
  postCompositionArmMs?: number
  now?: () => number
}

export interface TerminalImeGuard {
  isComposing: () => boolean
  onCompositionStart: () => void
  onCompositionEnd: () => void
  /** Returns true when `attachCustomKeyEventHandler` should return `false`. */
  shouldBlockKeydown: (ev: ImeKeyEventLike) => boolean
  /** Returns true when an `onData` chunk is a duplicate IME commit and should be dropped. */
  shouldDropDuplicateData: (data: string) => boolean
  reset: () => void
}

export function createTerminalImeGuard(opts: TerminalImeGuardOptions = {}): TerminalImeGuard {
  const dedupeWindowMs = opts.dedupeWindowMs ?? 50
  const postCompositionArmMs = opts.postCompositionArmMs ?? 140
  const now = opts.now ?? (() => Date.now())

  let composing = false
  let lastCompositionEndAt = -Infinity
  let lastCommittedChunk = ''
  let lastCommittedAt = -Infinity

  return {
    isComposing: () => composing,

    onCompositionStart: () => {
      composing = true
    },

    onCompositionEnd: () => {
      composing = false
      lastCompositionEndAt = now()
      lastCommittedChunk = ''
      lastCommittedAt = -Infinity
    },

    shouldBlockKeydown: (ev) => {
      if (ev.type !== 'keydown') return false
      if (!composing && !ev.isComposing) return false
      return isImeSentinelKeydown(ev)
    },

    shouldDropDuplicateData: (data) => {
      if (!data || data.length < 2) return false
      // Never suppress control sequences, arrow escapes, or bracketed paste wrappers.
      if (CONTROL_ONLY_RE.test(data) || data.includes('\x1b')) return false

      const ts = now()
      const withinPostComp = ts - lastCompositionEndAt <= postCompositionArmMs
      if (!withinPostComp) return false

      if (data === lastCommittedChunk && ts - lastCommittedAt <= dedupeWindowMs) {
        return true
      }

      lastCommittedChunk = data
      lastCommittedAt = ts
      return false
    },

    reset: () => {
      composing = false
      lastCompositionEndAt = -Infinity
      lastCommittedChunk = ''
      lastCommittedAt = -Infinity
    }
  }
}
