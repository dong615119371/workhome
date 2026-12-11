export {
  assertInsideWorkspace,
  atomicWriteFileSync,
  sanitizeCanvasBaseName,
  sanitizeEntryName,
  withFileLockSync
} from './pathGuard'
export { createEmptyCanvasDoc, createStarterCanvasDoc } from './starterCanvas'
export {
  createCanvasInWorkspace,
  duplicateCanvasFile,
  ensureWorkspaceReady,
  getWorkspaceCanvasesDir,
  listWorkspaceCanvases,
  migrateRootCanvasesToWorkbench,
  readCanvasFile,
  renameCanvasFile,
  saveCanvasFile
} from './canvasFiles'
export {
  cleanupCompiledMarkdownForCanvas,
  getCompiledMarkdownPath,
  listCompiledSnapshots,
  syncLiveCompiledMarkdown,
  writeCompiledMarkdown,
  type CompiledMarkdownVariant
} from './canvasCompileOutput'
export {
  buildSearchSnippet,
  loadSubCanvasBundle,
  resolveLinkedCanvasTarget,
  searchWorkspaceCards
} from './canvasQuery'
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
