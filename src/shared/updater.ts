import type { UpdateCheckResult, UpdateReleaseInfo } from './types'

export interface GithubReleaseAssetRaw {
  name?: string
  browser_download_url?: string
  size?: number
  digest?: string | null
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
 * Extracts a lowercase 64-char SHA-256 hex digest from a GitHub release asset's
 * `digest` field (e.g. `"sha256:abcd..."`), or returns `null` if absent/invalid.
 */
export function extractAssetSha256(asset?: GithubReleaseAssetRaw | null): string | null {
  const raw = typeof asset?.digest === 'string' ? asset.digest.trim() : ''
  const match = /^sha256:([0-9a-f]{64})$/i.exec(raw)
  return match ? match[1].toLowerCase() : null
}

const TRUSTED_CDN_HOSTS = new Set([
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com'
])

/**
 * Validates that a release asset download or redirect URL uses HTTPS without
 * embedded credentials and points only to the configured GitHub repository's
 * release downloads or GitHub's official release asset CDN hosts.
 */
export function isTrustedReleaseAssetUrl(rawUrl: string, repoSlug: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return false
  }

  if (parsed.protocol !== 'https:') return false
  if (parsed.username !== '' || parsed.password !== '') return false

  const host = parsed.hostname.toLowerCase()
  if (TRUSTED_CDN_HOSTS.has(host)) {
    return true
  }

  if (host === 'github.com') {
    const cleanSlug = repoSlug.trim().toLowerCase()
    if (!cleanSlug || !cleanSlug.includes('/')) return false
    const expectedPrefix = `/${cleanSlug}/releases/download/`
    return parsed.pathname.toLowerCase().startsWith(expectedPrefix)
  }

  return false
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

/**
 * Parses the JSON response from `GET https://github.com/<repo>/releases/latest`
 * with `Accept: application/json` into a `GithubReleaseRaw` shape.
 */
export function parseGithubWebLatestJson(raw: unknown, repoSlug: string): GithubReleaseRaw | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const rec = raw as Record<string, unknown>

  const tagName = typeof rec.tag_name === 'string' ? rec.tag_name.trim() : ''
  if (!tagName) return null

  const rawName = typeof rec.name === 'string' ? rec.name.trim() : ''
  const rawTitle = typeof rec.title === 'string' ? rec.title.trim() : ''
  const name = rawName || rawTitle || undefined

  const body = typeof rec.body === 'string' ? rec.body : undefined
  const publishedAt = typeof rec.published_at === 'string' ? rec.published_at.trim() : undefined

  const rawHtmlUrl = typeof rec.html_url === 'string' ? rec.html_url.trim() : ''
  let htmlUrl: string
  if (rawHtmlUrl.startsWith('https://')) {
    htmlUrl = rawHtmlUrl
  } else if (rawHtmlUrl.startsWith('/')) {
    htmlUrl = `https://github.com${rawHtmlUrl}`
  } else {
    htmlUrl = `https://github.com/${repoSlug}/releases/tag/${encodeURIComponent(tagName)}`
  }

  const assets = Array.isArray(rec.assets) ? (rec.assets as GithubReleaseAssetRaw[]) : []

  return {
    tag_name: tagName,
    ...(name ? { name } : {}),
    ...(body !== undefined ? { body } : {}),
    ...(publishedAt ? { published_at: publishedAt } : {}),
    html_url: htmlUrl,
    ...(typeof rec.draft === 'boolean' ? { draft: rec.draft } : {}),
    ...(typeof rec.prerelease === 'boolean' ? { prerelease: rec.prerelease } : {}),
    assets
  }
}

function parseHumanFileSize(fragment: string): number {
  const withoutAnchors = fragment.replace(/<a\b[\s\S]*?<\/a>/gi, ' ')
  const textNodeRe = />([^<]+)</g
  let m: RegExpExecArray | null
  while ((m = textNodeRe.exec(withoutAnchors)) !== null) {
    const text = m[1].trim()
    if (!text) continue
    const sizeMatch = /^(\d+(?:\.\d+)?)\s*(Bytes|B|KB|KiB|MB|MiB|GB|GiB)$/i.exec(text)
    if (!sizeMatch) continue
    const val = Number(sizeMatch[1])
    if (!Number.isFinite(val) || val <= 0) continue
    const unit = sizeMatch[2].toLowerCase()
    if (unit === 'b' || unit === 'bytes') return Math.round(val)
    if (unit === 'kb' || unit === 'kib') return Math.round(val * 1024)
    if (unit === 'mb' || unit === 'mib') return Math.round(val * 1024 * 1024)
    if (unit === 'gb' || unit === 'gib') return Math.round(val * 1024 * 1024 * 1024)
  }
  return 0
}

