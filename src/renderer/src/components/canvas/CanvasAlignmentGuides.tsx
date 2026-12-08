import * as React from 'react'
import { useStore } from '@xyflow/react'
import type { AlignmentGuide } from '@shared/alignmentGuides'

const transformSelector = (s: { transform: [number, number, number] }): [number, number, number] =>
  s.transform

interface CanvasAlignmentGuidesProps {
  guides: AlignmentGuide[]
}

export function CanvasAlignmentGuides({ guides }: CanvasAlignmentGuidesProps): React.JSX.Element {
  const [tx, ty, zoom] = useStore(transformSelector)

  return (
    <svg className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-visible">
      <g transform={`translate(${tx}, ${ty}) scale(${zoom})`}>
        {guides.map((g, i) =>
          g.orientation === 'vertical' ? (
            <line
              key={`v-${i}`}
              x1={g.pos}
              y1={g.start}
              x2={g.pos}
              y2={g.end}
              stroke="var(--guide-line)"
              strokeWidth={1}
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
              opacity={0.85}
            />
          ) : (
            <line
              key={`h-${i}`}
              x1={g.start}
              y1={g.pos}
              x2={g.end}
              y2={g.pos}
              stroke="var(--guide-line)"
              strokeWidth={1}
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
              opacity={0.85}
            />
          )
        )}
      </g>
    </svg>
  )
}
