import { describe, expect, it } from 'vitest'
import {
  en,
  getLocalizedInjectionTemplates,
  resolveLocale,
  translate,
  zhCN
} from '@shared/i18n'

describe('i18n dictionaries', () => {
  it('zh-CN and en expose exactly the same keys', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(zhCN).sort())
  })

  it('has no empty message values in either dictionary', () => {
    for (const dict of [zhCN, en]) {
      for (const [key, value] of Object.entries(dict)) {
        expect(value.trim(), `empty value for ${key}`).not.toBe('')
      }
    }
  })
})

describe('resolveLocale', () => {
  it('follows system language for auto', () => {
    expect(resolveLocale('auto', 'zh-CN')).toBe('zh-CN')
    expect(resolveLocale('auto', 'zh-TW')).toBe('zh-CN')
    expect(resolveLocale('auto', 'en-US')).toBe('en')
    expect(resolveLocale('auto')).toBe('en')
  })

  it('honors explicit locale overrides', () => {
    expect(resolveLocale('zh-CN', 'en-US')).toBe('zh-CN')
    expect(resolveLocale('en', 'zh-CN')).toBe('en')
  })
})

describe('translate', () => {
  it('interpolates string and number params', () => {
    expect(translate('zh-CN', 'preview.selectedHint', { count: 3 })).toBe('仅选中 3 张卡片')
    expect(translate('en', 'sidebar.canvasListTitle', { count: 2 })).toBe('Workhome · Canvases (2)')
  })

  it('replaces every occurrence of a token', () => {
    expect(translate('en', 'app.toast.feedFull', { rel: 'a.md' })).toBe(
      'Wrote a.md and fed the terminal'
    )
  })

  it('leaves unresolved tokens intact when a param is missing', () => {
    expect(translate('en', 'preview.selectedHint')).toBe('Selected {count} card(s) only')
    expect(translate('en', 'preview.selectedHint', { other: 1 })).toBe(
      'Selected {count} card(s) only'
    )
  })

  it('falls back to the key for unknown messages', () => {
    expect(translate('en', 'not.a.real.key' as never)).toBe('not.a.real.key')
  })
})

describe('getLocalizedInjectionTemplates', () => {
  it('returns the 3 built-in templates for zh-CN', () => {
    const templates = getLocalizedInjectionTemplates('zh-CN')
    expect(templates.map((tpl) => tpl.id)).toEqual(['generic', 'at-ref', 'path-only'])
    expect(templates.every((tpl) => tpl.name.length > 0 && tpl.template.length > 0)).toBe(true)
    expect(templates[0].template).toContain('workhome guide')
  })

  it('returns natural English templates', () => {
    const templates = getLocalizedInjectionTemplates('en')
    expect(templates.map((tpl) => tpl.id)).toEqual(['generic', 'at-ref', 'path-only'])
    expect(templates[0].template).toBe(
      'Please read {rel} first and proceed using its structure and relations. To create a new canvas, propose side-by-side cards, or annotate on the board, run workhome guide first.'
    )
    expect(templates[1].template).toBe(
      '@{rel} Please continue based on this canvas structure and constraints.'
    )
    expect(templates[2].template).toBe('{rel}')
  })
})
