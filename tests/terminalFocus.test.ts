import { describe, expect, it } from 'vitest'
import {
  classifyGlobalTerminalKey,
  isInsideTerminalInput,
  isNonTerminalEditable
} from '@/lib/terminalFocus'

describe('terminalFocus helpers', () => {
  it('identifies non-terminal editable elements while ignoring xterm helper textarea', () => {
    expect(isNonTerminalEditable({ tagName: 'INPUT' })).toBe(true)
    expect(isNonTerminalEditable({ tagName: 'TEXTAREA' })).toBe(true)
    expect(isNonTerminalEditable({ tagName: 'WEBVIEW' })).toBe(true)
    expect(isNonTerminalEditable({ tagName: 'DIV', isContentEditable: true })).toBe(true)
    expect(
      isNonTerminalEditable({
        tagName: 'TEXTAREA',
        classList: { contains: (c) => c === 'xterm-helper-textarea' }
      })
    ).toBe(false)
    expect(isNonTerminalEditable({ tagName: 'DIV' })).toBe(false)
    expect(isNonTerminalEditable(null)).toBe(false)
  })

  it('recognizes elements already inside terminal or composer', () => {
    expect(
      isInsideTerminalInput({
        tagName: 'TEXTAREA',
        classList: { contains: (c) => c === 'xterm-helper-textarea' }
      })
    ).toBe(true)
    expect(
      isInsideTerminalInput({
        tagName: 'TEXTAREA',
        closest: (s) => (s === '.wb-terminal-composer' ? {} : null)
      })
    ).toBe(true)
    expect(
      isInsideTerminalInput({
        tagName: 'DIV',
        closest: () => null
      })
    ).toBe(false)
  })

  it('redirects printable characters and IME Process keys even when a card is selected', () => {
    expect(
      classifyGlobalTerminalKey(
        { key: 'a', ctrlKey: false, metaKey: false, altKey: false },
        true
      )
    ).toEqual({ kind: 'text', text: 'a' })

    expect(
      classifyGlobalTerminalKey(
        { key: 'Process', ctrlKey: false, metaKey: false, altKey: false },
        true
      )
    ).toEqual({ kind: 'focus-only' })
  })

  it('ignores modifier shortcuts and preserves Delete/Backspace/Arrows when canvas has selection', () => {
    expect(
      classifyGlobalTerminalKey(
        { key: 'c', ctrlKey: true, metaKey: false, altKey: false },
        false
      )
    ).toEqual({ kind: 'ignore' })

    expect(
      classifyGlobalTerminalKey(
        { key: 'Backspace', ctrlKey: false, metaKey: false, altKey: false },
        true
      )
    ).toEqual({ kind: 'ignore' })

    expect(
      classifyGlobalTerminalKey(
        { key: 'Backspace', ctrlKey: false, metaKey: false, altKey: false },
        false
      )
    ).toEqual({ kind: 'pty-sequence', seq: '\x7f', composerEditable: 'backspace' })

    expect(
      classifyGlobalTerminalKey(
        { key: 'Enter', ctrlKey: false, metaKey: false, altKey: false },
        false
      )
    ).toEqual({ kind: 'pty-sequence', seq: '\r', composerEditable: 'enter' })
  })
})
