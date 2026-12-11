export {
  assertInsideWorkspace,
  atomicWriteFileSync,
  sanitizeCanvasBaseName,
  sanitizeEntryName
} from './pathGuard'
export { createEmptyCanvasDoc, createStarterCanvasDoc } from './starterCanvas'
export {
  cleanupCompiledMarkdownForCanvas,
  createCanvasInWorkspace,
  duplicateCanvasFile,
  ensureWorkspaceReady,
  getCompiledMarkdownPath,
  getWorkspaceCanvasesDir,
  listCompiledSnapshots,
  listWorkspaceCanvases,
  loadSubCanvasBundle,
  migrateRootCanvasesToWorkbench,
  readCanvasFile,
  renameCanvasFile,
  saveCanvasFile,
  searchWorkspaceCards,
  syncLiveCompiledMarkdown,
  writeCompiledMarkdown,
  type CompiledMarkdownVariant
} from './canvasFiles'
export {
  createWorkspaceFile,
  createWorkspaceFolder,
  listWorkspaceDir,
  readExternalImageDataUrl,
  readWorkspaceFile,
  renameWorkspaceEntry,
  savePastedImageToAssets,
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
