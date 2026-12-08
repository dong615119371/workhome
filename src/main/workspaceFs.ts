import fs from 'fs'
import path from 'path'
import { execFile } from 'child_process'
import { promisify } from 'util'
import {
  CanvasDoc,
  CanvasFileSummary,
  CompiledSnapshotItem,
  CompiledWriteResult,
  GitChangedFile,
  GitStatusSummary,
  WorkspaceFileContent,
  WorkspaceFileEntry,
  WorkspaceInfo,
  serializeNodeMarkdownText
} from '@shared/types'

const execFileAsync = promisify(execFile)

export function createStarterCanvasDoc(): CanvasDoc {
  return {
    'x-wb': {
      version: 1,
      nextCid: 6
    },
    nodes: [
      {
        id: 'node-c1',
        type: 'text',
        x: 60,
        y: 80,
        width: 280,
        height: 150,
        text: serializeNodeMarkdownText(
          '核心目标：把碎片想法理清',
          '双击空白处随时新建卡片；从卡片边缘拖出连线，直接在箭头上写明你想要的关系。'
        ),
        'x-wb': {
          cid: 'C1',
          title: '核心目标：把碎片想法理清',
          body: '双击空白处随时新建卡片；从卡片边缘拖出连线，直接在箭头上写明你想要的关系。',
          colorPreset: 'glow'
        }
      },
      {
        id: 'node-c2',
        type: 'text',
        x: 420,
        y: 20,
        width: 260,
        height: 130,
        text: serializeNodeMarkdownText(
          '拆解子模块与细节',
          '连线关系完全自由填写，比如「包含」「推进」「依赖」「因果」。'
        ),
        'x-wb': {
          cid: 'C2',
          title: '拆解子模块与细节',
          body: '连线关系完全自由填写，比如「包含」「推进」「依赖」「因果」。',
          colorPreset: 'none'
        }
      },
      {
        id: 'node-c3',
        type: 'text',
        x: 420,
        y: 200,
        width: 260,
        height: 130,
        text: serializeNodeMarkdownText(
          '一键编译并投喂终端 Agent',
          '点击右侧终端顶栏的「一键投喂」，把精简 Markdown 交给本机 CLI Agent 执行。'
        ),
        'x-wb': {
          cid: 'C3',
          title: '一键编译并投喂终端 Agent',
          body: '点击右侧终端顶栏的「一键投喂」，把精简 Markdown 交给本机 CLI Agent 执行。',
          colorPreset: 'sage'
        }
      },
      {
        id: 'node-c4',
        type: 'text',
        x: 60,
        y: 300,
        width: 280,
        height: 120,
        text: serializeNodeMarkdownText(
          '硬约束：不做死板表单',
          '保持空白卡片的自由度，不把画布做成节点编程 IDE。'
        ),
        'x-wb': {
          cid: 'C4',
          title: '硬约束：不做死板表单',
          body: '保持空白卡片的自由度，不把画布做成节点编程 IDE。',
          colorPreset: 'rust'
        }
      },
      {
        id: 'node-c5',
        type: 'text',
        x: 750,
        y: 110,
        width: 240,
        height: 120,
        text: serializeNodeMarkdownText(
          '待权衡：自由度 vs 约束力',
          '用箭头写清张力与权衡点，提醒 Agent 给出取舍建议。'
        ),
        'x-wb': {
          cid: 'C5',
          title: '待权衡：自由度 vs 约束力',
          body: '用箭头写清张力与权衡点，提醒 Agent 给出取舍建议。',
          colorPreset: 'amber'
        }
      }
    ],
    edges: [
      {
        id: 'edge-1',
        fromNode: 'node-c1',
        toNode: 'node-c2',
        fromEnd: 'none',
        toEnd: 'arrow',
        label: '拆解'
      },
      {
        id: 'edge-2',
        fromNode: 'node-c1',
        toNode: 'node-c3',
        fromEnd: 'none',
        toEnd: 'arrow',
        label: '整理完毕后交付'
      },
      {
        id: 'edge-3',
        fromNode: 'node-c4',
        toNode: 'node-c1',
        fromEnd: 'none',
        toEnd: 'arrow',
        label: '约束：避免工具栏膨胀'
      },
      {
        id: 'edge-4',
        fromNode: 'node-c2',
        toNode: 'node-c5',
        fromEnd: 'none',
        toEnd: 'arrow',
        label: '存在权衡张力'
      },
      {
        id: 'edge-5',
        fromNode: 'node-c3',
        toNode: 'node-c5',
        fromEnd: 'none',
        toEnd: 'arrow',
        label: '参考背景'
      }
    ]
  }
}

