/**
 * Visual-audit preload for Workhome.
 *
 * Boots the real built renderer (`out/renderer/`) against a fully mocked
 * `window.workbench` bridge so the app never touches the file system, git,
 * PTYs, updaters or the OS shell while we capture screenshots.
 *
 * Zero new dependencies: only Electron / Node built-ins.
 */
const { contextBridge } = require('electron')

const WORKSPACE_FOLDER = 'C:\\mock-workspace'
const MOCK_SESSION_ID = 'mock-pty-1'

// ---------------------------------------------------------------------------
// Deterministic initial UI state (runs before the renderer bundle evaluates).
// A fresh in-memory partition is used by the main script, so this is the only
// writer. Keep in sync with DEFAULT_WORKBENCH_SETTINGS from src/shared/types.ts.
// ---------------------------------------------------------------------------
function seedInitialState() {
  try {
    const settings = {
      locale: 'auto',
      showDotGrid: true,
      scrollMode: 'zoom',
      canvasDragMode: 'pan',
      autoCollapseOnZoom: true,
      gridSnapMode: 'drop',
      smartGuides: true,
      edgeStyle: 'bezier',
      dockSide: 'right',
      showHiddenFiles: true,
      terminalFontFamily: '"Maple Mono Normal NF CN", "JetBrainsMono NF", Consolas, monospace',
      terminalFontSize: 13.5,
      terminalLineHeight: 1.18,
      // Hidden windows have no GPU surface worth using; DOM renderer keeps the
      // terminal crisp and silent in screenshots.
      terminalUseWebgl: false,
      terminalColorScheme: 'campbell',
      terminalRightClickMode: 'menu',
      terminalShell: '',
      feedScopeMode: 'full',
      maxBodyChars: 1200,
      injectionTemplateId: 'generic',
      customInjectionTemplate: '',
      autoSubmitOnFeed: true
    }
    localStorage.setItem('wb-settings-v1', JSON.stringify(settings))
    localStorage.setItem('wb-theme', 'paper')
    localStorage.setItem('wb-sidebar-open', 'true')
    localStorage.setItem('wb-rightdock-open', 'true')
    localStorage.setItem('wb-rightdock-max', 'false')
  } catch {
    // Storage can be unavailable very early; the mocks still make the app boot.
  }
}

seedInitialState()

// ---------------------------------------------------------------------------
// Demo canvases
// ---------------------------------------------------------------------------

const ARCHITECTURE_DOC = {
  nodes: [
    {
      id: 'node-a0',
      type: 'text',
      x: 40,
      y: 40,
      width: 320,
      height: 208,
      'x-wb': {
        cid: 'A0',
        title: '工作台入口与命令总线',
        body: '统一承载 **命令面板 / 快捷键 / 快捷投喂**。\n\n- `Ctrl+K` 唤起命令面板\n- `Ctrl+Enter` 全量投喂\n- 所有写操作走队列，保证画布与磁盘一致',
        tag: 'core',
        colorPreset: 'none'
      }
    },
    {
      id: 'node-a1',
      type: 'text',
      x: 440,
      y: 40,
      width: 304,
      height: 190,
      'x-wb': {
        cid: 'A1',
        title: '无限画布与语义边',
        body: '卡片 = 可编辑的 Markdown 片段，边 = 语义关系。\n\n> 拖拽、吸附、智能参考线全部在本地完成，零网络请求。',
        tag: 'canvas',
        colorPreset: 'amber'
      }
    },
    {
      id: 'node-a2',
      type: 'text',
      x: 60,
      y: 340,
      width: 340,
      height: 200,
      'x-wb': {
        cid: 'A2',
        title: '终端工作台与草稿胶囊',
        body: 'PTY 会话常驻：\n\n1. 右侧 Dock 保存多个终端标签\n2. 悬浮 Composer 支持中文输入法与多行草稿\n3. 投喂时按模板拼接相对路径',
        tag: 'terminal',
        colorPreset: 'sage'
      }
    },
    {
      id: 'node-sub',
      type: 'file',
      file: 'sub-module.canvas',
      x: 470,
      y: 340,
      width: 300,
      height: 150,
      'x-wb': {
        cid: 'A3',
        title: '子画布 · 渲染管线',
        body: '点击即可下钻到 `sub-module.canvas`，面包屑负责回退。',
        tag: 'link',
        colorPreset: 'glow'
      }
    }
  ],
  edges: [
    {
      id: 'edge-a0-a1',
      fromNode: 'node-a0',
      fromSide: 'right',
      fromEnd: 'none',
      toNode: 'node-a1',
      toSide: 'left',
      toEnd: 'arrow',
      label: '分发',
      'x-wb': { kind: 'flow', colorPreset: 'sage', strokePattern: 'solid' }
    },
    {
      id: 'edge-a1-a2',
      fromNode: 'node-a1',
      fromSide: 'bottom',
      fromEnd: 'none',
      toNode: 'node-a2',
      toSide: 'top',
      toEnd: 'arrow',
      label: '约束',
      'x-wb': { kind: 'constrain', colorPreset: 'amber', strokePattern: 'dashed' }
    },
    {
      id: 'edge-a2-sub',
      fromNode: 'node-a2',
      fromSide: 'right',
      fromEnd: 'none',
      toNode: 'node-sub',
      toSide: 'left',
      toEnd: 'arrow',
      label: '下钻',
      'x-wb': { kind: 'reference', colorPreset: 'glow', strokePattern: 'dotted' }
    },
    {
      id: 'edge-a0-sub',
      fromNode: 'node-a0',
      fromSide: 'bottom',
      fromEnd: 'none',
      toNode: 'node-sub',
      toSide: 'top',
      toEnd: 'none',
      label: '包含',
      'x-wb': { kind: 'contains', colorPreset: 'default', strokePattern: 'solid' }
    }
  ],
  'x-wb': { version: 1, nextCid: 4, viewport: { x: 0, y: 0, zoom: 1 } }
}

