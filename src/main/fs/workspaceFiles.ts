import fs from 'fs'
import path from 'path'
import type { WorkspaceFileContent, WorkspaceFileEntry } from '@shared/types'
import { assertInsideWorkspace, atomicWriteFileSync, sanitizeEntryName } from './pathGuard'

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

export function createWorkspaceFile(
  workspaceFolder: string,
  parentDir: string | undefined,
  name: string
): WorkspaceFileEntry {
  const dir = assertInsideWorkspace(workspaceFolder, parentDir || workspaceFolder)
  const cleanName = sanitizeEntryName(name)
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
  const cleanName = sanitizeEntryName(name)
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
  const cleanName = sanitizeEntryName(newName)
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
