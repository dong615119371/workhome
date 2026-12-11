import fs from 'fs'
import path from 'path'
import { compileCanvasToMarkdown } from '@shared/compiler'
import { computeCanvasBounds, type LayoutDirection } from '@shared/canvasLayout'
import {
  appendCardToDoc,
  appendEdgeToDoc,
  appendSubgraphToDoc,
  editAuthorizedCardInDoc,
  isCanvasReadOnly,
  resolveNodeByRef,
  validateCanvasSide,
  validateCardColor,
  validateEdgeColor,
  validateEdgePattern,
  type BatchGraphSpec,
  type CardEditPatch
} from '@shared/canvasMutation'
import {
  LEGACY_KIND_LABEL,
  extractNodeTitleAndBody,
  normalizeCardCid,
  type CanvasDoc,
  type CanvasNodeRaw,
  type CardColorPreset,
  type CompileMode
} from '@shared/types'
import {
  assertInsideWorkspace,
  createEmptyCanvasDoc,
  duplicateCanvasFile,
  getCompiledMarkdownPath,
  getWorkspaceCanvasesDir,
  listWorkspaceCanvases,
  listWorkspaceDir,
  loadSubCanvasBundle,
  readCanvasFile,
  readWorkspaceSessionState,
  sanitizeCanvasBaseName,
  saveCanvasFile,
  searchWorkspaceFiles,
  writeCompiledMarkdown
} from '../main/fs'
import { ensureWorkbenchGitignore } from '../main/fs/sessionState'
import { withFileLockSync } from '../main/fs/pathGuard'
import { getBoolFlag, getNumberFlag, getStringFlag, parseArgv } from './argParser'
import {
  buildGuideText,
  buildHelpText,
  buildSchemaPayload,
  CLI_VERSION,
  NON_DESTRUCTIVE_ERROR
} from './docs'

export interface CliIo {
  cwd?: string
  env?: NodeJS.ProcessEnv
  stdinText?: string
}

export interface CliRunResult {
  exitCode: number
  stdout: string
  stderr: string
}

const FORBIDDEN_VERBS = new Set([
  'delete',
  'del',
  'rm',
  'remove',
  'trash',
  'update',
  'edit',
  'set',
  'modify',
  'patch',
  'rename',
  'mv',
  'move',
  'overwrite',
  'replace',
  'clear',
  'reset',
  'reverse',
  'disconnect'
])

