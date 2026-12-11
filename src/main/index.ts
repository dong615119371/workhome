import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron'
import fs from 'fs'
import path from 'path'
import type {
  CanvasDoc,
  ExternalFilePickResult,
  PtySpawnOptions,
  UpdateReleaseInfo
} from '@shared/types'
import { isImageFilePath } from '@shared/types'
import { PtyManager } from './ptyManager'
import { LocalPreviewServer } from './localPreviewServer'
import { ensureCliBinDir } from './cliShim'
import { UpdaterService } from './updaterService'
import {
  WorkspaceWatcher,
  assertInsideWorkspace,
  cleanupCompiledMarkdownForCanvas,
  createCanvasInWorkspace,
  createWorkspaceFile,
  createWorkspaceFolder,
  duplicateCanvasFile,
  ensureWorkspaceReady,
  getGitFileDiff,
  getGitSummary,
  listCompiledSnapshots,
  listWorkspaceCanvases,
  listWorkspaceDir,
  loadSubCanvasBundle,
  readCanvasFile,
  readExternalImageDataUrl,
  readWorkspaceFile,
  renameCanvasFile,
  renameWorkspaceEntry,
  saveCanvasFile,
  savePastedImageToAssets,
  saveWorkspaceTextFile,
  searchWorkspaceCards,
  searchWorkspaceFiles,
  syncLiveCompiledMarkdown,
  writeCompiledMarkdown,
  writeWorkspaceSessionState,
  type CompiledMarkdownVariant
} from './fs'

interface AppPrefs {
  lastWorkspace?: string
  recentWorkspaces?: string[]
}

function recordAuthorizedWorkspace(folder: string): void {
  const resolved = path.resolve(folder)
  const key = resolved.toLowerCase()
  const prev = readPrefs()
  const existing = Array.isArray(prev.recentWorkspaces) ? prev.recentWorkspaces : []
  const nextRecent = [
    resolved,
    ...existing
      .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      .map((p) => path.resolve(p))
      .filter((p) => p.toLowerCase() !== key)
  ].slice(0, 12)
  savePrefs({ ...prev, lastWorkspace: resolved, recentWorkspaces: nextRecent })
}

function isAuthorizedWorkspace(folder: string): boolean {
  const key = path.resolve(folder).toLowerCase()
  const prefs = readPrefs()
  if (prefs.lastWorkspace && path.resolve(prefs.lastWorkspace).toLowerCase() === key) {
    return true
  }
  if (Array.isArray(prefs.recentWorkspaces)) {
    return prefs.recentWorkspaces.some(
      (p) => typeof p === 'string' && path.resolve(p).toLowerCase() === key
    )
  }
  return false
}

let mainWindow: BrowserWindow | null = null
let ptyManager: PtyManager | null = null
let previewServer: LocalPreviewServer | null = null
let workspaceWatcher: WorkspaceWatcher | null = null
let updaterService: UpdaterService | null = null
let cliBinDir: string | null = null
let activeWorkspaceFolder = ''

function requireActiveWorkspace(): string {
  if (!activeWorkspaceFolder) {
    activeWorkspaceFolder = getDefaultWorkspaceFolder()
  }
  return activeWorkspaceFolder
}

function getPrefsPath(): string {
  return path.join(app.getPath('userData'), 'workbench-prefs.json')
}

function readPrefs(): AppPrefs {
  try {
    return JSON.parse(fs.readFileSync(getPrefsPath(), 'utf8')) as AppPrefs
  } catch {
    return {}
  }
}

function savePrefs(prefs: AppPrefs): void {
  try {
    fs.mkdirSync(path.dirname(getPrefsPath()), { recursive: true })
    fs.writeFileSync(getPrefsPath(), JSON.stringify(prefs, null, 2), 'utf8')
  } catch {
    // Non-fatal
  }
}

