import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  assertInsideWorkspace,
  atomicWriteFileSync,
  cleanupCompiledMarkdownForCanvas,
  createCanvasInWorkspace,
  duplicateCanvasFile,
  ensureWorkspaceReady,
  getCompiledMarkdownPath,
  getWorkspaceCanvasesDir,
  listCompiledSnapshots,
  listWorkspaceCanvases,
  loadSubCanvasBundle,
  migrateRootCanvasesToWorkbench,
  readCanvasFile,
  readExternalImageDataUrl,
  readWorkspaceSessionState,
  renameCanvasFile,
  sanitizeCanvasBaseName,
  saveCanvasFile,
  savePastedImageToAssets,
  searchWorkspaceCards,
  syncLiveCompiledMarkdown,
  writeCompiledMarkdown,
  writeWorkspaceSessionState
} from '../src/main/fs'
import { compileCanvasToMarkdown } from '../src/shared/compiler'
import { withFileLockSync } from '../src/main/fs/pathGuard'

describe('main/fs pathGuard & canvasFiles', () => {
  let tmpDir = ''

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'workhome-fs-test-'))
  })

  afterEach(() => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('assertInsideWorkspace permits root and nested files while blocking traversal and sibling prefix bypass', () => {
    const nested = path.join(tmpDir, 'sub', 'plan.canvas')
    expect(assertInsideWorkspace(tmpDir, tmpDir)).toBe(path.resolve(tmpDir))
    expect(assertInsideWorkspace(tmpDir, nested)).toBe(path.resolve(nested))

    const parentEscape = path.join(tmpDir, '..', 'escape.canvas')
    expect(() => assertInsideWorkspace(tmpDir, parentEscape)).toThrow('escapes the current workspace')

    const siblingPrefix = `${tmpDir}-evil`
    expect(() =>
      assertInsideWorkspace(tmpDir, path.join(siblingPrefix, 'fake.canvas'))
    ).toThrow('escapes the current workspace')
  })

  it('sanitizeCanvasBaseName strips extension, cleans forbidden characters, and falls back when empty', () => {
    expect(sanitizeCanvasBaseName('  架构方案.canvas  ')).toBe('架构方案')
    expect(sanitizeCanvasBaseName('a<b>c:d/e\\f|g?h*i')).toBe('a_b_c_d_e_f_g_h_i')
    expect(sanitizeCanvasBaseName('   .canvas ')).toBe('未命名画布')
  })

  it('atomicWriteFileSync creates parent dirs and leaves no temporary files behind', () => {
    const target = path.join(tmpDir, 'nested', 'dir', 'sample.txt')
    atomicWriteFileSync(target, 'hello workhome')

    expect(fs.readFileSync(target, 'utf8')).toBe('hello workhome')
    const siblings = fs.readdirSync(path.dirname(target))
    expect(siblings).toEqual(['sample.txt'])
  })

  it('ensureWorkspaceReady seeds starter canvas only when workspace has no .canvas files', () => {
    const first = ensureWorkspaceReady(tmpDir, true)
    expect(first.canvases).toHaveLength(1)
    expect(first.canvases[0].fileName).toBe('灵感起步.canvas')
    expect(first.canvases[0].nodeCount).toBe(5)

    // Subsequent call does not overwrite or create duplicates
    const second = ensureWorkspaceReady(tmpDir, true)
    expect(second.canvases).toHaveLength(1)
  })

  it('handles create, collision numbering, save/read round-trip, rename, and duplicate', () => {
    const created1 = createCanvasInWorkspace(tmpDir, '思路')
    const created2 = createCanvasInWorkspace(tmpDir, '思路')
    expect(created1.summary.fileName).toBe('思路.canvas')
    expect(created2.summary.fileName).toBe('思路-2.canvas')

    const updatedDoc = {
      ...created1.doc,
      nodes: [
        {
          id: 'n1',
          type: 'text' as const,
          x: 20,
          y: 30,
          width: 260,
          height: 120,
          text: '# 测试卡片',
          'x-wb': { cid: 'C1', title: '测试卡片', body: '' }
        }
      ]
    }
    saveCanvasFile(created1.summary.fullPath, updatedDoc, tmpDir)
    const loaded = readCanvasFile(created1.summary.fullPath, tmpDir)
    expect(loaded.nodes).toHaveLength(1)
    expect(loaded.nodes[0]['x-wb']?.cid).toBe('C1')

    // Rejects non-.canvas extensions
    expect(() => readCanvasFile(path.join(tmpDir, 'notes.md'), tmpDir)).toThrow('Only .canvas files can be read')
    expect(() => saveCanvasFile(path.join(tmpDir, 'notes.md'), updatedDoc, tmpDir)).toThrow(
      'Only .canvas files can be saved'
    )

    // Duplicate creates -副本.canvas preserving nodes
    const dup = duplicateCanvasFile(created1.summary.fullPath, tmpDir)
    expect(dup.summary.fileName).toBe('思路-副本.canvas')
    expect(dup.summary.nodeCount).toBe(1)

    // Rename succeeds and rejects colliding target names
    const renamed = renameCanvasFile(created2.summary.fullPath, '新思路', tmpDir)
    expect(renamed.fileName).toBe('新思路.canvas')
    expect(() => renameCanvasFile(renamed.fullPath, '思路', tmpDir)).toThrow('already exists')

    const listed = listWorkspaceCanvases(tmpDir)
    expect(listed.canvases.map((c) => c.fileName).sort()).toEqual([
      '思路-副本.canvas',
      '思路.canvas',
      '新思路.canvas'
    ])
  })

  it('listWorkspaceCanvases extracts deduplicated direct .canvas links and ignores unrelated nodes', () => {
    const created = createCanvasInWorkspace(tmpDir, '主画布')
    expect(created.summary.linkedCanvasFiles).toEqual([])

    const linked = ['子画布.canvas', 'nested/其他.canvas']
    saveCanvasFile(
      created.summary.fullPath,
      {
        nodes: [
          { id: 'f1', type: 'file', file: '子画布.canvas', x: 0, y: 0, width: 200, height: 100 },
          { id: 'f2', type: 'file', file: './子画布.canvas', x: 0, y: 120, width: 200, height: 100 },
          { id: 'f3', type: 'file', file: '子画布.canvas', x: 0, y: 240, width: 200, height: 100 },
          { id: 'f4', type: 'file', file: 'nested/其他.canvas', x: 0, y: 360, width: 200, height: 100 },
          { id: 'f5', type: 'file', file: 'notes.txt', x: 0, y: 480, width: 200, height: 100 },
          { id: 'f6', type: 'file', file: '   ', x: 0, y: 600, width: 200, height: 100 },
          { id: 'l1', type: 'link', url: 'https://example.com/x.canvas', x: 0, y: 720, width: 200, height: 100 },
          { id: 'g1', type: 'group', file: '组.canvas', x: 0, y: 840, width: 200, height: 100 },
          { id: 't1', type: 'text', text: '# 子画布.canvas', x: 0, y: 960, width: 200, height: 100 }
        ],
        edges: []
      },
      tmpDir
    )

    const summary = listWorkspaceCanvases(tmpDir).canvases.find(
      (c) => c.fileName === '主画布.canvas'
    )!
    expect(summary.linkedCanvasFiles).toEqual(linked)

    const duplicated = duplicateCanvasFile(created.summary.fullPath, tmpDir)
    expect(duplicated.summary.linkedCanvasFiles).toEqual(linked)
    const renamed = renameCanvasFile(duplicated.summary.fullPath, '副本改名', tmpDir)
    expect(renamed.linkedCanvasFiles).toEqual(linked)
  })

  it('readExternalImageDataUrl returns a bounded image data URL and rejects non-image or missing files', () => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AAAwAB/AF+gH0AAAAASUVORK5CYII=',
      'base64'
    )
    const pngPath = path.join(tmpDir, 'linked.png')
    fs.writeFileSync(pngPath, png)

    const preview = readExternalImageDataUrl(pngPath)
    expect(preview).not.toBeNull()
    expect(preview!.dataUrl).toBe(`data:image/png;base64,${png.toString('base64')}`)
    expect(preview!.size).toBe(png.length)

    const txtPath = path.join(tmpDir, 'notes.txt')
    fs.writeFileSync(txtPath, 'not an image')
    expect(readExternalImageDataUrl(txtPath)).toBeNull()
    expect(readExternalImageDataUrl(path.join(tmpDir, 'missing.png'))).toBeNull()
    expect(readExternalImageDataUrl('')).toBeNull()
  })

  it('writeCompiledMarkdown writes per-canvas output, latest.md mirror, and history snapshots', () => {
    const res = writeCompiledMarkdown(tmpDir, '架构/设计', '# 标题\r\n\r\n正文内容\r\n')
    expect(res.latestRelPath).toBe('.workbench/out/架构_设计.md')
    expect(res.latestPath).toBe(path.join(tmpDir, '.workbench', 'out', '架构_设计.md'))
    expect(fs.readFileSync(res.latestPath, 'utf8')).toBe('# 标题\n\n正文内容\n')
    expect(res.mirrorLatestRelPath).toBe('.workbench/out/latest.md')
    expect(res.mirrorLatestPath).toBe(path.join(tmpDir, '.workbench', 'out', 'latest.md'))
    expect(fs.readFileSync(res.mirrorLatestPath!, 'utf8')).toBe('# 标题\n\n正文内容\n')
    expect(fs.existsSync(res.snapshotPath)).toBe(true)

    const snapshots = listCompiledSnapshots(tmpDir)
    expect(snapshots).toHaveLength(1)
    expect(snapshots[0].fullPath).toBe(res.snapshotPath)
    expect(fs.readFileSync(path.join(tmpDir, '.workbench', '.gitignore'), 'utf8')).toContain('*')
  })

  it('keeps per-canvas outputs isolated while latest.md mirrors the newest write', () => {
    const a = writeCompiledMarkdown(tmpDir, 'Canvas A', '# A\n\nA body\n')
    const b = writeCompiledMarkdown(tmpDir, 'Canvas B', '# B\n\nB body\n')

    expect(a.latestRelPath).toBe('.workbench/out/Canvas_A.md')
    expect(b.latestRelPath).toBe('.workbench/out/Canvas_B.md')
    expect(a.latestRelPath).not.toBe(b.latestRelPath)

    // Both per-canvas files survive the second write
    expect(fs.readFileSync(a.latestPath, 'utf8')).toBe('# A\n\nA body\n')
    expect(fs.readFileSync(b.latestPath, 'utf8')).toBe('# B\n\nB body\n')

    // Mirror always reflects the most recent compile
    expect(fs.readFileSync(path.join(tmpDir, '.workbench', 'out', 'latest.md'), 'utf8')).toBe(
      '# B\n\nB body\n'
    )

    // Re-writing A updates only A.md and the mirror, and preserves all 3 snapshots even within the same second
    const a2 = writeCompiledMarkdown(tmpDir, 'Canvas A', '# A v2\n')
    expect(a2.snapshotPath).not.toBe(a.snapshotPath)
    expect(fs.readFileSync(a.latestPath, 'utf8')).toBe('# A v2\n')
    expect(fs.readFileSync(b.latestPath, 'utf8')).toBe('# B\n\nB body\n')
    expect(fs.readFileSync(path.join(tmpDir, '.workbench', 'out', 'latest.md'), 'utf8')).toBe(
      '# A v2\n'
    )
    expect(listCompiledSnapshots(tmpDir)).toHaveLength(3)
  })

  it('assertInsideWorkspace rejects a real directory junction pointing outside the workspace', () => {
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'workhome-outside-test-'))
    const outsideFile = path.join(outsideDir, 'secret.txt')
    fs.writeFileSync(outsideFile, 'secret', 'utf8')
    const junctionPath = path.join(tmpDir, 'linked-outside')

    fs.symlinkSync(outsideDir, junctionPath, 'junction')
    try {
      expect(() => assertInsideWorkspace(tmpDir, junctionPath)).toThrow(
        'Path escapes the current workspace'
      )
      expect(() => assertInsideWorkspace(tmpDir, path.join(junctionPath, 'secret.txt'))).toThrow(
        'Path escapes the current workspace'
      )
      expect(() =>
        assertInsideWorkspace(tmpDir, path.join(junctionPath, 'nested', 'new.canvas'))
      ).toThrow('Path escapes the current workspace')
    } finally {
      if (fs.existsSync(junctionPath)) {
        fs.unlinkSync(junctionPath)
      }
      if (fs.existsSync(outsideDir)) {
        fs.rmSync(outsideDir, { recursive: true, force: true })
      }
    }
  })

  it('atomicWriteFileSync cleans up temporary files when rename fails', () => {
    const existingDir = path.join(tmpDir, 'occupied-dir')
    fs.mkdirSync(existingDir)

    expect(() => atomicWriteFileSync(existingDir, 'cannot overwrite directory')).toThrow()

    const entries = fs.readdirSync(tmpDir)
    expect(entries).toEqual(['occupied-dir'])
  })

  it('writeCompiledMarkdown handles canvas named "latest" without duplicate mirror errors', () => {
    const res = writeCompiledMarkdown(tmpDir, 'latest', '# Latest\r\n\r\nContent\r\n')
    expect(res.latestRelPath).toBe('.workbench/out/latest.md')
    expect(res.mirrorLatestRelPath).toBe('.workbench/out/latest.md')
    expect(path.resolve(res.latestPath).toLowerCase()).toBe(
      path.resolve(res.mirrorLatestPath!).toLowerCase()
    )
    expect(fs.readFileSync(res.latestPath, 'utf8')).toBe('# Latest\n\nContent\n')
    expect(fs.existsSync(res.snapshotPath)).toBe(true)

    const outEntries = fs.readdirSync(path.join(tmpDir, '.workbench', 'out')).sort()
    expect(outEntries).toEqual(['history', 'latest.md'])
  })

  it('renameCanvasFile rewrites file node references in sibling canvases without touching unrelated cards', () => {
    const targetCanvas = createCanvasInWorkspace(tmpDir, '旧方案')
    const siblingCanvas = createCanvasInWorkspace(tmpDir, '总览')
    const untouchedCanvas = createCanvasInWorkspace(tmpDir, '无关画布')

    const siblingDoc = {
      nodes: [
        {
          id: 'f1',
          type: 'file' as const,
          file: '旧方案.canvas',
          x: 0,
          y: 0,
          width: 240,
          height: 120
        },
        {
          id: 'f2',
          type: 'file' as const,
          file: './旧方案.canvas',
          x: 260,
          y: 0,
          width: 240,
          height: 120
        },
        {
          id: 'f3',
          type: 'file' as const,
          file: 'sub/旧方案.canvas',
          x: 520,
          y: 0,
          width: 240,
          height: 120
        },
        {
          id: 'f4',
          type: 'file' as const,
          file: '其他.canvas',
          x: 0,
          y: 160,
          width: 240,
          height: 120
        },
        {
          id: 't1',
          type: 'text' as const,
          text: '# 旧方案.canvas',
          x: 260,
          y: 160,
          width: 240,
          height: 120
        }
      ],
      edges: []
    }
    saveCanvasFile(siblingCanvas.summary.fullPath, siblingDoc, tmpDir)
    const untouchedBefore = fs.readFileSync(untouchedCanvas.summary.fullPath, 'utf8')

    const renamed = renameCanvasFile(targetCanvas.summary.fullPath, '新方案', tmpDir)
    expect(renamed.fileName).toBe('新方案.canvas')

    const updatedSibling = readCanvasFile(siblingCanvas.summary.fullPath, tmpDir)
    expect(updatedSibling.nodes.find((n) => n.id === 'f1')?.file).toBe('新方案.canvas')
    expect(updatedSibling.nodes.find((n) => n.id === 'f2')?.file).toBe('./新方案.canvas')
    // Unrelated subdirectory canvas with the same basename must NOT be corrupted
    expect(updatedSibling.nodes.find((n) => n.id === 'f3')?.file).toBe('sub/旧方案.canvas')
    expect(updatedSibling.nodes.find((n) => n.id === 'f4')?.file).toBe('其他.canvas')
    expect(updatedSibling.nodes.find((n) => n.id === 't1')?.text).toBe('# 旧方案.canvas')
    expect(fs.readFileSync(untouchedCanvas.summary.fullPath, 'utf8')).toBe(untouchedBefore)

    // Renaming a canvas inside sub/ SHOULD update the sub/ reference while preserving its prefix
    const subCanvasPath = path.join(tmpDir, 'sub', '旧方案.canvas')
    saveCanvasFile(subCanvasPath, { nodes: [], edges: [] }, tmpDir)
    const renamedSub = renameCanvasFile(subCanvasPath, '子新方案', tmpDir)
    expect(renamedSub.fileName).toBe('子新方案.canvas')
    const afterSubRename = readCanvasFile(siblingCanvas.summary.fullPath, tmpDir)
    expect(afterSubRename.nodes.find((n) => n.id === 'f3')?.file).toBe('sub/子新方案.canvas')
    expect(afterSubRename.nodes.find((n) => n.id === 'f1')?.file).toBe('新方案.canvas')
  })

  it('withFileLockSync cleans up lock on success and error, recovers from stale lock, and times out on fresh lock', () => {
    const target = path.join(tmpDir, 'locked.canvas')
    const lockPath = `${target}.wb.lock`
    fs.writeFileSync(target, '{}', 'utf8')

    // Normal execution creates lock during callback and removes it afterward
    const result = withFileLockSync(target, () => {
      expect(fs.existsSync(lockPath)).toBe(true)
      return 42
    })
    expect(result).toBe(42)
    expect(fs.existsSync(lockPath)).toBe(false)

    // Thrown error still cleans up lock file
    expect(() =>
      withFileLockSync(target, () => {
        expect(fs.existsSync(lockPath)).toBe(true)
        throw new Error('simulated failure')
      })
    ).toThrow('simulated failure')
    expect(fs.existsSync(lockPath)).toBe(false)

    // Stale lock file is automatically reclaimed
    fs.writeFileSync(lockPath, JSON.stringify({ pid: 999999, timestamp: Date.now() - 20_000 }))
    const staleDate = new Date(Date.now() - 20_000)
    fs.utimesSync(lockPath, staleDate, staleDate)
    const recovered = withFileLockSync(target, () => 'recovered', {
      staleMs: 5_000,
      timeoutMs: 500
    })
    expect(recovered).toBe('recovered')
    expect(fs.existsSync(lockPath)).toBe(false)

    // Fresh lock triggers timeout error
    fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, timestamp: Date.now() }))
    try {
      expect(() =>
        withFileLockSync(target, () => 'should not run', { staleMs: 10_000, timeoutMs: 80 })
      ).toThrow(/Timed out/i)
    } finally {
      if (fs.existsSync(lockPath)) {
        fs.unlinkSync(lockPath)
      }
    }
  })

  it('loadSubCanvasBundle loads nested & cyclic sub-canvases on disk while blocking workspace escapes', () => {
    const jinn = createCanvasInWorkspace(tmpDir, 'jinn')
    const jin = createCanvasInWorkspace(tmpDir, 'jin')
    const subDir = path.join(tmpDir, 'nested')
    fs.mkdirSync(subDir, { recursive: true })
    const detailPath = path.join(subDir, 'detail.canvas')
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'workhome-outside-sub-'))
    const outsideCanvas = path.join(outsideDir, 'secret.canvas')

    try {
      saveCanvasFile(outsideCanvas, {
        nodes: [{ id: 'x1', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C1', title: 'Secret' } }],
        edges: []
      })
      saveCanvasFile(
        detailPath,
        {
          nodes: [{ id: 'd1', type: 'text', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C1', title: 'Deep detail', body: 'ok' } }],
          edges: []
        },
        tmpDir
      )
      saveCanvasFile(
        jin.summary.fullPath,
        {
          nodes: [
            { id: 'm1', type: 'file', file: 'jinn.canvas', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C1', title: 'jinn' } },
            { id: 'm2', type: 'file', file: 'nested/detail.canvas', x: 0, y: 150, width: 200, height: 100, 'x-wb': { cid: 'C2', title: 'detail' } }
          ],
          edges: [{ id: 'e2', fromNode: 'm1', toNode: 'm2', label: 'uh' }]
        },
        tmpDir
      )
      const relEscape = path.relative(tmpDir, outsideCanvas)
      const jinnDoc = {
        nodes: [
          { id: 'n1', type: 'file' as const, file: 'jin.canvas', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C1', title: 'jin' } },
          { id: 'n2', type: 'file' as const, file: relEscape, x: 260, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C2', title: 'Escape' } }
        ],
        edges: []
      }
      saveCanvasFile(jinn.summary.fullPath, jinnDoc, tmpDir)

      const bundle = loadSubCanvasBundle(tmpDir, jinn.summary.fullPath, jinnDoc)
      const compiled = compileCanvasToMarkdown(jinnDoc, { canvasName: 'jinn', subCanvases: bundle })

      expect(compiled.subCanvasCount).toBe(2)
      expect(compiled.markdown).toContain('[Sub1: jin]')
      expect(compiled.markdown).toContain('### Sub1: jin')
      expect(compiled.markdown).toContain('[-> jinn (cycle)]')
      expect(compiled.markdown).toContain('[Sub2: detail]')
      expect(compiled.markdown).toContain("### Sub2: detail (jin's sub)")
      expect(compiled.markdown).toContain('- [C1] Deep detail: ok')
      // Workspace escape must NOT be loaded or leaked
      expect(compiled.markdown).not.toContain('Secret')
      expect(compiled.markdown).toContain('(missing)')
    } finally {
      if (fs.existsSync(outsideDir)) {
        fs.rmSync(outsideDir, { recursive: true, force: true })
      }
    }
  })

  it('getCompiledMarkdownPath maps each variant to its own guarded output path', () => {
    const full = getCompiledMarkdownPath(tmpDir, '架构 设计')
    const diff = getCompiledMarkdownPath(tmpDir, '架构 设计', 'diff')
    const selected = getCompiledMarkdownPath(tmpDir, '架构 设计', 'selected')

    expect(full).toBe(path.join(tmpDir, '.workbench', 'out', '架构_设计.md'))
    expect(diff).toBe(path.join(tmpDir, '.workbench', 'out', '架构_设计.diff.md'))
    expect(selected).toBe(path.join(tmpDir, '.workbench', 'out', '架构_设计.selected.md'))

    // Traversal payloads are neutralized by the canvas-name sanitizer (path
    // separators become '_'), so the resolved output path can never escape.
    const escaped = getCompiledMarkdownPath(tmpDir, '../../escape')
    expect(escaped.startsWith(path.join(tmpDir, '.workbench', 'out'))).toBe(true)
    expect(path.dirname(escaped)).toBe(path.join(tmpDir, '.workbench', 'out'))
    expect(() => assertInsideWorkspace(tmpDir, escaped)).not.toThrow()
  })

  it('saveCanvasFile auto-creates the live compiled markdown without history snapshots', () => {
    const created = createCanvasInWorkspace(tmpDir, '实时画布')
    const outDir = path.join(tmpDir, '.workbench', 'out')
    const livePath = path.join(outDir, '实时画布.md')

    // createCanvasInWorkspace already produced the live markdown
    expect(fs.existsSync(livePath)).toBe(true)
    // ... but no history snapshot was produced by the live sync
    expect(fs.existsSync(path.join(outDir, 'history'))).toBe(false)
    expect(listCompiledSnapshots(tmpDir)).toHaveLength(0)

    saveCanvasFile(
      created.summary.fullPath,
      {
        nodes: [
          {
            id: 'n1',
            type: 'text',
            x: 0,
            y: 0,
            width: 220,
            height: 120,
            text: '# 标题',
            'x-wb': { cid: 'C1', title: '标题', body: '正文' }
          }
        ],
        edges: []
      },
      tmpDir
    )

    const live = fs.readFileSync(livePath, 'utf8')
    expect(live).toContain('标题')
    expect(live).toContain('正文')
    // Live sync never creates history snapshots
    expect(listCompiledSnapshots(tmpDir)).toHaveLength(0)
    expect(fs.existsSync(path.join(outDir, 'history'))).toBe(false)
  })

  it('syncLiveCompiledMarkdown cascades to parent canvases and survives cyclic references', () => {
    const parent = createCanvasInWorkspace(tmpDir, '父画布')
    const child = createCanvasInWorkspace(tmpDir, '子画布')

    saveCanvasFile(
      parent.summary.fullPath,
      {
        nodes: [
          {
            id: 'p1',
            type: 'file',
            file: '子画布.canvas',
            x: 0,
            y: 0,
            width: 220,
            height: 120,
            'x-wb': { cid: 'C1', title: '子画布' }
          }
        ],
        edges: []
      },
      tmpDir
    )

    saveCanvasFile(
      child.summary.fullPath,
      {
        nodes: [
          {
            id: 'c1',
            type: 'text',
            x: 0,
            y: 0,
            width: 220,
            height: 120,
            'x-wb': { cid: 'C1', title: '子内容', body: '子正文' }
          }
        ],
        edges: []
      },
      tmpDir
    )

    const parentMd = path.join(tmpDir, '.workbench', 'out', '父画布.md')
    expect(fs.readFileSync(parentMd, 'utf8')).toContain('子内容')

    const result = syncLiveCompiledMarkdown(tmpDir, child.summary.fullPath)
    expect(result.fullPath).toBe(path.join(tmpDir, '.workbench', 'out', '子画布.md'))
    expect(result.refreshedParents.length).toBeGreaterThanOrEqual(1)
    expect(fs.readFileSync(parentMd, 'utf8')).toContain('子内容')

    // Mutual cycle must not hang and must terminate
    const a = createCanvasInWorkspace(tmpDir, 'a')
    const b = createCanvasInWorkspace(tmpDir, 'b')
    saveCanvasFile(
      a.summary.fullPath,
      {
        nodes: [
          { id: 'a1', type: 'file', file: 'b.canvas', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C1', title: 'b' } }
        ],
        edges: []
      },
      tmpDir
    )
    saveCanvasFile(
      b.summary.fullPath,
      {
        nodes: [
          { id: 'b1', type: 'file', file: 'a.canvas', x: 0, y: 0, width: 200, height: 100, 'x-wb': { cid: 'C1', title: 'a' } }
        ],
        edges: []
      },
      tmpDir
    )

    const cyclic = syncLiveCompiledMarkdown(tmpDir, a.summary.fullPath)
    expect(fs.existsSync(cyclic.fullPath)).toBe(true)
    expect(fs.existsSync(path.join(tmpDir, '.workbench', 'out', 'b.md'))).toBe(true)
  })

  it('writeCompiledMarkdown with diff/selected variants never overwrites the persistent full mirror', () => {
    const full = writeCompiledMarkdown(tmpDir, '归档', '# full\n')
    expect(full.latestRelPath).toBe('.workbench/out/归档.md')

    const diff = writeCompiledMarkdown(tmpDir, '归档', '# diff\n', 'diff')
    expect(diff.latestRelPath).toBe('.workbench/out/归档.diff.md')
    expect(diff.latestPath).toBe(path.join(tmpDir, '.workbench', 'out', '归档.diff.md'))
    expect(fs.readFileSync(diff.latestPath, 'utf8')).toBe('# diff\n')

    const selected = writeCompiledMarkdown(tmpDir, '归档', '# selected\n', 'selected')
    expect(selected.latestRelPath).toBe('.workbench/out/归档.selected.md')
    expect(fs.readFileSync(selected.latestPath, 'utf8')).toBe('# selected\n')

    // The persistent full mirror is untouched by diff/selected writes
    expect(fs.readFileSync(full.latestPath, 'utf8')).toBe('# full\n')
    // The `latest.md` mirror still tracks the newest compile
    expect(fs.readFileSync(path.join(tmpDir, '.workbench', 'out', 'latest.md'), 'utf8')).toBe(
      '# selected\n'
    )
  })

  it('renameCanvasFile removes the stale compiled markdown and creates the new one', () => {
    const created = createCanvasInWorkspace(tmpDir, '旧名字')
    saveCanvasFile(
      created.summary.fullPath,
      {
        nodes: [
          {
            id: 'n1',
            type: 'text',
            x: 0,
            y: 0,
            width: 220,
            height: 120,
            'x-wb': { cid: 'C1', title: '内容', body: '正文' }
          }
        ],
        edges: []
      },
      tmpDir
    )

    const outDir = path.join(tmpDir, '.workbench', 'out')
    expect(fs.existsSync(path.join(outDir, '旧名字.md'))).toBe(true)

    // Simulate a diff/selected output for the old name too
    writeCompiledMarkdown(tmpDir, '旧名字', '# diff\n', 'diff')
    writeCompiledMarkdown(tmpDir, '旧名字', '# selected\n', 'selected')
    expect(fs.existsSync(path.join(outDir, '旧名字.diff.md'))).toBe(true)
    expect(fs.existsSync(path.join(outDir, '旧名字.selected.md'))).toBe(true)

    const renamed = renameCanvasFile(created.summary.fullPath, '新名字', tmpDir)
    expect(renamed.fileName).toBe('新名字.canvas')

    expect(fs.existsSync(path.join(outDir, '旧名字.md'))).toBe(false)
    expect(fs.existsSync(path.join(outDir, '旧名字.diff.md'))).toBe(false)
    expect(fs.existsSync(path.join(outDir, '旧名字.selected.md'))).toBe(false)

    const newMd = path.join(outDir, '新名字.md')
    expect(fs.existsSync(newMd)).toBe(true)
    expect(fs.readFileSync(newMd, 'utf8')).toContain('内容')
  })

  it('cleanupCompiledMarkdownForCanvas removes derived outputs and refreshes parent markdown', () => {
    const parent = createCanvasInWorkspace(tmpDir, '上级')
    const child = createCanvasInWorkspace(tmpDir, '下级')

    saveCanvasFile(
      parent.summary.fullPath,
      {
        nodes: [
          {
            id: 'p1',
            type: 'file',
            file: '下级.canvas',
            x: 0,
            y: 0,
            width: 220,
            height: 120,
            'x-wb': { cid: 'C1', title: '下级' }
          }
        ],
        edges: []
      },
      tmpDir
    )
    saveCanvasFile(
      child.summary.fullPath,
      {
        nodes: [
          {
            id: 'c1',
            type: 'text',
            x: 0,
            y: 0,
            width: 220,
            height: 120,
            'x-wb': { cid: 'C1', title: '子标题', body: '子正文' }
          }
        ],
        edges: []
      },
      tmpDir
    )

    const outDir = path.join(tmpDir, '.workbench', 'out')
    writeCompiledMarkdown(tmpDir, '下级', '# diff\n', 'diff')
    writeCompiledMarkdown(tmpDir, '下级', '# selected\n', 'selected')
    expect(fs.existsSync(path.join(outDir, '下级.md'))).toBe(true)
    expect(fs.existsSync(path.join(outDir, '下级.diff.md'))).toBe(true)
    expect(fs.existsSync(path.join(outDir, '下级.selected.md'))).toBe(true)

    // Simulate the canvas being trashed (removed from disk)
    fs.unlinkSync(child.summary.fullPath)

    const res = cleanupCompiledMarkdownForCanvas(tmpDir, child.summary.fullPath)
    expect(res.removedPaths).toHaveLength(3)
    expect(fs.existsSync(path.join(outDir, '下级.md'))).toBe(false)
    expect(fs.existsSync(path.join(outDir, '下级.diff.md'))).toBe(false)
    expect(fs.existsSync(path.join(outDir, '下级.selected.md'))).toBe(false)

    // Parent markdown refreshed and now reports the missing sub-canvas
    const parentMd = path.join(outDir, '上级.md')
    expect(res.refreshedParents.length).toBeGreaterThanOrEqual(1)
    expect(fs.readFileSync(parentMd, 'utf8')).toContain('(missing)')
    expect(fs.readFileSync(parentMd, 'utf8')).not.toContain('子正文')
  })

  it('cleanupCompiledMarkdownForCanvas preserves and refreshes live .md when a canvas in another folder shares its basename', () => {
    const docFor = (title: string, body: string) => ({
      nodes: [
        {
          id: 'n1',
          type: 'text' as const,
          x: 0,
          y: 0,
          width: 260,
          height: 120,
          text: `# ${title}`,
          'x-wb': { cid: 'C1', title, body }
        }
      ],
      edges: []
    })
    const pathA = path.join(tmpDir, 'a', 'plan.canvas')
    const pathB = path.join(tmpDir, 'b', 'plan.canvas')
    saveCanvasFile(pathA, docFor('AlphaTitle', 'AlphaBody'), tmpDir)
    saveCanvasFile(pathB, docFor('BetaTitle', 'BetaBody'), tmpDir)

    const outMd = getCompiledMarkdownPath(tmpDir, 'plan', 'full')
    writeCompiledMarkdown(tmpDir, 'plan', '# diff\n', 'diff')
    fs.unlinkSync(pathA)
    fs.writeFileSync(outMd, 'STALE\n', 'utf8')

    const res = cleanupCompiledMarkdownForCanvas(tmpDir, pathA)
    expect(res.removedPaths).toEqual([])
    expect(fs.existsSync(outMd)).toBe(true)
    expect(fs.readFileSync(outMd, 'utf8')).toContain('BetaTitle')
    expect(fs.readFileSync(outMd, 'utf8')).not.toContain('STALE')
    expect(fs.readFileSync(outMd, 'utf8')).not.toContain('AlphaTitle')
    expect(fs.existsSync(getCompiledMarkdownPath(tmpDir, 'plan', 'diff'))).toBe(true)
  })

  it('renameCanvasFile preserves the colliding survivor .md and refreshes it instead of unlinking', () => {
    const docFor = (title: string, body: string) => ({
      nodes: [
        {
          id: 'n1',
          type: 'text' as const,
          x: 0,
          y: 0,
          width: 260,
          height: 120,
          text: `# ${title}`,
          'x-wb': { cid: 'C1', title, body }
        }
      ],
      edges: []
    })
    const pathA = path.join(tmpDir, 'a', 'plan.canvas')
    const pathB = path.join(tmpDir, 'b', 'plan.canvas')
    saveCanvasFile(pathA, docFor('AlphaTitle', 'AlphaBody'), tmpDir)
    saveCanvasFile(pathB, docFor('BetaTitle', 'BetaBody'), tmpDir)

    const outMd = getCompiledMarkdownPath(tmpDir, 'plan', 'full')
    writeCompiledMarkdown(tmpDir, 'plan', '# diff\n', 'diff')
    fs.writeFileSync(outMd, 'STALE\n', 'utf8')

    const renamed = renameCanvasFile(pathA, 'renamedPlan', tmpDir)
    expect(renamed.fileName).toBe('renamedPlan.canvas')
    expect(fs.existsSync(outMd)).toBe(true)
    expect(fs.readFileSync(outMd, 'utf8')).toContain('BetaTitle')
    expect(fs.readFileSync(outMd, 'utf8')).not.toContain('STALE')
    expect(fs.existsSync(getCompiledMarkdownPath(tmpDir, 'plan', 'diff'))).toBe(true)
    const renamedMd = getCompiledMarkdownPath(tmpDir, 'renamedPlan', 'full')
    expect(fs.readFileSync(renamedMd, 'utf8')).toContain('AlphaTitle')
  })

  it('auto-migrates root .canvas files into .workbench/canvases/ with collision safety and state.json sync', () => {
    const rootMain = path.join(tmpDir, '主图.canvas')
    const rootDup = path.join(tmpDir, '重复.canvas')
    const canvasesDir = getWorkspaceCanvasesDir(tmpDir)
    const existingDup = path.join(canvasesDir, '重复.canvas')
    const existingParent = path.join(canvasesDir, '已存在父图.canvas')

    fs.mkdirSync(canvasesDir, { recursive: true })
    fs.writeFileSync(existingDup, JSON.stringify({ nodes: [], edges: [] }), 'utf8')
    fs.writeFileSync(
      existingParent,
      JSON.stringify({
        nodes: [{ id: 'p1', type: 'file', file: '重复.canvas', x: 0, y: 0, width: 240, height: 120 }],
        edges: []
      }),
      'utf8'
    )
    fs.writeFileSync(rootMain, JSON.stringify({ nodes: [], edges: [] }), 'utf8')
    fs.writeFileSync(rootDup, JSON.stringify({ nodes: [], edges: [] }), 'utf8')
    writeWorkspaceSessionState(tmpDir, rootMain, '主图')

    const res = migrateRootCanvasesToWorkbench(tmpDir)
    expect(res.migrated).toHaveLength(2)

    // Pre-existing canvas link to existing `.workbench/canvases/重复.canvas` must NOT be hijacked
    const parentAfter = readCanvasFile(existingParent, tmpDir)
    expect(parentAfter.nodes[0]?.file).toBe('重复.canvas')

    // Root is now clean
    expect(fs.existsSync(rootMain)).toBe(false)
    expect(fs.existsSync(rootDup)).toBe(false)

    // Moved safely into .workbench/canvases/ without overwriting existing file
    const migratedMain = path.join(canvasesDir, '主图.canvas')
    const migratedDup = path.join(canvasesDir, '重复-migrated.canvas')
    expect(fs.existsSync(migratedMain)).toBe(true)
    expect(fs.existsSync(existingDup)).toBe(true)
    expect(fs.existsSync(migratedDup)).toBe(true)

    // .workbench/.gitignore exists and ignores generated canvases/state/out
    const gitignore = path.join(tmpDir, '.workbench', '.gitignore')
    expect(fs.existsSync(gitignore)).toBe(true)
    expect(fs.readFileSync(gitignore, 'utf8')).toContain('*')

    // state.json activeCanvasPath updated to the migrated location
    const session = readWorkspaceSessionState(tmpDir)
    expect(session?.activeCanvasPath).toBe(path.resolve(migratedMain))

    // Idempotent second call is a no-op
    expect(migrateRootCanvasesToWorkbench(tmpDir).migrated).toHaveLength(0)

    // listWorkspaceCanvases sees all four inside .workbench/canvases/
    const listed = listWorkspaceCanvases(tmpDir)
    expect(listed.canvases.map((c) => c.fileName).sort()).toEqual([
      '主图.canvas',
      '已存在父图.canvas',
      '重复-migrated.canvas',
      '重复.canvas'
    ])
  })

  it('listWorkspaceCanvases, duplicateCanvasFile, and renameCanvasFile surface readOnly summary flag', () => {
    const writable = createCanvasInWorkspace(tmpDir, '可写画布')
    const ro = createCanvasInWorkspace(tmpDir, '锁定画布')
    saveCanvasFile(
      ro.summary.fullPath,
      {
        'x-wb': { version: 1, nextCid: 1, readOnly: true },
        nodes: [],
        edges: []
      },
      tmpDir
    )

    const listed = listWorkspaceCanvases(tmpDir)
    const writableSummary = listed.canvases.find((c) => c.fileName === writable.summary.fileName)!
    const roSummary = listed.canvases.find((c) => c.fileName === ro.summary.fileName)!
    expect(writableSummary.readOnly).toBeUndefined()
    expect(roSummary.readOnly).toBe(true)

    const dup = duplicateCanvasFile(ro.summary.fullPath, tmpDir)
    expect(dup.summary.readOnly).toBe(true)

    const renamed = renameCanvasFile(dup.summary.fullPath, '只读重命名', tmpDir)
    expect(renamed.readOnly).toBe(true)
  })

  it('savePastedImageToAssets saves PNG with/without data URL prefix and enforces MIME and size bounds', () => {
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02])
    const rawBase64 = pngBytes.toString('base64')

    const resRaw = savePastedImageToAssets(tmpDir, rawBase64, 'image/png')
    expect(resRaw.mimeType).toBe('image/png')
    expect(resRaw.size).toBe(pngBytes.length)
    expect(resRaw.relPath).toMatch(/^\.workbench\/assets\/paste-\d{8}-\d{6}-[0-9a-f]{12}\.png$/)
    expect(fs.readFileSync(resRaw.fullPath)).toEqual(pngBytes)

    const resDataUrl = savePastedImageToAssets(
      tmpDir,
      `data:image/png;base64,${rawBase64}`,
      'IMAGE/PNG'
    )
    expect(resDataUrl.fullPath).not.toBe(resRaw.fullPath)
    expect(resDataUrl.mimeType).toBe('image/png')
    expect(fs.readFileSync(resDataUrl.fullPath)).toEqual(pngBytes)

    const gitignorePath = path.join(tmpDir, '.workbench', '.gitignore')
    expect(fs.existsSync(gitignorePath)).toBe(true)
    expect(fs.readFileSync(gitignorePath, 'utf8')).toContain('*')

    expect(() => savePastedImageToAssets(tmpDir, rawBase64, 'image/svg+xml')).toThrow(/Unsupported/)
    expect(() => savePastedImageToAssets(tmpDir, '', 'image/png')).toThrow(/empty/)
    expect(() => savePastedImageToAssets(tmpDir, 'data:image/png;base64,   ', 'image/png')).toThrow(
      /empty/
    )

    const oversizedBase64 = Buffer.alloc(16 * 1024 * 1024 + 1).toString('base64')
    expect(() => savePastedImageToAssets(tmpDir, oversizedBase64, 'image/png')).toThrow(/16 MB/)
  })

  it('searchWorkspaceCards searches across canvases, ranks CID/title ahead of body, respects limit, and skips corrupt JSON', () => {
    const c1 = createCanvasInWorkspace(tmpDir, '架构图')
    const c2 = createCanvasInWorkspace(tmpDir, '任务板')
    const canvasesDir = getWorkspaceCanvasesDir(tmpDir)
    fs.writeFileSync(path.join(canvasesDir, 'broken.canvas'), '{not-valid-json', 'utf8')

    saveCanvasFile(
      c1.summary.fullPath,
      {
        'x-wb': { version: 1, nextCid: 4 },
        nodes: [
          {
            id: 'n-body',
            type: 'text',
            x: 0,
            y: 0,
            width: 200,
            height: 100,
            'x-wb': {
              cid: 'B1',
              title: '普通卡片',
              body: '这里提到了核心关键词 alpha 以及一些上下文说明'
            }
          },
          {
            id: 'n-file',
            type: 'file',
            file: 'docs/alpha-spec.md',
            x: 240,
            y: 0,
            width: 200,
            height: 100,
            'x-wb': { cid: 'F2' }
          }
        ],
        edges: []
      },
      tmpDir
    )

    saveCanvasFile(
      c2.summary.fullPath,
      {
        'x-wb': { version: 1, nextCid: 4 },
        nodes: [
          {
            id: 'n-title',
            type: 'text',
            x: 0,
            y: 0,
            width: 200,
            height: 100,
            'x-wb': {
              cid: 'T1',
              title: 'Alpha 核心模块',
              body: '模块说明'
            }
          },
          {
            id: 'n-cid',
            type: 'text',
            x: 240,
            y: 0,
            width: 200,
            height: 100,
            'x-wb': {
              cid: 'A1',
              title: '编号命中',
              body: '测试'
            }
          },
          {
            id: 'n-group',
            type: 'group',
            label: 'Alpha 分组区域',
            x: 0,
            y: 160,
            width: 400,
            height: 200
          }
        ],
        edges: []
      },
      tmpDir
    )

    const alphaHits = searchWorkspaceCards(tmpDir, 'alpha')
    expect(alphaHits.length).toBe(4)
    // Title/group-label hits rank ahead of file/body hits
    expect(alphaHits[0].nodeId).toBe('n-title')
    expect(alphaHits[1].nodeId).toBe('n-group')
    expect(alphaHits[1].isGroup).toBe(true)
    expect(alphaHits.find((h) => h.nodeId === 'n-file')?.title).toBe('alpha-spec.md')
    expect(alphaHits.find((h) => h.nodeId === 'n-body')?.snippet).toContain('alpha')

    // CID exact/prefix match ranks first
    const a1Hits = searchWorkspaceCards(tmpDir, 'A1')
    expect(a1Hits[0].cid).toBe('A1')
    expect(a1Hits[0].nodeId).toBe('n-cid')

    // Limit is respected
    expect(searchWorkspaceCards(tmpDir, 'alpha', 2)).toHaveLength(2)
    expect(searchWorkspaceCards(tmpDir, '   ')).toEqual([])
  })
})
