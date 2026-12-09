import { resolveLocale, translate, type MessageKey } from '@shared/i18n'
import type { UiLocale } from '@shared/types'

function systemLang(): string {
  return typeof navigator !== 'undefined' ? navigator.language : 'en'
}

/**
 * Store-safe translator.
 *
 * Store slices must never import `@/lib/i18n` because that module imports
 * `workbenchStore` back, forming an ESM import cycle. `tIn` only depends on
 * the pure `@shared/i18n` core: callers pass the current `settings.locale`.
 */
export function tIn(
  locale: UiLocale | undefined,
  key: MessageKey,
  params?: Record<string, string | number>
): string {
  return translate(resolveLocale(locale ?? 'auto', systemLang()), key, params)
}