function getDefaultWorkspaceFolder(): string {
  const prefs = readPrefs()
  if (prefs.lastWorkspace && fs.existsSync(prefs.lastWorkspace)) {
    return prefs.lastWorkspace
  }
  const fallback = path.join(app.getPath('documents'), 'IdeaCanvasWorkspace')
  return fallback
}

function resolveAppIconPath(): string | undefined {
  const candidates = [
    path.join(app.getAppPath(), 'resources', 'icon.ico'),
    path.join(app.getAppPath(), 'resources', 'icon.png'),
    path.join(__dirname, '../../resources/icon.ico'),
    path.join(__dirname, '../../resources/icon.png')
  ]
  for (const p of candidates) {
    if (fs.existsSync(p)) return p
  }
  return undefined
}

function sanitizeBrowserUserAgent(rawUa: string): string {
  return rawUa
    .replace(/\sElectron\/[\d.]+/gi, '')
    .replace(/\sworkhome\/[\d.]+/gi, '')
    .trim()
}

function isTrustedMainWindowUrl(rawUrl: string): boolean {
  const url = rawUrl.trim()
  if (!url) return false
  if (process.env.ELECTRON_RENDERER_URL) {
    try {
      const devOrigin = new URL(process.env.ELECTRON_RENDERER_URL).origin
      return new URL(url).origin === devOrigin
    } catch {
      return false
    }
  }
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'file:') return false
    const rendererDir = path.resolve(__dirname, '../renderer').toLowerCase()
    const targetPath = path.resolve(decodeURIComponent(parsed.pathname.replace(/^\/([a-zA-Z]:)/, '$1'))).toLowerCase()
    return targetPath === rendererDir || targetPath.startsWith(`${rendererDir}${path.sep}`)
  } catch {
    return false
  }
}

function assertTrustedIpcSender(event: Electron.IpcMainInvokeEvent): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    throw new Error('Main window is unavailable')
  }
  if (event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) {
    throw new Error('Unauthorized IPC sender')
  }
}

const MAX_SAVE_FILE_CHARS = 16 * 1024 * 1024
const MAX_ACTIVE_PTY_SESSIONS = 16

function createWindow(): void {
  const iconPath = resolveAppIconPath()
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    title: 'Workhome',
    icon: iconPath,
    backgroundColor: '#F3F0EA',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true
    }
  })

  Menu.setApplicationMenu(null)

  // Never let the privileged main window navigate to remote URLs or open popups
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedMainWindowUrl(url)) {
      event.preventDefault()
      if (url.startsWith('http://') || url.startsWith('https://')) {
        void shell.openExternal(url)
      }
    }
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  // Harden embedded <webview> tags for the built-in browser tab
  mainWindow.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    delete webPreferences.preload
    webPreferences.nodeIntegration = false
    webPreferences.contextIsolation = true
    webPreferences.sandbox = true
    const src = (params.src || '').trim()
    if (
      src &&
      src !== 'about:blank' &&
      !src.startsWith('http://') &&
      !src.startsWith('https://')
    ) {
      event.preventDefault()
    }
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

