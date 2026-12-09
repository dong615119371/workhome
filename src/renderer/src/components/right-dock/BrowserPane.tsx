import * as React from 'react'
import { ArrowLeft, ArrowRight, ExternalLink, RefreshCw, X } from 'lucide-react'
import { useWorkbenchStore } from '@/store/workbenchStore'
import { isImeEvent } from '@/lib/ime'
import { useT } from '@/lib/i18n'

interface WebviewElement extends HTMLElement {
  src: string
  loadURL: (url: string) => Promise<void>
  goBack: () => void
  goForward: () => void
  reload: () => void
  stop: () => void
  canGoBack: () => boolean
  canGoForward: () => boolean
  getURL: () => string
  getTitle: () => string
}

interface BrowserPaneProps {
  tabId: string
  initialUrl: string
}

function coerceBrowserUrl(raw: string): string {
  const s = raw.trim()
  if (!s) return 'https://www.google.com'
  if (/^https?:\/\//i.test(s)) return s
  if (/^(localhost|127\.0\.0\.1)(:\d+)?(\/.*)?$/i.test(s)) return `http://${s}`
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(s)) return `https://${s}`
  return `https://www.google.com/search?q=${encodeURIComponent(s)}`
}

export function BrowserPane({ tabId, initialUrl }: BrowserPaneProps): React.JSX.Element {
  const { t } = useT()
  const updateRightTab = useWorkbenchStore((s) => s.updateRightTab)
  const webviewRef = React.useRef<WebviewElement | null>(null)

  const [address, setAddress] = React.useState(initialUrl)
  const [currentUrl, setCurrentUrl] = React.useState(initialUrl)
  const [loading, setLoading] = React.useState(false)
  const [canBack, setCanBack] = React.useState(false)
  const [canForward, setCanForward] = React.useState(false)
  const [loadError, setLoadError] = React.useState<string | null>(null)
  const composingRef = React.useRef(false)

  const syncHistoryState = React.useCallback(() => {
    const el = webviewRef.current
    if (!el) return
    try {
      setCanBack(el.canGoBack())
      setCanForward(el.canGoForward())
    } catch {
      // ignore before dom-ready
    }
  }, [])

  React.useEffect(() => {
    const el = webviewRef.current
    if (!el) return

    const onStart = (): void => {
      setLoading(true)
      setLoadError(null)
    }
    const onStop = (): void => {
      setLoading(false)
      syncHistoryState()
    }
    const onTitle = (e: Event): void => {
      const ev = e as Event & { title?: string }
      if (ev.title) {
        updateRightTab(tabId, { title: ev.title.slice(0, 26) })
      }
    }
    const onNav = (e: Event): void => {
      const ev = e as Event & { url?: string }
      if (ev.url) {
        setAddress(ev.url)
        setCurrentUrl(ev.url)
        setLoadError(null)
        updateRightTab(tabId, { url: ev.url })
        syncHistoryState()
      }
    }
    const onFail = (e: Event): void => {
      const ev = e as Event & {
        errorCode?: number
        errorDescription?: string
        isMainFrame?: boolean
      }
      // -3 is ERR_ABORTED (triggered by normal redirects / user stop)
      if (ev.isMainFrame && ev.errorCode && ev.errorCode !== -3) {
        setLoading(false)
        setLoadError(
          t('browser.loadFailed', { reason: ev.errorDescription || ev.errorCode })
        )
      }
    }

    el.addEventListener('did-start-loading', onStart)
    el.addEventListener('did-stop-loading', onStop)
    el.addEventListener('page-title-updated', onTitle)
    el.addEventListener('did-navigate', onNav)
    el.addEventListener('did-navigate-in-page', onNav)
    el.addEventListener('did-fail-load', onFail)

    return () => {
      el.removeEventListener('did-start-loading', onStart)
      el.removeEventListener('did-stop-loading', onStop)
      el.removeEventListener('page-title-updated', onTitle)
      el.removeEventListener('did-navigate', onNav)
      el.removeEventListener('did-navigate-in-page', onNav)
      el.removeEventListener('did-fail-load', onFail)
    }
  }, [syncHistoryState, tabId, updateRightTab])

  const navigateTo = (e: React.FormEvent): void => {
    e.preventDefault()
    const target = coerceBrowserUrl(address)
    setAddress(target)
    setCurrentUrl(target)
    setLoadError(null)
    updateRightTab(tabId, { url: target })
    try {
      void webviewRef.current?.loadURL(target)
    } catch {
      if (webviewRef.current) webviewRef.current.src = target
    }
  }

  return (
    <div className="flex h-full w-full flex-col bg-[var(--bg-card)]">
      {/* Minimal 28px browser address strip */}
      <form
        onSubmit={navigateTo}
        className="relative flex h-7 shrink-0 items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/50 px-1.5"
      >
        <button
          type="button"
          title={t('browser.back')}
          disabled={!canBack}
          onClick={() => {
            try {
              if (webviewRef.current?.canGoBack()) webviewRef.current.goBack()
            } catch {
              // ignore before dom-ready
            }
          }}
          className="flex h-5.5 w-5.5 shrink-0 cursor-pointer items-center justify-center rounded text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:pointer-events-none disabled:opacity-35"
        >
          <ArrowLeft className="h-3 w-3" />
        </button>
        <button
          type="button"
          title={t('browser.forward')}
          disabled={!canForward}
          onClick={() => {
            try {
              if (webviewRef.current?.canGoForward()) webviewRef.current.goForward()
            } catch {
              // ignore
            }
          }}
          className="flex h-5.5 w-5.5 shrink-0 cursor-pointer items-center justify-center rounded text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:pointer-events-none disabled:opacity-35"
        >
          <ArrowRight className="h-3 w-3" />
        </button>
        <button
          type="button"
          title={loading ? t('browser.stop') : t('browser.reload')}
          onClick={() => {
            try {
              if (loading) {
                webviewRef.current?.stop()
                setLoading(false)
              } else {
                setLoadError(null)
                webviewRef.current?.reload()
              }
            } catch {
              // ignore
            }
          }}
          className="flex h-5.5 w-5.5 shrink-0 cursor-pointer items-center justify-center rounded text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          {loading ? <X className="h-3 w-3" /> : <RefreshCw className="h-3 w-3" />}
        </button>

        <input
          type="text"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          onCompositionStart={() => {
            composingRef.current = true
          }}
          onCompositionEnd={() => {
            composingRef.current = false
          }}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            if (isImeEvent(e, composingRef.current)) {
              if (e.key === 'Enter') e.preventDefault()
              return
            }
            if (e.key === 'Escape') {
              setAddress(currentUrl)
              e.currentTarget.blur()
            }
          }}
          placeholder={t('browser.placeholder')}
          className="h-5.5 min-w-0 flex-1 rounded bg-[var(--bg-app)] px-2 font-mono text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none select-text"
        />

        <button
          type="button"
          title={t('browser.openExternal')}
          onClick={() => void window.workbench.openExternalUrl(currentUrl)}
          className="flex h-5.5 w-5.5 shrink-0 cursor-pointer items-center justify-center rounded text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <ExternalLink className="h-3 w-3" />
        </button>

        {/* Subtle 1.5px loading progress shimmer */}
        {loading && (
          <div className="pointer-events-none absolute right-0 bottom-0 left-0 h-[1.5px] overflow-hidden bg-transparent">
            <div className="wb-loading-bar h-full w-1/3 bg-[var(--accent)]/70" />
          </div>
        )}
      </form>

      {loadError && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-muted)] px-3 py-1 text-[11px] text-[var(--text-secondary)]">
          <span className="truncate">{loadError}</span>
          <button
            type="button"
            onClick={() => {
              setLoadError(null)
              try {
                webviewRef.current?.reload()
              } catch {
                // ignore
              }
            }}
            className="shrink-0 cursor-pointer whitespace-nowrap rounded px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            {t('common.retry')}
          </button>
        </div>
      )}

      {/* Electron native webview with allowpopups so target="_blank" links route cleanly */}
      <div className="relative flex-1 overflow-hidden bg-white">
        {React.createElement('webview', {
          ref: webviewRef,
          src: initialUrl,
          allowpopups: 'true',
          partition: 'persist:workhome-browser',
          className: 'wb-webview'
        })}
      </div>
    </div>
  )
}
