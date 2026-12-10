import { contextBridge, ipcRenderer } from 'electron'
import type {
  AppMetaInfo,
  CanvasDoc,
  CanvasFileSummary,
  CompiledSnapshotItem,
  CompiledWriteResult,
  GitStatusSummary,
  PtyDataEvent,
  PtyExitEvent,
  PtySpawnOptions,
  SubCanvasBundle,
  UpdateApplyResult,
  UpdateCheckResult,
  UpdateDownloadProgressEvent,
  UpdateReleaseInfo,
  WorkspaceExternalChangeEvent,
  WorkspaceFileContent,
  WorkspaceFileEntry,
  WorkspaceInfo
} from '@shared/types'

export interface WorkbenchApi {
  initDefaultWorkspace: () => Promise<WorkspaceInfo>
  selectWorkspaceFolder: () => Promise<WorkspaceInfo | null>
  setActiveCanvas: (filePath: string | null, canvasName: string) => Promise<void>
  listCanvases: (folderPath: string) => Promise<WorkspaceInfo>
  readCanvas: (filePath: string) => Promise<CanvasDoc>
  loadSubCanvasBundle: (filePath: string, rootDoc: CanvasDoc) => Promise<SubCanvasBundle>
  saveCanvas: (filePath: string, doc: CanvasDoc) => Promise<{ ok: boolean }>
  createCanvas: (
    folderPath: string,
    name: string
  ) => Promise<{ summary: CanvasFileSummary; doc: CanvasDoc }>
  renameCanvas: (oldPath: string, newName: string) => Promise<CanvasFileSummary>
  duplicateCanvas: (
    filePath: string
  ) => Promise<{ summary: CanvasFileSummary; doc: CanvasDoc }>
  trashPath: (targetPath: string) => Promise<{ ok: boolean }>
  createWorkspaceFile: (
    parentDir: string | undefined,
    name: string
  ) => Promise<WorkspaceFileEntry>
  createWorkspaceFolder: (
    parentDir: string | undefined,
    name: string
  ) => Promise<WorkspaceFileEntry>
  renameWorkspaceEntry: (oldPath: string, newName: string) => Promise<WorkspaceFileEntry>
  saveWorkspaceFile: (targetPath: string, content: string) => Promise<{ ok: boolean }>
  writeCompiledMarkdown: (
    workspaceFolder: string,
    canvasName: string,
    markdown: string,
    variant?: 'full' | 'diff' | 'selected'
  ) => Promise<CompiledWriteResult>

  listWorkspaceDir: (
    workspaceFolder: string,
    targetDir?: string,
    showHidden?: boolean
  ) => Promise<WorkspaceFileEntry[]>
  searchWorkspaceFiles: (
    workspaceFolder: string,
    query: string,
    limit?: number
  ) => Promise<WorkspaceFileEntry[]>
  readWorkspaceFile: (
    workspaceFolder: string,
    targetPath: string,
    forceText?: boolean
  ) => Promise<WorkspaceFileContent>
  getLocalPreviewUrl: (targetPath: string) => Promise<string>
  showInFolder: (targetPath: string) => Promise<void>
  openWithSystem: (targetPath: string) => Promise<string>
  listCompiledSnapshots: (workspaceFolder: string) => Promise<CompiledSnapshotItem[]>
  getGitSummary: (workspaceFolder: string) => Promise<GitStatusSummary>
  getGitFileDiff: (workspaceFolder: string, relPath: string) => Promise<string>
  openExternalUrl: (url: string) => Promise<void>

  ptySpawn: (options: PtySpawnOptions) => Promise<{ sessionId: string; pid: number; shell: string }>
  ptyWrite: (sessionId: string, data: string) => Promise<void>
  ptyInjectCommand: (sessionId: string, text: string, submit?: boolean) => Promise<void>
  ptyResize: (sessionId: string, cols: number, rows: number) => Promise<void>
  ptyKill: (sessionId: string) => Promise<void>
  onPtyData: (cb: (event: PtyDataEvent) => void) => () => void
  onPtyExit: (cb: (event: PtyExitEvent) => void) => () => void
  onBrowserOpenTab: (cb: (url: string) => void) => () => void
  onWorkspaceExternalChange: (cb: (event: WorkspaceExternalChangeEvent) => void) => () => void

  getAppMeta: () => Promise<AppMetaInfo>
  checkForUpdates: () => Promise<UpdateCheckResult>
  downloadUpdate: (release: UpdateReleaseInfo) => Promise<UpdateDownloadProgressEvent>
  applyDownloadedUpdate: (filePath: string) => Promise<UpdateApplyResult>
  revealDownloadedUpdate: (filePath: string) => Promise<void>
  onUpdateDownloadProgress: (cb: (event: UpdateDownloadProgressEvent) => void) => () => void
}

