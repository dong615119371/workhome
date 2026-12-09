import type { UpdateCheckResult, UpdateReleaseInfo } from './types'

export interface GithubReleaseAssetRaw {
  name?: string
  browser_download_url?: string
  size?: number
}

export interface GithubReleaseRaw {
  tag_name?: string
  name?: string
  body?: string
  html_url?: string
  published_at?: string
  draft?: boolean
  prerelease?: boolean
  assets?: GithubReleaseAssetRaw[]
}

interface ParsedSemver {
  major: number
  minor: number
  patch: number
  prerelease: string[]
}

export function normalizeVersionString(raw: string): string {
  return raw.trim().replace(/^[vV]/, '')
}

function parseSemver(raw: string): ParsedSemver | null {
  const clean = normalizeVersionString(raw)
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(clean)
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : []
  }
}

/**
 * Compares two semver strings (with optional leading `v`).
 * Returns 1 if a > b, -1 if a < b, 0 if equal or unparseable tie.
 */
export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const pa = parseSemver(a)
  const pb = parseSemver(b)
  if (!pa || !pb) {
    const na = normalizeVersionString(a)
    const nb = normalizeVersionString(b)
    if (na === nb) return 0
    return na > nb ? 1 : -1
  }
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1

  // Stable release > prerelease of same major.minor.patch
  const aHasPre = pa.prerelease.length > 0
  const bHasPre = pb.prerelease.length > 0
  if (!aHasPre && !bHasPre) return 0
  if (!aHasPre && bHasPre) return 1
  if (aHasPre && !bHasPre) return -1

  const len = Math.max(pa.prerelease.length, pb.prerelease.length)
  for (let i = 0; i < len; i += 1) {
    const sa = pa.prerelease[i]
    const sb = pb.prerelease[i]
    if (sa === undefined) return -1
    if (sb === undefined) return 1
    const aNum = /^\d+$/.test(sa) ? Number(sa) : null
    const bNum = /^\d+$/.test(sb) ? Number(sb) : null
    if (aNum !== null && bNum !== null) {
      if (aNum !== bNum) return aNum > bNum ? 1 : -1
    } else if (aNum !== null) {
      return -1
    } else if (bNum !== null) {
      return 1
    } else if (sa !== sb) {
      return sa > sb ? 1 : -1
    }
  }
  return 0
}

export function isNewerVersion(latest: string, current: string): boolean {
  return compareSemver(latest, current) > 0
}

export function parseGithubRepoSlug(raw?: string | { url?: string } | null): string | null {
  const str = typeof raw === 'string' ? raw : raw?.url
  if (!str || !str.trim()) return null
  const trimmed = str.trim()

  const direct = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(trimmed)
  if (direct) return `${direct[1]}/${direct[2].replace(/\.git$/i, '')}`

  const urlMatch = /github\.com[:/]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git|\/.*)?$/i.exec(
    trimmed
  )
  if (urlMatch) return `${urlMatch[1]}/${urlMatch[2]}`

  return null
}

/**
 * Selects the best downloadable asset for the current OS & CPU architecture.
 * On Windows, strongly prefers portable `.zip` packages before `.exe` installers.
 */
export function selectReleaseAsset(
  assets: GithubReleaseAssetRaw[] | undefined,
  platform: string,
  arch: string
): { name: string; url: string; size: number } | null {
  if (!Array.isArray(assets) || assets.length === 0) return null
  const valid = assets.filter(
    (a): a is { name: string; browser_download_url: string; size?: number } =>
      typeof a?.name === 'string' &&
      typeof a?.browser_download_url === 'string' &&
      a.browser_download_url.startsWith('https://')
  )
  if (valid.length === 0) return null

  const archLower = arch.toLowerCase()
  const score = (name: string): number => {
    const lower = name.toLowerCase()
    // Skip checksums / blockmaps / debug symbols
    if (
      lower.endsWith('.blockmap') ||
      lower.endsWith('.sha256') ||
      lower.endsWith('.yml') ||
      lower.endsWith('.yaml') ||
      lower.endsWith('.txt')
    ) {
      return -100
    }

    let pts = 0
    if (platform === 'win32') {
      if (lower.endsWith('.zip')) pts += 50
      else if (lower.endsWith('.exe')) pts += 30
      else return -50
      if (lower.includes('win')) pts += 15
      if (lower.includes('portable')) pts += 10
    } else if (platform === 'darwin') {
      if (lower.endsWith('.dmg')) pts += 50
      else if (lower.endsWith('.zip')) pts += 35
      else return -50
      if (lower.includes('mac') || lower.includes('darwin')) pts += 15
    } else {
      if (lower.endsWith('.appimage')) pts += 50
      else if (lower.endsWith('.tar.gz')) pts += 40
      else if (lower.endsWith('.zip')) pts += 30
      else return -50
      if (lower.includes('linux')) pts += 15
    }

    if (lower.includes(archLower)) pts += 12
    else if (archLower === 'x64' && lower.includes('arm64')) pts -= 25
    else if (archLower === 'arm64' && (lower.includes('x64') || lower.includes('ia32'))) pts -= 25

    return pts
  }

  let best: { name: string; url: string; size: number } | null = null
  let bestScore = -1
  for (const item of valid) {
    const s = score(item.name)
    if (s > bestScore) {
      bestScore = s
      best = {
        name: item.name,
        url: item.browser_download_url,
        size: typeof item.size === 'number' ? item.size : 0
      }
    }
  }
  return best
}

export function buildUpdateCheckFromRelease(
  raw: GithubReleaseRaw,
  currentVersion: string,
  repoSlug: string,
  platform: string,
  arch: string,
  checkedAt = Date.now()
): UpdateCheckResult {
  const tagName = (raw.tag_name ?? '').trim()
  if (!tagName) {
    return {
      status: 'no-release',
      currentVersion,
      repoSlug,
      checkedAt,
      message: 'No valid release tag found'
    }
  }

  const version = normalizeVersionString(tagName)
  const asset = selectReleaseAsset(raw.assets, platform, arch)
  const release: UpdateReleaseInfo = {
    version,
    tagName,
    title: (raw.name ?? '').trim() || `Workhome v${version}`,
    notes: (raw.body ?? '').trim(),
    publishedAt: raw.published_at ?? '',
    releaseUrl:
      raw.html_url && raw.html_url.startsWith('https://')
        ? raw.html_url
        : `https://github.com/${repoSlug}/releases/tag/${encodeURIComponent(tagName)}`,
    assetName: asset?.name ?? null,
    assetUrl: asset?.url ?? null,
    assetSize: asset?.size ?? 0
  }

  const hasUpdate = isNewerVersion(version, currentVersion)
  return {
    status: hasUpdate ? 'available' : 'up-to-date',
    currentVersion,
    repoSlug,
    checkedAt,
    release,
    message: hasUpdate ? `New version v${version} available` : `Already up to date (v${currentVersion})`
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
