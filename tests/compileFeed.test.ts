import { describe, expect, it } from 'vitest'
import {
  formatPathForPrompt,
  makeFedBaselineKey,
  resolveEffectiveFeedTerminalId
} from '@/lib/compileFeed'

describe('compileFeed multi-agent helpers', () => {
  it('scopes diff baseline keys per (canvasPath, terminalTabId)', () => {
    const keyA = makeFedBaselineKey('D:/Work/plan.canvas', 'term-1')
    const keyB = makeFedBaselineKey('D:\\Work\\plan.canvas', 'term-2')
    const keyA2 = makeFedBaselineKey('d:/work/plan.canvas', 'term-1')
    expect(keyA).toBe(keyA2)
    expect(keyA).not.toBe(keyB)
    expect(makeFedBaselineKey(null, 'term-1')).toBe('')
  })

  it('quotes absolute paths only when they contain whitespace', () => {
    expect(formatPathForPrompt('D:\\Projects\\workhome\\.workbench\\out\\plan.md')).toBe(
      'D:\\Projects\\workhome\\.workbench\\out\\plan.md'
    )
    expect(formatPathForPrompt('D:\\My Projects\\workhome\\.workbench\\out\\plan.md')).toBe(
      '"D:\\My Projects\\workhome\\.workbench\\out\\plan.md"'
    )
  })

  it('resolves feed target terminal in priority order: explicit > active > lastActive > first', () => {
    const tabs = [
      { id: 't1', type: 'terminal' },
      { id: 't2', type: 'terminal' },
      { id: 'c1', type: 'compile' }
    ]

    // Explicit target wins even when compile tab is active
    expect(
      resolveEffectiveFeedTerminalId({
        rightTabs: tabs,
        activeRightTabId: 'c1',
        lastActiveTerminalTabId: 't1',
        feedTargetTerminalTabId: 't2'
      })
    ).toBe('t2')

    // Falls back to active terminal when explicit target is null or closed
    expect(
      resolveEffectiveFeedTerminalId({
        rightTabs: tabs,
        activeRightTabId: 't2',
        lastActiveTerminalTabId: 't1',
        feedTargetTerminalTabId: 't-closed'
      })
    ).toBe('t2')

    // Falls back to lastActiveTerminalTabId when viewing compile preview
    expect(
      resolveEffectiveFeedTerminalId({
        rightTabs: tabs,
        activeRightTabId: 'c1',
        lastActiveTerminalTabId: 't2',
        feedTargetTerminalTabId: null
      })
    ).toBe('t2')

    // Returns null when no terminal tab exists
    expect(
      resolveEffectiveFeedTerminalId({
        rightTabs: [{ id: 'c1', type: 'compile' }],
        activeRightTabId: 'c1',
        lastActiveTerminalTabId: 't1',
        feedTargetTerminalTabId: 't1'
      })
    ).toBeNull()
  })
})
