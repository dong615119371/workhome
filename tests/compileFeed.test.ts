import { describe, expect, it } from 'vitest'
import { translate, type MessageKey } from '@shared/i18n'
import {
  formatDiffSummary,
  formatPathForPrompt,
  formatSubCanvasDelta,
  makeFedBaselineKey,
  resolveEffectiveFeedTerminalId,
  type TranslateFn
} from '@/lib/compileFeed'

const tZh: TranslateFn = (key: MessageKey, params?: Record<string, string | number>) =>
  translate('zh-CN', key, params)
const tEn: TranslateFn = (key: MessageKey, params?: Record<string, string | number>) =>
  translate('en', key, params)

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

describe('formatDiffSummary sub-canvas changes', () => {
  const base = { addedCount: 0, updatedCount: 1, removedCount: 0, edgeDeltaCount: 0 }

  it('keeps the legacy summary when sub-canvas count is absent or zero', () => {
    expect(formatDiffSummary(tZh, base)).toBe('新增 0 · 更新 1 · 移除 0')
    expect(formatDiffSummary(tZh, { ...base, subCanvasChangedCount: 0 })).toBe(
      '新增 0 · 更新 1 · 移除 0'
    )
    expect(formatDiffSummary(tEn, base)).toBe('added 0 · updated 1 · removed 0')
  })

  it('appends the sub-canvas change count after edge changes', () => {
    expect(formatDiffSummary(tZh, { ...base, subCanvasChangedCount: 2 })).toBe(
      '新增 0 · 更新 1 · 移除 0 · 子图 2'
    )
    expect(formatDiffSummary(tEn, { ...base, subCanvasChangedCount: 1 })).toBe(
      'added 0 · updated 1 · removed 0 · subs 1'
    )
    expect(
      formatDiffSummary(tZh, { ...base, edgeDeltaCount: 3, subCanvasChangedCount: 1 })
    ).toBe('新增 0 · 更新 1 · 移除 0 · 关系 3 · 子图 1')
  })

  it('prefers an i18n dictionary entry when one exists', () => {
    const withKey: TranslateFn = (key, params) =>
      key === ('app.diff.subs' as MessageKey)
        ? `subs:${params?.count}`
        : translate('en', key, params)
    expect(formatSubCanvasDelta(withKey, 4)).toBe('subs:4')
    expect(formatSubCanvasDelta(tZh, 4)).toBe('子图 4')
  })
})