const api: WorkbenchApi = {
  initDefaultWorkspace: () => ipcRenderer.invoke('workspace:initDefault'),
  selectWorkspaceFolder: () => ipcRenderer.invoke('workspace:selectFolder'),
  setActiveCanvas: (filePath, canvasName) =>
    ipcRenderer.invoke('workspace:setActiveCanvas', filePath, canvasName),
  listCanvases: (folderPath) => ipcRenderer.invoke('workspace:listCanvases', folderPath),
  readCanvas: (filePath) => ipcRenderer.invoke('workspace:readCanvas', filePath),
  loadSubCanvasBundle: (filePath, rootDoc) =>
    ipcRenderer.invoke('workspace:loadSubCanvasBundle', filePath, rootDoc),
  saveCanvas: (filePath, doc) => ipcRenderer.invoke('workspace:saveCanvas', filePath, doc),
  createCanvas: (folderPath, name) => ipcRenderer.invoke('workspace:createCanvas', folderPath, name),
  renameCanvas: (oldPath, newName) => ipcRenderer.invoke('workspace:renameCanvas', oldPath, newName),
  duplicateCanvas: (filePath) => ipcRenderer.invoke('workspace:duplicateCanvas', filePath),
  trashPath: (targetPath) => ipcRenderer.invoke('fs:trashPath', targetPath),
  createWorkspaceFile: (parentDir, name) => ipcRenderer.invoke('fs:createFile', parentDir, name),
  createWorkspaceFolder: (parentDir, name) => ipcRenderer.invoke('fs:createFolder', parentDir, name),
  renameWorkspaceEntry: (oldPath, newName) =>
    ipcRenderer.invoke('fs:renameEntry', oldPath, newName),
  saveWorkspaceFile: (targetPath, content) =>
    ipcRenderer.invoke('fs:saveFile', targetPath, content),
  writeCompiledMarkdown: (workspaceFolder, canvasName, markdown, variant) =>
    ipcRenderer.invoke('workspace:writeCompiledMarkdown', workspaceFolder, canvasName, markdown, variant),

  listWorkspaceDir: (workspaceFolder, targetDir, showHidden) =>
    ipcRenderer.invoke('fs:listDir', workspaceFolder, targetDir, showHidden),
  searchWorkspaceFiles: (workspaceFolder, query, limit) =>
    ipcRenderer.invoke('fs:searchFiles', workspaceFolder, query, limit),
  readWorkspaceFile: (workspaceFolder, targetPath, forceText) =>
    ipcRenderer.invoke('fs:readFile', workspaceFolder, targetPath, forceText),
  getLocalPreviewUrl: (targetPath) => ipcRenderer.invoke('preview:getLocalUrl', targetPath),
  showInFolder: (targetPath) => ipcRenderer.invoke('shell:showInFolder', targetPath),
  openWithSystem: (targetPath) => ipcRenderer.invoke('shell:openPath', targetPath),
  listCompiledSnapshots: (workspaceFolder) =>
    ipcRenderer.invoke('workspace:listSnapshots', workspaceFolder),
  getGitSummary: (workspaceFolder) => ipcRenderer.invoke('git:summary', workspaceFolder),
  getGitFileDiff: (workspaceFolder, relPath) =>
    ipcRenderer.invoke('git:diff', workspaceFolder, relPath),
  openExternalUrl: (url) => ipcRenderer.invoke('shell:openExternal', url),

  ptySpawn: (options) => ipcRenderer.invoke('pty:spawn', options),
  ptyWrite: (sessionId, data) => ipcRenderer.invoke('pty:write', sessionId, data),
  ptyInjectCommand: (sessionId, text, submit) =>
    ipcRenderer.invoke('pty:injectCommand', sessionId, text, submit),
  ptyResize: (sessionId, cols, rows) => ipcRenderer.invoke('pty:resize', sessionId, cols, rows),
  ptyKill: (sessionId) => ipcRenderer.invoke('pty:kill', sessionId),
  onPtyData: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, payload: PtyDataEvent): void => cb(payload)
    ipcRenderer.on('pty:data', listener)
    return () => ipcRenderer.removeListener('pty:data', listener)
  },
  onPtyExit: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, payload: PtyExitEvent): void => cb(payload)
    ipcRenderer.on('pty:exit', listener)
    return () => ipcRenderer.removeListener('pty:exit', listener)
  },
  onBrowserOpenTab: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, url: string): void => cb(url)
    ipcRenderer.on('browser:openTab', listener)
    return () => ipcRenderer.removeListener('browser:openTab', listener)
  },
  onWorkspaceExternalChange: (cb) => {
    const listener = (
      _e: Electron.IpcRendererEvent,
      payload: WorkspaceExternalChangeEvent
    ): void => cb(payload)
    ipcRenderer.on('workspace:externalChange', listener)
    return () => ipcRenderer.removeListener('workspace:externalChange', listener)
  },

  getAppMeta: () => ipcRenderer.invoke('app:getMeta'),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  downloadUpdate: (release) => ipcRenderer.invoke('updater:download', release),
  applyDownloadedUpdate: (filePath) => ipcRenderer.invoke('updater:apply', filePath),
  revealDownloadedUpdate: (filePath) => ipcRenderer.invoke('updater:reveal', filePath),
  onUpdateDownloadProgress: (cb) => {
    const listener = (
      _e: Electron.IpcRendererEvent,
      payload: UpdateDownloadProgressEvent
    ): void => cb(payload)
    ipcRenderer.on('updater:progress', listener)
    return () => ipcRenderer.removeListener('updater:progress', listener)
  }
}

contextBridge.exposeInMainWorld('workbench', api)
