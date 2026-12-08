import { describe, expect, it } from 'vitest'
import {
  buildUpdateCheckFromRelease,
  compareSemver,
  formatBytes,
  isNewerVersion,
  parseGithubRepoSlug,
  selectReleaseAsset
} from '@shared/updater'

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
})