const SUB_MODULE_DOC = {
  nodes: [
    {
      id: 'node-b0',
      type: 'text',
      x: 60,
      y: 60,
      width: 320,
      height: 180,
      'x-wb': {
        cid: 'B0',
        title: 'Markdown 渲染器',
        body: '`react-markdown` + 本地样式，代码块与任务列表保持只读预览。',
        tag: 'renderer',
        colorPreset: 'stone'
      }
    },
    {
      id: 'node-b1',
      type: 'text',
      x: 430,
      y: 60,
      width: 300,
      height: 170,
      'x-wb': {
        cid: 'B1',
        title: '语义边路由器',
        body: '按卡片相对位置选择最优锚点，避免边穿过卡片主体。',
        tag: 'router',
        colorPreset: 'glow'
      }
    }
  ],
  edges: [
    {
      id: 'edge-b0-b1',
      fromNode: 'node-b0',
      fromSide: 'right',
      fromEnd: 'none',
      toNode: 'node-b1',
      toSide: 'left',
      toEnd: 'arrow',
      label: '输入',
      'x-wb': { kind: 'flow', colorPreset: 'sage', strokePattern: 'solid' }
    }
  ],
  'x-wb': { version: 1, nextCid: 2, viewport: { x: 0, y: 0, zoom: 1 } }
}

const ARCHITECTURE_PATH = `${WORKSPACE_FOLDER}\\architecture.canvas`
const SUB_MODULE_PATH = `${WORKSPACE_FOLDER}\\sub-module.canvas`

const CANVAS_SUMMARIES = [
  {
    name: 'architecture',
    fileName: 'architecture.canvas',
    fullPath: ARCHITECTURE_PATH,
    updatedAt: Date.parse('2026-01-08T10:00:00Z'),
    nodeCount: ARCHITECTURE_DOC.nodes.length,
    linkedCanvasFiles: ['sub-module.canvas']
  },
  {
    name: 'sub-module',
    fileName: 'sub-module.canvas',
    fullPath: SUB_MODULE_PATH,
    updatedAt: Date.parse('2026-01-08T10:05:00Z'),
    nodeCount: SUB_MODULE_DOC.nodes.length,
    linkedCanvasFiles: []
  }
]

function cloneDoc(doc) {
  return JSON.parse(JSON.stringify(doc))
}

