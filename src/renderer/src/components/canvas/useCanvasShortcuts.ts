import * as React from 'react'
import { useWorkbenchStore } from '@/store/workbenchStore'

interface UseCanvasShortcutsOptions {
  wrapperRef: React.RefObject<HTMLDivElement | null>
  insetLeft?: number
  insetRight?: number
  screenToFlowPosition: (position: { x: number; y: number }) => { x: number; y: number }
  zoomIn: (opts?: { duration?: number }) => Promise<boolean>
  zoomOut: (opts?: { duration?: number }) => Promise<boolean>
  zoomTo: (zoomLevel: number, opts?: { duration?: number }) => Promise<boolean>
}

export function useCanvasShortcuts({
  wrapperRef,
  insetLeft = 0,
  insetRight = 0,
  screenToFlowPosition,
  zoomIn,
  zoomOut,
  zoomTo
}: UseCanvasShortcutsOptions): { altPressed: boolean } {
  const copyNodes = useWorkbenchStore((s) => s.copyNodes)
  const duplicateNodes = useWorkbenchStore((s) => s.duplicateNodes)
  const pasteCardAt = useWorkbenchStore((s) => s.pasteCardAt)
  const pasteImageAt = useWorkbenchStore((s) => s.pasteImageAt)
  const [altPressed, setAltPressed] = React.useState(false)

  const getVisibleCenterFlow = React.useCallback(() => {
    const rect = wrapperRef.current?.getBoundingClientRect()
    const totalW = rect ? rect.width : window.innerWidth
    const leftEdge = rect ? rect.left : 0
    const visW = Math.max(120, totalW - insetLeft - insetRight)
    const cx = leftEdge + insetLeft + visW / 2
    const cy = rect ? rect.top + rect.height / 2 : window.innerHeight / 2
    return screenToFlowPosition({ x: cx, y: cy })
  }, [insetLeft, insetRight, screenToFlowPosition, wrapperRef])

  // Hold Alt while dragging to temporarily bypass snap-to-grid and smart guides
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Alt') setAltPressed(true)
    }
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.key === 'Alt') setAltPressed(false)
    }
    const onBlur = (): void => setAltPressed(false)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  // Keyboard zoom & card clipboard shortcuts when focus is not in terminal/input
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const mod = e.ctrlKey || e.metaKey
      if (!mod) return
      const s = useWorkbenchStore.getState()
      if (s.settingsOpen || s.commandPaletteOpen || s.subCanvasDialogTarget) return
      if (document.querySelector('[role="dialog"], [role="menu"]')) return
      const target = e.target as HTMLElement | null
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable ||
        target?.closest('.wb-xterm-host')
      ) {
        return
      }
      const key = e.key.toLowerCase()
      if (e.key === '=' || e.key === '+') {
        e.preventDefault()
        void zoomIn({ duration: 200 })
      } else if (e.key === '-') {
        e.preventDefault()
        void zoomOut({ duration: 200 })
      } else if (e.key === '0') {
        e.preventDefault()
        void zoomTo(1, { duration: 220 })
      } else if (key === 'c') {
        const selected = useWorkbenchStore
          .getState()
          .nodes.filter((n) => n.selected && n.type !== 'group')
        if (selected.length > 0 && !window.getSelection()?.toString()) {
          e.preventDefault()
          copyNodes(selected.map((n) => n.id))
          // Clear any older screenshot from OS clipboard so Ctrl+V pastes these cards
          const plain = selected
            .map((n) => `[${n.data.cid}] ${n.data.title || ''}`.trim())
            .join('\n')
          void navigator.clipboard?.writeText(plain).catch(() => {})
        }
      } else if (key === 'd') {
        const selectedIds = useWorkbenchStore
          .getState()
          .nodes.filter((n) => n.selected && n.type !== 'group')
          .map((n) => n.id)
        if (selectedIds.length > 0) {
          e.preventDefault()
          duplicateNodes(selectedIds)
        }
      }
    }

    const onPaste = (e: ClipboardEvent): void => {
      const s = useWorkbenchStore.getState()
      if (s.settingsOpen || s.commandPaletteOpen || s.subCanvasDialogTarget) return
      if (document.querySelector('[role="dialog"], [role="menu"]')) return
      const target = e.target as HTMLElement | null
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable ||
        target?.closest('.wb-xterm-host')
      ) {
        return
      }
      const items = Array.from(e.clipboardData?.items ?? [])
      const imageItem = items.find((item) => item.kind === 'file' && item.type.startsWith('image/'))
      if (imageItem) {
        const file = imageItem.getAsFile()
        if (file) {
          e.preventDefault()
          const pos = getVisibleCenterFlow()
          const mimeType = file.type || imageItem.type || 'image/png'
          const reader = new FileReader()
          reader.onload = () => {
            if (typeof reader.result === 'string') {
              void pasteImageAt(pos.x - 150, pos.y - 115, reader.result, mimeType)
            }
          }
          reader.readAsDataURL(file)
          return
        }
      }

      const clip = useWorkbenchStore.getState().clipboardCard
      if (clip && clip.cards.length > 0) {
        e.preventDefault()
        const pos = getVisibleCenterFlow()
        if (clip.cards.length === 1) {
          pasteCardAt(pos.x - 110 + Math.random() * 24, pos.y - 50 + Math.random() * 24)
        } else {
          pasteCardAt(pos.x + Math.random() * 24, pos.y + Math.random() * 24)
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('paste', onPaste)
    }
  }, [copyNodes, duplicateNodes, getVisibleCenterFlow, pasteCardAt, pasteImageAt, zoomIn, zoomOut, zoomTo])

  return { altPressed }
}
