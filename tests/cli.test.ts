import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runCli } from '../src/cli/commands'
import { readCanvasFile, writeWorkspaceSessionState } from '../src/main/fs'

function writeCanvasDoc(
  filePath: string,
  doc: { nodes: Record<string, unknown>[]; edges?: Record<string, unknown>[]; 'x-wb'?: unknown }
): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, JSON.stringify({ edges: [], ...doc }, null, 2))
}

function seedLinkedWorkspace(workspaceFolder: string) {
  const canvasesDir = path.join(workspaceFolder, '.workbench', 'canvases')
  const mainPath = path.join(canvasesDir, '主画布.canvas')
  const childPath = path.join(canvasesDir, 'child.canvas')
  const notesPath = path.join(workspaceFolder, 'notes.md')
  const compiledPath = path.join(workspaceFolder, '.workbench', 'out', '主画布.md')

  writeCanvasDoc(childPath, { nodes: [], edges: [] })
  fs.writeFileSync(notesPath, '# Notes\n')
  fs.mkdirSync(path.dirname(compiledPath), { recursive: true })
  fs.writeFileSync(compiledPath, '# compiled\n')
  writeCanvasDoc(mainPath, {
    nodes: [
      {
        id: 'n-sub',
        type: 'file',
        file: 'child.canvas',
        label: 'Child board',
        x: 0,
        y: 0,
        width: 240,
        height: 120,
        'x-wb': { cid: 'C1', title: 'Child board' }
      },
      {
        id: 'n-notes',
        type: 'file',
        file: 'notes.md',
        x: 300,
        y: 0,
        width: 240,
        height: 120,
        'x-wb': { cid: 'C2', title: 'Notes' }
      },
      {
        id: 'n-missing',
        type: 'file',
        file: 'missing.md',
        x: 600,
        y: 0,
        width: 240,
        height: 120,
        'x-wb': { cid: 'C3', title: 'Missing note' }
      },
      {
        id: 'n-outside',
        type: 'file',
        file: '../../secret.txt',
        x: 900,
        y: 0,
        width: 240,
        height: 120,
        'x-wb': { cid: 'C4', title: 'Outside ref' }
      }
    ],
    edges: []
  })
  writeWorkspaceSessionState(workspaceFolder, mainPath, '主画布')
  return { mainPath, childPath, notesPath, compiledPath }
}