function findCanvasDoc(filePath) {
  const key = String(filePath || '').replace(/\//g, '\\').toLowerCase()
  if (key.endsWith('sub-module.canvas')) return cloneDoc(SUB_MODULE_DOC)
  return cloneDoc(ARCHITECTURE_DOC)
}

function makeSummary(fileName, nodeCount = 0) {
  const name = String(fileName).replace(/\.canvas$/i, '')
  return {
    name,
    fileName,
    fullPath: `${WORKSPACE_FOLDER}\\${fileName}`,
    updatedAt: Date.now(),
    nodeCount
  }
}

function makeFileEntry(name, isDir = false, relPath = name) {
  return {
    name,
    relPath,
    fullPath: `${WORKSPACE_FOLDER}\\${relPath}`,
    isDir,
    size: isDir ? 0 : 128,
    ext: isDir ? '' : name.includes('.') ? `.${name.split('.').pop()}` : ''
  }
}

function emptyContent(targetPath) {
  const name = String(targetPath).split(/[\\/]/).pop() || 'file'
  return {
    fullPath: String(targetPath),
    relPath: name,
    name,
    kind: 'text',
    content: '',
    size: 0
  }
}

const noopUnsubscribe = () => () => {}

const mockApi = {
  // Workspace / canvases
  initDefaultWorkspace: async () => ({
    folderPath: WORKSPACE_FOLDER,
    canvases: CANVAS_SUMMARIES.map((c) => ({ ...c }))
  }),
  selectWorkspaceFolder: async () => ({
    folderPath: WORKSPACE_FOLDER,
    canvases: CANVAS_SUMMARIES.map((c) => ({ ...c }))
  }),
  openWorkspaceFolder: async (folderPath) => ({
    folderPath: folderPath || WORKSPACE_FOLDER,
    canvases: CANVAS_SUMMARIES.map((c) => ({ ...c }))
  }),
  setActiveCanvas: async () => undefined,
  listCanvases: async () => ({
    folderPath: WORKSPACE_FOLDER,
    canvases: CANVAS_SUMMARIES.map((c) => ({ ...c }))
  }),
  readCanvas: async (filePath) => findCanvasDoc(filePath),
  loadSubCanvasBundle: async () => ({ rootKey: '', entries: {}, refMap: {} }),
  saveCanvas: async () => ({ ok: true }),
  createCanvas: async (_folderPath, name) => {
    const fileName = `${name}.canvas`
    return {
      summary: makeSummary(fileName, 0),
      doc: {
        nodes: [],
        edges: [],
        'x-wb': { version: 1, nextCid: 1, viewport: { x: 0, y: 0, zoom: 1 } }
      }
    }
  },
  renameCanvas: async (_oldPath, newName) => makeSummary(`${newName}.canvas`, 0),
  duplicateCanvas: async (filePath) => {
    const summary = makeSummary('architecture-copy.canvas', ARCHITECTURE_DOC.nodes.length)
    return { summary, doc: findCanvasDoc(filePath) }
  },
  trashPath: async () => ({ ok: true }),

  // Workspace files
  createWorkspaceFile: async (_parentDir, name) => makeFileEntry(name),
  createWorkspaceFolder: async (_parentDir, name) => makeFileEntry(name, true),
  renameWorkspaceEntry: async (_oldPath, newName) => makeFileEntry(newName),
  saveWorkspaceFile: async () => ({ ok: true }),
  writeCompiledMarkdown: async (_workspaceFolder, canvasName, _markdown, variant = 'full') => {
    const suffix = variant === 'diff' ? '.diff.md' : variant === 'selected' ? '.selected.md' : '.md'
    return {
      latestPath: `${WORKSPACE_FOLDER}\\.workbench\\out\\${canvasName}${suffix}`,
      latestRelPath: `.workbench/out/${canvasName}${suffix}`,
      snapshotPath: `${WORKSPACE_FOLDER}\\.workbench\\out\\history\\mock.md`
    }
  },

  listWorkspaceDir: async () => [],
  searchWorkspaceFiles: async () => [],
  searchWorkspaceCards: async () => [],
  savePastedImage: async () => ({
    fullPath: `${WORKSPACE_FOLDER}\\.workbench\\assets\\paste-mock.png`,
    relPath: '.workbench/assets/paste-mock.png',
    mimeType: 'image/png',
    size: 64
  }),
  readWorkspaceFile: async (_workspaceFolder, targetPath) => emptyContent(targetPath),
  getLocalPreviewUrl: async () => 'http://127.0.0.1:0/',
  showInFolder: async () => undefined,
  openWithSystem: async () => '',
  openLinkedFile: async () => '',
  getPathForFile: () => '',
  pickCanvasFiles: async () => [],
  readImagePreview: async () => null,
  listCompiledSnapshots: async () => [],
  getGitSummary: async () => ({ isRepo: false, branch: '', changedFiles: [] }),
  getGitFileDiff: async () => '',
  openExternalUrl: async () => undefined,

  // PTY — fake session, never spawns a real process
  ptySpawn: async () => ({
    sessionId: MOCK_SESSION_ID,
    pid: 4242,
    shell: 'powershell.exe'
  }),
  ptyWrite: async () => undefined,
  ptyInjectCommand: async () => undefined,
  ptyResize: async () => undefined,
  ptyKill: async () => undefined,
  onPtyData: noopUnsubscribe,
  onPtyExit: noopUnsubscribe,
  onBrowserOpenTab: noopUnsubscribe,
  onWorkspaceExternalChange: noopUnsubscribe,

  // App / updater
  getAppMeta: async () => ({
    name: 'Workhome',
    version: '0.4.6',
    isPackaged: false,
    platform: 'win32',
    arch: 'x64',
    repoSlug: 'dong615119371/workhome'
  }),
  checkForUpdates: async () => ({
    status: 'up-to-date',
    currentVersion: '0.4.6',
    repoSlug: 'dong615119371/workhome',
    checkedAt: Date.now()
  }),
  downloadUpdate: async (release) => ({
    status: 'downloaded',
    version: (release && release.version) || '0.4.6',
    receivedBytes: 1024,
    totalBytes: 1024,
    percent: 100,
    filePath: `${WORKSPACE_FOLDER}\\updates\\workhome-0.4.6.zip`
  }),
  applyDownloadedUpdate: async () => ({
    ok: true,
    mode: 'revealed',
    message: 'Mock update'
  }),
  revealDownloadedUpdate: async () => undefined,
  onUpdateDownloadProgress: noopUnsubscribe
}

contextBridge.exposeInMainWorld('workbench', mockApi)
