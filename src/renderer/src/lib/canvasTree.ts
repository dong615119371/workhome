/**
 * Pure helper that turns a flat workspace canvas list (each entry optionally
 * carrying `linkedCanvasFiles`) into a nested sub-canvas tree for the sidebar.
 *
 * Guarantees:
 * - no canvas is ever lost: pure cycles / orphan sub-graphs are promoted to
 *   top-level roots, so every input canvas appears at least once;
 * - cycles inside a branch are cut with an ancestor set;
 * - recursion is capped at `MAX_CANVAS_TREE_DEPTH`;
 * - input ordering of roots and of each parent's linked children is preserved;
 * - `treeKey` stays unique even when the same sub-canvas is referenced by
 *   several parents (each occurrence gets its own path-based key).
 *
 * Nothing here touches DOM, Electron, or `fs`.
 */

import type { CanvasFileSummary } from '@shared/types'

/** Maximum nesting depth (0 = top-level). Children deeper than this are dropped. */
export const MAX_CANVAS_TREE_DEPTH = 8

export interface CanvasTreeNode {
  /** Unique React key, e.g. `root::a.canvas` or `a.canvas>b.canvas`. */
  treeKey: string
  canvas: CanvasFileSummary
  /** 0 for top-level canvases, 1+ for sub-canvas references. */
  depth: number
  children: CanvasTreeNode[]
  /** True when this node was reached through another canvas's link. */
  isSubCanvasRef: boolean
}

/**
 * Normalize a workspace-relative `.canvas` file name for case-insensitive,
 * slash-insensitive lookups (`./sub\\B.Canvas` -> `sub/b.canvas`).
 */
export function normalizeCanvasFileKey(fileName: string): string {
  if (!fileName) return ''
  return fileName
    .trim()
    .replace(/\\/g, '/')
    .replace(/^(?:\.\/)+/, '')
    .replace(/^\/+/, '')
    .replace(/\/{2,}/g, '/')
    .replace(/\/+$/, '')
    .toLowerCase()
}

function buildCanvasIndex(
  canvases: CanvasFileSummary[]
): Map<string, CanvasFileSummary> {
  const byKey = new Map<string, CanvasFileSummary>()
  for (const canvas of canvases) {
    if (!canvas) continue
    const key = normalizeCanvasFileKey(canvas.fileName)
    if (!key || byKey.has(key)) continue
    byKey.set(key, canvas)
  }
  return byKey
}

function resolveLinkedChildren(
  canvas: CanvasFileSummary,
  byKey: Map<string, CanvasFileSummary>
): CanvasFileSummary[] {
  const selfKey = normalizeCanvasFileKey(canvas.fileName)
  const resolved: CanvasFileSummary[] = []
  const seen = new Set<string>()
  for (const ref of canvas.linkedCanvasFiles ?? []) {
    if (typeof ref !== 'string') continue
    const key = normalizeCanvasFileKey(ref)
    if (!key || key === selfKey || seen.has(key)) continue
    const target = byKey.get(key)
    if (!target) continue
    seen.add(key)
    resolved.push(target)
  }
  return resolved
}

function markCovered(node: CanvasTreeNode, covered: Set<string>): void {
  covered.add(normalizeCanvasFileKey(node.canvas.fileName))
  for (const child of node.children) markCovered(child, covered)
}

/**
 * Build a nested sub-canvas tree from a flat canvas list.
 */
export function buildCanvasTree(canvases: CanvasFileSummary[]): CanvasTreeNode[] {
  const list = Array.isArray(canvases) ? canvases.filter(Boolean) : []
  const byKey = buildCanvasIndex(list)
  if (byKey.size === 0) return []

  const linksByKey = new Map<string, CanvasFileSummary[]>()
  const referencedKeys = new Set<string>()
  for (const canvas of list) {
    const key = normalizeCanvasFileKey(canvas.fileName)
    if (!key) continue
    let links = linksByKey.get(key)
    if (!links) {
      links = resolveLinkedChildren(canvas, byKey)
      linksByKey.set(key, links)
    }
    for (const child of links) {
      referencedKeys.add(normalizeCanvasFileKey(child.fileName))
    }
  }

  const build = (
    canvas: CanvasFileSummary,
    depth: number,
    parentPath: string[],
    ancestors: Set<string>
  ): CanvasTreeNode => {
    const key = normalizeCanvasFileKey(canvas.fileName)
    const nextAncestors = new Set(ancestors)
    nextAncestors.add(key)
    const path = [...parentPath, key]
    const children: CanvasTreeNode[] = []

    if (depth < MAX_CANVAS_TREE_DEPTH) {
      for (const linked of linksByKey.get(key) ?? []) {
        const childKey = normalizeCanvasFileKey(linked.fileName)
        if (!childKey || nextAncestors.has(childKey)) continue
        children.push(build(linked, depth + 1, path, nextAncestors))
      }
    }

    return {
      treeKey: depth === 0 ? `root::${key}` : path.join('>'),
      canvas,
      depth,
      isSubCanvasRef: depth > 0,
      children
    }
  }

  const roots: CanvasTreeNode[] = []
  const covered = new Set<string>()

  const pushRoot = (canvas: CanvasFileSummary): void => {
    const node = build(canvas, 0, [], new Set())
    markCovered(node, covered)
    roots.push(node)
  }

  // Natural roots: canvases never referenced as a child by another canvas.
  for (const canvas of list) {
    const key = normalizeCanvasFileKey(canvas.fileName)
    if (!key || referencedKeys.has(key) || covered.has(key)) continue
    pushRoot(canvas)
  }

  // Cycle safety: a pure cycle (or any orphan sub-graph) has no natural root,
  // so promote the first not-yet-covered canvas in input order.
  for (const canvas of list) {
    const key = normalizeCanvasFileKey(canvas.fileName)
    if (!key || covered.has(key)) continue
    pushRoot(canvas)
  }

  return roots
}
