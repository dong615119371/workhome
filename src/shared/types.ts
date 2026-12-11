export type LegacyEdgeKind = 'flow' | 'contains' | 'constrain' | 'conflict' | 'reference'

export const LEGACY_KIND_LABEL: Record<LegacyEdgeKind, string> = {
  flow: '',
  contains: '包含',
  constrain: '约束',
  conflict: '冲突',
  reference: '参考'
}

export type CardColorPreset = 'none' | 'stone' | 'amber' | 'sage' | 'rust' | 'slate' | 'glow'

export type EdgeColorPreset = 'default' | 'sage' | 'amber' | 'rust' | 'slate' | 'glow'

export type EdgeStrokePattern = 'solid' | 'dashed' | 'dotted'

export interface NodeWbExt {
  cid: string
  title?: string
  body?: string
  tag?: string
  collapsed?: boolean
  colorPreset?: CardColorPreset
  /** Explicit whitelist: when true, CLI `workhome card edit` may update this card in-place. */
  aiEditable?: boolean
  /** Human anti-misclick lock: blocks drag, resize, delete, and accidental edits on the canvas. */
  locked?: boolean
  /** Marks a sub-canvas portal link as a read-only reference in compiled output. */
  subCanvasReadOnly?: boolean
}

export interface EdgeWbExt {
  kind?: LegacyEdgeKind
  colorPreset?: EdgeColorPreset
  strokePattern?: EdgeStrokePattern
}

export interface DocWbExt {
  version: 1
  nextCid: number
  viewport?: { x: number; y: number; zoom: number }
  /** When true, CLI rejects all write operations (propose/add/edit) on this canvas. */
  readOnly?: boolean
}

export type CanvasSide = 'top' | 'right' | 'bottom' | 'left'

export interface CanvasNodeRaw {
  id: string
  type: 'text' | 'file' | 'link' | 'group'
  text?: string
  file?: string
  url?: string
  label?: string
  x: number
  y: number
  width: number
  height: number
  color?: string
  'x-wb'?: NodeWbExt
}

export interface CanvasEdgeRaw {
  id: string
  fromNode: string
  fromSide?: CanvasSide
  fromEnd?: 'none' | 'arrow'
  toNode: string
  toSide?: CanvasSide
  toEnd?: 'none' | 'arrow'
  color?: string
  label?: string
  'x-wb'?: EdgeWbExt
}

export interface CanvasDoc {
  nodes: CanvasNodeRaw[]
  edges: CanvasEdgeRaw[]
  'x-wb'?: DocWbExt
}

export interface CanvasFileSummary {
  name: string
  fileName: string
  fullPath: string
  updatedAt: number
  nodeCount: number
  /** Workspace-relative `.canvas` file refs directly linked from this canvas. */
  linkedCanvasFiles?: string[]
  /** True when the canvas document has `'x-wb'.readOnly === true` (CLI write-protected). */
  readOnly?: boolean
}

export interface ExternalFilePickResult {
  fullPath: string
  name: string
  isImage: boolean
}

export interface WorkspaceInfo {
  folderPath: string
  canvases: CanvasFileSummary[]
}

export interface WorkspaceExternalChangeEvent {
  folderPath: string
  changedFiles: string[]
  canvases: CanvasFileSummary[]
}

export interface SubCanvasBundleEntry {
  /** Canonical normalized key (workspace-relative POSIX path, lowercased on Windows). */
  key: string
  /** Short display name without `.canvas` (e.g. `jin`). */
  name: string
  /** Workspace-relative path without `.canvas` (e.g. `sub/jin`), used to disambiguate duplicate names. */
  relName: string
  /** Parsed canvas document. */
  doc: CanvasDoc
}

export interface SubCanvasBundle {
  /** Canonical key of the root canvas being compiled (used for cycle detection). */
  rootKey: string
  /** Map from canonical key -> parsed sub-canvas document entry. */
  entries: Record<string, SubCanvasBundleEntry>
  /**
   * Map from `${fromKey}::${rawRef.trim()}` -> target canonical key.
   * Built in Node/main with real filesystem resolution and workspace path guard.
   */
  refMap: Record<string, string>
}

