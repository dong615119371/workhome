import * as React from 'react'
import {
  resolveLocale,
  translate,
  getLocalizedInjectionTemplates,
  type MessageKey,
  type ResolvedLocale
} from '@shared/i18n'
import { useWorkbenchStore } from '@/store/workbenchStore'

function systemLang(): string {
  return typeof navigator !== 'undefined' ? navigator.language : 'en'
}

/** Active locale for imperative callers (store slices, callbacks, one-off handlers). */
export function getActiveLocale(): ResolvedLocale {
  return resolveLocale(useWorkbenchStore.getState().settings.locale, systemLang())
}

/** Imperative translator for non-React callers. */
export function t(key: MessageKey, params?: Record<string, string | number>): string {
  return translate(getActiveLocale(), key, params)
}

/**
 * React hook — subscribes to the `locale` setting so a language switch
 * re-renders the entire tree instantly (no reload).
 */
export function useT(): {
  t: (key: MessageKey, params?: Record<string, string | number>) => string
  locale: ResolvedLocale
} {
  const localeSetting = useWorkbenchStore((s) => s.settings.locale)
  const locale = resolveLocale(localeSetting, systemLang())
  const translateFn = React.useCallback(
    (key: MessageKey, params?: Record<string, string | number>) =>
      translate(locale, key, params),
    [locale]
  )
  return { t: translateFn, locale }
}

export { getLocalizedInjectionTemplates }
export type { MessageKey, ResolvedLocale }
