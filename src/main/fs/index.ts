export {
  assertInsideWorkspace,
  atomicWriteFileSync,
  sanitizeCanvasBaseName,
  sanitizeEntryName
} from './pathGuard'
export { createEmptyCanvasDoc, createStarterCanvasDoc } from './starterCanvas'
export {
  createCanvasInWorkspace,
  duplicateCanvasFile,
  ensureWorkspaceReady,
  listCompiledSnapshots,
  listWorkspaceCanvases,
  loadSubCanvasBundle,
  readCanvasFile,
  renameCanvasFile,
  saveCanvasFile,
  writeCompiledMarkdown
} from './canvasFiles'
export {
  createWorkspaceFile,
  createWorkspaceFolder,
  listWorkspaceDir,
  readWorkspaceFile,
  renameWorkspaceEntry,
  saveWorkspaceTextFile,
  searchWorkspaceFiles
} from './workspaceFiles'
export { getGitFileDiff, getGitSummary } from './gitService'
export {
  getWorkspaceStateFilePath,
  readWorkspaceSessionState,
  writeWorkspaceSessionState,
  type WorkspaceSessionState
} from './sessionState'
export { WorkspaceWatcher } from './workspaceWatcher'