export interface CompileResult {
  markdown: string
  cardCount: number
  edgeCount: number
  isolatedCount: number
  cycleEdgeCount: number
  componentCount: number
  subCanvasCount?: number
  topology: 'empty' | 'tree' | 'dag'
}

export interface CompiledWriteResult {
  latestPath: string
  latestRelPath: string
  snapshotPath: string
  /** Backward-compatible mirror of the most recent compile (`.workbench/out/latest.md`). */
  mirrorLatestPath?: string
  mirrorLatestRelPath?: string
}

export interface WorkspaceFileEntry {
  name: string
  relPath: string
  fullPath: string
  isDir: boolean
  size: number
  ext: string
  hasIndexHtml?: boolean
}

export interface WorkspaceFileContent {
  fullPath: string
  relPath: string
  name: string
  kind: 'markdown' | 'text' | 'image' | 'binary' | 'too-large'
  content?: string
  dataUrl?: string
  size: number
  truncated?: boolean
}

export interface CompiledSnapshotItem {
  fileName: string
  fullPath: string
  updatedAt: number
}

export interface GitChangedFile {
  status: string
  path: string
}

export interface GitStatusSummary {
  isRepo: boolean
  branch: string
  changedFiles: GitChangedFile[]
}

export interface PtySpawnOptions {
  cwd: string
  cols: number
  rows: number
  shell?: string
}

export interface PtyDataEvent {
  sessionId: string
  data: Uint8Array
}

export interface PtyExitEvent {
  sessionId: string
  exitCode: number
  signal?: number
}

export interface AppMetaInfo {
  name: string
  version: string
  repoSlug: string
  isPackaged: boolean
  platform: string
  arch: string
}

export interface UpdateReleaseInfo {
  version: string
  tagName: string
  title: string
  notes: string
  publishedAt: string
  releaseUrl: string
  assetName: string | null
  assetUrl: string | null
  assetSize: number
}

export type UpdateCheckStatus = 'up-to-date' | 'available' | 'no-release' | 'error'

export interface UpdateCheckResult {
  status: UpdateCheckStatus
  currentVersion: string
  repoSlug: string
  checkedAt: number
  release?: UpdateReleaseInfo
  message?: string
}

export interface UpdateDownloadProgressEvent {
  status: 'downloading' | 'downloaded' | 'error'
  version: string
  receivedBytes: number
  totalBytes: number
  percent: number
  filePath?: string
  message?: string
}

export interface UpdateApplyResult {
  ok: boolean
  mode: 'restarting' | 'revealed'
  message: string
}

import type { TerminalColorSchemeId } from './terminalThemes'

export type { TerminalColorSchemeId }

export type ThemeMode = 'paper' | 'graphite'

export type CompileMode = 'concise' | 'verbose'

export type EdgeStyle = 'bezier' | 'smoothstep'

export type EdgePortMode = 'locked' | 'auto'

export type GridSnapMode = 'off' | 'drop' | 'live'

export type UiLocale = 'auto' | 'zh-CN' | 'en'

export type TerminalRightClickMode = 'menu' | 'copy-paste' | 'passthrough'

export type FeedScopeMode = 'full' | 'diff' | 'selected'

export interface WorkbenchSettings {
  // 语言
  locale: UiLocale
  // 外观与画布
  showDotGrid: boolean
  scrollMode: 'zoom' | 'pan'
  canvasDragMode: 'pan' | 'select'
  autoCollapseOnZoom: boolean
  gridSnapMode: GridSnapMode
  smartGuides: boolean
  edgeStyle: EdgeStyle
  dockSide: 'right' | 'left'
  // 文件树快捷开关（图标按钮持久化）
  showHiddenFiles: boolean
  // 终端
  terminalFontFamily: string
  terminalFontSize: number
  terminalLineHeight: number
  terminalUseWebgl: boolean
  terminalColorScheme: TerminalColorSchemeId
  terminalRightClickMode: TerminalRightClickMode
  terminalShell: string
  // 编译与投喂
  feedScopeMode: FeedScopeMode
  maxBodyChars: number
  injectionTemplateId: string
  customInjectionTemplate: string
  autoSubmitOnFeed: boolean
}

export interface TerminalFontPreset {
  /** Stable id mapped to an i18n label key in the settings UI. */
  id: string
  value: string
}