export function createEmptyCanvasDoc(): CanvasDoc {
  return {
    'x-wb': {
      version: 1,
      nextCid: 1
    },
    nodes: [],
    edges: []
  }
}

function sanitizeCanvasBaseName(name: string): string {
  const trimmed = name.trim().replace(/\.canvas$/i, '')
  const cleaned = trimmed.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim()
  return cleaned || '未命名画布'
}

function atomicWriteFileSync(targetPath: string, content: string): void {
  const dir = path.dirname(targetPath)
  fs.mkdirSync(dir, { recursive: true })
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`
  fs.writeFileSync(tmpPath, content, { encoding: 'utf8' })
  fs.renameSync(tmpPath, targetPath)
}

export function ensureWorkspaceReady(folderPath: string, seedIfEmpty = false): WorkspaceInfo {
  fs.mkdirSync(folderPath, { recursive: true })
  const entries = fs.readdirSync(folderPath, { withFileTypes: true })
  const canvasFiles = entries.filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.canvas'))

  if (seedIfEmpty && canvasFiles.length === 0) {
    const starterPath = path.join(folderPath, '灵感起步.canvas')
    atomicWriteFileSync(starterPath, JSON.stringify(createStarterCanvasDoc(), null, 2))
  }

  return listWorkspaceCanvases(folderPath)
}

export function listWorkspaceCanvases(folderPath: string): WorkspaceInfo {
  fs.mkdirSync(folderPath, { recursive: true })
  const entries = fs.readdirSync(folderPath, { withFileTypes: true })
  const canvases: CanvasFileSummary[] = []

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.canvas')) continue
    const fullPath = path.join(folderPath, entry.name)
    try {
      const stat = fs.statSync(fullPath)
      let nodeCount = 0
      try {
        const raw = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as Partial<CanvasDoc>
        nodeCount = Array.isArray(raw.nodes)
          ? raw.nodes.filter((n) => n?.type !== 'group').length
          : 0
      } catch {
        nodeCount = 0
      }
      canvases.push({
        name: entry.name.replace(/\.canvas$/i, ''),
        fileName: entry.name,
        fullPath,
        updatedAt: stat.mtimeMs,
        nodeCount
      })
    } catch {
      // Skip unreadable entries
    }
  }

  canvases.sort((a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name, 'zh-CN'))
  return { folderPath, canvases }
}

export function readCanvasFile(filePath: string, workspaceFolder?: string): CanvasDoc {
  const safePath = workspaceFolder ? assertInsideWorkspace(workspaceFolder, filePath) : filePath
  if (!safePath.toLowerCase().endsWith('.canvas')) {
    throw new Error('仅支持读取 .canvas 文件')
  }
  const raw = fs.readFileSync(safePath, 'utf8')
  const parsed = JSON.parse(raw) as Partial<CanvasDoc>
  return {
    nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
    edges: Array.isArray(parsed.edges) ? parsed.edges : [],
    'x-wb': parsed['x-wb']
  }
}

export function saveCanvasFile(
  filePath: string,
  doc: CanvasDoc,
  workspaceFolder?: string
): void {
  const safePath = workspaceFolder ? assertInsideWorkspace(workspaceFolder, filePath) : filePath
  if (!safePath.toLowerCase().endsWith('.canvas')) {
    throw new Error('仅支持保存 .canvas 文件')
  }
  atomicWriteFileSync(safePath, JSON.stringify(doc, null, 2))
}

export function createCanvasInWorkspace(
  folderPath: string,
  desiredName: string
): { summary: CanvasFileSummary; doc: CanvasDoc } {
  fs.mkdirSync(folderPath, { recursive: true })
  const base = sanitizeCanvasBaseName(desiredName)
  let candidate = `${base}.canvas`
  let suffix = 2
  while (fs.existsSync(path.join(folderPath, candidate))) {
    candidate = `${base}-${suffix}.canvas`
    suffix += 1
  }
  const fullPath = path.join(folderPath, candidate)
  const doc = createEmptyCanvasDoc()
  saveCanvasFile(fullPath, doc)
  const stat = fs.statSync(fullPath)
  return {
    summary: {
      name: candidate.replace(/\.canvas$/i, ''),
      fileName: candidate,
      fullPath,
      updatedAt: stat.mtimeMs,
      nodeCount: 0
    },
    doc
  }
}

export function renameCanvasFile(
  oldPath: string,
  newName: string,
  workspaceFolder?: string
): CanvasFileSummary {
  const safeOldPath = workspaceFolder ? assertInsideWorkspace(workspaceFolder, oldPath) : oldPath
  if (!safeOldPath.toLowerCase().endsWith('.canvas')) {
    throw new Error('仅支持重命名 .canvas 文件')
  }
  const dir = path.dirname(safeOldPath)
  const base = sanitizeCanvasBaseName(newName)
  const targetName = `${base}.canvas`
  const targetPath = workspaceFolder
    ? assertInsideWorkspace(workspaceFolder, path.join(dir, targetName))
    : path.join(dir, targetName)

  if (path.resolve(safeOldPath).toLowerCase() !== path.resolve(targetPath).toLowerCase()) {
    if (fs.existsSync(targetPath)) {
      throw new Error(`同名画布「${targetName}」已存在`)
    }
    fs.renameSync(safeOldPath, targetPath)
  }

  const stat = fs.statSync(targetPath)
  const doc = readCanvasFile(targetPath, workspaceFolder)
  return {
    name: targetName.replace(/\.canvas$/i, ''),
    fileName: targetName,
    fullPath: targetPath,
    updatedAt: stat.mtimeMs,
    nodeCount: doc.nodes.filter((n) => n.type !== 'group').length
  }
}

export function writeCompiledMarkdown(
  workspaceFolder: string,
  canvasName: string,
  markdown: string
): CompiledWriteResult {
  const outDir = path.join(workspaceFolder, '.workbench', 'out')
  const historyDir = path.join(outDir, 'history')
  fs.mkdirSync(historyDir, { recursive: true })

  // Ensure UTF-8 without BOM and LF newlines
  const normalized = markdown.replace(/\r\n/g, '\n')
  const latestPath = path.join(outDir, 'latest.md')
  atomicWriteFileSync(latestPath, normalized)

  const now = new Date()
  const pad = (n: number): string => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  const safeCanvas = sanitizeCanvasBaseName(canvasName)
  const snapshotPath = path.join(historyDir, `${stamp}_${safeCanvas}.md`)
  atomicWriteFileSync(snapshotPath, normalized)

  // Keep at most 20 history snapshots
  try {
    const snapshots = fs
      .readdirSync(historyDir)
      .filter((f) => f.endsWith('.md'))
      .sort()
    if (snapshots.length > 20) {
      for (const old of snapshots.slice(0, snapshots.length - 20)) {
        fs.unlinkSync(path.join(historyDir, old))
      }
    }
  } catch {
    // Non-fatal cleanup error
  }

  const latestRelPath = path.relative(workspaceFolder, latestPath).replace(/\\/g, '/')
  return {
    latestPath,
    latestRelPath,
    snapshotPath
  }
}

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  '.nuxt',
  '.vite',
  'dist',
  'out',
  'build',
  '__pycache__',
  '.venv'
])

const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
}

export function assertInsideWorkspace(workspaceFolder: string, targetPath: string): string {
  const root = path.resolve(workspaceFolder)
  const resolved = path.resolve(targetPath)
  const rootLower = root.toLowerCase()
  const resLower = resolved.toLowerCase()
  if (resLower !== rootLower && !resLower.startsWith(rootLower + path.sep)) {
    throw new Error('路径超出当前工作区范围')
  }
  return resolved
}

export function listWorkspaceDir(
  workspaceFolder: string,
  targetDir?: string,
  showHidden = true
): WorkspaceFileEntry[] {
  const dir = assertInsideWorkspace(workspaceFolder, targetDir || workspaceFolder)
  if (!fs.existsSync(dir)) return []

  const entries = fs.readdirSync(dir, { withFileTypes: true })
  const items: WorkspaceFileEntry[] = []

  for (const entry of entries) {
    if (entry.isDirectory() && (entry.name === 'node_modules' || entry.name === '.git')) {
      continue
    }
    if (!showHidden && entry.name.startsWith('.')) {
      continue
    }
    const fullPath = path.join(dir, entry.name)
    const relPath = path.relative(workspaceFolder, fullPath).replace(/\\/g, '/')
    const isDir = entry.isDirectory()
    let size = 0
    let hasIndexHtml: boolean | undefined
    if (isDir) {
      try {
        hasIndexHtml = fs.existsSync(path.join(fullPath, 'index.html'))
      } catch {
        hasIndexHtml = false
      }
    } else {
      try {
        size = fs.statSync(fullPath).size
      } catch {
        size = 0
      }
    }
    items.push({
      name: entry.name,
      relPath,
      fullPath,
      isDir,
      size,
      ext: isDir ? '' : path.extname(entry.name).toLowerCase(),
      hasIndexHtml
    })
  }

  items.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1
    return a.name.localeCompare(b.name, 'zh-CN')
  })
  return items
}

export function searchWorkspaceFiles(
  workspaceFolder: string,
  query: string,
  limit = 24
): WorkspaceFileEntry[] {
  const q = query.trim().toLowerCase()
  const root = path.resolve(workspaceFolder)
  if (!fs.existsSync(root)) return []

  const results: WorkspaceFileEntry[] = []
  const queue: { dir: string; depth: number }[] = [{ dir: root, depth: 0 }]
  let scanned = 0
  const MAX_SCAN = 1800

  while (queue.length > 0 && results.length < limit && scanned < MAX_SCAN) {
    const cur = queue.shift()!
    if (cur.depth > 5) continue
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(cur.dir, { withFileTypes: true })
    } catch {
      continue
    }

    for (const entry of entries) {
      scanned += 1
      if (scanned > MAX_SCAN) break
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue
        queue.push({ dir: path.join(cur.dir, entry.name), depth: cur.depth + 1 })
        continue
      }
      const fullPath = path.join(cur.dir, entry.name)
      const relPath = path.relative(root, fullPath).replace(/\\/g, '/')
      if (!q || relPath.toLowerCase().includes(q) || entry.name.toLowerCase().includes(q)) {
        let size = 0
        try {
          size = fs.statSync(fullPath).size
        } catch {
          size = 0
        }
        results.push({
          name: entry.name,
          relPath,
          fullPath,
          isDir: false,
          size,
          ext: path.extname(entry.name).toLowerCase()
        })
        if (results.length >= limit) break
      }
    }
  }

  return results
}

export function readWorkspaceFile(
  workspaceFolder: string,
  targetPath: string,
  forceText = false
): WorkspaceFileContent {
  const fullPath = assertInsideWorkspace(workspaceFolder, targetPath)
  const relPath = path.relative(workspaceFolder, fullPath).replace(/\\/g, '/')
  const name = path.basename(fullPath)
  const ext = path.extname(fullPath).toLowerCase()
  const stat = fs.statSync(fullPath)

  const imageMime = IMAGE_MIME[ext]
  if (imageMime && !forceText) {
    if (stat.size > 8 * 1024 * 1024) {
      return { fullPath, relPath, name, kind: 'too-large', size: stat.size }
    }
    const b64 = fs.readFileSync(fullPath).toString('base64')
    return {
      fullPath,
      relPath,
      name,
      kind: 'image',
      dataUrl: `data:${imageMime};base64,${b64}`,
      size: stat.size
    }
  }

  const MAX_TEXT_BYTES = 512 * 1024
  const readBytes = Math.min(stat.size, MAX_TEXT_BYTES)
  const fd = fs.openSync(fullPath, 'r')
  const buf = Buffer.alloc(readBytes)
  try {
    fs.readSync(fd, buf, 0, readBytes, 0)
  } finally {
    fs.closeSync(fd)
  }

  // Detect binary content via NUL byte check on prefix
  const sampleLen = Math.min(buf.length, 4096)
  for (let i = 0; i < sampleLen; i += 1) {
    if (buf[i] === 0) {
      return { fullPath, relPath, name, kind: 'binary', size: stat.size }
    }
  }

  const truncated = stat.size > MAX_TEXT_BYTES
  let content = buf.toString('utf8')
  if (truncated) {
    // Strip incomplete trailing multi-byte UTF-8 replacement chars
    content = content.replace(/\uFFFD+$/, '')
  }
  const isMarkdown = ext === '.md' || ext === '.markdown' || ext === '.mdx'
  return {
    fullPath,
    relPath,
    name,
    kind: isMarkdown ? 'markdown' : 'text',
    content,
    size: stat.size,
    truncated
  }
}

export function duplicateCanvasFile(
  sourcePath: string,
  workspaceFolder: string
): { summary: CanvasFileSummary; doc: CanvasDoc } {
  const safeSrc = assertInsideWorkspace(workspaceFolder, sourcePath)
  if (!safeSrc.toLowerCase().endsWith('.canvas')) {
    throw new Error('仅支持复制 .canvas 文件')
  }
  const dir = path.dirname(safeSrc)
  const baseName = path.basename(safeSrc, path.extname(safeSrc))
  let candidate = `${baseName}-副本.canvas`
  let suffix = 2
  while (fs.existsSync(path.join(dir, candidate))) {
    candidate = `${baseName}-副本${suffix}.canvas`
    suffix += 1
  }
  const targetPath = assertInsideWorkspace(workspaceFolder, path.join(dir, candidate))
  const doc = readCanvasFile(safeSrc, workspaceFolder)
  saveCanvasFile(targetPath, doc, workspaceFolder)
  const stat = fs.statSync(targetPath)
  return {
    summary: {
      name: candidate.replace(/\.canvas$/i, ''),
      fileName: candidate,
      fullPath: targetPath,
      updatedAt: stat.mtimeMs,
      nodeCount: doc.nodes.filter((n) => n.type !== 'group').length
    },
    doc
  }
}

export function createWorkspaceFile(
  workspaceFolder: string,
  parentDir: string | undefined,
  name: string
): WorkspaceFileEntry {
  const dir = assertInsideWorkspace(workspaceFolder, parentDir || workspaceFolder)
  const cleanName = name.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
  if (!cleanName || cleanName === '.' || cleanName === '..') {
    throw new Error('文件名无效')
  }
  const fullPath = assertInsideWorkspace(workspaceFolder, path.join(dir, cleanName))
  if (fs.existsSync(fullPath)) {
    throw new Error(`「${cleanName}」已存在`)
  }
  atomicWriteFileSync(fullPath, '')
  return {
    name: cleanName,
    relPath: path.relative(workspaceFolder, fullPath).replace(/\\/g, '/'),
    fullPath,
    isDir: false,
    size: 0,
    ext: path.extname(cleanName).toLowerCase()
  }
}

export function createWorkspaceFolder(
  workspaceFolder: string,
  parentDir: string | undefined,
  name: string
): WorkspaceFileEntry {
  const dir = assertInsideWorkspace(workspaceFolder, parentDir || workspaceFolder)
  const cleanName = name.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
  if (!cleanName || cleanName === '.' || cleanName === '..') {
    throw new Error('文件夹名无效')
  }
  const fullPath = assertInsideWorkspace(workspaceFolder, path.join(dir, cleanName))
  if (fs.existsSync(fullPath)) {
    throw new Error(`「${cleanName}」已存在`)
  }
  fs.mkdirSync(fullPath, { recursive: true })
  return {
    name: cleanName,
    relPath: path.relative(workspaceFolder, fullPath).replace(/\\/g, '/'),
    fullPath,
    isDir: true,
    size: 0,
    ext: '',
    hasIndexHtml: false
  }
}

export function renameWorkspaceEntry(
  workspaceFolder: string,
  oldPath: string,
  newName: string
): WorkspaceFileEntry {
  const safeOld = assertInsideWorkspace(workspaceFolder, oldPath)
  const cleanName = newName.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
  if (!cleanName || cleanName === '.' || cleanName === '..') {
    throw new Error('名称无效')
  }
  const targetPath = assertInsideWorkspace(
    workspaceFolder,
    path.join(path.dirname(safeOld), cleanName)
  )
  if (path.resolve(safeOld).toLowerCase() !== path.resolve(targetPath).toLowerCase()) {
    if (fs.existsSync(targetPath)) {
      throw new Error(`「${cleanName}」已存在`)
    }
    fs.renameSync(safeOld, targetPath)
  }
  const stat = fs.statSync(targetPath)
  const isDir = stat.isDirectory()
  return {
    name: cleanName,
    relPath: path.relative(workspaceFolder, targetPath).replace(/\\/g, '/'),
    fullPath: targetPath,
    isDir,
    size: isDir ? 0 : stat.size,
    ext: isDir ? '' : path.extname(cleanName).toLowerCase(),
    hasIndexHtml: isDir ? fs.existsSync(path.join(targetPath, 'index.html')) : undefined
  }
}

export function saveWorkspaceTextFile(
  workspaceFolder: string,
  targetPath: string,
  content: string
): void {
  const safePath = assertInsideWorkspace(workspaceFolder, targetPath)
  atomicWriteFileSync(safePath, content)
}

export function listCompiledSnapshots(workspaceFolder: string): CompiledSnapshotItem[] {
  const historyDir = path.join(workspaceFolder, '.workbench', 'out', 'history')
  if (!fs.existsSync(historyDir)) return []
  try {
    return fs
      .readdirSync(historyDir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.md'))
      .map((e) => {
        const fullPath = path.join(historyDir, e.name)
        const stat = fs.statSync(fullPath)
        return {
          fileName: e.name,
          fullPath,
          updatedAt: stat.mtimeMs
        }
      })
      .sort((a, b) => b.updatedAt - a.updatedAt)
  } catch {
    return []
  }
}

export async function getGitSummary(workspaceFolder: string): Promise<GitStatusSummary> {
  try {
    await execFileAsync('git', ['rev-parse', '--is-inside-work-tree'], {
      cwd: workspaceFolder,
      timeout: 2500
    })
  } catch {
    return { isRepo: false, branch: '', changedFiles: [] }
  }

  let branch = ''
  try {
    const { stdout } = await execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: workspaceFolder,
      timeout: 2500
    })
    branch = stdout.trim()
  } catch {
    branch = ''
  }

  const changedFiles: GitChangedFile[] = []
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['-c', 'core.quotePath=false', 'status', '--porcelain=v1', '-uall'],
      {
        cwd: workspaceFolder,
        timeout: 3500,
        maxBuffer: 2 * 1024 * 1024
      }
    )
    for (const rawLine of stdout.split(/\r?\n/)) {
      if (!rawLine.trim()) continue
      const status = rawLine.slice(0, 2).trim() || 'M'
      let filePath = rawLine.slice(3).trim()
      if (filePath.includes(' -> ')) {
        filePath = filePath.split(' -> ').pop()!.trim()
      }
      if (filePath.startsWith('"') && filePath.endsWith('"')) {
        filePath = filePath.slice(1, -1)
      }
      changedFiles.push({ status, path: filePath })
    }
  } catch {
    // ignore
  }

  return { isRepo: true, branch, changedFiles }
}

export async function getGitFileDiff(
  workspaceFolder: string,
  relPath: string
): Promise<string> {
  // Validate path stays inside workspace
  const fullPath = assertInsideWorkspace(workspaceFolder, path.join(workspaceFolder, relPath))
  const safeRel = path.relative(workspaceFolder, fullPath).replace(/\\/g, '/')

  try {
    const { stdout } = await execFileAsync(
      'git',
      ['-c', 'core.quotePath=false', 'diff', '--', safeRel],
      {
        cwd: workspaceFolder,
        timeout: 3500,
        maxBuffer: 2 * 1024 * 1024
      }
    )
    if (stdout.trim()) return stdout

    const { stdout: staged } = await execFileAsync(
      'git',
      ['-c', 'core.quotePath=false', 'diff', '--cached', '--', safeRel],
      {
        cwd: workspaceFolder,
        timeout: 3500,
        maxBuffer: 2 * 1024 * 1024
      }
    )
    if (staged.trim()) return staged

    // For untracked file, preview its content as added lines
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      const read = readWorkspaceFile(workspaceFolder, fullPath)
      if (read.kind === 'markdown' || read.kind === 'text') {
        const lines = (read.content ?? '').split('\n').slice(0, 400)
        return `--- /dev/null\n+++ b/${safeRel}\n@@ -0,0 +1,${lines.length} @@\n${lines
          .map((l) => `+${l}`)
          .join('\n')}`
      }
      return `（未跟踪的非文本文件：${safeRel}）`
    }
    return '（当前文件无文本差异）'
  } catch (err) {
    return err instanceof Error ? err.message : '读取差异失败'
  }
}
