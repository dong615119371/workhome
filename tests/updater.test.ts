import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildUpdateCheckFromRelease,
  compareSemver,
  extractAssetSha256,
  formatBytes,
  isNewerVersion,
  isTrustedReleaseAssetUrl,
  parseGithubExpandedAssetsHtml,
  parseGithubRepoSlug,
  parseGithubWebLatestJson,
  selectReleaseAsset
} from '@shared/updater'

const fetchMock = vi.fn()

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: () => 'C:\\temp\\workhome',
    quit: vi.fn()
  },
  net: {
    fetch: (...args: unknown[]) => fetchMock(...args)
  },
  shell: {
    showItemInFolder: vi.fn()
  }
}))

import { UpdaterService } from '../src/main/updaterService'

describe('shared/updater', () => {
  it('compares semver versions including v-prefix, multi-digit parts, and prereleases', () => {
    expect(compareSemver('v0.4.0', '0.3.0')).toBe(1)
    expect(compareSemver('0.10.0', '0.9.9')).toBe(1)
    expect(compareSemver('0.3.0', 'v0.3.0')).toBe(0)
    expect(compareSemver('0.4.0-beta.1', '0.4.0')).toBe(-1)
    expect(compareSemver('0.4.0-beta.2', '0.4.0-beta.1')).toBe(1)
    expect(isNewerVersion('v0.3.1', '0.3.0')).toBe(true)
    expect(isNewerVersion('0.3.0', '0.3.0')).toBe(false)
  })

  it('extracts owner/repo slug from shorthand, HTTPS, and SSH GitHub URLs', () => {
    expect(parseGithubRepoSlug('dong615119371/workhome')).toBe('dong615119371/workhome')
    expect(
      parseGithubRepoSlug({ url: 'https://github.com/dong615119371/workhome.git' })
    ).toBe('dong615119371/workhome')
    expect(parseGithubRepoSlug('git@github.com:dong615119371/workhome.git')).toBe(
      'dong615119371/workhome'
    )
    expect(parseGithubRepoSlug('')).toBeNull()
    expect(parseGithubRepoSlug('https://example.com/foo/bar')).toBeNull()
  })

  it('prefers portable Windows .zip matching current arch and ignores metadata/non-https assets', () => {
    const assets = [
      {
        name: 'Workhome-0.4.0-win-x64.zip.sha256',
        browser_download_url: 'https://github.com/o/r/releases/download/v0.4.0/sha256',
        size: 96
      },
      {
        name: 'Workhome-Setup-0.4.0-x64.exe',
        browser_download_url: 'https://github.com/o/r/releases/download/v0.4.0/setup.exe',
        size: 90_000_000
      },
      {
        name: 'Workhome-0.4.0-win-arm64.zip',
        browser_download_url: 'https://github.com/o/r/releases/download/v0.4.0/arm64.zip',
        size: 85_000_000
      },
      {
        name: 'Workhome-0.4.0-win-x64-portable.zip',
        browser_download_url: 'https://github.com/o/r/releases/download/v0.4.0/x64.zip',
        size: 88_000_000
      },
      {
        name: 'Workhome-0.4.0-win-x64.zip',
        browser_download_url: 'http://insecure.example/x64.zip',
        size: 88_000_000
      }
    ]

    const picked = selectReleaseAsset(assets, 'win32', 'x64')
    expect(picked?.name).toBe('Workhome-0.4.0-win-x64-portable.zip')
    expect(picked?.size).toBe(88_000_000)
  })

  it('builds structured UpdateCheckResult for available, up-to-date, and empty releases', () => {
    const newer = buildUpdateCheckFromRelease(
      {
        tag_name: 'v0.4.0',
        name: 'Workhome 0.4.0',
        body: '- 新增双向白板',
        html_url: 'https://github.com/dong615119371/workhome/releases/tag/v0.4.0',
        published_at: '2026-12-10T08:00:00Z',
        assets: [
          {
            name: 'Workhome-0.4.0-win-x64.zip',
            browser_download_url:
              'https://github.com/dong615119371/workhome/releases/download/v0.4.0/Workhome-0.4.0-win-x64.zip',
            size: 52_428_800
          }
        ]
      },
      '0.3.0',
      'dong615119371/workhome',
      'win32',
      'x64',
      1000
    )
    expect(newer.status).toBe('available')
    expect(newer.release?.version).toBe('0.4.0')
    expect(newer.release?.assetName).toBe('Workhome-0.4.0-win-x64.zip')
    expect(formatBytes(newer.release!.assetSize)).toBe('50.0 MB')

    const same = buildUpdateCheckFromRelease(
      { tag_name: 'v0.3.0' },
      '0.3.0',
      'dong615119371/workhome',
      'win32',
      'x64',
      1000
    )
    expect(same.status).toBe('up-to-date')

    const empty = buildUpdateCheckFromRelease(
      {},
      '0.3.0',
      'dong615119371/workhome',
      'win32',
      'x64',
      1000
    )
    expect(empty.status).toBe('no-release')
  })

  it('parses GitHub web latest JSON with full fields, title fallback, and invalid inputs', () => {
    const minimal = parseGithubWebLatestJson(
      {
        id: 21000001,
        tag_name: 'v0.5.0',
        update_url: '/dong615119371/workhome/releases/tag/v0.5.0'
      },
      'dong615119371/workhome'
    )
    expect(minimal).toEqual({
      tag_name: 'v0.5.0',
      html_url: 'https://github.com/dong615119371/workhome/releases/tag/v0.5.0',
      assets: []
    })

    const rich = parseGithubWebLatestJson(
      {
        tag_name: ' v0.5.1 ',
        title: 'Workhome 0.5.1 Hotfix',
        published_at: '2026-12-12T10:00:00Z',
        html_url: 'https://github.com/dong615119371/workhome/releases/tag/v0.5.1'
      },
      'dong615119371/workhome'
    )
    expect(rich).toEqual({
      tag_name: 'v0.5.1',
      name: 'Workhome 0.5.1 Hotfix',
      published_at: '2026-12-12T10:00:00Z',
      html_url: 'https://github.com/dong615119371/workhome/releases/tag/v0.5.1',
      assets: []
    })

    expect(parseGithubWebLatestJson({}, 'dong615119371/workhome')).toBeNull()
    expect(parseGithubWebLatestJson({ tag_name: '   ' }, 'dong615119371/workhome')).toBeNull()
    expect(parseGithubWebLatestJson(null, 'dong615119371/workhome')).toBeNull()
    expect(parseGithubWebLatestJson([], 'dong615119371/workhome')).toBeNull()
  })

  it('parses GitHub expanded_assets HTML, decodes filenames, parses sizes, dedupes, and ignores source archives', () => {
    const html = `
      <ul>
        <li class="Box-row d-flex flex-column flex-md-row">
          <div class="d-flex flex-justify-start col-12 col-lg-6">
            <a href="/dong615119371/workhome/releases/download/v0.5.0/Workhome-0.5.0-win-x64-portable.zip" rel="nofollow" data-turbo="false" class="Truncate">
              <span class="Truncate-text text-bold">Workhome-0.5.0-win-x64-portable.zip</span>
            </a>
          </div>
          <div class="d-flex flex-auto flex-justify-end">
            <span class="color-fg-muted">sha256:9012b4f3a8</span>
            <span style="white-space: nowrap;" class="color-fg-muted">137 MB</span>
            <span><relative-time datetime="2026-12-12T10:00:00Z">yesterday</relative-time></span>
          </div>
        </li>
        <li class="Box-row">
          <a href="/dong615119371/workhome/releases/download/v0.5.0/Workhome-0.5.0-win-x64-portable.zip">duplicate link</a>
          <span>137 MB</span>
        </li>
        <li class="Box-row">
          <a href="https://github.com/dong615119371/workhome/releases/download/v0.5.0/Workhome%20Setup%200.5.0-x64.exe">
            <span>Workhome Setup 0.5.0-x64.exe</span>
          </a>
          <span class="color-fg-muted">95.4 MB</span>
        </li>
        <li class="Box-row">
          <a href="/dong615119371/workhome/releases/download/v0.5.0/checksums.sha256">checksums.sha256</a>
          <span>420 KB</span>
        </li>
        <li class="Box-row">
          <a href="/dong615119371/workhome/archive/refs/tags/v0.5.0.zip">Source code (zip)</a>
          <span>1.2 MB</span>
        </li>
        <li class="Box-row">
          <a href="/dong615119371/workhome/archive/refs/tags/v0.5.0.tar.gz">Source code (tar.gz)</a>
        </li>
        <li class="Box-row">
          <a href="/other/repo/releases/download/v0.5.0/unrelated.zip">unrelated.zip</a>
        </li>
      </ul>
    `

    const assets = parseGithubExpandedAssetsHtml(html, 'dong615119371/workhome', 'v0.5.0')
    expect(assets).toHaveLength(3)
    expect(assets[0]).toEqual({
      name: 'Workhome-0.5.0-win-x64-portable.zip',
      browser_download_url:
        'https://github.com/dong615119371/workhome/releases/download/v0.5.0/Workhome-0.5.0-win-x64-portable.zip',
      size: 137 * 1024 * 1024
    })
    expect(assets[1]).toEqual({
      name: 'Workhome Setup 0.5.0-x64.exe',
      browser_download_url:
        'https://github.com/dong615119371/workhome/releases/download/v0.5.0/Workhome%20Setup%200.5.0-x64.exe',
      size: Math.round(95.4 * 1024 * 1024)
    })
    expect(assets[2]).toEqual({
      name: 'checksums.sha256',
      browser_download_url:
        'https://github.com/dong615119371/workhome/releases/download/v0.5.0/checksums.sha256',
      size: 420 * 1024
    })

    const picked = selectReleaseAsset(assets, 'win32', 'x64')
    expect(picked?.name).toBe('Workhome-0.5.0-win-x64-portable.zip')
    expect(picked?.size).toBe(137 * 1024 * 1024)
  })

  it('validates trusted release asset URLs and rejects untrusted hosts, wrong repos, http, and credentials', () => {
    const slug = 'dong615119371/workhome'
    expect(
      isTrustedReleaseAssetUrl(
        'https://github.com/dong615119371/workhome/releases/download/v0.5.0/Workhome.zip',
        slug
      )
    ).toBe(true)
    expect(
      isTrustedReleaseAssetUrl(
        'https://GitHub.com/DONG615119371/Workhome/releases/download/v0.5.0/Workhome.zip',
        slug
      )
    ).toBe(true)
    expect(
      isTrustedReleaseAssetUrl(
        'https://objects.githubusercontent.com/github-production-release-asset-2e65be/12345',
        slug
      )
    ).toBe(true)
    expect(
      isTrustedReleaseAssetUrl(
        'https://release-assets.githubusercontent.com/github-production-release-asset/12345',
        slug
      )
    ).toBe(true)

    // Rejects wrong repo, non-release github paths, evil hosts, http, and embedded credentials
    expect(
      isTrustedReleaseAssetUrl(
        'https://github.com/evil/repo/releases/download/v0.5.0/Workhome.zip',
        slug
      )
    ).toBe(false)
    expect(
      isTrustedReleaseAssetUrl(
        'https://github.com/dong615119371/workhome/raw/main/Workhome.zip',
        slug
      )
    ).toBe(false)
    expect(
      isTrustedReleaseAssetUrl('https://evil.example.com/Workhome.zip', slug)
    ).toBe(false)
    expect(
      isTrustedReleaseAssetUrl(
        'http://github.com/dong615119371/workhome/releases/download/v0.5.0/Workhome.zip',
        slug
      )
    ).toBe(false)
    expect(
      isTrustedReleaseAssetUrl(
        'https://user:pass@github.com/dong615119371/workhome/releases/download/v0.5.0/Workhome.zip',
        slug
      )
    ).toBe(false)
    expect(
      isTrustedReleaseAssetUrl(
        'https://user@objects.githubusercontent.com/asset.zip',
        slug
      )
    ).toBe(false)
    expect(isTrustedReleaseAssetUrl('not-a-url', slug)).toBe(false)
  })

  it('extracts valid sha256 digests and ignores malformed ones', () => {
    const hex = 'A'.repeat(64)
    expect(extractAssetSha256({ digest: `sha256:${hex}` })).toBe('a'.repeat(64))
    expect(extractAssetSha256({ digest: 'sha256:short' })).toBeNull()
    expect(extractAssetSha256({ digest: 'md5:d41d8cd98f00b204e9800998ecf8427e' })).toBeNull()
    expect(extractAssetSha256({})).toBeNull()
  })
})

