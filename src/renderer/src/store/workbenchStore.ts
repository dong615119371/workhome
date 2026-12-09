import { create } from 'zustand'
import { createCanvasSlice } from './slices/canvasSlice'
import { createDockSlice } from './slices/dockSlice'
import { createUiSettingsSlice } from './slices/uiSettingsSlice'
import { createWorkspaceSlice } from './slices/workspaceSlice'
import { useTerminalDraftStore } from './terminalDraftStore'
import type { SaveController, WorkbenchState } from './types'

export { flowToRawDoc, rawDocToFlow } from './canvasCodec'
export type {
  CardNodeData,
  RightTab,
  SemanticEdgeData,
  WorkbenchEdge,
  WorkbenchNode,
  WorkbenchState
} from './types'

export const useWorkbenchStore = create<WorkbenchState>((set, get, api) => {
  let saveTimer: ReturnType<typeof setTimeout> | null = null
  // Monotonic edit revision: bumped by every edit and checked after async IPC
  // saves so an in-flight write can never mark newer edits as saved.
  let revision = 0

  const saveCtrl: SaveController = {
    cancelPendingSave: () => {
      if (saveTimer) {
        clearTimeout(saveTimer)
        saveTimer = null
      }
    },
    scheduleSave: () => {
      revision += 1
      set({ saveState: 'dirty' })
      if (saveTimer) clearTimeout(saveTimer)
      saveTimer = setTimeout(() => {
        void get().flushSaveNow()
      }, 350)
    },
    getRevision: () => revision
  }

  return {
    ...createWorkspaceSlice(saveCtrl)(set, get, api),
    ...createCanvasSlice(saveCtrl)(set, get, api),
    ...createDockSlice(set, get, api),
    ...createUiSettingsSlice(set, get, api)
  }
})

// Boot reconciliation: drop sessionStorage drafts/history for terminal tabs
// that no longer exist in the freshly created store.
useTerminalDraftStore.getState().reconcileTabs(
  useWorkbenchStore
    .getState()
    .rightTabs.filter((tab) => tab.type === 'terminal')
    .map((tab) => tab.id)
)