export const TERMINAL_FONT_PRESETS: TerminalFontPreset[] = [
  {
    id: 'maple',
    value: '"Maple Mono Normal NF CN", "JetBrainsMono NF", Consolas, monospace'
  },
  {
    id: 'jetbrains',
    value: '"JetBrainsMono NF", "Maple Mono Normal NF CN", "Microsoft YaHei UI", monospace'
  },
  {
    id: 'consolas',
    value: 'Consolas, "Microsoft YaHei UI", monospace'
  }
]

export const DEFAULT_WORKBENCH_SETTINGS: WorkbenchSettings = {
  locale: 'auto',
  showDotGrid: true,
  scrollMode: 'zoom',
  canvasDragMode: 'pan',
  autoCollapseOnZoom: true,
  gridSnapMode: 'drop',
  smartGuides: true,
  edgeStyle: 'bezier',
  dockSide: 'right',
  showHiddenFiles: true,
  terminalFontFamily: TERMINAL_FONT_PRESETS[0].value,
  terminalFontSize: 13.5,
  terminalLineHeight: 1.18,
  terminalUseWebgl: true,
  terminalColorScheme: 'campbell',
  terminalRightClickMode: 'menu',
  terminalShell: '',
  feedScopeMode: 'full',
  maxBodyChars: 1200,
  injectionTemplateId: 'generic',
  customInjectionTemplate: '',
  autoSubmitOnFeed: true
}

export interface InjectionTemplate {
  id: string
  name: string
  template: string
  description: string
}

/**
 * Helper to parse title & body cleanly from a JSON Canvas text node,
 * preserving full interoperability with Obsidian .canvas files.
 */
