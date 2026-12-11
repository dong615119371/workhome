import crypto from 'crypto'
import fs from 'fs'
import http from 'http'
import path from 'path'
import { assertInsideWorkspace } from './fs/pathGuard'

const MIME_MAP: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.wasm': 'application/wasm'
}

export class LocalPreviewServer {
  private server: http.Server | null = null
  private port = 0
  private readonly token: string
  private getRoot: () => string

  constructor(getRoot: () => string) {
    this.getRoot = getRoot
    this.token = crypto.randomBytes(16).toString('hex')
  }

  async ensureStarted(): Promise<number> {
    if (this.server && this.port > 0) return this.port

    return new Promise<number>((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        this.handleRequest(req, res)
      })
      srv.once('error', reject)
      srv.listen(0, '127.0.0.1', () => {
        const addr = srv.address()
        if (addr && typeof addr === 'object') {
          this.server = srv
          this.port = addr.port
          resolve(this.port)
        } else {
          reject(new Error('Unable to acquire a local preview port'))
        }
      })
    })
  }

  private isAllowedHost(hostHeader: string | undefined): boolean {
    if (!hostHeader || this.port <= 0) return false
    const host = hostHeader.trim().toLowerCase()
    return host === `127.0.0.1:${this.port}` || host === `localhost:${this.port}`
  }

  private isValidToken(candidate: string): boolean {
    const expectedBuf = Buffer.from(this.token, 'utf8')
    const actualBuf = Buffer.from(candidate, 'utf8')
    if (actualBuf.length !== expectedBuf.length) return false
    return crypto.timingSafeEqual(actualBuf, expectedBuf)
  }

  private handleRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
    if (!this.isAllowedHost(req.headers.host)) {
      res.writeHead(403)
      res.end('Forbidden')
      return
    }

    const root = path.resolve(this.getRoot())
    if (!root || !fs.existsSync(root)) {
      res.writeHead(404)
      res.end('Workspace not ready')
      return
    }

    const rawUrl = (req.url || '/').split('?')[0]
    let decoded = '/'
    try {
      decoded = decodeURIComponent(rawUrl)
    } catch {
      res.writeHead(400)
      res.end('Bad URL')
      return
    }

    if (!decoded.startsWith('/')) {
      res.writeHead(403)
      res.end('Forbidden')
      return
    }

    const afterLeadingSlash = decoded.slice(1)
    const tokenEndIdx = afterLeadingSlash.indexOf('/')
    if (tokenEndIdx === -1) {
      res.writeHead(403)
      res.end('Forbidden')
      return
    }

    const candidateToken = afterLeadingSlash.slice(0, tokenEndIdx)
    if (!this.isValidToken(candidateToken)) {
      res.writeHead(403)
      res.end('Forbidden')
      return
    }

    const rel = afterLeadingSlash.slice(tokenEndIdx + 1)
    const segments = rel.split(/[/\\]+/).filter((seg) => seg.length > 0)
    if (segments.some((seg) => seg.startsWith('.'))) {
      res.writeHead(403)
      res.end('Forbidden')
      return
    }

    let target: string
    try {
      target = assertInsideWorkspace(root, path.resolve(root, rel))
    } catch {
      res.writeHead(403)
      res.end('Forbidden')
      return
    }

    try {
      if (!fs.existsSync(target)) {
        res.writeHead(404)
        res.end('Not found')
        return
      }
      const stat = fs.statSync(target)
      if (stat.isDirectory()) {
        const indexPath = assertInsideWorkspace(root, path.join(target, 'index.html'))
        if (fs.existsSync(indexPath) && fs.statSync(indexPath).isFile()) {
          target = indexPath
        } else {
          res.writeHead(404)
          res.end('No index.html in directory')
          return
        }
      }

      const ext = path.extname(target).toLowerCase()
      if (!Object.prototype.hasOwnProperty.call(MIME_MAP, ext)) {
        res.writeHead(403)
        res.end('Forbidden')
        return
      }
      const mime = MIME_MAP[ext]
      res.writeHead(200, {
        'Content-Type': mime,
        'Cache-Control': 'no-store'
      })
      fs.createReadStream(target).pipe(res)
    } catch {
      res.writeHead(500)
      res.end('Internal server error')
    }
  }

  async getPreviewUrlForPath(targetPath: string): Promise<string> {
    const port = await this.ensureStarted()
    const root = path.resolve(this.getRoot())
    const resolved = assertInsideWorkspace(root, targetPath)

    let finalPath = resolved
    if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
      const idx = assertInsideWorkspace(root, path.join(resolved, 'index.html'))
      if (!fs.existsSync(idx)) {
        throw new Error('No index.html found in this directory')
      }
      finalPath = idx
    }

    const rel = path.relative(root, finalPath).replace(/\\/g, '/')
    const encodedPath = rel
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/')
    return `http://127.0.0.1:${port}/${this.token}/${encodedPath}`
  }

  close(): void {
    if (this.server) {
      try {
        this.server.close()
      } catch {
        // ignore
      }
      this.server = null
      this.port = 0
    }
  }
}
