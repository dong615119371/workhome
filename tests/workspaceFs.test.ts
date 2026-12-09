import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  assertInsideWorkspace,
  atomicWriteFileSync,
  createCanvasInWorkspace,
  duplicateCanvasFile,
  ensureWorkspaceReady,
  listCompiledSnapshots,
  listWorkspaceCanvases,
  loadSubCanvasBundle,
  readCanvasFile,
  renameCanvasFile,
  sanitizeCanvasBaseName,
  saveCanvasFile,
  writeCompiledMarkdown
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
    const subDir = path.join(tmpDir, 'sub')
    const subCanvas = createCanvasInWorkspace(subDir, '旧方案')
    const renamedSub = renameCanvasFile(subCanvas.summary.fullPath, '子新方案', tmpDir)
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
})
