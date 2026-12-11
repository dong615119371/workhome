import fs from 'fs'
import path from 'path'
import { computeCanvasBounds, type LayoutDirection } from '@shared/canvasLayout'
import { isCanvasReadOnly, type BatchGraphSpec } from '@shared/canvasMutation'
import {
  LEGACY_KIND_LABEL,
  extractNodeTitleAndBody,
  type CanvasDoc
} from '@shared/types'
import {
  assertInsideWorkspace,
  getCompiledMarkdownPath,
  getWorkspaceCanvasesDir,
  listWorkspaceCanvases,
  readCanvasFile,
  readWorkspaceSessionState
} from '../main/fs'
import { getBoolFlag, getNumberFlag, getStringFlag } from './argParser'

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

export interface CliHandlerContext {
  cwd: string
  env: NodeJS.ProcessEnv
  stdinText?: string
  flags: Record<string, string | boolean>
  asJson: boolean
  workspaceFolder: string
}

export const LIST_JOINER = ', '

export class CliPermissionError extends Error {
  readonly code: string
  readonly exitCode = 2

  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

export function assertWritableCanvas(doc: CanvasDoc, canvasPath: string): void {
  if (isCanvasReadOnly(doc)) {
    throw new CliPermissionError(
      'CANVAS_READ_ONLY',
      `Canvas "${path.basename(canvasPath)}" is marked read-only; CLI writes are blocked.`
    )
  }
}

export function getOptionalStringValueFlag(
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

export function parseOptionalBoolFlag(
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

export function formatOut(data: unknown, asJson: boolean, textFallback: string): string {
  if (asJson) return JSON.stringify(data, null, 2) + '\n'
  return textFallback.endsWith('\n') ? textFallback : textFallback + '\n'
}

export function formatError(message: string, asJson: boolean, code = 'ERROR'): string {
  if (asJson) return JSON.stringify({ ok: false, code, error: message }, null, 2) + '\n'
  return `Error: ${message}\n`
}

export function samePath(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  return path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
}

export function resolveWorkspaceFolder(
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

export function resolveCanvasPath(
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

export function parseLayoutDirection(raw?: string): LayoutDirection {
  if (!raw) return 'lr'
  if (raw === 'lr' || raw === 'tb' || raw === 'grid') return raw
  throw new Error(`Invalid layout direction "${raw}" (expected: lr | tb | grid)`)
}

export function readBatchPayload(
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

export interface CanvasFileLinkInfo {
  cid: string
  title: string
  rawRef: string
  kind: 'sub-canvas' | 'file'
  resolvedPath: string | null
  exists: boolean
  outsideWorkspace: boolean
}

export type LinkedSubCanvasInfo = Pick<
  CanvasFileLinkInfo,
  'cid' | 'resolvedPath' | 'exists' | 'outsideWorkspace'
> & { file: string }

export interface EnrichedCanvasInfo {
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
export function normalizeCliArgv(argv: string[]): string[] {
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

export function resolveWorkspaceSubpath(workspaceFolder: string, subpath: string): string {
  const raw = subpath.trim()
  if (!raw) return assertInsideWorkspace(workspaceFolder, workspaceFolder)
  const resolved = path.isAbsolute(raw) ? raw : path.resolve(workspaceFolder, raw)
  return assertInsideWorkspace(workspaceFolder, resolved)
}

export function readMaxEntriesFlag(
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

export function isHiddenRelPath(relPath: string): boolean {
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

export function inspectCanvasFileLinks(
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

export function toLinkedSubCanvases(links: CanvasFileLinkInfo[]): LinkedSubCanvasInfo[] {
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

export function buildEnrichedCanvases(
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

export function formatLinkedSubCanvases(links: LinkedSubCanvasInfo[]): string[] {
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

export function resolveActiveCanvasPath(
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

export function summarizeDocForRead(canvasPath: string, doc: CanvasDoc): Record<string, unknown> {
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