export function extractNodeTitleAndBody(node: CanvasNodeRaw): {
  title: string
  body: string
} {
  const ext = node['x-wb']
  if (ext && (ext.title !== undefined || ext.body !== undefined)) {
    return {
      title: ext.title ?? '',
      body: ext.body ?? ''
    }
  }
  const raw = (node.text ?? '').replace(/\r\n/g, '\n')
  if (!raw.trim()) return { title: '', body: '' }
  const lines = raw.split('\n')
  const firstLine = lines[0].trim()
  if (firstLine.startsWith('#')) {
    const title = firstLine.replace(/^#+\s*/, '').trim()
    const body = lines.slice(1).join('\n').replace(/^\n+/, '')
    return { title, body }
  }
  if (lines.length === 1) {
    return { title: firstLine, body: '' }
  }
  return {
    title: firstLine,
    body: lines.slice(1).join('\n').replace(/^\n+/, '')
  }
}

export function serializeNodeMarkdownText(title: string, body: string): string {
  const t = title.trim()
  const b = body.trimEnd()
  if (t && b) return `# ${t}\n\n${b}`
  if (t) return `# ${t}`
  return b
}

/**
 * Normalize a card ID into `[A-Z](0..999)` format (e.g. `a05` -> `A5`, `b0` -> `B0`).
 * Returns null if the input does not match a single ASCII letter + 0..999 integer.
 */
export function normalizeCardCid(raw: string | null | undefined): string | null {
  if (!raw) return null
  const m = /^([A-Za-z])\s*(\d{1,3})$/.exec(raw.trim())
  if (!m) return null
  const prefix = m[1].toUpperCase()
  const num = Number(m[2])
  if (!Number.isInteger(num) || num < 0 || num > 999) return null
  return `${prefix}${num}`
}

export function parseCardCid(cid: string): { prefix: string; num: number } | null {
  const norm = normalizeCardCid(cid)
  if (!norm) return null
  return {
    prefix: norm[0],
    num: Number(norm.slice(1))
  }
}

export function compareCardCid(a: string, b: string): number {
  const pa = parseCardCid(a)
  const pb = parseCardCid(b)
  if (pa && pb) {
    if (pa.prefix !== pb.prefix) return pa.prefix.localeCompare(pb.prefix)
    return pa.num - pb.num
  }
  if (pa) return -1
  if (pb) return 1
  return a.localeCompare(b)
}

/**
 * Allocate the smallest free card ID under `preferredPrefix` (1..999, then 0),
 * naturally reusing freed slots when cards are deleted.
 */
export function allocateNextCid(usedCids: Iterable<string>, preferredPrefix = 'C'): string {
  const used = new Set<string>()
  for (const raw of usedCids) {
    const norm = normalizeCardCid(raw)
    if (norm) used.add(norm)
  }

  const base = /^[A-Za-z]$/.test(preferredPrefix) ? preferredPrefix.toUpperCase() : 'C'
  const prefixes = [base, ...'CDEFGHIJKLMNOPQRSTUVWXYZAB'.split('').filter((p) => p !== base)]

  for (const prefix of prefixes) {
    for (let n = 1; n <= 999; n++) {
      const candidate = `${prefix}${n}`
      if (!used.has(candidate)) return candidate
    }
    const zeroCandidate = `${prefix}0`
    if (!used.has(zeroCandidate)) return zeroCandidate
  }

  return `${base}${used.size + 1}`
}

const IMAGE_FILE_EXT_RE = /\.(png|jpe?g|webp|gif|svg|bmp|ico|avif)$/i

export function isImageFilePath(filePath: string | null | undefined): boolean {
  if (!filePath) return false
  return IMAGE_FILE_EXT_RE.test(filePath.trim())
}

export function isAbsoluteFilePath(filePath: string): boolean {
  const trimmed = filePath.trim()
  return /^[a-zA-Z]:[\\/]/.test(trimmed) || /^\\\\/.test(trimmed) || trimmed.startsWith('/')
}

function normalizePathWithSegments(rawPath: string): string {
  const useBackslash = /^[a-zA-Z]:[\\/]/.test(rawPath) || rawPath.startsWith('\\\\') || rawPath.includes('\\')
  const sep = useBackslash ? '\\' : '/'
  let prefix = ''
  let rest = rawPath

  const driveMatch = /^([a-zA-Z]:)[\\/](.*)$/.exec(rawPath)
  if (driveMatch) {
    prefix = `${driveMatch[1]}${sep}`
    rest = driveMatch[2] ?? ''
  } else if (rawPath.startsWith('\\\\')) {
    const uncParts = rawPath.slice(2).split(/[\\/]+/).filter(Boolean)
    if (uncParts.length >= 2) {
      prefix = `\\\\${uncParts[0]}\\${uncParts[1]}\\`
      rest = uncParts.slice(2).join('\\')
    }
  } else if (rawPath.startsWith('/')) {
    prefix = '/'
    rest = rawPath.slice(1)
  }

  const stack: string[] = []
  for (const seg of rest.split(/[\\/]+/)) {
    if (!seg || seg === '.') continue
    if (seg === '..') {
      if (stack.length > 0) stack.pop()
    } else {
      stack.push(seg)
    }
  }
  return `${prefix}${stack.join(sep)}`
}

/**
 * Pure, browser-safe resolution of a card's linked file reference to an absolute path.
 * - Already absolute Windows / UNC / POSIX paths are normalized (`.` / `..` collapsed).
 * - Relative references are joined onto `baseDir` (when provided) with `.` / `..` collapsed.
 */
export function resolveLinkedFileAbsolutePath(rawRef: string, baseDir?: string): string {
  const trimmed = rawRef.trim()
  if (!trimmed) return ''
  if (isAbsoluteFilePath(trimmed)) {
    return normalizePathWithSegments(trimmed)
  }
  // Drive-relative Windows path like `C:foo\bar` cannot be grafted onto another baseDir
  if (/^[a-zA-Z]:/.test(trimmed)) {
    return trimmed
  }
  const base = (baseDir ?? '').trim()
  if (!base) return trimmed

  const useBackslash = /^[a-zA-Z]:[\\/]/.test(base) || base.startsWith('\\\\') || base.includes('\\')
  const sep = useBackslash ? '\\' : '/'
  const normBase = base.replace(/[\\/]+$/, '')
  return normalizePathWithSegments(`${normBase}${sep}${trimmed}`)
}

export interface SavedAssetResult {
  fullPath: string
  relPath: string
  mimeType: string
  size: number
}

export interface WorkspaceCardSearchHit {
  canvasPath: string
  canvasName: string
  nodeId: string
  cid: string
  title: string
  snippet: string
  isGroup?: boolean
}
