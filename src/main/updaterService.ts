import { app, net, shell } from 'electron'
import { spawn } from 'child_process'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import pkg from '../../package.json'
import type {
  AppMetaInfo,
  UpdateApplyResult,
  UpdateCheckResult,
  UpdateDownloadProgressEvent,
  UpdateReleaseInfo
} from '@shared/types'
import {
  buildUpdateCheckFromRelease,
  extractAssetSha256,
  isTrustedReleaseAssetUrl,
  parseGithubExpandedAssetsHtml,
  parseGithubRepoSlug,
  parseGithubWebLatestJson,
  type GithubReleaseAssetRaw,
  type GithubReleaseRaw
} from '@shared/updater'
import { assertInsideWorkspace, sanitizeEntryName } from './fs'

const CHECK_TIMEOUT_MS = 12_000
const DOWNLOAD_TIMEOUT_MS = 180_000
const MAX_UPDATE_BYTES = 300 * 1024 * 1024
const MAX_DOWNLOAD_REDIRECTS = 8

function escapePsSingleQuoted(value: string): string {
  return value.replace(/'/g, "''")
}

export class UpdaterService {
  private downloading = false
  private lastCheckedSha256 = new Map<string, string>()

  private recordAssetDigests(assets?: GithubReleaseAssetRaw[]): void {
    if (!Array.isArray(assets)) return
    for (const asset of assets) {
      const url = typeof asset?.browser_download_url === 'string' ? asset.browser_download_url : ''
      const sha256 = extractAssetSha256(asset)
      if (url && sha256) {
        this.lastCheckedSha256.set(url, sha256)
      }
    }
  }

  resolveRepoSlug(): string {
    const envSlug = parseGithubRepoSlug(process.env.WORKHOME_UPDATE_REPO)
    if (envSlug) return envSlug
    const pkgSlug = parseGithubRepoSlug(
      (pkg as { repository?: string | { url?: string } }).repository
    )
    return pkgSlug ?? 'dong615119371/workhome'
  }

  getAppMeta(): AppMetaInfo {
    return {
      name: 'Workhome',
      version: pkg.version,
      repoSlug: this.resolveRepoSlug(),
      isPackaged: app.isPackaged,
      platform: process.platform,
      arch: process.arch
    }
  }

  getUpdatesDir(): string {
    return path.join(app.getPath('userData'), 'updates')
  }

  private async fetchLatestReleaseViaWeb(
    meta: AppMetaInfo,
    checkedAt: number
  ): Promise<UpdateCheckResult> {
    const latestUrl = `https://github.com/${meta.repoSlug}/releases/latest`
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS)

    let release: GithubReleaseRaw | null = null
    try {
      const res = await net.fetch(latestUrl, {
        headers: {
          Accept: 'application/json',
          'User-Agent': `Workhome/${meta.version}`
        },
        signal: controller.signal
      })

      if (res.status === 404) {
        return {
          status: 'no-release',
          currentVersion: meta.version,
          repoSlug: meta.repoSlug,
          checkedAt,
          message: 'This GitHub repository has no published release yet'
        }
      }

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`)
      }

      const redirectedToReleasesList = /\/releases\/?(?:[?#].*)?$/i.test(res.url || '')
      const rawText = await res.text()
      let parsedJson: unknown
      try {
        parsedJson = JSON.parse(rawText)
      } catch {
        if (redirectedToReleasesList) {
          return {
            status: 'no-release',
            currentVersion: meta.version,
            repoSlug: meta.repoSlug,
            checkedAt,
            message: 'This GitHub repository has no published release yet'
          }
        }
        throw new Error('Unexpected non-JSON response from GitHub web')
      }

      release = parseGithubWebLatestJson(parsedJson, meta.repoSlug)
      if (!release || !release.tag_name) {
        if (redirectedToReleasesList) {
          return {
            status: 'no-release',
            currentVersion: meta.version,
            repoSlug: meta.repoSlug,
            checkedAt,
            message: 'This GitHub repository has no published release yet'
          }
        }
        throw new Error('Unexpected GitHub web release payload (missing tag_name)')
      }
    } finally {
      clearTimeout(timer)
    }

    const tagName = release.tag_name!
    const assetsUrl = `https://github.com/${meta.repoSlug}/releases/expanded_assets/${encodeURIComponent(tagName)}`
    const assetsController = new AbortController()
    const assetsTimer = setTimeout(() => assetsController.abort(), CHECK_TIMEOUT_MS)
    try {
      const assetsRes = await net.fetch(assetsUrl, {
        headers: {
          Accept: 'text/html',
          'User-Agent': `Workhome/${meta.version}`
        },
        signal: assetsController.signal
      })
      if (assetsRes.ok) {
        const html = await assetsRes.text()
        const assets = parseGithubExpandedAssetsHtml(html, meta.repoSlug, tagName)
        if (assets.length > 0) {
          release = { ...release, assets }
        }
      }
    } catch {
      // Best-effort: still return the release with assets: [] so the user can open the release page
    } finally {
      clearTimeout(assetsTimer)
    }

    this.recordAssetDigests(release.assets)
    return buildUpdateCheckFromRelease(
      release,
      meta.version,
      meta.repoSlug,
      meta.platform,
      meta.arch,
      checkedAt
    )
  }

  async checkForUpdates(): Promise<UpdateCheckResult> {
    const meta = this.getAppMeta()
    const checkedAt = Date.now()
    const apiUrl = `https://api.github.com/repos/${meta.repoSlug}/releases/latest`

    let primaryError = ''
    let wasRateLimited = false

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS)

    try {
      const res = await net.fetch(apiUrl, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `Workhome/${meta.version}`
        },
        signal: controller.signal
      })

      if (res.status === 404) {
        return {
          status: 'no-release',
          currentVersion: meta.version,
          repoSlug: meta.repoSlug,
          checkedAt,
          message: 'This GitHub repository has no published release yet'
        }
      }

      if (res.ok) {
        const raw = (await res.json()) as GithubReleaseRaw
        this.recordAssetDigests(raw.assets)
        return buildUpdateCheckFromRelease(
          raw,
          meta.version,
          meta.repoSlug,
          meta.platform,
          meta.arch,
          checkedAt
        )
      }

      if (res.status === 403 || res.status === 429) {
        wasRateLimited = true
        primaryError = 'GitHub API rate limit hit'
      } else {
        primaryError = `Update check failed (HTTP ${res.status})`
      }
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError'
      primaryError = isAbort
        ? 'Timed out connecting to GitHub — check your network or proxy settings'
        : `Update check failed: ${err instanceof Error ? err.message : String(err)}`
    } finally {
      clearTimeout(timer)
    }

    try {
      return await this.fetchLatestReleaseViaWeb(meta, checkedAt)
    } catch (fallbackErr) {
      const isAbort = fallbackErr instanceof Error && fallbackErr.name === 'AbortError'
      const fallbackDetail = isAbort
        ? 'timed out'
        : fallbackErr instanceof Error
          ? fallbackErr.message
          : String(fallbackErr)

      return {
        status: 'error',
        currentVersion: meta.version,
        repoSlug: meta.repoSlug,
        checkedAt,
        message: wasRateLimited
          ? `GitHub API rate limit hit and web fallback failed (${fallbackDetail}) — retry later or open the release page directly`
          : `${primaryError} (web fallback failed: ${fallbackDetail})`
      }
    }
  }

  private async fetchTrustedAssetResponse(
    initialUrl: string,
    repoSlug: string,
    signal: AbortSignal
  ): Promise<Response> {
    let currentUrl = initialUrl
    for (let hop = 0; hop <= MAX_DOWNLOAD_REDIRECTS; hop += 1) {
      if (!isTrustedReleaseAssetUrl(currentUrl, repoSlug)) {
        throw new Error('Untrusted update asset URL — download aborted')
      }

      const res = await net.fetch(currentUrl, {
        headers: { 'User-Agent': `Workhome/${pkg.version}` },
        redirect: 'manual',
        signal
      })

      if (res.url && !isTrustedReleaseAssetUrl(res.url, repoSlug)) {
        throw new Error('Update download redirected to an untrusted host')
      }

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers?.get('location')
        if (!location) {
          throw new Error(`Download redirect missing Location header (HTTP ${res.status})`)
        }
        const nextUrl = new URL(location, currentUrl).toString()
        if (!isTrustedReleaseAssetUrl(nextUrl, repoSlug)) {
          throw new Error('Update download redirected to an untrusted host')
        }
        currentUrl = nextUrl
        continue
      }

      return res
    }

    throw new Error('Too many redirects while downloading update')
  }

  async downloadUpdate(
    release: UpdateReleaseInfo,
    onProgress: (event: UpdateDownloadProgressEvent) => void
  ): Promise<UpdateDownloadProgressEvent> {
    if (this.downloading) {
      throw new Error('An update download is already in progress')
    }
    const repoSlug = this.resolveRepoSlug()
    if (!release.assetUrl || !isTrustedReleaseAssetUrl(release.assetUrl, repoSlug)) {
      throw new Error(
        'This release has no trusted HTTPS installer asset — download it manually from the release page'
      )
    }

    const expectedSha256 = this.lastCheckedSha256.get(release.assetUrl) ?? null
    const updatesDir = this.getUpdatesDir()
    fs.mkdirSync(updatesDir, { recursive: true })

    const safeName =
      sanitizeEntryName(release.assetName || `Workhome-${release.version}.zip`) ||
      `Workhome-${release.version}.zip`
    const targetPath = assertInsideWorkspace(updatesDir, path.join(updatesDir, safeName))
    const tmpPath = `${targetPath}.${process.pid}.download`

    this.downloading = true
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS)

    try {
      const res = await this.fetchTrustedAssetResponse(release.assetUrl, repoSlug, controller.signal)
      if (!res.ok || !res.body) {
        throw new Error(`Download failed (HTTP ${res.status})`)
      }

      const headerLen = Number(res.headers.get('content-length') || '0')
      if (Number.isFinite(headerLen) && headerLen > MAX_UPDATE_BYTES) {
        throw new Error('Update package exceeds maximum allowed size (300 MB)')
      }

      const totalBytes = headerLen > 0 ? headerLen : release.assetSize || 0
      const outStream = fs.createWriteStream(tmpPath)
      const reader = res.body.getReader()
      const hash = expectedSha256 ? crypto.createHash('sha256') : null
      let receivedBytes = 0
      let lastEmitAt = 0

      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          if (value && value.byteLength > 0) {
            receivedBytes += value.byteLength
            if (receivedBytes > MAX_UPDATE_BYTES) {
              controller.abort()
              throw new Error('Update package exceeds maximum allowed size (300 MB)')
            }
            const buf = Buffer.from(value)
            hash?.update(buf)
            if (!outStream.write(buf)) {
              await new Promise<void>((resolve) => outStream.once('drain', resolve))
            }
            const now = Date.now()
            if (now - lastEmitAt >= 120) {
              lastEmitAt = now
              const percent =
                totalBytes > 0 ? Math.min(99, Math.round((receivedBytes / totalBytes) * 100)) : 0
              onProgress({
                status: 'downloading',
                version: release.version,
                receivedBytes,
                totalBytes,
                percent
              })
            }
          }
        }
      } finally {
        await new Promise<void>((resolve, reject) => {
          outStream.end((err?: Error | null) => (err ? reject(err) : resolve()))
        })
      }

      if (receivedBytes <= 0) {
        throw new Error('Downloaded file is empty — please retry')
      }

      if (hash && expectedSha256) {
        const actualSha256 = hash.digest('hex').toLowerCase()
        if (actualSha256 !== expectedSha256) {
          throw new Error(
            'Update package SHA-256 checksum mismatch — file may be corrupted or tampered'
          )
        }
      }

      fs.renameSync(tmpPath, targetPath)
      const doneEvent: UpdateDownloadProgressEvent = {
        status: 'downloaded',
        version: release.version,
        receivedBytes,
        totalBytes: totalBytes || receivedBytes,
        percent: 100,
        filePath: targetPath
      }
      onProgress(doneEvent)
      return doneEvent
    } catch (err) {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath)
      } catch {
        // Ignore cleanup failure
      }
      const message =
        err instanceof Error && err.name === 'AbortError'
          ? 'Download timed out — check your network and retry'
          : err instanceof Error
            ? err.message
            : 'Failed to download the update'
      const errEvent: UpdateDownloadProgressEvent = {
        status: 'error',
        version: release.version,
        receivedBytes: 0,
        totalBytes: release.assetSize || 0,
        percent: 0,
        message
      }
      onProgress(errEvent)
      return errEvent
    } finally {
      clearTimeout(timer)
      this.downloading = false
    }
  }

  revealDownloadedUpdate(filePath: string): void {
    const safePath = assertInsideWorkspace(this.getUpdatesDir(), filePath)
    if (!fs.existsSync(safePath)) {
      throw new Error('Update package not found — download it again')
    }
    shell.showItemInFolder(safePath)
  }

  applyDownloadedUpdate(filePath: string): UpdateApplyResult {
    const updatesDir = this.getUpdatesDir()
    const safePath = assertInsideWorkspace(updatesDir, filePath)
    if (!fs.existsSync(safePath)) {
      throw new Error('Update package not found — download it again')
    }

    // Never overwrite project source in dev mode; only auto-extract in packaged Windows portable builds
    if (
      !app.isPackaged ||
      process.platform !== 'win32' ||
      !safePath.toLowerCase().endsWith('.zip')
    ) {
      shell.showItemInFolder(safePath)
      return {
        ok: true,
        mode: 'revealed',
        message: 'Update package revealed in File Explorer — extract it over the portable app folder to finish'
      }
    }

    const appDir = path.dirname(process.execPath)
    const exePath = process.execPath
    const stagingDir = path.join(updatesDir, `stage-${Date.now()}`)
    const scriptPath = path.join(updatesDir, 'apply-update.ps1')

    const psScript = [
      `$ErrorActionPreference = 'Stop'`,
      `$pidToWait = ${process.pid}`,
      `$zipPath = '${escapePsSingleQuoted(safePath)}'`,
      `$staging = '${escapePsSingleQuoted(stagingDir)}'`,
      `$appDir = '${escapePsSingleQuoted(appDir)}'`,
      `$exePath = '${escapePsSingleQuoted(exePath)}'`,
      `for ($i = 0; $i -lt 60; $i++) {`,
      `  if (-not (Get-Process -Id $pidToWait -ErrorAction SilentlyContinue)) { break }`,
      `  Start-Sleep -Milliseconds 500`,
      `}`,
      `if (Test-Path -LiteralPath $staging) { Remove-Item -LiteralPath $staging -Recurse -Force }`,
      `Add-Type -AssemblyName System.IO.Compression.FileSystem`,
      `$zip = [System.IO.Compression.ZipFile]::OpenRead($zipPath)`,
      `try {`,
      `  foreach ($entry in $zip.Entries) {`,
      `    $entryName = $entry.FullName`,
      `    if ($entryName -match '(^|[\\\\/])\\.\\.([\\\\/]|$)' -or $entryName.StartsWith('/') -or $entryName.StartsWith('\\') -or $entryName -match '^[A-Za-z]:') {`,
      `      throw "Unsafe zip entry path detected: $entryName"`,
      `    }`,
      `  }`,
      `} finally {`,
      `  $zip.Dispose()`,
      `}`,
      `Expand-Archive -LiteralPath $zipPath -DestinationPath $staging -Force`,
      `$entries = Get-ChildItem -LiteralPath $staging`,
      `$sourceRoot = $staging`,
      `if ($entries.Count -eq 1 -and $entries[0].PSIsContainer) {`,
      `  $sourceRoot = $entries[0].FullName`,
      `}`,
      `Copy-Item -Path (Join-Path $sourceRoot '*') -Destination $appDir -Recurse -Force`,
      `Start-Process -FilePath $exePath`,
      `Remove-Item -LiteralPath $staging -Recurse -Force -ErrorAction SilentlyContinue`,
      ``
    ].join('\r\n')

    // UTF-8 with BOM ensures Windows PowerShell 5.1 parses Chinese paths accurately
    fs.writeFileSync(scriptPath, '\uFEFF' + psScript, 'utf8')

    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath],
      {
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      }
    )

    let spawnFailed = false
    let quitScheduled = false
    child.on('error', () => {
      spawnFailed = true
    })
    child.on('spawn', () => {
      if (spawnFailed || quitScheduled) return
      quitScheduled = true
      child.unref()
      setTimeout(() => {
        app.quit()
      }, 250)
    })

    return {
      ok: true,
      mode: 'restarting',
      message: 'Exiting to install the new version — Workhome will restart shortly'
    }
  }
}
