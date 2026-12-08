import * as React from 'react'
import type { EdgeColorPreset, EdgeStrokePattern } from '@shared/types'

export const EDGE_COLOR_PRESETS: {
  id: EdgeColorPreset
  label: string
  color: string
  glow?: boolean
}[] = [
  { id: 'default', label: '墨灰', color: 'var(--edge-ink)' },
  { id: 'sage', label: '青苔', color: 'var(--edge-color-sage)' },
  { id: 'amber', label: '赭黄', color: 'var(--edge-color-amber)' },
  { id: 'rust', label: '锈红', color: 'var(--edge-color-rust)' },
  { id: 'slate', label: '青灰', color: 'var(--edge-color-slate)' },
  { id: 'glow', label: '荧光金', color: 'var(--edge-color-glow)', glow: true }
]

export const EDGE_STROKE_PATTERNS: {
  id: EdgeStrokePattern
  label: string
  dasharray?: string
}[] = [
  { id: 'solid', label: '实线' },
  { id: 'dashed', label: '虚线', dasharray: '7 5' },
  { id: 'dotted', label: '点线', dasharray: '2 5' }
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
