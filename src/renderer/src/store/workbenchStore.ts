import { create } from 'zustand'
import { createCanvasSlice } from './slices/canvasSlice'
import { createDockSlice } from './slices/dockSlice'
import { createUiSettingsSlice } from './slices/uiSettingsSlice'
import { createWorkspaceSlice } from './slices/workspaceSlice'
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

  const saveCtrl: SaveController = {
    cancelPendingSave: () => {
      if (saveTimer) {
        clearTimeout(saveTimer)
        saveTimer = null
      }
    },
    scheduleSave: () => {
      set({ saveState: 'dirty' })
      if (saveTimer) clearTimeout(saveTimer)
      saveTimer = setTimeout(() => {
        void get().flushSaveNow()
      }, 350)
    }
  }

  return {
    ...createWorkspaceSlice(saveCtrl)(set, get, api),
    ...createCanvasSlice(saveCtrl)(set, get, api),
    ...createDockSlice(set, get, api),
    ...createUiSettingsSlice(set, get, api)
  }
})
