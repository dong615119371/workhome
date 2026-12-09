import * as React from 'react'
import type { EdgeColorPreset, EdgeStrokePattern } from '@shared/types'
import type { MessageKey } from '@/lib/i18n'

export const EDGE_COLOR_PRESETS: {
  id: EdgeColorPreset
  labelKey: MessageKey
  color: string
  glow?: boolean
}[] = [
  { id: 'default', labelKey: 'edge.color.default', color: 'var(--edge-ink)' },
  { id: 'sage', labelKey: 'edge.color.sage', color: 'var(--edge-color-sage)' },
  { id: 'amber', labelKey: 'edge.color.amber', color: 'var(--edge-color-amber)' },
  { id: 'rust', labelKey: 'edge.color.rust', color: 'var(--edge-color-rust)' },
  { id: 'slate', labelKey: 'edge.color.slate', color: 'var(--edge-color-slate)' },
  { id: 'glow', labelKey: 'edge.color.glow', color: 'var(--edge-color-glow)', glow: true }
]

export const EDGE_STROKE_PATTERNS: {
  id: EdgeStrokePattern
  labelKey: MessageKey
  dasharray?: string
}[] = [
  { id: 'solid', labelKey: 'edge.pattern.solid' },
  { id: 'dashed', labelKey: 'edge.pattern.dashed', dasharray: '7 5' },
  { id: 'dotted', labelKey: 'edge.pattern.dotted', dasharray: '2 5' }
]

export function getEdgeStrokeColor(preset: EdgeColorPreset): string {
  return EDGE_COLOR_PRESETS.find((c) => c.id === preset)?.color ?? 'var(--edge-ink)'
}

export function getEdgeDashArray(pattern: EdgeStrokePattern): string | undefined {
  return EDGE_STROKE_PATTERNS.find((p) => p.id === pattern)?.dasharray
}

export function EdgeMarkerDefs(): React.JSX.Element {
  return (
    <svg style={{ position: 'absolute', width: 0, height: 0 }} aria-hidden="true">
      <defs>
        {EDGE_COLOR_PRESETS.map((preset) => (
          <marker
            key={preset.id}
            id={`wb-marker-arrow-${preset.id}`}
            viewBox="0 0 10 10"
            refX="8.5"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0.5 1.5 L 9 5 L 0.5 8.5 z" fill={preset.color} />
          </marker>
        ))}
        <marker
          id="wb-marker-arrow-active"
          viewBox="0 0 10 10"
          refX="8.5"
          refY="5"
          markerWidth="7.5"
          markerHeight="7.5"
          orient="auto-start-reverse"
        >
          <path d="M 0.5 1.5 L 9 5 L 0.5 8.5 z" fill="var(--border-focus)" />
        </marker>
      </defs>
    </svg>
  )
}