describe('main/UpdaterService web fallback', () => {
  beforeEach(() => {
    fetchMock.mockReset()
  })

  it('falls back to GitHub web JSON + expanded_assets when GitHub API returns 403 rate limit', async () => {
    const service = new UpdaterService()
    vi.spyOn(service, 'getAppMeta').mockReturnValue({
      name: 'Workhome',
      version: '0.3.0',
      repoSlug: 'dong615119371/workhome',
      isPackaged: true,
      platform: 'win32',
      arch: 'x64'
    })

    fetchMock
      .mockResolvedValueOnce({ status: 403, ok: false })
      .mockResolvedValueOnce({
        status: 200,
        ok: true,
        url: 'https://github.com/dong615119371/workhome/releases/tag/v0.5.0',
        text: async () => JSON.stringify({ tag_name: 'v0.5.0', title: 'Workhome 0.5.0' })
      })
      .mockResolvedValueOnce({
        status: 200,
        ok: true,
        text: async () =>
          '<li><a href="/dong615119371/workhome/releases/download/v0.5.0/Workhome-0.5.0-win-x64-portable.zip">zip</a><span>137 MB</span></li>'
      })

    const result = await service.checkForUpdates()
    expect(result.status).toBe('available')
    expect(result.release?.version).toBe('0.5.0')
    expect(result.release?.assetName).toBe('Workhome-0.5.0-win-x64-portable.zip')
    expect(result.release?.assetSize).toBe(137 * 1024 * 1024)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('still returns release metadata with empty assets when expanded_assets request fails', async () => {
    const service = new UpdaterService()
    vi.spyOn(service, 'getAppMeta').mockReturnValue({
      name: 'Workhome',
      version: '0.3.0',
      repoSlug: 'dong615119371/workhome',
      isPackaged: true,
      platform: 'win32',
      arch: 'x64'
    })

    fetchMock
      .mockRejectedValueOnce(new Error('network error'))
      .mockResolvedValueOnce({
        status: 200,
        ok: true,
        url: 'https://github.com/dong615119371/workhome/releases/tag/v0.5.0',
        text: async () => JSON.stringify({ tag_name: 'v0.5.0' })
      })
      .mockRejectedValueOnce(new Error('expanded_assets failed'))

    const result = await service.checkForUpdates()
    expect(result.status).toBe('available')
    expect(result.release?.version).toBe('0.5.0')
    expect(result.release?.assetUrl).toBeNull()
    expect(result.release?.releaseUrl).toBe(
      'https://github.com/dong615119371/workhome/releases/tag/v0.5.0'
    )
  })

  it('returns no-release when web fallback redirects back to /releases without a tag', async () => {
    const service = new UpdaterService()
    vi.spyOn(service, 'getAppMeta').mockReturnValue({
      name: 'Workhome',
      version: '0.3.0',
      repoSlug: 'dong615119371/workhome',
      isPackaged: true,
      platform: 'win32',
      arch: 'x64'
    })

    fetchMock
      .mockResolvedValueOnce({ status: 429, ok: false })
      .mockResolvedValueOnce({
        status: 200,
        ok: true,
        url: 'https://github.com/dong615119371/workhome/releases',
        text: async () => '<html><body>No releases</body></html>'
      })

    const result = await service.checkForUpdates()
    expect(result.status).toBe('no-release')
  })

  it('preserves rate-limit hint when primary API hits 403/429 and web fallback also fails', async () => {
    const service = new UpdaterService()
    vi.spyOn(service, 'getAppMeta').mockReturnValue({
      name: 'Workhome',
      version: '0.3.0',
      repoSlug: 'dong615119371/workhome',
      isPackaged: true,
      platform: 'win32',
      arch: 'x64'
    })

    fetchMock
      .mockResolvedValueOnce({ status: 403, ok: false })
      .mockResolvedValueOnce({ status: 502, ok: false })

    const result = await service.checkForUpdates()
    expect(result.status).toBe('error')
    expect(result.message).toContain('rate limit')
    expect(result.message).toContain('HTTP 502')
  })
})
