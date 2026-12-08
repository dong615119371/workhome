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
  const copyNode = useWorkbenchStore((s) => s.copyNode)
  const duplicateNode = useWorkbenchStore((s) => s.duplicateNode)
  const pasteCardAt = useWorkbenchStore((s) => s.pasteCardAt)
  const [altPressed, setAltPressed] = React.useState(false)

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
      const target = e.target as HTMLElement | null
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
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
        const selected = useWorkbenchStore.getState().nodes.find((n) => n.selected)
        if (selected && !window.getSelection()?.toString()) {
          e.preventDefault()
          copyNode(selected.id)
        }
      } else if (key === 'v') {
        if (useWorkbenchStore.getState().clipboardCard) {
          e.preventDefault()
          const rect = wrapperRef.current?.getBoundingClientRect()
          const totalW = rect ? rect.width : window.innerWidth
          const leftEdge = rect ? rect.left : 0
          const visW = Math.max(120, totalW - insetLeft - insetRight)
          const cx = leftEdge + insetLeft + visW / 2
          const cy = rect ? rect.top + rect.height / 2 : window.innerHeight / 2
          const pos = screenToFlowPosition({ x: cx, y: cy })
          pasteCardAt(pos.x - 110 + Math.random() * 24, pos.y - 50 + Math.random() * 24)
        }
      } else if (key === 'd') {
        const selected = useWorkbenchStore.getState().nodes.find((n) => n.selected)
        if (selected) {
          e.preventDefault()
          duplicateNode(selected.id)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    copyNode,
    duplicateNode,
    insetLeft,
    insetRight,
    pasteCardAt,
    screenToFlowPosition,
    wrapperRef,
    zoomIn,
    zoomOut,
    zoomTo
  ])

  return { altPressed }
}
