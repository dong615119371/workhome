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
  readCanvasFile,
  renameCanvasFile,
  sanitizeCanvasBaseName,
  saveCanvasFile,
  writeCompiledMarkdown
} from '../src/main/fs'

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
})
