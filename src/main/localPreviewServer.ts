import fs from 'fs'
import http from 'http'
import path from 'path'

const MIME_MAP: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8'
}

export class LocalPreviewServer {
  private server: http.Server | null = null
  private port = 0
  private getRoot: () => string

  constructor(getRoot: () => string) {
    this.getRoot = getRoot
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

  private handleRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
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

    const rel = decoded.replace(/^\/+/, '')
    let target = path.resolve(root, rel)

    // Strict workspace boundary check
    const rootLower = root.toLowerCase()
    const targetLower = target.toLowerCase()
    if (targetLower !== rootLower && !targetLower.startsWith(rootLower + path.sep)) {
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
        const indexPath = path.join(target, 'index.html')
        if (fs.existsSync(indexPath) && fs.statSync(indexPath).isFile()) {
          target = indexPath
        } else {
          res.writeHead(404)
          res.end('No index.html in directory')
          return
        }
      }

      const ext = path.extname(target).toLowerCase()
      const mime = MIME_MAP[ext] ?? 'application/octet-stream'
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
    const resolved = path.resolve(targetPath)
    const rootLower = root.toLowerCase()
    const resolvedLower = resolved.toLowerCase()
    if (resolvedLower !== rootLower && !resolvedLower.startsWith(rootLower + path.sep)) {
      throw new Error('Path escapes the current workspace')
    }

    let finalPath = resolved
    if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
      const idx = path.join(resolved, 'index.html')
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
    return `http://127.0.0.1:${port}/${encodedPath}`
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
