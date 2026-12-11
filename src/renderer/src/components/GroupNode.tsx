import * as React from 'react'
import { NodeResizer, type NodeProps } from '@xyflow/react'
import { Lock } from 'lucide-react'
import type { CardColorPreset } from '@shared/types'
import {
  useWorkbenchStore,
  type CardNodeData,
  type WorkbenchNode
} from '@/store/workbenchStore'
import { isImeEvent } from '@/lib/ime'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'

const GROUP_BG: Record<CardColorPreset, string> = {
  none: 'color-mix(in srgb, var(--bg-muted) 42%, transparent)',
  stone: 'color-mix(in srgb, var(--card-tint-stone) 58%, transparent)',
  amber: 'color-mix(in srgb, var(--card-tint-amber) 54%, transparent)',
  sage: 'color-mix(in srgb, var(--card-tint-sage) 54%, transparent)',
  rust: 'color-mix(in srgb, var(--card-tint-rust) 52%, transparent)',
  slate: 'color-mix(in srgb, var(--card-tint-slate) 54%, transparent)',
  glow: 'color-mix(in srgb, var(--card-glow-bg) 56%, transparent)'
}

const GROUP_BORDER: Record<CardColorPreset, string> = {
  none: 'var(--border-strong)',
  stone: 'var(--card-stripe-stone)',
  amber: 'var(--card-stripe-amber)',
  sage: 'var(--card-stripe-sage)',
  rust: 'var(--card-stripe-rust)',
  slate: 'var(--card-stripe-slate)',
  glow: 'var(--card-glow-border)'
}

export const GroupNode = React.memo(function GroupNode({
  id,
  data,
  selected
}: NodeProps<WorkbenchNode>): React.JSX.Element {
  const { t } = useT()
  const groupData = data as CardNodeData
  const updateCardData = useWorkbenchStore((s) => s.updateCardData)

  const [editing, setEditing] = React.useState(false)
  const [draft, setDraft] = React.useState(groupData.title)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const composingRef = React.useRef(false)

  const isLocked = Boolean(groupData.locked)
  const preset: CardColorPreset = groupData.colorPreset ?? 'stone'

  React.useEffect(() => {
    if (!editing) setDraft(groupData.title)
  }, [editing, groupData.title])

  React.useEffect(() => {
    if (groupData.autoFocusTitle && !isLocked) {
      setEditing(true)
      updateCardData(id, { autoFocusTitle: false })
    }
  }, [groupData.autoFocusTitle, id, isLocked, updateCardData])

  React.useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus()
      inputRef.current.select()
    }
  }, [editing])

  const commitTitle = (): void => {
    setEditing(false)
    const next = draft.trim()
    if (next !== groupData.title) {
      updateCardData(id, { title: next })
    }
  }

  return (
    <div
      className={cn(
        'wb-group-node relative h-full w-full rounded-lg border transition-[border-color,box-shadow] duration-150',
        selected ? 'border-solid ring-1 ring-[var(--border-focus)]/25' : 'border-dashed'
      )}
      style={{
        backgroundColor: GROUP_BG[preset],
        borderColor: selected ? 'var(--border-focus)' : GROUP_BORDER[preset]
      }}
    >
      <NodeResizer isVisible={selected && !isLocked} minWidth={200} minHeight={140} />

      {/* Top-left group title pill */}
      <div className="flex items-center gap-1.5 px-3 pt-2">
        {editing && !isLocked ? (
          <input
            ref={inputRef}
            value={draft}
            placeholder={t('canvas.group.placeholder')}
            onChange={(e) => setDraft(e.target.value)}
            onCompositionStart={() => {
              composingRef.current = true
            }}
            onCompositionEnd={() => {
              composingRef.current = false
            }}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (isImeEvent(e, composingRef.current)) return
              if (e.key === 'Enter') {
                e.preventDefault()
                commitTitle()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                setDraft(groupData.title)
                setEditing(false)
              }
            }}
            onPointerDown={(e) => e.stopPropagation()}
            className="nodrag nopan w-48 max-w-[85%] rounded bg-[var(--bg-card)]/90 px-1.5 py-0.5 text-xs font-medium text-[var(--text-primary)] outline-none ring-1 ring-[var(--border-focus)]/60"
          />
        ) : (
          <div
            onDoubleClick={(e) => {
              if (isLocked) return
              e.stopPropagation()
              setEditing(true)
            }}
            className="flex max-w-[88%] items-center gap-1.5 rounded px-1 py-0.5 text-xs font-medium text-[var(--text-secondary)] select-none"
          >
            <span className="truncate">
              {groupData.title || t('canvas.group.defaultTitle')}
            </span>
            {isLocked && <Lock className="h-3 w-3 shrink-0 opacity-70" />}
          </div>
        )}
      </div>
    </div>
  )
})