function registerIpc(): void {
  previewServer = new LocalPreviewServer(() => requireActiveWorkspace())
  updaterService = new UpdaterService()
  cliBinDir = ensureCliBinDir(app.getPath('userData'), app.getAppPath())

  workspaceWatcher = new WorkspaceWatcher((event) => {
    // Keep live `.md` in sync for externally changed/deleted canvases first.
    // Event shape: { folderPath, changedFiles: string[], canvases }.
    const folder = activeWorkspaceFolder || event.folderPath
    for (const changedPath of event.changedFiles ?? []) {
      if (!changedPath.toLowerCase().endsWith('.canvas')) continue
      try {
        assertInsideWorkspace(folder, changedPath)
      } catch {
        continue
      }
      try {
        if (fs.existsSync(changedPath)) {
          syncLiveCompiledMarkdown(folder, changedPath)
        } else {
          cleanupCompiledMarkdownForCanvas(folder, changedPath)
        }
      } catch {
        // Non-fatal: renderer external-change notification still proceeds.
      }
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('workspace:externalChange', event)
    }
  })

  const activePtyIds = new Set<string>()
  const handleMainIpc = (
    channel: string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    handler: (event: Electron.IpcMainInvokeEvent, ...args: any[]) => unknown
  ): void => {
    ipcMain.handle(channel, (event, ...args) => {
      assertTrustedIpcSender(event)
      return handler(event, ...args)
    })
  }

  ptyManager = new PtyManager(
    (sessionId, data) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('pty:data', { sessionId, data })
      }
    },
    (sessionId, exitCode, signal) => {
      activePtyIds.delete(sessionId)
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('pty:exit', { sessionId, exitCode, signal })
      }
    },
    {
      getExtraEnv: () => ({
        WORKHOME_WORKSPACE: requireActiveWorkspace()
      }),
      getPrependPath: () => {
        if (!cliBinDir) {
          cliBinDir = ensureCliBinDir(app.getPath('userData'), app.getAppPath())
        }
        return cliBinDir
      }
    }
  )

  handleMainIpc('workspace:initDefault', () => {
    const folder = getDefaultWorkspaceFolder()
    activeWorkspaceFolder = folder
    const info = ensureWorkspaceReady(folder, true)
    workspaceWatcher?.watch(folder)
    recordAuthorizedWorkspace(folder)
    return info
  })

  handleMainIpc('workspace:selectFolder', async () => {
    if (!mainWindow) return null
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择画布工作区目录',
      properties: ['openDirectory', 'createDirectory']
    })
    if (res.canceled || res.filePaths.length === 0) return null
    const folder = res.filePaths[0]
    activeWorkspaceFolder = folder
    recordAuthorizedWorkspace(folder)
    const info = ensureWorkspaceReady(folder, false)
    workspaceWatcher?.watch(folder)
    return info
  })

  handleMainIpc('workspace:openFolder', (_e, folderPath: string) => {
    if (typeof folderPath !== 'string' || !folderPath.trim()) {
      throw new Error('工作区目录无效')
    }
    const resolved = path.resolve(folderPath)
    if (!isAuthorizedWorkspace(resolved)) {
      throw new Error('仅允许切换到最近通过系统对话框打开过的工作区')
    }
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      throw new Error('工作区目录不存在')
    }
    activeWorkspaceFolder = resolved
    recordAuthorizedWorkspace(resolved)
    const info = ensureWorkspaceReady(resolved, false)
    workspaceWatcher?.watch(resolved)
    return info
  })

  handleMainIpc('workspace:setActiveCanvas', (_e, filePath: string | null, canvasName: string) => {
    const folder = requireActiveWorkspace()
    const safePath = filePath ? assertInsideWorkspace(folder, filePath) : null
    writeWorkspaceSessionState(folder, safePath, canvasName)
  })

  handleMainIpc('workspace:listCanvases', () => {
    return listWorkspaceCanvases(requireActiveWorkspace())
  })

  handleMainIpc('workspace:readCanvas', (_e, filePath: string) => {
    return readCanvasFile(filePath, requireActiveWorkspace())
  })

  handleMainIpc('workspace:loadSubCanvasBundle', (_e, filePath: string, rootDoc: CanvasDoc) => {
    return loadSubCanvasBundle(requireActiveWorkspace(), filePath, rootDoc)
  })

  handleMainIpc('workspace:saveCanvas', (_e, filePath: string, doc: CanvasDoc) => {
    const folder = requireActiveWorkspace()
    const safePath = assertInsideWorkspace(folder, filePath)
    workspaceWatcher?.markInternalWrite(safePath)
    saveCanvasFile(safePath, doc, folder)
    return { ok: true }
  })

  handleMainIpc('workspace:createCanvas', (_e, _folderPath: string, name: string) => {
    const res = createCanvasInWorkspace(requireActiveWorkspace(), name)
    workspaceWatcher?.markInternalWrite(res.summary.fullPath)
    return res
  })

  handleMainIpc('workspace:renameCanvas', (_e, oldPath: string, newName: string) => {
    const folder = requireActiveWorkspace()
    workspaceWatcher?.markInternalWrite(oldPath)
    const updated = renameCanvasFile(oldPath, newName, folder, (modifiedPath) => {
      workspaceWatcher?.markInternalWrite(modifiedPath)
    })
    workspaceWatcher?.markInternalWrite(updated.fullPath)
    return updated
  })

  handleMainIpc('workspace:duplicateCanvas', (_e, filePath: string) => {
    const res = duplicateCanvasFile(filePath, requireActiveWorkspace())
    workspaceWatcher?.markInternalWrite(res.summary.fullPath)
    return res
  })

  handleMainIpc('fs:trashPath', async (_e, targetPath: string) => {
    const folder = requireActiveWorkspace()
    const safe = assertInsideWorkspace(folder, targetPath)
    if (path.resolve(safe).toLowerCase() === path.resolve(folder).toLowerCase()) {
      throw new Error('不能删除当前工作区根目录')
    }
    workspaceWatcher?.markInternalWrite(safe)
    await shell.trashItem(safe)
    if (safe.toLowerCase().endsWith('.canvas')) {
      // Drop the derived compiled markdown outputs and refresh parent canvases.
      try {
        cleanupCompiledMarkdownForCanvas(folder, safe)
      } catch {
        // Non-fatal cleanup error
      }
    }
    return { ok: true }
  })

  handleMainIpc('fs:createFile', (_e, parentDir: string | undefined, name: string) => {
    return createWorkspaceFile(requireActiveWorkspace(), parentDir, name)
  })

  handleMainIpc('fs:createFolder', (_e, parentDir: string | undefined, name: string) => {
    return createWorkspaceFolder(requireActiveWorkspace(), parentDir, name)
  })

  handleMainIpc('fs:renameEntry', (_e, oldPath: string, newName: string) => {
    const folder = requireActiveWorkspace()
    if (
      oldPath.toLowerCase().endsWith('.canvas') &&
      newName.trim().toLowerCase().endsWith('.canvas')
    ) {
      workspaceWatcher?.markInternalWrite(oldPath)
      const updated = renameCanvasFile(oldPath, newName.replace(/\.canvas$/i, ''), folder, (mod) =>
        workspaceWatcher?.markInternalWrite(mod)
      )
      workspaceWatcher?.markInternalWrite(updated.fullPath)
      const stat = fs.statSync(updated.fullPath)
      // Match renameWorkspaceEntry's WorkspaceFileEntry shape exactly.
      return {
        name: updated.fileName,
        relPath: path.relative(folder, updated.fullPath).replace(/\\/g, '/'),
        fullPath: updated.fullPath,
        isDir: false,
        size: stat.size,
        ext: path.extname(updated.fileName).toLowerCase(),
        hasIndexHtml: undefined
      }
    }
    return renameWorkspaceEntry(folder, oldPath, newName)
  })

  handleMainIpc('fs:saveFile', (_e, targetPath: string, content: string) => {
    if (typeof content !== 'string') throw new Error('Invalid file content')
    if (content.length > MAX_SAVE_FILE_CHARS) {
      throw new Error('File content exceeds 16 MB save limit')
    }
    saveWorkspaceTextFile(requireActiveWorkspace(), targetPath, content)
    return { ok: true }
  })

  handleMainIpc(
    'workspace:writeCompiledMarkdown',
    (
      _e,
      _workspaceFolder: string,
      canvasName: string,
      markdown: string,
      variant?: CompiledMarkdownVariant
    ) => {
      return writeCompiledMarkdown(requireActiveWorkspace(), canvasName, markdown, variant ?? 'full')
    }
  )

  handleMainIpc(
    'fs:listDir',
    (_e, _workspaceFolder: string, targetDir?: string, showHidden?: boolean) => {
      return listWorkspaceDir(requireActiveWorkspace(), targetDir, showHidden ?? true)
    }
  )

  handleMainIpc(
    'fs:searchFiles',
    (_e, _workspaceFolder: string, query: string, limit?: number) => {
      return searchWorkspaceFiles(requireActiveWorkspace(), query, limit)
    }
  )

  handleMainIpc(
    'fs:readFile',
    (_e, _workspaceFolder: string, targetPath: string, forceText?: boolean) => {
      return readWorkspaceFile(requireActiveWorkspace(), targetPath, forceText ?? false)
    }
  )

  handleMainIpc('dialog:pickCanvasFiles', async () => {
    if (!mainWindow) return [] as ExternalFilePickResult[]
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择文档或图片文件',
      properties: ['openFile', 'multiSelections'],
      defaultPath: activeWorkspaceFolder || undefined
    })
    if (res.canceled) return [] as ExternalFilePickResult[]
    return res.filePaths.map((fullPath): ExternalFilePickResult => ({
      fullPath,
      name: path.basename(fullPath),
      isImage: isImageFilePath(fullPath)
    }))
  })

  handleMainIpc('fs:readImagePreview', (_e, targetPath: string) => {
    return readExternalImageDataUrl(targetPath)
  })

  handleMainIpc('fs:savePastedImage', (_e, base64Data: string, mimeType: string) => {
    return savePastedImageToAssets(requireActiveWorkspace(), base64Data, mimeType)
  })

  handleMainIpc(
    'fs:searchWorkspaceCards',
    (_e, _workspaceFolder: string, query: string, limit?: number) => {
      return searchWorkspaceCards(requireActiveWorkspace(), query, limit)
    }
  )

  handleMainIpc('preview:getLocalUrl', (_e, targetPath: string) => {
    return previewServer!.getPreviewUrlForPath(targetPath)
  })

  handleMainIpc('shell:showInFolder', (_e, targetPath: string) => {
    const safe = assertInsideWorkspace(requireActiveWorkspace(), targetPath)
    shell.showItemInFolder(safe)
  })

  handleMainIpc('shell:openPath', (_e, targetPath: string) => {
    const safe = assertInsideWorkspace(requireActiveWorkspace(), targetPath)
    return shell.openPath(safe)
  })

  handleMainIpc('shell:openLinkedFile', (_e, targetPath: string) => {
    if (typeof targetPath !== 'string') throw new Error('Invalid file path')
    const raw = targetPath.trim()
    if (!raw || raw.startsWith('\\\\') || raw.startsWith('//')) {
      throw new Error('Invalid or unsupported network file path')
    }
    const baseSegment = raw.split(/[\\/]/).pop() ?? ''
    // Reject NTFS Alternate Data Streams (`file.pdf:payload`) and trailing dots/spaces
    if (baseSegment.includes(':') || /[. ]$/.test(baseSegment)) {
      throw new Error('Invalid file name')
    }
    const resolved = path.isAbsolute(raw)
      ? path.resolve(raw)
      : path.resolve(requireActiveWorkspace(), raw)
    if (!fs.existsSync(resolved)) {
      throw new Error('Linked file does not exist')
    }
    const realPath = fs.realpathSync(resolved)
    if (realPath.startsWith('\\\\')) {
      throw new Error('Unsupported network file path')
    }
    const stat = fs.statSync(realPath)
    if (!stat.isFile()) {
      throw new Error('Linked path is not a file')
    }
    const ext = path.extname(realPath).toLowerCase()
    const allowedExts = new Set([
      '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.ico', '.avif',
      '.pdf', '.md', '.markdown', '.txt', '.rtf', '.csv', '.tsv', '.log',
      '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods', '.odp',
      '.json', '.yaml', '.yml', '.toml', '.ini', '.canvas',
      '.ts', '.tsx', '.js', '.jsx', '.py', '.go', '.rs', '.java', '.c', '.cpp', '.h', '.cs', '.css', '.scss', '.sql',
      '.mp3', '.wav', '.flac', '.m4a', '.ogg', '.mp4', '.webm', '.mov', '.mkv',
      '.zip', '.7z', '.tar', '.gz'
    ])
    if (!allowedExts.has(ext)) {
      throw new Error(`Unsupported or restricted file type: ${ext || '(none)'}`)
    }
    return shell.openPath(realPath)
  })

  handleMainIpc('workspace:listSnapshots', () => {
    return listCompiledSnapshots(requireActiveWorkspace())
  })

  handleMainIpc('git:summary', () => {
    return getGitSummary(requireActiveWorkspace())
  })

  handleMainIpc('git:diff', (_e, _workspaceFolder: string, relPath: string) => {
    return getGitFileDiff(requireActiveWorkspace(), relPath)
  })

  handleMainIpc('shell:openExternal', (_e, url: string) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      return shell.openExternal(url)
    }
    return Promise.resolve()
  })

  handleMainIpc('pty:spawn', (_e, options: PtySpawnOptions) => {
    if (activePtyIds.size >= MAX_ACTIVE_PTY_SESSIONS) {
      throw new Error(`Too many active terminal sessions (max ${MAX_ACTIVE_PTY_SESSIONS})`)
    }
    const res = ptyManager!.spawn(options)
    activePtyIds.add(res.sessionId)
    return res
  })

  handleMainIpc('pty:write', (_e, sessionId: string, data: string) => {
    ptyManager?.write(sessionId, data)
  })

  handleMainIpc(
    'pty:injectCommand',
    (_e, sessionId: string, text: string, submit?: boolean) => {
      ptyManager?.injectCommand(sessionId, text, submit ?? true)
    }
  )

  handleMainIpc('pty:resize', (_e, sessionId: string, cols: number, rows: number) => {
    ptyManager?.resize(sessionId, cols, rows)
  })

  handleMainIpc('pty:kill', (_e, sessionId: string) => {
    activePtyIds.delete(sessionId)
    ptyManager?.kill(sessionId)
  })

  handleMainIpc('app:getMeta', () => {
    return updaterService!.getAppMeta()
  })

  handleMainIpc('updater:check', () => {
    return updaterService!.checkForUpdates()
  })

  handleMainIpc('updater:download', (_e, release: UpdateReleaseInfo) => {
    return updaterService!.downloadUpdate(release, (event) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('updater:progress', event)
      }
    })
  })

  handleMainIpc('updater:apply', (_e, filePath: string) => {
    return updaterService!.applyDownloadedUpdate(filePath)
  })

  handleMainIpc('updater:reveal', (_e, filePath: string) => {
    updaterService!.revealDownloadedUpdate(filePath)
  })
}

app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() !== 'webview') return
  const cleanUa = sanitizeBrowserUserAgent(contents.getUserAgent())
  if (cleanUa) {
    contents.setUserAgent(cleanUa)
  }
  contents.on('will-navigate', (navEvent, navUrl) => {
    if (
      navUrl !== 'about:blank' &&
      !navUrl.startsWith('http://') &&
      !navUrl.startsWith('https://')
    ) {
      navEvent.preventDefault()
    }
  })
  contents.setWindowOpenHandler(({ url, disposition }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      if (
        (disposition === 'background-tab' || disposition === 'new-window') &&
        mainWindow &&
        !mainWindow.isDestroyed()
      ) {
        mainWindow.webContents.send('browser:openTab', url)
      } else {
        void contents.loadURL(url)
      }
    }
    return { action: 'deny' }
  })
})

app.whenReady().then(() => {
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.workhome.desktop')
  }
  registerIpc()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('before-quit', () => {
  ptyManager?.killAll()
  previewServer?.close()
  workspaceWatcher?.close()
})

app.on('window-all-closed', () => {
  ptyManager?.killAll()
  previewServer?.close()
  workspaceWatcher?.close()
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
