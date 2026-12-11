import {
  CompileMode,
  CompileResult,
  SubCanvasBundle,
  SubCanvasBundleEntry
} from '../types'

export const INLINE_BODY_MAX_CHARS = 140
export const DEFAULT_MAX_SUB_DEPTH = 3
export const DEFAULT_MAX_SUB_CANVASES = 20

export interface CompileOptions {
  canvasName?: string
  maxBodyChars?: number
  mode?: CompileMode
  selectedNodeIds?: Iterable<string>
  /** Pre-resolved workspace sub-canvases to expand inline under `## Sub`. */
  subCanvases?: SubCanvasBundle
  /** Previous feed's sub-canvas bundle (used by diff compilation to detect sub-graph edits). */
  prevSubCanvases?: SubCanvasBundle
  maxSubDepth?: number
  maxSubCanvases?: number
  /**
   * Directory used to resolve relative linked-document / image references into
   * absolute paths (usually the canvas file's folder or the workspace root).
   */
  baseDir?: string
}

export interface CompileDiffResult {
  markdown: string
  hasChanges: boolean
  addedCount: number
  updatedCount: number
  removedCount: number
  edgeDeltaCount: number
  subCanvasChangedCount?: number
}

export interface NormalizedNode {
  id: string
  cid: string
  title: string
  body: string
  tag?: string
  groupLabel?: string
  aiEditable?: boolean
  subCanvasReadOnly?: boolean
  /** Set when the node is a file node pointing at a `.canvas` sub-canvas. */
  linkedCanvasFile?: string
  /** Set when the node is a file node pointing at a non-`.canvas` document / image. */
  linkedFile?: string
}

export interface NormalizedEdge {
  id: string
  from: string
  to: string
  label: string
}

export interface NormalizedDoc {
  nodes: NormalizedNode[]
  nodeById: Map<string, NormalizedNode>
  edges: NormalizedEdge[]
}

export interface GroupRect {
  id: string
  label: string
  x: number
  y: number
  width: number
  height: number
  area: number
}

export type SubMarkerFormatter = (node: NormalizedNode) => string | null

export interface QueuedSubGraph {
  id: string
  key: string
  entry: SubCanvasBundleEntry
  label: string
  parentLabel: string
  depth: number
  ancestors: Set<string>
  readOnly: boolean
}

export interface ComponentGraph {
  nodes: NormalizedNode[]
  edges: NormalizedEdge[]
  isPureTree: boolean
  cycleEdgeIds: Set<string>
}

export interface RenderedBodyResult {
  sections: string[]
  cardCount: number
  edgeCount: number
  isolatedCount: number
  cycleEdgeCount: number
  componentCount: number
  topology: CompileResult['topology']
}

export interface SingleDocDiffResult {
  sections: string[]
  hasChanges: boolean
  addedCount: number
  updatedCount: number
  removedCount: number
  edgeDeltaCount: number
}

/** A card that changed in place between two documents. */
export interface DiffCardChange {
  node: NormalizedNode
  /** CID the card carried in the previous document (only set on CID renames). */
  previousCid?: string
}

export interface ReachableSubInfo {
  key: string
  entry: SubCanvasBundleEntry
  parentLabel: string
  depth: number
  ancestors: Set<string>
  readOnly: boolean
}
