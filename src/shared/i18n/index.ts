import type { InjectionTemplate, UiLocale } from '../types'
import { zhCN, type MessageKey } from './zh-CN'
import { en } from './en'

export { zhCN, en }
export type { MessageKey }

/** Concrete locale after resolving the user's `auto` preference. */
export type ResolvedLocale = 'zh-CN' | 'en'

const DICTIONARIES: Record<ResolvedLocale, Record<MessageKey, string>> = {
  'zh-CN': zhCN,
  en
}

/**
 * Resolve an explicit or `auto` UI locale.
 * `auto` follows the system language: any `zh*` tag -> `'zh-CN'`, everything else -> `'en'`.
 */
export function resolveLocale(locale: UiLocale, systemLang?: string): ResolvedLocale {
  if (locale === 'zh-CN') return 'zh-CN'
  if (locale === 'en') return 'en'
  return systemLang?.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
}

/**
 * Translate a message key for the given locale, replacing `{param}` tokens.
 * Unknown params are left untouched; a missing key falls back to the key itself.
 */
export function translate(
  locale: ResolvedLocale,
  key: MessageKey,
  params?: Record<string, string | number>
): string {
  const dict = DICTIONARIES[locale] ?? zhCN
  const template: string = dict[key] ?? key
  if (!params) return template
  return Object.entries(params).reduce(
    (out, [name, value]) => out.split(`{${name}}`).join(String(value)),
    template
  )
}

/** Built-in injection templates localized for the given locale. */
export function getLocalizedInjectionTemplates(locale: ResolvedLocale): InjectionTemplate[] {
  return [
    {
      id: 'generic',
      name: translate(locale, 'feed.template.generic.name'),
      template: translate(locale, 'feed.template.generic.template'),
      description: translate(locale, 'feed.template.generic.description')
    },
    {
      id: 'at-ref',
      name: translate(locale, 'feed.template.atRef.name'),
      template: translate(locale, 'feed.template.atRef.template'),
      description: translate(locale, 'feed.template.atRef.description')
    },
    {
      id: 'path-only',
      name: translate(locale, 'feed.template.pathOnly.name'),
      template: translate(locale, 'feed.template.pathOnly.template'),
      description: translate(locale, 'feed.template.pathOnly.description')
    }
  ]
}
