import fs from 'fs'
import http from 'http'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LocalPreviewServer } from '../src/main/localPreviewServer'

function httpGetRaw(
  port: number,
  reqPath: string,
  headers: Record<string, string> = {}
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: reqPath,
        method: 'GET',
        headers: {
          Host: `127.0.0.1:${port}`,
          ...headers
        }
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => chunks.push(chunk))
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks)
          })
        })
      }
    )
    req.on('error', reject)
    req.end()
  })
}

describe('main/LocalPreviewServer', () => {
  let tmpRoot = ''
  let server: LocalPreviewServer | null = null

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'workhome-preview-test-'))
    fs.writeFileSync(path.join(tmpRoot, 'index.html'), '<h1>Hello</h1>', 'utf8')
    fs.writeFileSync(path.join(tmpRoot, 'style.css'), 'body { color: red; }', 'utf8')
    fs.writeFileSync(path.join(tmpRoot, 'pixel.png'), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    fs.writeFileSync(path.join(tmpRoot, '.env'), 'SECRET=1234', 'utf8')
    fs.mkdirSync(path.join(tmpRoot, '.git'), { recursive: true })
    fs.writeFileSync(path.join(tmpRoot, '.git', 'config'), '[core]', 'utf8')
    fs.mkdirSync(path.join(tmpRoot, '.workbench'), { recursive: true })
    fs.writeFileSync(path.join(tmpRoot, '.workbench', 'state.json'), '{}', 'utf8')
    fs.writeFileSync(path.join(tmpRoot, 'script.ps1'), 'Write-Host 1', 'utf8')

    server = new LocalPreviewServer(() => tmpRoot)
  })

  afterEach(() => {
    server?.close()
    server = null
    if (tmpRoot && fs.existsSync(tmpRoot)) {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    }
  })

  it('serves allowed static files (HTML, CSS, PNG) when given a valid session token URL', async () => {
    const htmlUrl = new URL(await server!.getPreviewUrlForPath(path.join(tmpRoot, 'index.html')))
    const token = htmlUrl.pathname.split('/')[1]
    expect(token).toMatch(/^[0-9a-f]{32}$/)

    const port = Number(htmlUrl.port)
    const htmlRes = await httpGetRaw(port, htmlUrl.pathname)
    expect(htmlRes.status).toBe(200)
    expect(htmlRes.headers['content-type']).toContain('text/html')
    expect(htmlRes.body.toString('utf8')).toBe('<h1>Hello</h1>')

    const cssUrl = new URL(await server!.getPreviewUrlForPath(path.join(tmpRoot, 'style.css')))
    const cssRes = await httpGetRaw(port, cssUrl.pathname)
    expect(cssRes.status).toBe(200)
    expect(cssRes.headers['content-type']).toContain('text/css')
    expect(cssRes.body.toString('utf8')).toBe('body { color: red; }')

    const pngUrl = new URL(await server!.getPreviewUrlForPath(path.join(tmpRoot, 'pixel.png')))
    const pngRes = await httpGetRaw(port, pngUrl.pathname)
    expect(pngRes.status).toBe(200)
    expect(pngRes.headers['content-type']).toBe('image/png')
    expect(pngRes.body).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  })

  it('returns 403 for missing or wrong session token', async () => {
    const validUrl = new URL(await server!.getPreviewUrlForPath(path.join(tmpRoot, 'index.html')))
    const port = Number(validUrl.port)

    const noToken = await httpGetRaw(port, '/index.html')
    expect(noToken.status).toBe(403)

    const wrongToken = await httpGetRaw(port, `/${'0'.repeat(32)}/index.html`)
    expect(wrongToken.status).toBe(403)

    const rootOnly = await httpGetRaw(port, '/')
    expect(rootOnly.status).toBe(403)
  })

  it('returns 403 for dotfiles and internal directories (.env, .git, .workbench)', async () => {
    const validUrl = new URL(await server!.getPreviewUrlForPath(path.join(tmpRoot, 'index.html')))
    const token = validUrl.pathname.split('/')[1]
    const port = Number(validUrl.port)

    const envRes = await httpGetRaw(port, `/${token}/.env`)
    expect(envRes.status).toBe(403)

    const gitRes = await httpGetRaw(port, `/${token}/.git/config`)
    expect(gitRes.status).toBe(403)

    const wbRes = await httpGetRaw(port, `/${token}/.workbench/state.json`)
    expect(wbRes.status).toBe(403)
  })

  it('returns 403 for path traversal attempts and unlisted file extensions', async () => {
    const validUrl = new URL(await server!.getPreviewUrlForPath(path.join(tmpRoot, 'index.html')))
    const token = validUrl.pathname.split('/')[1]
    const port = Number(validUrl.port)

    const traversalRaw = await httpGetRaw(port, `/${token}/../index.html`)
    expect(traversalRaw.status).toBe(403)

    const traversalEncoded = await httpGetRaw(port, `/${token}/%2e%2e/index.html`)
    expect(traversalEncoded.status).toBe(403)

    const unlistedExt = await httpGetRaw(port, `/${token}/script.ps1`)
    expect(unlistedExt.status).toBe(403)
  })

  it('returns 403 for untrusted Host headers (DNS rebinding guard) and rejects escaping getPreviewUrlForPath', async () => {
    const validUrl = new URL(await server!.getPreviewUrlForPath(path.join(tmpRoot, 'index.html')))
    const port = Number(validUrl.port)

    const rebindRes = await httpGetRaw(port, validUrl.pathname, { Host: `evil.com:${port}` })
    expect(rebindRes.status).toBe(403)

    await expect(
      server!.getPreviewUrlForPath(path.join(tmpRoot, '..', 'outside.html'))
    ).rejects.toThrow('Path escapes the current workspace')
  })
})
