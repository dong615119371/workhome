/**
 * Pure decision helpers for defaulting focus & keyboard input to the active
 * terminal whenever no modal, menu, webview, or canvas/UI text input is open.
 */

export interface EditableElementLike {
  tagName?: string
  isContentEditable?: boolean
  classList?: { contains: (token: string) => boolean }
  closest?: (selector: string) => unknown
}

export interface GlobalKeyRedirectEventLike {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  isComposing?: boolean
}

const IGNORED_SPECIAL_KEYS = new Set([
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'Tab',
  'Escape',
  'Dead',
  'ContextMenu',
  'F1',
  'F2',
  'F3',
  'F4',
  'F5',
  'F6',
  'F7',
  'F8',
  'F9',
  'F10',
  'F11',
  'F12'
])

/**
 * Returns true if the element is a real user-facing text input (NOT xterm's
 * internal helper textarea) or an embedded browser webview.
 */
export function isNonTerminalEditable(el: EditableElementLike | null | undefined): boolean {
  if (!el) return false
  if (el.classList?.contains('xterm-helper-textarea')) return false
  const tag = (el.tagName ?? '').toUpperCase()
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'WEBVIEW') {
    return true
  }
  if (el.isContentEditable) return true
  return false
}

/**
 * Returns true if the element is already inside a terminal input target
 * (either xterm itself or the floating terminal composer).
 */
export function isInsideTerminalInput(el: EditableElementLike | null | undefined): boolean {
  if (!el) return false
  if (el.classList?.contains('xterm-helper-textarea')) return true
  if (el.closest?.('.wb-xterm-host') || el.closest?.('.wb-terminal-composer')) return true
  return false
}

export type KeyRedirectAction =
  | { kind: 'ignore' }
  | { kind: 'focus-only' }
  | { kind: 'text'; text: string }
  | { kind: 'pty-sequence'; seq: string; composerEditable?: 'enter' | 'backspace' }

/**
 * Decide whether an unfocused global keydown event should redirect focus (and
 * forward the first keystroke without dropping it) into the visible terminal.
 */
export function classifyGlobalTerminalKey(
  e: GlobalKeyRedirectEventLike,
  hasCanvasSelection: boolean
): KeyRedirectAction {
  if (e.ctrlKey || e.metaKey || e.altKey) return { kind: 'ignore' }
  if (IGNORED_SPECIAL_KEYS.has(e.key)) return { kind: 'ignore' }

  // IME composition start key on Windows/Chromium: shift focus immediately so
  // composition text lands inside the terminal / composer textarea.
  if (e.isComposing || e.key === 'Process') {
    return { kind: 'focus-only' }
  }

  // Printable single character (letters, digits, symbols, space, CJK chars)
  if (e.key.length === 1) {
    return { kind: 'text', text: e.key }
  }

  // When canvas cards/edges are selected, preserve Delete/Backspace/Arrows for canvas editing.
  if (hasCanvasSelection) {
    return { kind: 'ignore' }
  }

  switch (e.key) {
    case 'Enter':
      return { kind: 'pty-sequence', seq: '\r', composerEditable: 'enter' }
    case 'Backspace':
      return { kind: 'pty-sequence', seq: '\x7f', composerEditable: 'backspace' }
    case 'ArrowUp':
      return { kind: 'pty-sequence', seq: '\x1b[A' }
    case 'ArrowDown':
      return { kind: 'pty-sequence', seq: '\x1b[B' }
    case 'ArrowRight':
      return { kind: 'pty-sequence', seq: '\x1b[C' }
    case 'ArrowLeft':
      return { kind: 'pty-sequence', seq: '\x1b[D' }
    default:
      return { kind: 'ignore' }
  }
}