class CliPermissionError extends Error {
  readonly code: string
  readonly exitCode = 2

  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

function assertWritableCanvas(doc: CanvasDoc, canvasPath: string): void {
  if (isCanvasReadOnly(doc)) {
    throw new CliPermissionError(
      'CANVAS_READ_ONLY',
      `Canvas "${path.basename(canvasPath)}" is marked read-only; CLI writes are blocked.`
    )
  }
}

function getOptionalStringValueFlag(
  flags: Record<string, string | boolean>,
  key: string
): string | undefined {
  const v = flags[key]
  if (v === undefined) return undefined
  if (v === true) {
    throw new Error(`Flag --${key} expects a value`)
  }
  return typeof v === 'string' ? v : undefined
}

function parseOptionalBoolFlag(
  flags: Record<string, string | boolean>,
  key: string
): boolean | undefined {
  const v = flags[key]
  if (v === undefined) return undefined
  if (typeof v === 'boolean') return v
  const lower = v.trim().toLowerCase()
  if (lower === 'true' || lower === '1') return true
  if (lower === 'false' || lower === '0') return false
  throw new Error(`Invalid --${key} value "${v}" (expected: true | false)`)
}

function formatOut(data: unknown, asJson: boolean, textFallback: string): string {
  if (asJson) return JSON.stringify(data, null, 2) + '\n'
  return textFallback.endsWith('\n') ? textFallback : textFallback + '\n'
}

function formatError(message: string, asJson: boolean, code = 'ERROR'): string {
  if (asJson) return JSON.stringify({ ok: false, code, error: message }, null, 2) + '\n'
  return `Error: ${message}\n`
}

const LIST_JOINER = ', '

function samePath(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  return path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
}

function resolveWorkspaceFolder(
  flags: Record<string, string | boolean>,
  cwd: string,
  env: NodeJS.ProcessEnv
): string {
  const fromFlag = getStringFlag(flags, 'workspace')
  if (fromFlag) return path.resolve(cwd, fromFlag)
  const fromEnv = env.WORKHOME_WORKSPACE?.trim()
  if (fromEnv) return path.resolve(fromEnv)
  return path.resolve(cwd)
}

function resolveCanvasPath(
  workspaceFolder: string,
  canvasArg: string | undefined,
  env: NodeJS.ProcessEnv
): string {
  const info = listWorkspaceCanvases(workspaceFolder)
  const rawRef = canvasArg?.trim()

  if (rawRef) {
    // 1. Direct path inside workspace (`.workbench/canvases/`, relative, or absolute)
    const canvasesDir = getWorkspaceCanvasesDir(workspaceFolder)
    const rawCandidates = path.isAbsolute(rawRef)
      ? [rawRef]
      : [path.resolve(canvasesDir, rawRef), path.resolve(workspaceFolder, rawRef)]
    const expanded: string[] = []
    for (const c of rawCandidates) {
      expanded.push(c)
      if (!c.toLowerCase().endsWith('.canvas')) expanded.push(`${c}.canvas`)
    }
    for (const p of expanded) {
      try {
        const safe = assertInsideWorkspace(workspaceFolder, p)
        if (safe.toLowerCase().endsWith('.canvas') && fs.existsSync(safe)) {
          return safe
        }
      } catch {
        // Fall through to name matching
      }
    }

    // 2. Match by canvas display name or filename (case-insensitive)
    const lower = rawRef.toLowerCase()
    const baseLower = lower.replace(/\.canvas$/i, '')
    const matched = info.canvases.find(
      (c) => c.name.toLowerCase() === baseLower || c.fileName.toLowerCase() === lower
    )
    if (matched) return matched.fullPath

    const available = info.canvases.map((c) => c.name).join(LIST_JOINER) || '(none)'
    throw new Error(
      `Canvas "${rawRef}" not found. Available canvases in this workspace: ${available}`
    )
  }

  // 3. Explicit env active canvas
  const envActive = env.WORKHOME_ACTIVE_CANVAS?.trim()
  if (envActive) {
    const candidate = path.isAbsolute(envActive)
      ? envActive
      : path.resolve(workspaceFolder, envActive)
    const safe = assertInsideWorkspace(workspaceFolder, candidate)
    if (fs.existsSync(safe)) return safe
  }

  // 4. Live session state written by Workhome desktop
  const session = readWorkspaceSessionState(workspaceFolder)
  if (session?.activeCanvasPath) {
    try {
      const raw = session.activeCanvasPath.trim()
      const candidate = path.isAbsolute(raw) ? raw : path.resolve(workspaceFolder, raw)
      const safe = assertInsideWorkspace(workspaceFolder, candidate)
      if (fs.existsSync(safe)) return safe
    } catch {
      // ignore stale state
    }
  }

  // 5. Fallback when workspace has exactly one canvas
  if (info.canvases.length === 1) {
    return info.canvases[0].fullPath
  }

  if (info.canvases.length === 0) {
    throw new Error(
      `No .canvas file found in workspace ${workspaceFolder}. Run \`workhome canvas create <name>\` first.`
    )
  }

  const names = info.canvases.map((c) => c.name).join(LIST_JOINER)
  throw new Error(
    `No active canvas is selected and this workspace has multiple canvases. Specify one with --canvas <name>: ${names}`
  )
}

function parseLayoutDirection(raw?: string): LayoutDirection {
  if (!raw) return 'lr'
  if (raw === 'lr' || raw === 'tb' || raw === 'grid') return raw
  throw new Error(`Invalid layout direction "${raw}" (expected: lr | tb | grid)`)
}

function readBatchPayload(
  flags: Record<string, string | boolean>,
  cwd: string,
  workspaceFolder: string,
  stdinText?: string
): BatchGraphSpec | null {
  const inlineData = getStringFlag(flags, 'data')
  const filePath = getStringFlag(flags, 'file')
  const useStdin = getBoolFlag(flags, 'stdin')

  let rawJson: string | undefined
  if (inlineData !== undefined) {
    rawJson = inlineData
  } else if (filePath !== undefined) {
    const candidate = path.isAbsolute(filePath) ? filePath : path.resolve(cwd, filePath)
    const resolved = assertInsideWorkspace(workspaceFolder, candidate)
    if (!fs.existsSync(resolved)) {
      throw new Error(`JSON file not found inside workspace: ${path.relative(workspaceFolder, resolved)}`)
    }
    rawJson = fs.readFileSync(resolved, 'utf8')
  } else if (useStdin || (stdinText && stdinText.trim().length > 0)) {
    rawJson = stdinText ?? ''
  }

  if (rawJson === undefined) return null
  const trimmed = rawJson.trim()
  if (!trimmed) {
    throw new Error('Batch JSON payload is empty')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch (err) {
    throw new Error(`Failed to parse JSON: ${err instanceof Error ? err.message : String(err)}`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Batch JSON must be an object shaped like { "cards": [...], "edges": [...] }')
  }
  const obj = parsed as Record<string, unknown>
  if (obj.cards !== undefined && !Array.isArray(obj.cards)) {
    throw new Error('Batch JSON field "cards" must be an array')
  }
  if (obj.edges !== undefined && !Array.isArray(obj.edges)) {
    throw new Error('Batch JSON field "edges" must be an array')
  }
  return obj as BatchGraphSpec
}

interface CanvasFileLinkInfo {
  cid: string
  title: string
  rawRef: string
  kind: 'sub-canvas' | 'file'
  resolvedPath: string | null
  exists: boolean
  outsideWorkspace: boolean
}

type LinkedSubCanvasInfo = Pick<
  CanvasFileLinkInfo,
  'cid' | 'resolvedPath' | 'exists' | 'outsideWorkspace'
> & { file: string }

interface EnrichedCanvasInfo {
  name: string
  fileName: string
  fullPath: string
  updatedAt: number
  nodeCount: number
  compiledMarkdownPath: string
  compiledMarkdownExists: boolean
  readOnly: boolean
  isActive: boolean
  linkedSubCanvases: LinkedSubCanvasInfo[]
}

/**
 * Normalize valueless / space-separated boolean flags:
 * - `--hidden` keeps positional targets like `files --hidden docs` intact.
 * - `--collapsed true|false|1|0` is rewritten to `--collapsed=<val>` because
 *   `argParser` treats `collapsed` as a boolean flag unless `=` is used.
 */
function normalizeCliArgv(argv: string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (token === '--hidden') {
      const next = argv[i + 1]
      const hasExplicitValue =
        next !== undefined && !next.startsWith('--') && /^(true|false|1|0)$/i.test(next)
      out.push(hasExplicitValue ? token : '--hidden=true')
      continue
    }
    if (token === '--collapsed') {
      const next = argv[i + 1]
      if (next !== undefined && !next.startsWith('--') && /^(true|false|1|0)$/i.test(next)) {
        out.push(`--collapsed=${next}`)
        i += 1
        continue
      }
    }
    out.push(token)
  }
  return out
}

function resolveWorkspaceSubpath(workspaceFolder: string, subpath: string): string {
  const raw = subpath.trim()
  if (!raw) return assertInsideWorkspace(workspaceFolder, workspaceFolder)
  const resolved = path.isAbsolute(raw) ? raw : path.resolve(workspaceFolder, raw)
  return assertInsideWorkspace(workspaceFolder, resolved)
}

function readMaxEntriesFlag(
  flags: Record<string, string | boolean>,
  fallback: number
): number {
  if (flags.max === true) throw new Error('Flag --max expects a positive integer')
  const raw = getNumberFlag(flags, 'max') ?? fallback
  if (!Number.isInteger(raw) || raw < 1) {
    throw new Error('Flag --max expects a positive integer')
  }
  return raw
}

function isHiddenRelPath(relPath: string): boolean {
  return relPath.split('/').some((seg) => seg.startsWith('.') && seg !== '.')
}

function resolveWorkspaceFileReference(
  workspaceFolder: string,
  fromCanvasPath: string,
  rawRef: string
): Pick<CanvasFileLinkInfo, 'resolvedPath' | 'exists' | 'outsideWorkspace'> {
  const trimmed = rawRef.trim()
  const isCanvasRef = trimmed.toLowerCase().endsWith('.canvas')
  const fromDir = path.dirname(fromCanvasPath)
  const canvasesDir = path.resolve(getWorkspaceCanvasesDir(workspaceFolder))
  const relFromCanvases = path.relative(canvasesDir, path.resolve(fromDir))
  const inCanvasesDir =
    relFromCanvases === '' ||
    (!relFromCanvases.startsWith('..') && !path.isAbsolute(relFromCanvases))
  const candidates = path.isAbsolute(trimmed)
    ? [trimmed]
    : isCanvasRef
      ? [
          path.resolve(fromDir, trimmed),
          path.resolve(canvasesDir, trimmed),
          path.resolve(workspaceFolder, trimmed)
        ]
      : inCanvasesDir
        ? [path.resolve(workspaceFolder, trimmed)]
        : [path.resolve(workspaceFolder, trimmed), path.resolve(fromDir, trimmed)]

  const safeCandidates: string[] = []
  const seen = new Set<string>()
  for (const candidate of candidates) {
    try {
      const safe = assertInsideWorkspace(workspaceFolder, candidate)
      const key = process.platform === 'win32' ? safe.toLowerCase() : safe
      if (seen.has(key)) continue
      seen.add(key)
      safeCandidates.push(safe)
    } catch {
      // Outside-workspace targets are reported without their resolved path.
    }
  }

  if (safeCandidates.length === 0) {
    return { resolvedPath: null, exists: false, outsideWorkspace: true }
  }

  for (const safe of safeCandidates) {
    if (fs.existsSync(safe)) {
      return { resolvedPath: safe, exists: true, outsideWorkspace: false }
    }
  }
  return { resolvedPath: safeCandidates[0], exists: false, outsideWorkspace: false }
}

function inspectCanvasFileLinks(
  workspaceFolder: string,
  canvasPath: string
): CanvasFileLinkInfo[] {
  const safeCanvasPath = assertInsideWorkspace(workspaceFolder, canvasPath)
  let doc: CanvasDoc
  try {
    doc = readCanvasFile(safeCanvasPath, workspaceFolder)
  } catch {
    return []
  }

  const links: CanvasFileLinkInfo[] = []
  for (const node of doc.nodes ?? []) {
    if (node.type !== 'file') continue
    if (typeof node.file !== 'string') continue
    const rawRef = node.file
    const trimmed = rawRef.trim()
    if (!trimmed) continue
    const { title } = extractNodeTitleAndBody(node)
    links.push({
      cid: node['x-wb']?.cid || node.id,
      title: title || node.label || path.basename(trimmed),
      rawRef,
      kind: trimmed.toLowerCase().endsWith('.canvas') ? 'sub-canvas' : 'file',
      ...resolveWorkspaceFileReference(workspaceFolder, safeCanvasPath, trimmed)
    })
  }
  return links
}

function toLinkedSubCanvases(links: CanvasFileLinkInfo[]): LinkedSubCanvasInfo[] {
  return links
    .filter((link) => link.kind === 'sub-canvas')
    .map((link) => ({
      cid: link.cid,
      file: link.rawRef,
      resolvedPath: link.resolvedPath,
      exists: link.exists,
      outsideWorkspace: link.outsideWorkspace
    }))
}

function buildEnrichedCanvases(
  workspaceFolder: string,
  canvases: ReadonlyArray<{
    name: string
    fileName: string
    fullPath: string
    updatedAt: number
    nodeCount: number
    readOnly?: boolean
  }>,
  activeCanvasPath: string | null
): EnrichedCanvasInfo[] {
  return canvases.map((c) => {
    const fullPath = assertInsideWorkspace(workspaceFolder, c.fullPath)
    const compiledMarkdownPath = getCompiledMarkdownPath(workspaceFolder, c.name, 'full')
    const links = inspectCanvasFileLinks(workspaceFolder, fullPath)
    return {
      ...c,
      fullPath,
      compiledMarkdownPath,
      compiledMarkdownExists: fs.existsSync(compiledMarkdownPath),
      readOnly: Boolean(c.readOnly),
      isActive: samePath(fullPath, activeCanvasPath),
      linkedSubCanvases: toLinkedSubCanvases(links)
    }
  })
}

function formatLinkedSubCanvases(links: LinkedSubCanvasInfo[]): string[] {
  if (links.length === 0) return ['    linked sub-canvases: (none)']
  return [
    '    linked sub-canvases:',
    ...links.map(
      (link) =>
        `      - [${link.cid}] ${link.file} -> ${link.resolvedPath ?? '(outside workspace)'} ` +
        `(${link.outsideWorkspace ? 'outside workspace' : link.exists ? 'exists' : 'missing'})`
    )
  ]
}

function resolveActiveCanvasPath(
  workspaceFolder: string,
  flags: Record<string, string | boolean>,
  env: NodeJS.ProcessEnv
): string | null {
  try {
    const explicit = resolveCanvasPath(
      workspaceFolder,
      getStringFlag(flags, 'canvas'),
      env
    )
    return assertInsideWorkspace(workspaceFolder, explicit)
  } catch {
    // Fall through to raw session/env hints below.
  }

  const hints = [env.WORKHOME_ACTIVE_CANVAS, readWorkspaceSessionState(workspaceFolder)?.activeCanvasPath]
  for (const hint of hints) {
    const raw = hint?.trim()
    if (!raw) continue
    try {
      const candidate = path.isAbsolute(raw) ? raw : path.resolve(workspaceFolder, raw)
      const safe = assertInsideWorkspace(workspaceFolder, candidate)
      if (fs.existsSync(safe)) return safe
    } catch {
      // Ignore stale or out-of-workspace state.
    }
  }
  return null
}

function summarizeDocForRead(canvasPath: string, doc: CanvasDoc): Record<string, unknown> {
  const cards = (doc.nodes ?? [])
    .filter((n) => n.type !== 'group')
    .map((n) => {
      const { title, body } = extractNodeTitleAndBody(n)
      return {
        cid: n['x-wb']?.cid ?? n.id,
        id: n.id,
        title,
        body,
        tag: n['x-wb']?.tag ?? null,
        color: n['x-wb']?.colorPreset ?? 'none',
        collapsed: Boolean(n['x-wb']?.collapsed),
        aiEditable: Boolean(n['x-wb']?.aiEditable),
        locked: Boolean(n['x-wb']?.locked),
        x: Math.round(n.x ?? 0),
        y: Math.round(n.y ?? 0),
        width: Math.round(n.width ?? 260),
        height: Math.round(n.height ?? 130)
      }
    })

  const cidById = new Map<string, string>(cards.map((c) => [c.id, c.cid]))
  const edges = (doc.edges ?? [])
    .filter((e) => cidById.has(e.fromNode) && cidById.has(e.toNode))
    .map((e) => {
      const legacy = e['x-wb']?.kind ? LEGACY_KIND_LABEL[e['x-wb'].kind] : ''
      return {
        id: e.id,
        fromNode: e.fromNode,
        fromCid: cidById.get(e.fromNode)!,
        toNode: e.toNode,
        toCid: cidById.get(e.toNode)!,
        label: e.label ?? legacy ?? '',
        color: e['x-wb']?.colorPreset ?? 'default',
        pattern: e['x-wb']?.strokePattern ?? 'solid',
        fromSide: e.fromSide ?? null,
        toSide: e.toSide ?? null
      }
    })

  const bounds = computeCanvasBounds(doc.nodes ?? [])
  return {
    canvasPath,
    canvasName: path.basename(canvasPath, path.extname(canvasPath)),
    readOnly: isCanvasReadOnly(doc),
    cardCount: cards.length,
    edgeCount: edges.length,
    bounds: {
      ...bounds,
      recommendedAppendX: bounds.empty ? 60 : bounds.maxX + 180
    },
    cards,
    edges
  }
}

export function runCli(argv: string[], io: CliIo = {}): CliRunResult {
  const cwd = io.cwd ?? process.cwd()
  const env = io.env ?? process.env
  const parsed = parseArgv(normalizeCliArgv(argv))
  const asJson = getBoolFlag(parsed.flags, 'json')

  try {
    if (getBoolFlag(parsed.flags, 'version')) {
      return {
        exitCode: 0,
        stdout: formatOut({ version: CLI_VERSION }, asJson, `workhome ${CLI_VERSION}`),
        stderr: ''
      }
    }

    const [resource, action, ...rest] = parsed.positionals
    if (!resource || resource === 'help' || getBoolFlag(parsed.flags, 'help')) {
      return { exitCode: 0, stdout: buildHelpText() + '\n', stderr: '' }
    }

    if (resource === 'schema') {
      return {
        exitCode: 0,
        stdout: JSON.stringify(buildSchemaPayload(), null, 2) + '\n',
        stderr: ''
      }
    }

    if (resource === 'guide' || resource === 'helper') {
      const workspaceFolder = resolveWorkspaceFolder(parsed.flags, cwd, env)
      let activeCanvasPath: string | null = null
      let canvases: { name: string; nodeCount: number; isActive: boolean; readOnly?: boolean }[] = []
      try {
        const info = listWorkspaceCanvases(workspaceFolder)
        try {
          activeCanvasPath = resolveCanvasPath(
            workspaceFolder,
            getStringFlag(parsed.flags, 'canvas'),
            env
          )
        } catch {
          activeCanvasPath = readWorkspaceSessionState(workspaceFolder)?.activeCanvasPath ?? null
        }
        canvases = info.canvases.map((c) => ({
          name: c.name,
          nodeCount: c.nodeCount,
          isActive: samePath(c.fullPath, activeCanvasPath),
          ...(c.readOnly ? { readOnly: true } : {})
        }))
      } catch {
        // Workspace may not exist yet; still output static guide
      }
      const ctx = {
        workspaceFolder,
        activeCanvasName: activeCanvasPath
          ? path.basename(activeCanvasPath, path.extname(activeCanvasPath))
          : null,
        canvases
      }
      if (asJson) {
        return {
          exitCode: 0,
          stdout:
            JSON.stringify({ context: ctx, schema: buildSchemaPayload() }, null, 2) + '\n',
          stderr: ''
        }
      }
      return {
        exitCode: 0,
        stdout: buildGuideText(ctx) + '\n',
        stderr: ''
      }
    }

    // Hard block any destructive verbs at top-level or subcommand level
    // (carving out ONLY `workhome card edit` for user-authorized `[editable]` cards)
    const isAuthorizedCardEdit = resource === 'card' && action === 'edit'
    if (
      !isAuthorizedCardEdit &&
      (FORBIDDEN_VERBS.has(resource.toLowerCase()) ||
        (action && FORBIDDEN_VERBS.has(action.toLowerCase())))
    ) {
      return {
        exitCode: 2,
        stdout: '',
        stderr: formatError(NON_DESTRUCTIVE_ERROR, asJson, 'FORBIDDEN_DESTRUCTIVE_OP')
      }
    }

    const workspaceFolder = resolveWorkspaceFolder(parsed.flags, cwd, env)

    if (resource === 'status') {
      const info = listWorkspaceCanvases(workspaceFolder)
      const activeCanvasPath = resolveActiveCanvasPath(workspaceFolder, parsed.flags, env)
      const canvases = buildEnrichedCanvases(workspaceFolder, info.canvases, activeCanvasPath)
      let activeCanvas: EnrichedCanvasInfo | null =
        canvases.find((c) => samePath(c.fullPath, activeCanvasPath)) ?? null

      if (!activeCanvas && activeCanvasPath) {
        const safeActive = assertInsideWorkspace(workspaceFolder, activeCanvasPath)
        const name = path.basename(safeActive, path.extname(safeActive))
        const compiledMarkdownPath = getCompiledMarkdownPath(workspaceFolder, name, 'full')
        let fallbackNodeCount = 0
        let fallbackReadOnly = false
        try {
          const activeDoc = readCanvasFile(safeActive, workspaceFolder)
          fallbackNodeCount = activeDoc.nodes.filter((n) => n.type !== 'group').length
          fallbackReadOnly = isCanvasReadOnly(activeDoc)
        } catch {
          // ignore unreadable active canvas
        }
        activeCanvas = {
          name,
          fileName: path.basename(safeActive),
          fullPath: safeActive,
          updatedAt: fs.existsSync(safeActive) ? fs.statSync(safeActive).mtimeMs : 0,
          nodeCount: fallbackNodeCount,
          compiledMarkdownPath,
          compiledMarkdownExists: fs.existsSync(compiledMarkdownPath),
          readOnly: fallbackReadOnly,
          isActive: true,
          linkedSubCanvases: toLinkedSubCanvases(
            inspectCanvasFileLinks(workspaceFolder, safeActive)
          )
        }
      }

      const payload = {
        version: CLI_VERSION,
        workspaceFolder,
        activeCanvasPath,
        activeCanvasName: activeCanvas?.name ?? null,
        activeCanvas,
        canvasCount: canvases.length,
        canvases
      }
      const text = [
        `Workspace: ${workspaceFolder}`,
        `Active canvas: ${activeCanvas ? `${activeCanvas.name}${activeCanvas.readOnly ? ' (read-only)' : ''}` : '(none)'}`,
        ...(activeCanvas
          ? [
              `  canvas: ${activeCanvas.fullPath}`,
              `  markdown: ${activeCanvas.compiledMarkdownPath} (${activeCanvas.compiledMarkdownExists ? 'exists' : 'missing'})`,
              ...formatLinkedSubCanvases(activeCanvas.linkedSubCanvases).map((line) => `  ${line.trimStart()}`)
            ]
          : []),
        `Canvas count: ${payload.canvasCount}`,
        ...canvases.flatMap((c) => [
          `  ${c.isActive ? '*' : '-'} ${c.name}${c.readOnly ? ' (read-only)' : ''} (${c.nodeCount} cards)`,
          `    canvas: ${c.fullPath}`,
          `    markdown: ${c.compiledMarkdownPath} (${c.compiledMarkdownExists ? 'exists' : 'missing'})`,
          ...formatLinkedSubCanvases(c.linkedSubCanvases)
        ])
      ].join('\n')
      return { exitCode: 0, stdout: formatOut(payload, asJson, text), stderr: '' }
    }

    if (resource === 'files') {
      if (rest.length > 0) {
        throw new Error('Too many path arguments; usage: workhome files [subpath] [options]')
      }
      if (parsed.flags.search === true) throw new Error('Flag --search expects a query')
      const searchQuery = getStringFlag(parsed.flags, 'search')
      const showHidden = getBoolFlag(parsed.flags, 'hidden')
      const max = readMaxEntriesFlag(parsed.flags, searchQuery ? 24 : 200)
      const workspaceRoot = assertInsideWorkspace(workspaceFolder, workspaceFolder)
      const subpath = action ? resolveWorkspaceSubpath(workspaceFolder, action) : workspaceRoot

      const fetched = searchQuery !== undefined
        ? searchWorkspaceFiles(workspaceRoot, searchQuery, max + 1)
        : listWorkspaceDir(workspaceFolder, subpath, showHidden)
      const visible = fetched.filter((entry) => showHidden || !isHiddenRelPath(entry.relPath))
      const truncated = visible.length > max
      const entries = visible.slice(0, max).map((entry) => {
        const fullPath = assertInsideWorkspace(workspaceFolder, entry.fullPath)
        return {
          name: entry.name,
          relPath: entry.relPath,
          fullPath,
          isDir: entry.isDir,
          size: entry.size,
          ext: entry.ext,
          ...(entry.hasIndexHtml !== undefined ? { hasIndexHtml: entry.hasIndexHtml } : {})
        }
      })

      const payload = {
        workspaceFolder,
        subpath,
        search: searchQuery ?? null,
        hidden: showHidden,
        max,
        truncated,
        count: entries.length,
        entries
      }
      const head = searchQuery !== undefined
        ? `Search "${searchQuery}" in ${workspaceRoot}:`
        : `Files in ${subpath}:`
      const text = [
        head,
        `Count: ${entries.length}${truncated ? ` (truncated at ${max})` : ''}`,
        ...entries.map(
          (entry) => `  ${entry.isDir ? '[dir] ' : '      '}${entry.relPath} -> ${entry.fullPath}`
        )
      ].join('\n')
      return { exitCode: 0, stdout: formatOut(payload, asJson, text), stderr: '' }
    }

    if (resource === 'canvas') {
      if (action === 'list') {
        const info = listWorkspaceCanvases(workspaceFolder)
        const activePath = resolveActiveCanvasPath(workspaceFolder, parsed.flags, env)
        const items = buildEnrichedCanvases(workspaceFolder, info.canvases, activePath)
        const text =
          items.length === 0
            ? 'No canvases in this workspace'
            : items
                .flatMap((c) => [
                  `${c.isActive ? '*' : ' '} ${c.name}${c.readOnly ? ' (read-only)' : ''} (${c.nodeCount} cards) [${c.fileName}]`,
                  `    canvas: ${c.fullPath}`,
                  `    markdown: ${c.compiledMarkdownPath} (${c.compiledMarkdownExists ? 'exists' : 'missing'})`,
                  ...formatLinkedSubCanvases(c.linkedSubCanvases)
                ])
                .join('\n')
        return {
          exitCode: 0,
          stdout: formatOut({ workspaceFolder, canvases: items }, asJson, text),
          stderr: ''
        }
      }

      if (action === 'links') {
        const canvasPath = resolveCanvasPath(
          workspaceFolder,
          getStringFlag(parsed.flags, 'canvas') ?? rest[0],
          env
        )
        const safeCanvasPath = assertInsideWorkspace(workspaceFolder, canvasPath)
        const links = inspectCanvasFileLinks(workspaceFolder, safeCanvasPath)
        const payload = {
          workspaceFolder,
          canvasPath: safeCanvasPath,
          canvasName: path.basename(safeCanvasPath, path.extname(safeCanvasPath)),
          linkCount: links.length,
          links
        }
        const text = [
          `Canvas: ${safeCanvasPath}`,
          `Links: ${links.length}`,
          ...links.map(
            (link) =>
              `  [${link.cid}] ${link.title || '(untitled)'} | raw=${link.rawRef} | kind=${link.kind} | ` +
              `resolved=${link.resolvedPath ?? '(outside workspace)'} | exists=${link.exists} | ` +
              `outsideWorkspace=${link.outsideWorkspace}`
          )
        ].join('\n')
        return { exitCode: 0, stdout: formatOut(payload, asJson, text), stderr: '' }
      }

      if (action === 'read' || action === 'inspect') {
        const canvasPath = resolveCanvasPath(
          workspaceFolder,
          getStringFlag(parsed.flags, 'canvas') ?? rest[0],
          env
        )
        const doc = readCanvasFile(canvasPath, workspaceFolder)
        const summary = summarizeDocForRead(canvasPath, doc)
        const cards = summary.cards as Array<{
          cid: string
          title: string
          color: string
          aiEditable: boolean
          locked: boolean
        }>
        const edges = summary.edges as Array<{ fromCid: string; toCid: string; label: string }>
        const bounds = summary.bounds as { recommendedAppendX: number; empty: boolean }
        const text = [
          `Canvas: ${summary.canvasName}${summary.readOnly ? ' (read-only)' : ''} (${summary.cardCount} cards, ${summary.edgeCount} edges)`,
          `Recommended append start X: ${bounds.recommendedAppendX}`,
          ...cards.map((c) => {
            const perms = [c.aiEditable ? 'editable' : '', c.locked ? 'locked' : ''].filter(Boolean)
            const permSuffix = perms.length > 0 ? ` [${perms.join(', ')}]` : ''
            return `  [${c.cid}] ${c.title || '(untitled)'} (${c.color})${permSuffix}`
          }),
          ...edges.map((e) => `  ${e.fromCid} -> ${e.toCid}${e.label ? ` : ${e.label}` : ''}`)
        ].join('\n')
        return { exitCode: 0, stdout: formatOut(summary, asJson, text), stderr: '' }
      }

      if (action === 'compile') {
        const canvasPath = resolveCanvasPath(
          workspaceFolder,
          getStringFlag(parsed.flags, 'canvas') ?? rest[0],
          env
        )
        const doc = readCanvasFile(canvasPath, workspaceFolder)
        const modeRaw = getStringFlag(parsed.flags, 'mode') ?? 'concise'
        if (modeRaw !== 'concise' && modeRaw !== 'verbose') {
          throw new Error(`Invalid --mode "${modeRaw}" (expected: concise | verbose)`)
        }
        const maxBodyChars = getNumberFlag(parsed.flags, 'max-body') ?? 1200
        const canvasName = path.basename(canvasPath, path.extname(canvasPath))
        const subCanvases = loadSubCanvasBundle(workspaceFolder, canvasPath, doc)
        const compiled = compileCanvasToMarkdown(doc, {
          canvasName,
          mode: modeRaw as CompileMode,
          maxBodyChars,
          subCanvases,
          baseDir: workspaceFolder
        })
        const shouldWrite = getBoolFlag(parsed.flags, 'write')
        const written = shouldWrite
          ? writeCompiledMarkdown(workspaceFolder, canvasName, compiled.markdown)
          : null
        const payload = {
          canvasPath,
          canvasName,
          ...compiled,
          ...(written ? { written } : {})
        }
        return {
          exitCode: 0,
          stdout: formatOut(payload, asJson, compiled.markdown),
          stderr: ''
        }
      }

      if (action === 'create') {
        const desiredName = rest[0] ?? getStringFlag(parsed.flags, 'name')
        if (!desiredName || !desiredName.trim()) {
          throw new Error('Missing new canvas name: workhome canvas create <name>')
        }
        const canvasesDir = getWorkspaceCanvasesDir(workspaceFolder)
        fs.mkdirSync(canvasesDir, { recursive: true })
        ensureWorkbenchGitignore(workspaceFolder)
        const base = sanitizeCanvasBaseName(desiredName)
        const allowSuffix = getBoolFlag(parsed.flags, 'allow-suffix')
        let candidate = `${base}.canvas`
        if (fs.existsSync(path.join(canvasesDir, candidate))) {
          if (!allowSuffix) {
            throw new Error(
              `Canvas "${candidate}" already exists. The CLI refuses to overwrite existing canvases; pick another name or pass --allow-suffix to auto-number`
            )
          }
          let suffix = 2
          while (fs.existsSync(path.join(canvasesDir, candidate))) {
            candidate = `${base}-${suffix}.canvas`
            suffix += 1
          }
        }
        const targetPath = assertInsideWorkspace(
          workspaceFolder,
          path.join(canvasesDir, candidate)
        )
        const batch = readBatchPayload(parsed.flags, cwd, workspaceFolder, io.stdinText)
        let doc = createEmptyCanvasDoc()
        let addedCards: unknown[] = []
        let addedEdges: unknown[] = []
        let skippedEdges = 0

        if (batch) {
          const applied = appendSubgraphToDoc(doc, batch, {
            cidPrefix: getStringFlag(parsed.flags, 'prefix') ?? 'C',
            direction: parseLayoutDirection(getStringFlag(parsed.flags, 'layout')),
            originX: 60,
            originY: 60
          })
          doc = applied.nextDoc
          addedCards = applied.addedCards
          addedEdges = applied.addedEdges
          skippedEdges = applied.skippedEdges
        }

        saveCanvasFile(targetPath, doc, workspaceFolder)
        const payload = {
          ok: true,
          action: 'canvas.create',
          canvasName: candidate.replace(/\.canvas$/i, ''),
          fileName: candidate,
          fullPath: targetPath,
          addedCardCount: addedCards.length,
          addedEdgeCount: addedEdges.length,
          skippedEdges,
          addedCards,
          addedEdges
        }
        const text = `Created canvas "${payload.canvasName}" (${payload.addedCardCount} cards, ${payload.addedEdgeCount} edges) -> ${targetPath}`
        return { exitCode: 0, stdout: formatOut(payload, asJson, text), stderr: '' }
      }

      if (action === 'duplicate') {
        const sourceRef = rest[0] ?? getStringFlag(parsed.flags, 'canvas')
        const sourcePath = resolveCanvasPath(workspaceFolder, sourceRef, env)
        const customName = getStringFlag(parsed.flags, 'name')
        let resultPath: string
        let resultName: string
        let nodeCount: number

        if (customName && customName.trim()) {
          const base = sanitizeCanvasBaseName(customName)
          const fileName = `${base}.canvas`
          const targetPath = assertInsideWorkspace(
            workspaceFolder,
            path.join(path.dirname(sourcePath), fileName)
          )
          if (fs.existsSync(targetPath)) {
            throw new Error(`Target canvas "${fileName}" already exists; the CLI refuses to overwrite existing canvases`)
          }
          const doc = readCanvasFile(sourcePath, workspaceFolder)
          saveCanvasFile(targetPath, doc, workspaceFolder)
          resultPath = targetPath
          resultName = base
          nodeCount = doc.nodes.filter((n) => n.type !== 'group').length
        } else {
          const dup = duplicateCanvasFile(sourcePath, workspaceFolder)
          resultPath = dup.summary.fullPath
          resultName = dup.summary.name
          nodeCount = dup.summary.nodeCount
        }

        const payload = {
          ok: true,
          action: 'canvas.duplicate',
          sourcePath,
          canvasName: resultName,
          fullPath: resultPath,
          nodeCount
        }
        return {
          exitCode: 0,
          stdout: formatOut(payload, asJson, `Duplicated canvas losslessly to "${resultName}" -> ${resultPath}`),
          stderr: ''
        }
      }

      if (action === 'propose') {
        const canvasPath = resolveCanvasPath(
          workspaceFolder,
          getStringFlag(parsed.flags, 'canvas') ?? rest[0],
          env
        )
        const batch = readBatchPayload(parsed.flags, cwd, workspaceFolder, io.stdinText)
        if (!batch) {
          throw new Error(
            'Provide the cards and edges JSON to append via --stdin, --file <path>, or --data <json> (see `workhome schema` for the format)'
          )
        }
        const cidPrefix = getStringFlag(parsed.flags, 'prefix')
        const direction = parseLayoutDirection(getStringFlag(parsed.flags, 'layout'))
        const gap = getNumberFlag(parsed.flags, 'gap') ?? 180
        const applied = withFileLockSync(canvasPath, () => {
          const baseDoc = readCanvasFile(canvasPath, workspaceFolder)
          assertWritableCanvas(baseDoc, canvasPath)
          const next = appendSubgraphToDoc(baseDoc, batch, {
            cidPrefix,
            direction,
            gap
          })
          saveCanvasFile(canvasPath, next.nextDoc, workspaceFolder)
          return next
        })
        const payload = {
          ok: true,
          action: 'canvas.propose',
          canvasPath,
          canvasName: path.basename(canvasPath, path.extname(canvasPath)),
          addedCardCount: applied.addedCards.length,
          addedEdgeCount: applied.addedEdges.length,
          skippedEdges: applied.skippedEdges,
          addedCards: applied.addedCards,
          addedEdges: applied.addedEdges
        }
        const text = [
          `Non-destructively appended ${payload.addedCardCount} cards and ${payload.addedEdgeCount} edges into empty space to the right of "${payload.canvasName}":`,
          ...applied.addedCards.map((c) => `  + [${c.cid}] ${c.title} (${c.color}) @ (${c.x}, ${c.y})`),
          ...applied.addedEdges.map(
            (e) => `  + ${e.fromCid} -> ${e.toCid}${e.label ? ` : ${e.label}` : ''} (${e.color}/${e.pattern})`
          )
        ].join('\n')
        return { exitCode: 0, stdout: formatOut(payload, asJson, text), stderr: '' }
      }

      throw new Error(`Unknown canvas subcommand "${action ?? ''}"; run \`workhome --help\` for all commands`)
    }

    if (resource === 'card') {
      const canvasPath = resolveCanvasPath(
        workspaceFolder,
        getStringFlag(parsed.flags, 'canvas'),
        env
      )

      if (action === 'list') {
        const doc = readCanvasFile(canvasPath, workspaceFolder)
        const filterColor = getStringFlag(parsed.flags, 'color')
        const filterPrefix = getStringFlag(parsed.flags, 'prefix')?.toUpperCase()
        if (filterColor) validateCardColor(filterColor)
        const summary = summarizeDocForRead(canvasPath, doc)
        let cards = summary.cards as Array<{
          cid: string
          id: string
          title: string
          body: string
          color: string
          collapsed: boolean
        }>
        if (filterColor) cards = cards.filter((c) => c.color === filterColor)
        if (filterPrefix) cards = cards.filter((c) => c.cid.toUpperCase().startsWith(filterPrefix))
        const text =
          cards.length === 0
            ? 'No matching cards'
            : cards.map((c) => `[${c.cid}] ${c.title || '(untitled)'} (${c.color})`).join('\n')
        return {
          exitCode: 0,
          stdout: formatOut({ canvasPath, count: cards.length, cards }, asJson, text),
          stderr: ''
        }
      }

      if (action === 'get') {
        const doc = readCanvasFile(canvasPath, workspaceFolder)
        const ref = rest[0]
        if (!ref) throw new Error('Missing card CID or node ID: workhome card get <cid|id>')
        const node = resolveNodeByRef(doc.nodes ?? [], ref)
        if (!node) throw new Error(`Card not found: "${ref}"`)
        const summary = summarizeDocForRead(canvasPath, doc)
        const card = (
          summary.cards as Array<{
            id: string
            cid: string
            title: string
            body: string
            aiEditable: boolean
            locked: boolean
          }>
        ).find((c) => c.id === node.id)!
        const edges = summary.edges as Array<{
          fromNode: string
          toNode: string
          fromCid: string
          toCid: string
          label: string
        }>
        const incoming = edges.filter((e) => e.toNode === node.id)
        const outgoing = edges.filter((e) => e.fromNode === node.id)
        const payload = { canvasPath, card, incoming, outgoing }
        const perms = [card.aiEditable ? 'editable' : '', card.locked ? 'locked' : ''].filter(Boolean)
        const permSuffix = perms.length > 0 ? ` [${perms.join(', ')}]` : ''
        const text = [
          `[${card.cid}] ${card.title}${permSuffix}`,
          card.body ? card.body : '(no body)',
          ...incoming.map((e) => `  <- ${e.fromCid}${e.label ? ` (${e.label})` : ''}`),
          ...outgoing.map((e) => `  -> ${e.toCid}${e.label ? ` (${e.label})` : ''}`)
        ].join('\n')
        return { exitCode: 0, stdout: formatOut(payload, asJson, text), stderr: '' }
      }

      if (action === 'add') {
        const title = getStringFlag(parsed.flags, 'title') ?? ''
        const body = getStringFlag(parsed.flags, 'body') ?? ''
        const color = validateCardColor(getStringFlag(parsed.flags, 'color'))
        const cardInput = {
          title,
          body,
          cid: getStringFlag(parsed.flags, 'cid'),
          cidPrefix: getStringFlag(parsed.flags, 'prefix'),
          tag: getStringFlag(parsed.flags, 'tag'),
          color,
          collapsed: getBoolFlag(parsed.flags, 'collapsed'),
          x: getNumberFlag(parsed.flags, 'x'),
          y: getNumberFlag(parsed.flags, 'y'),
          width: getNumberFlag(parsed.flags, 'width'),
          height: getNumberFlag(parsed.flags, 'height'),
          near: getStringFlag(parsed.flags, 'near')
        }
        const res = withFileLockSync(canvasPath, () => {
          const doc = readCanvasFile(canvasPath, workspaceFolder)
          assertWritableCanvas(doc, canvasPath)
          const next = appendCardToDoc(doc, cardInput)
          saveCanvasFile(canvasPath, next.nextDoc, workspaceFolder)
          return next
        })
        const payload = { ok: true, action: 'card.add', canvasPath, card: res.card }
        const text = `Added card [${res.card.cid}] ${res.card.title} (${res.card.color}) @ (${res.card.x}, ${res.card.y})`
        return { exitCode: 0, stdout: formatOut(payload, asJson, text), stderr: '' }
      }

      if (action === 'edit') {
        const ref = rest[0]
        if (!ref) {
          throw new Error('Missing card CID or node ID: workhome card edit <cid|id> [options]')
        }
        if (rest.length > 1) {
          throw new Error(`Unexpected positional argument "${rest[1]}"`)
        }
        const patch: CardEditPatch = {
          title: getOptionalStringValueFlag(parsed.flags, 'title'),
          body: getOptionalStringValueFlag(parsed.flags, 'body'),
          tag: getOptionalStringValueFlag(parsed.flags, 'tag'),
          color: getOptionalStringValueFlag(parsed.flags, 'color') as CardColorPreset | undefined,
          collapsed: parseOptionalBoolFlag(parsed.flags, 'collapsed')
        }
        const res = withFileLockSync(canvasPath, () => {
          const doc = readCanvasFile(canvasPath, workspaceFolder)
          assertWritableCanvas(doc, canvasPath)
          const target = resolveNodeByRef(doc.nodes ?? [], ref)
          if (!target) {
            throw new Error(`Card not found: "${ref}"`)
          }
          const cid = target['x-wb']?.cid || target.id
          if (target['x-wb']?.aiEditable !== true) {
            throw new CliPermissionError(
              'CARD_NOT_AI_EDITABLE',
              `Card [${cid}] is protected (not marked AI-editable). Use \`workhome canvas propose\` to annotate side-by-side, or ask the user to authorize AI editing on this card.`
            )
          }
          if (target['x-wb']?.locked === true) {
            throw new CliPermissionError(
              'CARD_LOCKED',
              `Card [${cid}] is locked and cannot be edited.`
            )
          }
          const next = editAuthorizedCardInDoc(doc, ref, patch)
          saveCanvasFile(canvasPath, next.nextDoc, workspaceFolder)
          return next
        })
        const payload = { ok: true, action: 'card.edit', canvasPath, card: res.updatedCard }
        const text = `Edited AI-editable card [${res.updatedCard.cid}] ${res.updatedCard.title} (${res.updatedCard.color})`
        return { exitCode: 0, stdout: formatOut(payload, asJson, text), stderr: '' }
      }

      throw new Error(`Unknown card subcommand "${action ?? ''}"; run \`workhome --help\` for all commands`)
    }

    if (resource === 'edge') {
      const canvasPath = resolveCanvasPath(
        workspaceFolder,
        getStringFlag(parsed.flags, 'canvas'),
        env
      )

      if (action === 'list') {
        const doc = readCanvasFile(canvasPath, workspaceFolder)
        const nodeFilter = getStringFlag(parsed.flags, 'node')
        let targetNode: CanvasNodeRaw | undefined
        if (nodeFilter) {
          targetNode = resolveNodeByRef(doc.nodes ?? [], nodeFilter)
          if (!targetNode) throw new Error(`Filter card not found: "${nodeFilter}"`)
        }
        const summary = summarizeDocForRead(canvasPath, doc)
        let edges = summary.edges as Array<{
          id: string
          fromNode: string
          fromCid: string
          toNode: string
          toCid: string
          label: string
          color: string
          pattern: string
        }>
        if (targetNode) {
          edges = edges.filter((e) => e.fromNode === targetNode!.id || e.toNode === targetNode!.id)
        }
        const text =
          edges.length === 0
            ? 'No matching edges'
            : edges
                .map(
                  (e) =>
                    `${e.fromCid} -> ${e.toCid}${e.label ? ` : ${e.label}` : ''} (${e.color}/${e.pattern})`
                )
                .join('\n')
        return {
          exitCode: 0,
          stdout: formatOut({ canvasPath, count: edges.length, edges }, asJson, text),
          stderr: ''
        }
      }

      if (action === 'add') {
        const from = getStringFlag(parsed.flags, 'from')
        const to = getStringFlag(parsed.flags, 'to')
        if (!from || !to) {
          throw new Error('Missing edge endpoints: workhome edge add --from <cid> --to <cid>')
        }
        const edgeInput = {
          from,
          to,
          label: getStringFlag(parsed.flags, 'label'),
          color: validateEdgeColor(getStringFlag(parsed.flags, 'color')),
          pattern: validateEdgePattern(getStringFlag(parsed.flags, 'pattern')),
          fromSide: validateCanvasSide(getStringFlag(parsed.flags, 'from-side')),
          toSide: validateCanvasSide(getStringFlag(parsed.flags, 'to-side'))
        }
        const res = withFileLockSync(canvasPath, () => {
          const doc = readCanvasFile(canvasPath, workspaceFolder)
          assertWritableCanvas(doc, canvasPath)
          const next = appendEdgeToDoc(doc, edgeInput)
          if (!next.skipped) {
            saveCanvasFile(canvasPath, next.nextDoc, workspaceFolder)
          }
          return next
        })
        const payload = {
          ok: true,
          action: 'edge.add',
          canvasPath,
          skipped: res.skipped,
          edge: res.edge
        }
        const text = res.skipped
          ? `Identical edge already exists (${normalizeCardCid(from) ?? from} -> ${normalizeCardCid(to) ?? to}); skipped duplicate`
          : `Added edge ${res.edge!.fromCid} -> ${res.edge!.toCid}${res.edge!.label ? ` : ${res.edge!.label}` : ''} (${res.edge!.color}/${res.edge!.pattern})`
        return { exitCode: 0, stdout: formatOut(payload, asJson, text), stderr: '' }
      }

      throw new Error(`Unknown edge subcommand "${action ?? ''}"; run \`workhome --help\` for all commands`)
    }

    throw new Error(`Unknown command "${resource}"; run \`workhome --help\` for all commands`)
  } catch (err) {
    if (err instanceof CliPermissionError) {
      return {
        exitCode: err.exitCode,
        stdout: '',
        stderr: formatError(err.message, asJson, err.code)
      }
    }
    const msg = err instanceof Error ? err.message : String(err)
    return {
      exitCode: 1,
      stdout: '',
      stderr: formatError(msg, asJson)
    }
  }
}
