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

export interface CompileResult {
  markdown: string
  cardCount: number
  edgeCount: number
  isolatedCount: number
  cycleEdgeCount: number
  componentCount: number
  topology: 'empty' | 'tree' | 'dag'
}

export interface CompiledWriteResult {
  latestPath: string
  latestRelPath: string
  snapshotPath: string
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

export type ThemeMode = 'paper' | 'graphite'

export type CompileMode = 'concise' | 'verbose'

export type CopyPathMode = 'relative' | 'absolute'

export type EdgeStyle = 'bezier' | 'smoothstep'

export type EdgePortMode = 'locked' | 'auto'

export type GridSnapMode = 'off' | 'drop' | 'live'

export interface WorkbenchSettings {
  // 外观与画布
  showDotGrid: boolean
  scrollMode: 'zoom' | 'pan'
  canvasDragMode: 'pan' | 'select'
  autoCollapseOnZoom: boolean
  snapToGrid: boolean
  gridSnapMode: GridSnapMode
  gridSize: number
  smartGuides: boolean
  edgeStyle: EdgeStyle
  edgePortMode: EdgePortMode
  dockSide: 'right' | 'left'
  // 文件与预览
  openWebFilesInBrowser: boolean
  copyPathMode: CopyPathMode
  showHiddenFiles: boolean
  // 终端
  terminalFontFamily: string
  terminalFontSize: number
  terminalLineHeight: number
  terminalUseWebgl: boolean
  terminalShell: string
  // 编译与投喂
  compileMode: CompileMode
  maxBodyChars: number
  injectionTemplateId: string
  customInjectionTemplate: string
  autoSubmitOnFeed: boolean
}

export const TERMINAL_FONT_PRESETS: { label: string; value: string }[] = [
  {
    label: 'Maple Mono Normal NF CN（推荐 · 中英2:1）',
    value: '"Maple Mono Normal NF CN", "JetBrainsMono NF", Consolas, monospace'
  },
  {
    label: 'JetBrainsMono NF',
    value: '"JetBrainsMono NF", "Maple Mono Normal NF CN", "Microsoft YaHei UI", monospace'
  },
  {
    label: 'Consolas（系统默认）',
    value: 'Consolas, "Microsoft YaHei UI", monospace'
  }
]

export const DEFAULT_WORKBENCH_SETTINGS: WorkbenchSettings = {
  showDotGrid: true,
  scrollMode: 'zoom',
  canvasDragMode: 'pan',
  autoCollapseOnZoom: true,
  snapToGrid: false,
  gridSnapMode: 'drop',
  gridSize: 20,
  smartGuides: true,
  edgeStyle: 'bezier',
  edgePortMode: 'locked',
  dockSide: 'right',
  openWebFilesInBrowser: true,
  copyPathMode: 'absolute',
  showHiddenFiles: true,
  terminalFontFamily: TERMINAL_FONT_PRESETS[0].value,
  terminalFontSize: 13.5,
  terminalLineHeight: 1.18,
  terminalUseWebgl: true,
  terminalShell: '',
  compileMode: 'concise',
  maxBodyChars: 1200,
  injectionTemplateId: 'generic',
  customInjectionTemplate: '请读取 {rel} 并按其中的结构与关系推进。',
  autoSubmitOnFeed: true
}

export interface InjectionTemplate {
  id: string
  name: string
  template: string
  description: string
}

export const DEFAULT_INJECTION_TEMPLATES: InjectionTemplate[] = [
  {
    id: 'generic',
    name: '通用短引用（推荐）',
    template:
      '请先读取 {rel}，结合其中的结构与关系网继续推进。如需往白板新开画布、并排落图或批注，先运行 workhome guide。',
    description: '兼容 agy / opencode / pi / claude 等全部终端 Agent，并提示 AI 按需使用 workhome guide 双向落图'
  },
  {
    id: 'at-ref',
    name: '@路径引用',
    template: '@{rel} 请按这份画布结构与约束推进下一步。',
    description: '适用于支持 @文件路径 自动上下文展开的终端 Agent'
  },
  {
    id: 'path-only',
    name: '仅发送相对路径',
    template: '{rel}',
    description: '只把编译产物路径填入命令行，不附带额外指令'
  }
]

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
