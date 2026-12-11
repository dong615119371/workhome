import * as React from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'

const SAFE_MARKDOWN_COMPONENTS: Components = {
  a: ({ href, children, ...rest }) => {
    const rawHref = typeof href === 'string' ? href.trim() : ''
    const isHttp = /^https?:\/\//i.test(rawHref)
    return (
      <a
        {...rest}
        href={isHttp ? rawHref : undefined}
        rel="noopener noreferrer"
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          if (isHttp) {
            void window.workbench.openExternalUrl(rawHref)
          }
        }}
        className={
          isHttp
            ? 'cursor-pointer underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--text-primary)]'
            : 'text-[var(--text-muted)]'
        }
      >
        {children}
      </a>
    )
  }
}

export function SafeMarkdown({ children }: { children: string }): React.JSX.Element {
  return <ReactMarkdown components={SAFE_MARKDOWN_COMPONENTS}>{children}</ReactMarkdown>
}
