import fs from 'fs'
import path from 'path'

export function assertInsideWorkspace(workspaceFolder: string, targetPath: string): string {
  const root = path.resolve(workspaceFolder)
  const resolved = path.resolve(targetPath)
  const rootLower = root.toLowerCase()
  const resLower = resolved.toLowerCase()
  const prefix = rootLower.endsWith(path.sep) ? rootLower : rootLower + path.sep
  if (resLower !== rootLower && !resLower.startsWith(prefix)) {
    throw new Error('Path escapes the current workspace')
  }
  return resolved
}

export function atomicWriteFileSync(targetPath: string, content: string): void {
  const dir = path.dirname(targetPath)
  fs.mkdirSync(dir, { recursive: true })
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`
  fs.writeFileSync(tmpPath, content, { encoding: 'utf8' })
  fs.renameSync(tmpPath, targetPath)
}

export function sanitizeCanvasBaseName(name: string): string {
  const trimmed = name.trim().replace(/\.canvas$/i, '')
  const cleaned = trimmed.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim()
  return cleaned || '未命名画布'
}

export function sanitizeEntryName(name: string): string {
  return name.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
}