describe('workhome CLI API', () => {
  let tmpDir = ''

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'workhome-cli-test-'))
  })

  afterEach(() => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('exposes self-documenting help, one-shot guide, and machine-readable JSON schema', () => {
    const helpRes = runCli(['--help'], { cwd: tmpDir, env: {} })
    expect(helpRes.exitCode).toBe(0)
    expect(helpRes.stdout).toContain('non-destructive')
    expect(helpRes.stdout).toContain('canvas propose')
    expect(helpRes.stdout).toContain('workhome guide')
    expect(helpRes.stdout).toContain('workhome files [subpath]')
    expect(helpRes.stdout).toContain('workhome canvas links')
    expect(helpRes.stdout).toContain('compiledMarkdownPath')
    expect(helpRes.stdout).not.toContain('非破坏性')

    const guideRes = runCli(['guide'], { cwd: tmpDir, env: { WORKHOME_WORKSPACE: tmpDir } })
    expect(guideRes.exitCode).toBe(0)
    expect(guideRes.stdout).toContain('# Workhome Agent Guide')
    expect(guideRes.stdout).toContain('workhome canvas propose --stdin --json')
    expect(guideRes.stdout).toContain(tmpDir)
    expect(guideRes.stdout).toContain('workhome files --search spec --max 20 --json')
    expect(guideRes.stdout).toContain('workhome canvas links --json')

    const guideJsonRes = runCli(['guide', '--json'], {
      cwd: tmpDir,
      env: { WORKHOME_WORKSPACE: tmpDir }
    })
    expect(guideJsonRes.exitCode).toBe(0)
    const guideJson = JSON.parse(guideJsonRes.stdout)
    expect(guideJson.context.workspaceFolder).toBe(tmpDir)
    expect(guideJson.schema.enums.cardColor).toContain('glow')

    const schemaRes = runCli(['schema'], { cwd: tmpDir, env: {} })
    expect(schemaRes.exitCode).toBe(0)
    const schema = JSON.parse(schemaRes.stdout)
    expect(schema.enums.cardColor).toContain('glow')
    expect(schema.enums.edgePattern).toEqual(['solid', 'dashed', 'dotted'])
    expect(schema.examples.proposeSideBySide.stdin.cards.length).toBeGreaterThan(0)
    expect(schema.readOnlyCommands.files.syntax).toContain('--hidden')
    expect(schema.readOnlyCommands.canvasLinks.linkFields).toContain('outsideWorkspace')
    expect(schema.readOnlyCommands.canvasList.itemFields).toContain('compiledMarkdownPath')
  })

  it('creates a new canvas from batch JSON, refuses overwrite without --allow-suffix, and supports duplicate', () => {
    const payload = JSON.stringify({
      cards: [
        { ref: 'a', title: '目标卡片', body: '第一段说明', color: 'glow', tag: 'P0' },
        { ref: 'b', title: '执行卡片', body: '第二段说明', color: 'sage' }
      ],
      edges: [
        { from: 'a', to: 'b', label: '推进', color: 'sage', pattern: 'dashed' }
      ]
    })

    const createRes = runCli(
      ['canvas', 'create', '方案一', '--stdin', '--json'],
      { cwd: tmpDir, env: { WORKHOME_WORKSPACE: tmpDir }, stdinText: payload }
    )
    expect(createRes.exitCode).toBe(0)
    const created = JSON.parse(createRes.stdout)
    expect(created.addedCardCount).toBe(2)
    expect(created.addedEdgeCount).toBe(1)
    expect(fs.existsSync(created.fullPath)).toBe(true)

    // Refuses overwrite of existing canvas by default
    const conflictRes = runCli(
      ['canvas', 'create', '方案一', '--json'],
      { cwd: tmpDir, env: { WORKHOME_WORKSPACE: tmpDir } }
    )
    expect(conflictRes.exitCode).toBe(1)
    expect(conflictRes.stderr).toContain('refuses to overwrite')

    // --allow-suffix creates a distinct numbered file
    const suffixedRes = runCli(
      ['canvas', 'create', '方案一', '--allow-suffix', '--json'],
      { cwd: tmpDir, env: { WORKHOME_WORKSPACE: tmpDir } }
    )
    expect(suffixedRes.exitCode).toBe(0)
    expect(JSON.parse(suffixedRes.stdout).fileName).toBe('方案一-2.canvas')

    // Duplicate forks without modifying source
    const dupRes = runCli(
      ['canvas', 'duplicate', '方案一', '--name', '方案一备份', '--json'],
      { cwd: tmpDir, env: { WORKHOME_WORKSPACE: tmpDir } }
    )
    expect(dupRes.exitCode).toBe(0)
    expect(JSON.parse(dupRes.stdout).canvasName).toBe('方案一备份')
  })

  it('resolves active canvas via .workbench/state.json and supports full non-destructive propose/card/edge/compile workflow', () => {
    // Seed a human canvas and mark it active in session state
    const seedRes = runCli(
      [
        'canvas',
        'create',
        '主白板',
        '--data',
        JSON.stringify({
          cards: [{ cid: 'C1', title: '人类原卡片', body: '不可被 AI 修改', color: 'none' }]
        }),
        '--json'
      ],
      { cwd: tmpDir, env: { WORKHOME_WORKSPACE: tmpDir } }
    )
    const mainCanvasPath = JSON.parse(seedRes.stdout).fullPath as string
    writeWorkspaceSessionState(tmpDir, mainCanvasPath, '主白板')
    const originalCardSnapshot = JSON.stringify(readCanvasFile(mainCanvasPath, tmpDir).nodes[0])

    // Propose side-by-side without passing --canvas (auto-resolved from state.json)
    const proposeRes = runCli(
      ['canvas', 'propose', '--stdin', '--json'],
      {
        cwd: tmpDir,
        env: { WORKHOME_WORKSPACE: tmpDir },
        stdinText: JSON.stringify({
          cards: [
            { ref: 'p1', title: 'AI 拆解', body: '右侧对照卡片', color: 'slate' },
            { ref: 'p2', title: '批注建议', body: '补充边界条件', color: 'amber' }
          ],
          edges: [
            { from: 'p1', to: 'p2', label: '衍生', color: 'slate' },
            { from: 'p2', to: 'C1', label: '批注', color: 'amber', pattern: 'dotted' }
          ]
        })
      }
    )
    expect(proposeRes.exitCode).toBe(0)
    expect(fs.existsSync(`${mainCanvasPath}.wb.lock`)).toBe(false)
    const proposed = JSON.parse(proposeRes.stdout)
    expect(proposed.addedCards.map((c: { cid: string }) => c.cid)).toEqual(['B1', 'B2'])

    // Add single card + single edge via granular commands
    const addCardRes = runCli(
      [
        'card',
        'add',
        '--title',
        '补充风险',
        '--body',
        '单卡追加测试',
        '--prefix',
        'B',
        '--color',
        'rust',
        '--collapsed',
        '--near',
        'B1',
        '--json'
      ],
      { cwd: tmpDir, env: { WORKHOME_WORKSPACE: tmpDir } }
    )
    expect(addCardRes.exitCode).toBe(0)
    expect(fs.existsSync(`${mainCanvasPath}.wb.lock`)).toBe(false)
    const addedCard = JSON.parse(addCardRes.stdout).card
    expect(addedCard.cid).toBe('B3')
    expect(addedCard.color).toBe('rust')

    const addEdgeRes = runCli(
      [
        'edge',
        'add',
        '--from',
        'B3',
        '--to',
        'B1',
        '--label',
        '约束',
        '--color',
        'rust',
        '--pattern',
        'dashed',
        '--json'
      ],
      { cwd: tmpDir, env: { WORKHOME_WORKSPACE: tmpDir } }
    )
    expect(addEdgeRes.exitCode).toBe(0)
    expect(fs.existsSync(`${mainCanvasPath}.wb.lock`)).toBe(false)
    expect(JSON.parse(addEdgeRes.stdout).edge.pattern).toBe('dashed')
    expect(fs.readdirSync(tmpDir).filter((name) => name.endsWith('.wb.lock'))).toEqual([])

    // Human card C1 remains byte-for-byte untouched
    const finalDoc = readCanvasFile(mainCanvasPath, tmpDir)
    expect(JSON.stringify(finalDoc.nodes[0])).toBe(originalCardSnapshot)
    expect(finalDoc.nodes).toHaveLength(4)
    expect(finalDoc.edges).toHaveLength(3)

    // Inspect & compile --write
    const getCardRes = runCli(['card', 'get', 'B2', '--json'], {
      cwd: tmpDir,
      env: { WORKHOME_WORKSPACE: tmpDir }
    })
    expect(getCardRes.exitCode).toBe(0)
    expect(JSON.parse(getCardRes.stdout).outgoing[0].toCid).toBe('C1')

    const compileRes = runCli(['canvas', 'compile', '--write', '--json'], {
      cwd: tmpDir,
      env: { WORKHOME_WORKSPACE: tmpDir }
    })
    expect(compileRes.exitCode).toBe(0)
    const compiled = JSON.parse(compileRes.stdout)
    expect(compiled.cardCount).toBe(4)
    expect(compiled.markdown).toContain('[B2]')
    expect(compiled.markdown).toContain('[C1] 人类原卡片: 不可被 AI 修改')
    expect(fs.existsSync(compiled.written.latestPath)).toBe(true)

    // Verbose compile uses the concise English structural skeleton
    const verboseRes = runCli(['canvas', 'compile', '--mode', 'verbose', '--json'], {
      cwd: tmpDir,
      env: { WORKHOME_WORKSPACE: tmpDir }
    })
    expect(verboseRes.exitCode).toBe(0)
    expect(JSON.parse(verboseRes.stdout).markdown).toContain(
      '> 4 cards · 3 edges · 1 flows · Tree outline'
    )
  })

  it('status --json and canvas list --json expose absolute compiled paths and linked sub-canvases', () => {
    const { mainPath, childPath, compiledPath } = seedLinkedWorkspace(tmpDir)
    const env = { WORKHOME_WORKSPACE: tmpDir }

    const statusRes = runCli(['status', '--json'], { cwd: tmpDir, env })
    expect(statusRes.exitCode).toBe(0)
    const status = JSON.parse(statusRes.stdout)
    expect(status.workspaceFolder).toBe(path.resolve(tmpDir))
    expect(status.activeCanvas.fullPath).toBe(mainPath)
    expect(status.activeCanvas.compiledMarkdownPath).toBe(compiledPath)
    expect(status.activeCanvas.compiledMarkdownExists).toBe(true)
    expect(status.activeCanvas.linkedSubCanvases).toEqual([
      {
        cid: 'C1',
        file: 'child.canvas',
        resolvedPath: childPath,
        exists: true,
        outsideWorkspace: false
      }
    ])
    const statusMain = status.canvases.find((c: { name: string }) => c.name === '主画布')
    expect(statusMain.fullPath).toBe(mainPath)
    expect(statusMain.compiledMarkdownPath).toBe(compiledPath)
    expect(statusMain.compiledMarkdownExists).toBe(true)
    expect(statusMain.nodeCount).toBe(4)
    expect(typeof statusMain.updatedAt).toBe('number')
    expect(statusMain.isActive).toBe(true)
    expect(statusMain.linkedSubCanvases).toHaveLength(1)

    const listRes = runCli(['canvas', 'list', '--json'], { cwd: tmpDir, env })
    expect(listRes.exitCode).toBe(0)
    const list = JSON.parse(listRes.stdout)
    const item = list.canvases.find((c: { name: string }) => c.name === '主画布')
    expect(item.fullPath).toBe(mainPath)
    expect(path.isAbsolute(item.fullPath)).toBe(true)
    expect(item.compiledMarkdownPath).toBe(compiledPath)
    expect(path.isAbsolute(item.compiledMarkdownPath)).toBe(true)
    expect(item.compiledMarkdownExists).toBe(true)
    expect(item.linkedSubCanvases[0].resolvedPath).toBe(childPath)
    expect(item.isActive).toBe(true)

    const plainRes = runCli(['canvas', 'list'], { cwd: tmpDir, env })
    expect(plainRes.exitCode).toBe(0)
    expect(plainRes.stdout).toContain(mainPath)
    expect(plainRes.stdout).toContain(compiledPath)
    expect(plainRes.stdout).toContain('child.canvas')
    const statusText = runCli(['status'], { cwd: tmpDir, env })
    expect(statusText.stdout).toContain(compiledPath)
  })

  it('files --json lists directories, searches the workspace, and rejects escaping subpaths', () => {
    const subDir = path.join(tmpDir, 'subdir')
    const subFile = path.join(subDir, 'a.md')
    const rootFile = path.join(tmpDir, 'root.txt')
    const hiddenFile = path.join(tmpDir, '.hidden.md')
    fs.mkdirSync(subDir, { recursive: true })
    fs.writeFileSync(subFile, '# A\n')
    fs.writeFileSync(rootFile, 'root\n')
    fs.writeFileSync(hiddenFile, 'hidden\n')
    const env = { WORKHOME_WORKSPACE: tmpDir }

    const rootRes = runCli(['files', '--json'], { cwd: tmpDir, env })
    expect(rootRes.exitCode).toBe(0)
    const root = JSON.parse(rootRes.stdout)
    expect(root.subpath).toBe(path.resolve(tmpDir))
    expect(root.entries.some((e: { relPath: string }) => e.relPath === 'root.txt')).toBe(true)
    expect(root.entries.some((e: { relPath: string }) => e.relPath === '.hidden.md')).toBe(false)
    const rootEntry = root.entries.find((e: { relPath: string }) => e.relPath === 'root.txt')
    expect(rootEntry.fullPath).toBe(rootFile)
    expect(rootEntry.isDir).toBe(false)

    const hiddenRes = runCli(['files', '--hidden', '--json'], { cwd: tmpDir, env })
    expect(hiddenRes.exitCode).toBe(0)
    expect(
      JSON.parse(hiddenRes.stdout).entries.some(
        (e: { relPath: string }) => e.relPath === '.hidden.md'
      )
    ).toBe(true)

    const subRes = runCli(['files', 'subdir', '--json'], { cwd: tmpDir, env })
    expect(subRes.exitCode).toBe(0)
    const sub = JSON.parse(subRes.stdout)
    expect(sub.subpath).toBe(subDir)
    expect(sub.entries[0].relPath).toBe('subdir/a.md')
    expect(sub.entries[0].fullPath).toBe(subFile)

    const searchRes = runCli(['files', '--search', 'a.md', '--json'], { cwd: tmpDir, env })
    expect(searchRes.exitCode).toBe(0)
    const search = JSON.parse(searchRes.stdout)
    const match = search.entries.find((e: { relPath: string }) => e.relPath === 'subdir/a.md')
    expect(match.fullPath).toBe(subFile)
    expect(match.isDir).toBe(false)

    const cappedRes = runCli(['files', '--max', '1', '--json'], { cwd: tmpDir, env })
    expect(cappedRes.exitCode).toBe(0)
    const capped = JSON.parse(cappedRes.stdout)
    expect(capped.count).toBe(1)
    expect(capped.truncated).toBe(true)

    const escapeRes = runCli(['files', '../..', '--json'], { cwd: tmpDir, env })
    expect(escapeRes.exitCode).toBe(1)
    expect(escapeRes.stdout).toBe('')
    expect(escapeRes.stderr).toContain('Path escapes the current workspace')
    expect(JSON.parse(escapeRes.stderr).ok).toBe(false)
  })

  it('canvas links --json audits sub-canvas, file, missing and outside-workspace references', () => {
    const { mainPath, childPath, notesPath } = seedLinkedWorkspace(tmpDir)
    const env = { WORKHOME_WORKSPACE: tmpDir }

    const res = runCli(['canvas', 'links', '--json'], { cwd: tmpDir, env })
    expect(res.exitCode).toBe(0)
    const parsed = JSON.parse(res.stdout)
    expect(parsed.canvasPath).toBe(mainPath)
    expect(parsed.linkCount).toBe(4)
    const byCid = (cid: string) =>
      parsed.links.find((link: { cid: string }) => link.cid === cid)

    const sub = byCid('C1')
    expect(sub.title).toBe('Child board')
    expect(sub.rawRef).toBe('child.canvas')
    expect(sub.kind).toBe('sub-canvas')
    expect(sub.resolvedPath).toBe(childPath)
    expect(sub.exists).toBe(true)
    expect(sub.outsideWorkspace).toBe(false)

    const existingFile = byCid('C2')
    expect(existingFile.kind).toBe('file')
    expect(existingFile.resolvedPath).toBe(notesPath)
    expect(existingFile.exists).toBe(true)

    const missingFile = byCid('C3')
    expect(missingFile.kind).toBe('file')
    expect(missingFile.resolvedPath).toBe(path.join(tmpDir, 'missing.md'))
    expect(missingFile.exists).toBe(false)
    expect(missingFile.outsideWorkspace).toBe(false)

    const outside = byCid('C4')
    expect(outside.rawRef).toBe('../../secret.txt')
    expect(outside.kind).toBe('file')
    expect(outside.resolvedPath).toBeNull()
    expect(outside.exists).toBe(false)
    expect(outside.outsideWorkspace).toBe(true)

    const textRes = runCli(['canvas', 'links'], { cwd: tmpDir, env })
    expect(textRes.exitCode).toBe(0)
    expect(textRes.stdout).toContain('[C1]')
    expect(textRes.stdout).toContain('kind=sub-canvas')
    expect(textRes.stdout).toContain('outsideWorkspace=true')
  })

  it('hard-blocks all destructive verbs (delete/update/rename/remove) without touching disk', () => {
    const seedRes = runCli(
      [
        'canvas',
        'create',
        '受保护画布',
        '--data',
        JSON.stringify({ cards: [{ cid: 'C1', title: '受保护卡片' }] }),
        '--json'
      ],
      { cwd: tmpDir, env: { WORKHOME_WORKSPACE: tmpDir } }
    )
    const filePath = JSON.parse(seedRes.stdout).fullPath as string
    const beforeBytes = fs.readFileSync(filePath, 'utf8')

    const forbiddenCalls = [
      ['card', 'delete', 'C1', '--json'],
      ['card', 'update', 'C1', '--title', '被改了', '--json'],
      ['canvas', 'delete', '受保护画布', '--json'],
      ['canvas', 'rename', '受保护画布', '改名', '--json'],
      ['edge', 'remove', 'e1', '--json']
    ]

    for (const args of forbiddenCalls) {
      const res = runCli(args, { cwd: tmpDir, env: { WORKHOME_WORKSPACE: tmpDir } })
      expect(res.exitCode).toBe(2)
      const parsed = JSON.parse(res.stderr)
      expect(parsed.code).toBe('FORBIDDEN_DESTRUCTIVE_OP')
      expect(parsed.error).toContain('strictly non-destructive')
      expect(parsed.error).toContain('workhome canvas create')
    }

    // canvas edit and edge edit stay hard-blocked even after card edit carve-out
    for (const args of [
      ['canvas', 'edit', '受保护画布', '--json'],
      ['edge', 'edit', 'e1', '--json'],
      ['card', 'patch', 'C1', '--json']
    ]) {
      const res = runCli(args, { cwd: tmpDir, env: { WORKHOME_WORKSPACE: tmpDir } })
      expect(res.exitCode).toBe(2)
      expect(JSON.parse(res.stderr).code).toBe('FORBIDDEN_DESTRUCTIVE_OP')
    }

    expect(fs.readFileSync(filePath, 'utf8')).toBe(beforeBytes)
  })

  it('supports whitelist-only card edit on [editable] cards and rejects unprotected, locked, and read-only canvases with exitCode 2', () => {
    const mainPath = path.join(tmpDir, '.workbench', 'canvases', '协作板.canvas')
    const subPath = path.join(tmpDir, '.workbench', 'canvases', 'sub.canvas')
    writeCanvasDoc(mainPath, {
      'x-wb': { version: 1, nextCid: 5 },
      nodes: [
        {
          id: 'n-edit',
          type: 'text',
          x: 40,
          y: 50,
          width: 280,
          height: 140,
          text: '# 旧标题\n\n旧正文',
          'x-wb': {
            cid: 'C1',
            title: '旧标题',
            body: '旧正文',
            tag: 'draft',
            colorPreset: 'stone',
            collapsed: true,
            aiEditable: true
          }
        },
        {
          id: 'n-prot',
          type: 'text',
          x: 400,
          y: 50,
          width: 260,
          height: 120,
          text: '# 人类原卡',
          'x-wb': { cid: 'C2', title: '人类原卡', body: '禁止改写' }
        },
        {
          id: 'n-lock',
          type: 'text',
          x: 700,
          y: 50,
          width: 260,
          height: 120,
          text: '# 锁定卡',
          'x-wb': { cid: 'C3', title: '锁定卡', aiEditable: true, locked: true }
        },
        {
          id: 'n-portal',
          type: 'file',
          file: 'sub.canvas',
          x: 40,
          y: 260,
          width: 240,
          height: 120,
          'x-wb': { cid: 'C4', title: '子画布入口', aiEditable: true }
        }
      ],
      edges: []
    })
    writeCanvasDoc(subPath, {
      'x-wb': { version: 1, nextCid: 3 },
      nodes: [
        {
          id: 's1',
          type: 'text',
          x: 0,
          y: 0,
          width: 240,
          height: 120,
          text: '# 子卡未授权',
          'x-wb': { cid: 'A1', title: '子卡未授权', body: '不可继承' }
        },
        {
          id: 's2',
          type: 'text',
          x: 300,
          y: 0,
          width: 240,
          height: 120,
          text: '# 子卡已授权',
          'x-wb': { cid: 'A2', title: '子卡已授权', aiEditable: true }
        }
      ],
      edges: []
    })
    writeWorkspaceSessionState(tmpDir, mainPath, '协作板')
    const env = { WORKHOME_WORKSPACE: tmpDir }

    // Read APIs expose readOnly, aiEditable, and locked flags
    const readRes = runCli(['canvas', 'read', '--json'], { cwd: tmpDir, env })
    expect(readRes.exitCode).toBe(0)
    const readJson = JSON.parse(readRes.stdout)
    expect(readJson.readOnly).toBe(false)
    expect(readJson.cards.find((c: { cid: string }) => c.cid === 'C1').aiEditable).toBe(true)
    expect(readJson.cards.find((c: { cid: string }) => c.cid === 'C2').aiEditable).toBe(false)
    expect(readJson.cards.find((c: { cid: string }) => c.cid === 'C3').locked).toBe(true)

    const getRes = runCli(['card', 'get', 'C3', '--json'], { cwd: tmpDir, env })
    expect(getRes.exitCode).toBe(0)
    expect(JSON.parse(getRes.stdout).card.locked).toBe(true)
    expect(JSON.parse(getRes.stdout).card.aiEditable).toBe(true)

    // Happy path: edit authorized C1 in-place (including space-separated `--collapsed false`)
    const editRes = runCli(
      [
        'card',
        'edit',
        'C1',
        '--title',
        '新标题',
        '--body',
        '新正文内容',
        '--tag',
        'final',
        '--color',
        'glow',
        '--collapsed',
        'false',
        '--json'
      ],
      { cwd: tmpDir, env }
    )
    expect(editRes.exitCode).toBe(0)
    const editedPayload = JSON.parse(editRes.stdout)
    expect(editedPayload.action).toBe('card.edit')
    expect(editedPayload.card).toEqual({
      id: 'n-edit',
      cid: 'C1',
      title: '新标题',
      color: 'glow'
    })
    const docAfterEdit = readCanvasFile(mainPath, tmpDir)
    const c1 = docAfterEdit.nodes.find((n) => n.id === 'n-edit')!
    expect(c1.x).toBe(40)
    expect(c1.y).toBe(50)
    expect(c1.text).toBe('# 新标题\n\n新正文内容')
    expect(c1['x-wb']).toEqual({
      cid: 'C1',
      title: '新标题',
      body: '新正文内容',
      tag: 'final',
      colorPreset: 'glow',
      collapsed: false,
      aiEditable: true
    })

    // Unprotected card C2 -> exitCode 2 CARD_NOT_AI_EDITABLE without writing
    const mainBeforeReject = fs.readFileSync(mainPath, 'utf8')
    const protRes = runCli(['card', 'edit', 'C2', '--title', '越权', '--json'], { cwd: tmpDir, env })
    expect(protRes.exitCode).toBe(2)
    expect(JSON.parse(protRes.stderr).code).toBe('CARD_NOT_AI_EDITABLE')
    expect(fs.readFileSync(mainPath, 'utf8')).toBe(mainBeforeReject)

    // Locked card C3 -> exitCode 2 CARD_LOCKED without writing
    const lockRes = runCli(['card', 'edit', 'C3', '--title', '强改', '--json'], { cwd: tmpDir, env })
    expect(lockRes.exitCode).toBe(2)
    expect(JSON.parse(lockRes.stderr).code).toBe('CARD_LOCKED')
    expect(fs.readFileSync(mainPath, 'utf8')).toBe(mainBeforeReject)

    // Sub-canvas permissions never inherit from C4 portal: A1 rejected, explicit `--canvas sub.canvas` A2 allowed
    const subBefore = fs.readFileSync(subPath, 'utf8')
    const subReject = runCli(
      ['card', 'edit', 'A1', '--canvas', 'sub.canvas', '--title', '越权子卡', '--json'],
      { cwd: tmpDir, env }
    )
    expect(subReject.exitCode).toBe(2)
    expect(JSON.parse(subReject.stderr).code).toBe('CARD_NOT_AI_EDITABLE')
    expect(fs.readFileSync(subPath, 'utf8')).toBe(subBefore)

    const subOk = runCli(
      ['card', 'edit', 'A2', '--canvas', 'sub.canvas', '--body', '子卡已更新', '--json'],
      { cwd: tmpDir, env }
    )
    expect(subOk.exitCode).toBe(0)
    expect(readCanvasFile(subPath, tmpDir).nodes.find((n) => n.id === 's2')?.['x-wb']?.body).toBe(
      '子卡已更新'
    )

    // Read-only canvas blocks propose, card add, edge add, and card edit with exitCode 2 CANVAS_READ_ONLY
    const roPath = path.join(tmpDir, '.workbench', 'canvases', '只读图.canvas')
    writeCanvasDoc(roPath, {
      'x-wb': { version: 1, nextCid: 3, readOnly: true },
      nodes: [
        {
          id: 'ro1',
          type: 'text',
          x: 0,
          y: 0,
          width: 240,
          height: 120,
          text: '# 只读卡1',
          'x-wb': { cid: 'C1', title: '只读卡1', aiEditable: true }
        },
        {
          id: 'ro2',
          type: 'text',
          x: 300,
          y: 0,
          width: 240,
          height: 120,
          text: '# 只读卡2',
          'x-wb': { cid: 'C2', title: '只读卡2' }
        }
      ],
      edges: []
    })
    const roBytes = fs.readFileSync(roPath, 'utf8')

    // status & canvas list surface readOnly boolean
    const statusJson = JSON.parse(runCli(['status', '--json'], { cwd: tmpDir, env }).stdout)
    expect(statusJson.canvases.find((c: { name: string }) => c.name === '只读图').readOnly).toBe(true)
    expect(statusJson.canvases.find((c: { name: string }) => c.name === '协作板').readOnly).toBe(false)
    const listJson = JSON.parse(runCli(['canvas', 'list', '--json'], { cwd: tmpDir, env }).stdout)
    expect(listJson.canvases.find((c: { name: string }) => c.name === '只读图').readOnly).toBe(true)

    const roCalls = [
      ['card', 'edit', 'C1', '--canvas', '只读图', '--title', '改写', '--json'],
      ['card', 'add', '--canvas', '只读图', '--title', '新增卡', '--json'],
      ['edge', 'add', '--canvas', '只读图', '--from', 'C1', '--to', 'C2', '--json'],
      [
        'canvas',
        'propose',
        '--canvas',
        '只读图',
        '--data',
        JSON.stringify({ cards: [{ title: 'AI 提案' }] }),
        '--json'
      ]
    ]
    for (const args of roCalls) {
      const res = runCli(args, { cwd: tmpDir, env })
      expect(res.exitCode).toBe(2)
      expect(JSON.parse(res.stderr).code).toBe('CANVAS_READ_ONLY')
    }
    expect(fs.readFileSync(roPath, 'utf8')).toBe(roBytes)

    // Docs document card edit, read-only canvases, and explicit --canvas sub-canvas scope
    const help = runCli(['--help'], { cwd: tmpDir, env }).stdout
    expect(help).toContain('workhome card edit')
    expect(help).toContain('(read-only)')
    expect(help).toContain('--canvas <sub.canvas>')
    const guide = runCli(['guide'], { cwd: tmpDir, env }).stdout
    expect(guide).toContain('只读图 (read-only)')
    expect(guide).toContain('workhome card edit')
    const schema = JSON.parse(runCli(['schema'], { cwd: tmpDir, env }).stdout)
    expect(schema.authorizedWriteCommands.cardEdit.errorCodes).toEqual([
      'CANVAS_READ_ONLY',
      'CARD_NOT_AI_EDITABLE',
      'CARD_LOCKED'
    ])
    expect(schema.readOnlyCommands.canvasList.itemFields).toContain('readOnly')
  })
})
