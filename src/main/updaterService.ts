import { app, net, shell } from 'electron'
import { spawn } from 'child_process'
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
  parseGithubRepoSlug,
  type GithubReleaseRaw
} from '@shared/updater'
import { assertInsideWorkspace, sanitizeEntryName } from './fs'

const CHECK_TIMEOUT_MS = 12_000
const DOWNLOAD_TIMEOUT_MS = 180_000

function escapePsSingleQuoted(value: string): string {
  return value.replace(/'/g, "''")
}

export class UpdaterService {
  private downloading = false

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

  async checkForUpdates(): Promise<UpdateCheckResult> {
    const meta = this.getAppMeta()
    const checkedAt = Date.now()
    const apiUrl = `https://api.github.com/repos/${meta.repoSlug}/releases/latest`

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
          message: '该 GitHub 仓库暂未发布正式 Release'
        }
      }

      if (res.status === 403 || res.status === 429) {
        return {
          status: 'error',
          currentVersion: meta.version,
          repoSlug: meta.repoSlug,
          checkedAt,
          message: 'GitHub API 请求受限，请稍后再试或直接访问 Release 页面'
        }
      }

      if (!res.ok) {
        return {
          status: 'error',
          currentVersion: meta.version,
          repoSlug: meta.repoSlug,
          checkedAt,
          message: `检查更新失败（HTTP ${res.status}）`
        }
      }

      const raw = (await res.json()) as GithubReleaseRaw
      return buildUpdateCheckFromRelease(
        raw,
        meta.version,
        meta.repoSlug,
        meta.platform,
        meta.arch,
        checkedAt
      )
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError'
      return {
        status: 'error',
        currentVersion: meta.version,
        repoSlug: meta.repoSlug,
        checkedAt,
        message: isAbort
          ? '连接 GitHub 超时，请检查网络或系统代理设置'
          : `检查更新失败：${err instanceof Error ? err.message : String(err)}`
      }
    } finally {
      clearTimeout(timer)
    }
  }

  async downloadUpdate(
    release: UpdateReleaseInfo,
    onProgress: (event: UpdateDownloadProgressEvent) => void
  ): Promise<UpdateDownloadProgressEvent> {
    if (this.downloading) {
      throw new Error('已有更新包正在下载中，请稍候')
    }
    if (!release.assetUrl || !release.assetUrl.startsWith('https://')) {
      throw new Error('当前 Release 未提供可用的 HTTPS 安装包，请前往网页手动下载')
    }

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
      const res = await net.fetch(release.assetUrl, {
        headers: { 'User-Agent': `Workhome/${pkg.version}` },
        signal: controller.signal
      })
      if (!res.ok || !res.body) {
        throw new Error(`下载失败（HTTP ${res.status}）`)
      }

      const headerLen = Number(res.headers.get('content-length') || '0')
      const totalBytes = headerLen > 0 ? headerLen : release.assetSize || 0
      const outStream = fs.createWriteStream(tmpPath)
      const reader = res.body.getReader()
      let receivedBytes = 0
      let lastEmitAt = 0

      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          if (value && value.byteLength > 0) {
            receivedBytes += value.byteLength
            if (!outStream.write(Buffer.from(value))) {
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
        throw new Error('下载文件为空，请重试')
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
          ? '下载超时，请检查网络后重试'
          : err instanceof Error
            ? err.message
            : '下载更新失败'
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
      throw new Error('更新包文件不存在，请重新下载')
    }
    shell.showItemInFolder(safePath)
  }

  applyDownloadedUpdate(filePath: string): UpdateApplyResult {
    const updatesDir = this.getUpdatesDir()
    const safePath = assertInsideWorkspace(updatesDir, filePath)
    if (!fs.existsSync(safePath)) {
      throw new Error('更新包文件不存在，请重新下载')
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
        message: '已在资源管理器中定位更新包，请解压覆盖便携版目录完成更新'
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
    child.unref()

    setTimeout(() => {
      app.quit()
    }, 250)

    return {
      ok: true,
      mode: 'restarting',
      message: '正在退出并自动替换为新版本，片刻后将重新启动 Workhome'
    }
  }
}
