import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import type { SavedAssetResult, WorkspaceFileContent, WorkspaceFileEntry } from '@shared/types'
import { isImageFilePath } from '@shared/types'
import { assertInsideWorkspace, atomicWriteFileSync, sanitizeEntryName } from './pathGuard'
import { ensureWorkbenchGitignore } from './sessionState'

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
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif'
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

/**
 * Read an image file anywhere on disk as a data URL for preview purposes.
 *
 * This intentionally bypasses the workspace path guard (users link images
 * from outside the workspace), but is strictly read-only, image-extension
 * gated, and capped at 8 MB to avoid OOM-ing the renderer.
 */
export function readExternalImageDataUrl(
  targetPath: string
): { dataUrl: string; size: number } | null {
  if (typeof targetPath !== 'string') return null
  const trimmed = targetPath.trim()
  if (!trimmed) return null
  const baseSegment = trimmed.split(/[\\/]/).pop() ?? ''
  if (baseSegment.includes(':') || /[. ]$/.test(baseSegment)) return null

  let fd: number | null = null
  try {
    // Resolve symlinks/junctions FIRST so `x.png -> secret.txt` cannot bypass the image gate.
    const realPath = fs.realpathSync(trimmed)
    if (!isImageFilePath(realPath)) return null
    const ext = path.extname(realPath).toLowerCase()
    const mime = IMAGE_MIME[ext]
    if (!mime) return null

    const MAX_IMAGE_BYTES = 8 * 1024 * 1024
    fd = fs.openSync(realPath, 'r')
    const stat = fs.fstatSync(fd)
    if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_IMAGE_BYTES) return null

    const buf = Buffer.allocUnsafe(stat.size)
    let offset = 0
    while (offset < stat.size) {
      const read = fs.readSync(fd, buf, offset, stat.size - offset, offset)
      if (read <= 0) break
      offset += read
    }
    if (offset === 0) return null
    const finalBuf = offset === stat.size ? buf : buf.subarray(0, offset)
    return { dataUrl: `data:${mime};base64,${finalBuf.toString('base64')}`, size: offset }
  } catch {
    return null
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd)
      } catch {
        // ignore
      }
    }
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

const PASTED_IMAGE_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/bmp': '.bmp'
}

const MAX_PASTED_IMAGE_BYTES = 16 * 1024 * 1024

export function savePastedImageToAssets(
  workspaceFolder: string,
  base64Data: string,
  mimeType: string
): SavedAssetResult {
  const normalizedMime = typeof mimeType === 'string' ? mimeType.trim().toLowerCase().split(';')[0].trim() : ''
  const ext = PASTED_IMAGE_EXT[normalizedMime]
  if (!ext) {
    throw new Error(`Unsupported image MIME type: ${mimeType || '(empty)'}`)
  }

  const trimmed = typeof base64Data === 'string' ? base64Data.trim() : ''
  const rawBase64 = trimmed.replace(/^data:[^;]*;base64,/i, '').replace(/\s+/g, '')
  if (!rawBase64) {
    throw new Error('Pasted image data is empty')
  }

  const buf = Buffer.from(rawBase64, 'base64')
  if (buf.length === 0) {
    throw new Error('Pasted image data is empty')
  }
  if (buf.length > MAX_PASTED_IMAGE_BYTES) {
    throw new Error(`Pasted image exceeds 16 MB limit (${buf.length} bytes)`)
  }

  const assetsDir = assertInsideWorkspace(
    workspaceFolder,
    path.join(workspaceFolder, '.workbench', 'assets')
  )
  fs.mkdirSync(assetsDir, { recursive: true })
  ensureWorkbenchGitignore(workspaceFolder)

  const now = new Date()
  const pad2 = (n: number): string => String(n).padStart(2, '0')
  const stamp =
    `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-` +
    `${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`

  let fullPath = ''
  for (let attempt = 0; attempt < 32; attempt++) {
    const hex = crypto.randomBytes(6).toString('hex')
    const fileName = `paste-${stamp}-${hex}${ext}`
    const candidate = assertInsideWorkspace(workspaceFolder, path.join(assetsDir, fileName))
    try {
      fs.writeFileSync(candidate, buf, { flag: 'wx' })
      fullPath = candidate
      break
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'EEXIST') continue
      throw err
    }
  }
  if (!fullPath) {
    throw new Error('Failed to allocate unique filename for pasted image')
  }

  return {
    fullPath,
    relPath: path.relative(workspaceFolder, fullPath).replace(/\\/g, '/'),
    mimeType: normalizedMime,
    size: buf.length
  }
}
