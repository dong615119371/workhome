import fs from 'fs'
import path from 'path'
import { atomicWriteFileSync } from './pathGuard'

export interface WorkspaceSessionState {
  workspaceFolder: string
  activeCanvasPath: string | null
  activeCanvasName: string
  updatedAt: number
}

export function getWorkspaceStateFilePath(workspaceFolder: string): string {
  return path.join(workspaceFolder, '.workbench', 'state.json')
}

export function readWorkspaceSessionState(
  workspaceFolder: string
): WorkspaceSessionState | null {
  const filePath = getWorkspaceStateFilePath(workspaceFolder)
  if (!fs.existsSync(filePath)) return null
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<WorkspaceSessionState>
    if (!parsed || typeof parsed !== 'object') return null
    return {
      workspaceFolder: typeof parsed.workspaceFolder === 'string' ? parsed.workspaceFolder : workspaceFolder,
      activeCanvasPath:
        typeof parsed.activeCanvasPath === 'string' && parsed.activeCanvasPath.trim()
          ? parsed.activeCanvasPath
          : null,
      activeCanvasName: typeof parsed.activeCanvasName === 'string' ? parsed.activeCanvasName : '',
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0
    }
  } catch {
    return null
  }
}

export function writeWorkspaceSessionState(
  workspaceFolder: string,
  activeCanvasPath: string | null,
  activeCanvasName: string
): void {
  const state: WorkspaceSessionState = {
    workspaceFolder: path.resolve(workspaceFolder),
    activeCanvasPath: activeCanvasPath ? path.resolve(activeCanvasPath) : null,
    activeCanvasName,
    updatedAt: Date.now()
  }
  atomicWriteFileSync(getWorkspaceStateFilePath(workspaceFolder), JSON.stringify(state, null, 2))
}
