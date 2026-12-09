import * as React from 'react'
import { BaseEdge, EdgeLabelRenderer, useNodes, type EdgeProps } from '@xyflow/react'
import { ArrowLeftRight, Trash2 } from 'lucide-react'
import type { EdgeColorPreset, EdgeStrokePattern } from '@shared/types'
import {
  handleIdToSide,
  routeCanvasEdge,
  type RouterEdgeSpec,
  type RouterNodeBox
} from '@shared/edgeRouter'
import {
  useWorkbenchStore,
  type SemanticEdgeData,
  type WorkbenchEdge,
  type WorkbenchNode
} from '@/store/workbenchStore'
import { isImeEvent } from '@/lib/ime'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import {
  EDGE_COLOR_PRESETS,
  EDGE_STROKE_PATTERNS,
  EdgeMarkerDefs,
  getEdgeDashArray,
  getEdgeStrokeColor
} from './canvas/CanvasEdgeMarkers'

export { EDGE_COLOR_PRESETS, EDGE_STROKE_PATTERNS, EdgeMarkerDefs }

export const SemanticEdge = React.memo(function SemanticEdge({
  id,
  source,
  target,
  sourceHandleId,
  targetHandleId,
  data,
  selected
}: EdgeProps<WorkbenchEdge>): React.JSX.Element | null {
  const { t } = useT()
  const flowNodes = useNodes<WorkbenchNode>()
  const allEdges = useWorkbenchStore((s) => s.edges)
  const edgeStyle = useWorkbenchStore((s) => s.settings.edgeStyle)
  const edgePortMode = useWorkbenchStore((s) => s.settings.edgePortMode)

  const activeEdgeId = useWorkbenchStore((s) => s.activeEdgeId)
  const setActiveEdgeId = useWorkbenchStore((s) => s.setActiveEdgeId)
  const updateEdgeData = useWorkbenchStore((s) => s.updateEdgeData)
  const reverseEdge = useWorkbenchStore((s) => s.reverseEdge)
  const deleteEdge = useWorkbenchStore((s) => s.deleteEdge)

  const edgeData = (data ?? { label: '' }) as SemanticEdgeData
  const label = edgeData.label ?? ''
  const colorPreset: EdgeColorPreset = edgeData.colorPreset ?? 'default'
  const strokePattern: EdgeStrokePattern = edgeData.strokePattern ?? 'solid'
  const isCapsuleOpen = activeEdgeId === id || Boolean(selected)

  const [hovered, setHovered] = React.useState(false)
  const [labelDraft, setLabelDraft] = React.useState(label)
  const [showStylePopover, setShowStylePopover] = React.useState(false)

  const labelInputRef = React.useRef<HTMLInputElement>(null)
  const stylePopoverRef = React.useRef<HTMLDivElement>(null)
  const composingRef = React.useRef(false)

  React.useEffect(() => {
    if (!composingRef.current) {
      setLabelDraft(label)
    }
  }, [label])

  React.useEffect(() => {
    if (!isCapsuleOpen) {
      setShowStylePopover(false)
    }
  }, [isCapsuleOpen])

  // Close edge style popover on outside click or Escape
  React.useEffect(() => {
    if (!showStylePopover) return
    const onPointerDown = (e: PointerEvent): void => {
      if (stylePopoverRef.current && !stylePopoverRef.current.contains(e.target as Node)) {
        setShowStylePopover(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setShowStylePopover(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [showStylePopover])

  // Auto-focus relation input when a brand-new edge is created or activated
  React.useEffect(() => {
    if (activeEdgeId === id && edgeData.isNew) {
      setTimeout(() => labelInputRef.current?.focus(), 0)
    }
  }, [activeEdgeId, edgeData.isNew, id])

  const routed = React.useMemo(() => {
    const nodeBoxes: RouterNodeBox[] = flowNodes.map((n) => ({
      id: n.id,
      x: n.position.x,
      y: n.position.y,
      width: n.measured?.width ?? n.width ?? 260,
      height: n.measured?.height ?? n.height ?? 120
    }))

    const edgeSpecs: RouterEdgeSpec[] = allEdges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      fromSide: handleIdToSide(e.sourceHandle),
      toSide: handleIdToSide(e.targetHandle)
    }))

    const currentSpec: RouterEdgeSpec = {
      id,
      source,
      target,
      fromSide: handleIdToSide(sourceHandleId),
      toSide: handleIdToSide(targetHandleId)
    }

    return routeCanvasEdge(currentSpec, nodeBoxes, edgeSpecs, {
      style: edgeStyle,
      portMode: edgePortMode
    })
  }, [
    allEdges,
    edgePortMode,
    edgeStyle,
    flowNodes,
    id,
    source,
    sourceHandleId,
    target,
    targetHandleId
  ])

  if (!routed) return null

  const { path: edgePath, labelX, labelY } = routed
  const highlighted = hovered || isCapsuleOpen
  const isCustomColor = colorPreset !== 'default'
  const strokeColor =
    highlighted && !isCustomColor ? 'var(--border-focus)' : getEdgeStrokeColor(colorPreset)
  const markerId =
    highlighted && !isCustomColor
      ? 'url(#wb-marker-arrow-active)'
      : `url(#wb-marker-arrow-${colorPreset})`
  const dashArray = getEdgeDashArray(strokePattern)

  return (
    <>
      {/* Wide invisible hit target for easy hover & click */}
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={20}
        className="cursor-pointer"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onClick={(e) => {
          e.stopPropagation()
          setActiveEdgeId(id)
          setTimeout(() => labelInputRef.current?.focus(), 0)
        }}
        onDoubleClick={(e) => {
          e.stopPropagation()
          setActiveEdgeId(id)
          setTimeout(() => labelInputRef.current?.focus(), 0)
        }}
      />

      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerId}
        className={cn('wb-edge-path', edgeData.isNew && 'wb-edge-new')}
        style={{
          stroke: strokeColor,
          strokeWidth: highlighted ? 2.1 : colorPreset === 'glow' ? 1.85 : 1.5,
          strokeDasharray: dashArray,
          strokeLinecap: strokePattern === 'dotted' ? 'round' : undefined,
          filter:
            colorPreset === 'glow'
              ? 'drop-shadow(0 0 4px var(--card-glow-outer))'
              : undefined
        }}
      />

      <EdgeLabelRenderer>
        <div
          style={{
            position: 'absolute',
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            pointerEvents: 'all',
            zIndex: isCapsuleOpen ? 50 : hovered ? 20 : 1
          }}
          className="nodrag nopan whitespace-nowrap"
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
        >
          {isCapsuleOpen ? (
            <div
              className="wb-popover-in relative flex items-center gap-1 whitespace-nowrap rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-1 shadow-md"
              onClick={(e) => e.stopPropagation()}
            >
              <input
                ref={labelInputRef}
                type="text"
                value={labelDraft}
                placeholder={t('edge.labelPlaceholder')}
                onChange={(e) => {
                  const val = e.target.value
                  setLabelDraft(val)
                  if (!composingRef.current) {
                    updateEdgeData(id, { label: val })
                  }
                }}
                onCompositionStart={() => {
                  composingRef.current = true
                }}
                onCompositionEnd={(e) => {
                  composingRef.current = false
                  const val = e.currentTarget.value
                  setLabelDraft(val)
                  updateEdgeData(id, { label: val })
                }}
                onBlur={() => {
                  if (labelDraft !== label) {
                    updateEdgeData(id, { label: labelDraft })
                  }
                }}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (isImeEvent(e, composingRef.current)) return
                  if (e.key === 'Enter' || e.key === 'Escape') {
                    e.preventDefault()
                    if (labelDraft !== label) {
                      updateEdgeData(id, { label: labelDraft })
                    }
                    e.currentTarget.blur()
                    setActiveEdgeId(null)
                  }
                }}
                className="w-28 bg-transparent px-1 text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/70 focus:w-40 focus:outline-none select-text transition-all"
              />

              <div className="h-3.5 w-px shrink-0 bg-[var(--border-subtle)]" />

              {/* Edge visual color & stroke pattern picker (purely visual, never written to Markdown) */}
              <div ref={stylePopoverRef} className="relative flex items-center">
                <button
                  type="button"
                  title={t('edge.tip.style')}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    setShowStylePopover((v) => !v)
                  }}
                  className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-[var(--bg-hover)]"
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full border border-black/15"
                    style={{
                      backgroundColor: getEdgeStrokeColor(colorPreset),
                      boxShadow:
                        colorPreset === 'glow'
                          ? '0 0 6px var(--card-glow-border)'
                          : undefined
                    }}
                  />
                </button>

                {showStylePopover && (
                  <div
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                    className="wb-popover-in absolute top-7 left-1/2 z-40 -translate-x-1/2 space-y-2 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2.5 shadow-xl"
                  >
                    <div className="flex items-center gap-1.5">
                      {EDGE_COLOR_PRESETS.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          title={t(c.labelKey)}
                          onClick={() => updateEdgeData(id, { colorPreset: c.id })}
                          className={cn(
                            'h-4 w-4 shrink-0 cursor-pointer rounded-full border transition-transform duration-150 hover:scale-115',
                            colorPreset === c.id
                              ? 'border-[var(--border-focus)] ring-1 ring-[var(--border-focus)]/45'
                              : 'border-black/15'
                          )}
                          style={{
                            backgroundColor: c.color,
                            boxShadow: c.glow
                              ? '0 0 7px 1px var(--card-glow-outer)'
                              : undefined
                          }}
                        />
                      ))}
                    </div>

                    <div className="flex items-center gap-1">
                      {EDGE_STROKE_PATTERNS.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => updateEdgeData(id, { strokePattern: p.id })}
                          className={cn(
                            'flex-1 cursor-pointer whitespace-nowrap rounded px-2 py-0.5 text-[10.5px] transition-colors',
                            strokePattern === p.id
                              ? 'bg-[var(--bg-muted)] font-medium text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                          )}
                        >
                          {t(p.labelKey)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                title={t('edge.tip.reverse')}
                onClick={() => reverseEdge(id)}
                className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <ArrowLeftRight className="h-3 w-3" />
              </button>

              <button
                type="button"
                title={t('edge.tip.delete')}
                onClick={() => deleteEdge(id)}
                className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--edge-constrain)]"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ) : label ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                setActiveEdgeId(id)
                setTimeout(() => labelInputRef.current?.focus(), 0)
              }}
              className="flex cursor-pointer items-center whitespace-nowrap rounded-full border border-[var(--border-subtle)] bg-[var(--bg-card)]/95 px-2.5 py-0.5 text-[11px] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              <span className="max-w-[180px] truncate">{label}</span>
            </button>
          ) : hovered ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                setActiveEdgeId(id)
                setTimeout(() => labelInputRef.current?.focus(), 0)
              }}
              className="flex cursor-pointer items-center whitespace-nowrap rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)]/95 px-2 py-0.5 text-[10.5px] text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
            >
              {t('edge.writeLabel')}
            </button>
          ) : null}
        </div>
      </EdgeLabelRenderer>
    </>
  )
})
