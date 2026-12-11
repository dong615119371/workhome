import { describe, expect, it } from 'vitest'
import {
  createTerminalImeGuard,
  isImeSentinelKeydown
} from '../src/renderer/src/lib/terminalImeGuard'

describe('isImeSentinelKeydown', () => {
  it('detects Windows TSF / voice IME sentinel keys', () => {
    expect(isImeSentinelKeydown({ key: 'Unidentified', keyCode: 0 })).toBe(true)
    expect(isImeSentinelKeydown({ key: 'Unidentified', keyCode: 252 })).toBe(true)
    expect(isImeSentinelKeydown({ key: 'Process', keyCode: 229 })).toBe(true)
    expect(isImeSentinelKeydown({ key: 'Dead', keyCode: 0 })).toBe(true)
    expect(isImeSentinelKeydown({ key: 'Compose', keyCode: 0 })).toBe(true)
    expect(isImeSentinelKeydown({ key: '', keyCode: 0 })).toBe(true)
  })

  it('does not flag named keys or physical navigation keys', () => {
    expect(isImeSentinelKeydown({ key: 'Enter', keyCode: 13 })).toBe(false)
    expect(isImeSentinelKeydown({ key: 'Backspace', keyCode: 8 })).toBe(false)
    expect(isImeSentinelKeydown({ key: 'a', keyCode: 65 })).toBe(false)
    expect(isImeSentinelKeydown({ key: 'UIKeyInputLeftArrow', keyCode: 0 })).toBe(false)
  })
})

describe('createTerminalImeGuard', () => {
  it('blocks sentinel keydowns only while composing', () => {
    const guard = createTerminalImeGuard()

    // Not composing: do not block
    expect(
      guard.shouldBlockKeydown({ type: 'keydown', key: 'Unidentified', keyCode: 252 })
    ).toBe(false)

    // Composing via compositionstart: block virtual speech keys, allow Enter
    guard.onCompositionStart()
    expect(guard.isComposing()).toBe(true)
    expect(
      guard.shouldBlockKeydown({ type: 'keydown', key: 'Unidentified', keyCode: 252 })
    ).toBe(true)
    expect(
      guard.shouldBlockKeydown({ type: 'keydown', key: 'Unidentified', keyCode: 0 })
    ).toBe(true)
    expect(guard.shouldBlockKeydown({ type: 'keydown', key: 'Enter', keyCode: 13 })).toBe(false)
    expect(
      guard.shouldBlockKeydown({ type: 'keyup', key: 'Unidentified', keyCode: 252 })
    ).toBe(false)

    // Still blocks if browser sets ev.isComposing directly
    guard.onCompositionEnd()
    expect(guard.isComposing()).toBe(false)
    expect(
      guard.shouldBlockKeydown({
        type: 'keydown',
        key: 'Unidentified',
        keyCode: 0,
        isComposing: true
      })
    ).toBe(true)
    expect(
      guard.shouldBlockKeydown({
        type: 'keydown',
        key: 'Unidentified',
        keyCode: 0,
        isComposing: false
      })
    ).toBe(false)
  })

  it('drops identical duplicate multi-char commits immediately after compositionend', () => {
    let t = 1000
    const guard = createTerminalImeGuard({ now: () => t, dedupeWindowMs: 50, postCompositionArmMs: 140 })

    guard.onCompositionStart()
    guard.onCompositionEnd()

    // First commit passes
    t = 1005
    expect(guard.shouldDropDuplicateData('今天天气不错')).toBe(false)
    // Duplicate within 50ms is dropped
    t = 1025
    expect(guard.shouldDropDuplicateData('今天天气不错')).toBe(true)
    // Different text passes
    t = 1030
    expect(guard.shouldDropDuplicateData('明天见')).toBe(false)
    // Same text after dedupe window passes
    t = 1100
    expect(guard.shouldDropDuplicateData('明天见')).toBe(false)
  })

  it('never drops single characters, control sequences, or normal typing outside IME commits', () => {
    let t = 2000
    const guard = createTerminalImeGuard({ now: () => t })

    guard.onCompositionStart()
    guard.onCompositionEnd()

    // Single chars & control sequences are never dropped
    t = 2005
    expect(guard.shouldDropDuplicateData('a')).toBe(false)
    expect(guard.shouldDropDuplicateData('a')).toBe(false)
    expect(guard.shouldDropDuplicateData('\x1b[A')).toBe(false)
    expect(guard.shouldDropDuplicateData('\x1b[A')).toBe(false)
    expect(guard.shouldDropDuplicateData('\r\r')).toBe(false)

    // Outside post-composition arm window, repeated pastes pass through untouched
    t = 2500
    expect(guard.shouldDropDuplicateData('hello world')).toBe(false)
    t = 2510
    expect(guard.shouldDropDuplicateData('hello world')).toBe(false)
  })
})