function extractDownloadAssetFromHref(
  rawHref: string,
  repoSlug: string,
  tagName: string
): { name: string; browser_download_url: string } | null {
  const href = rawHref.replace(/&amp;/g, '&').trim()
  if (!href) return null

  let relPath: string
  if (/^https:\/\/github\.com\//i.test(href)) {
    relPath = href.slice('https://github.com'.length)
  } else if (href.startsWith('/')) {
    relPath = href
  } else {
    return null
  }

  const cleanPath = relPath.split(/[?#]/, 1)[0]
  if (!cleanPath || cleanPath.toLowerCase().includes('/archive/')) return null

  const cleanLower = cleanPath.toLowerCase()
  const slugLower = repoSlug.toLowerCase()
  const rawPrefix = `/${slugLower}/releases/download/${tagName.toLowerCase()}/`
  const encodedPrefix = `/${slugLower}/releases/download/${encodeURIComponent(tagName).toLowerCase()}/`

  let matchedPrefixLen = -1
  if (cleanLower.startsWith(rawPrefix)) {
    matchedPrefixLen = rawPrefix.length
  } else if (cleanLower.startsWith(encodedPrefix)) {
    matchedPrefixLen = encodedPrefix.length
  }
  if (matchedPrefixLen < 0) return null

  const rawFileName = cleanPath.slice(matchedPrefixLen)
  if (!rawFileName || rawFileName.includes('/')) return null

  let name = rawFileName
  try {
    name = decodeURIComponent(rawFileName)
  } catch {
    name = rawFileName
  }
  if (!name) return null

  return {
    name,
    browser_download_url: `https://github.com${cleanPath}`
  }
}

/**
 * Parses HTML from `GET https://github.com/<repo>/releases/expanded_assets/<tag>`
 * to extract downloadable release assets (excluding `/archive/` source archives).
 */
export function parseGithubExpandedAssetsHtml(
  html: string,
  repoSlug: string,
  tagName: string
): GithubReleaseAssetRaw[] {
  const cleanRepo = repoSlug.trim()
  const cleanTag = tagName.trim()
  if (!html || !cleanRepo || !cleanTag) return []

  const results: GithubReleaseAssetRaw[] = []
  const seenUrls = new Set<string>()
  const hrefRe = /href\s*=\s*(?:"([^"]+)"|'([^']+)')/gi

  const liRe = /<li\b[^>]*>[\s\S]*?<\/li>/gi
  let liMatch: RegExpExecArray | null
  while ((liMatch = liRe.exec(html)) !== null) {
    const liHtml = liMatch[0]
    hrefRe.lastIndex = 0
    let linkMatch: RegExpExecArray | null
    while ((linkMatch = hrefRe.exec(liHtml)) !== null) {
      const href = linkMatch[1] ?? linkMatch[2] ?? ''
      const asset = extractDownloadAssetFromHref(href, cleanRepo, cleanTag)
      if (!asset || seenUrls.has(asset.browser_download_url)) continue
      seenUrls.add(asset.browser_download_url)
      results.push({
        name: asset.name,
        browser_download_url: asset.browser_download_url,
        size: parseHumanFileSize(liHtml)
      })
    }
  }

  hrefRe.lastIndex = 0
  let globalMatch: RegExpExecArray | null
  while ((globalMatch = hrefRe.exec(html)) !== null) {
    const href = globalMatch[1] ?? globalMatch[2] ?? ''
    const asset = extractDownloadAssetFromHref(href, cleanRepo, cleanTag)
    if (!asset || seenUrls.has(asset.browser_download_url)) continue
    seenUrls.add(asset.browser_download_url)
    results.push({
      name: asset.name,
      browser_download_url: asset.browser_download_url,
      size: 0
    })
  }

  return results
}
