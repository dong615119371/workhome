import type * as React from 'react'

/**
 * Reliable IME composition guard for Windows/Chromium/Electron.
 * Returns true while an Input Method Editor (Chinese/Japanese/Korean) is composing,
 * so Enter/Escape/form-submit handlers never prematurely close or submit inputs.
 */
export function isImeEvent(
  e: React.KeyboardEvent | KeyboardEvent,
  composingFlag?: boolean
): boolean {
  if (composingFlag) return true
  if (e.key === 'Process') return true
  if ('nativeEvent' in e) {
    const ne = e.nativeEvent
    if (ne.isComposing || ne.keyCode === 229) return true
  } else {
    if (e.isComposing || e.keyCode === 229) return true
  }
  return false
}
