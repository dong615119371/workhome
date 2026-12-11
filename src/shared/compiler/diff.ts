import { CanvasDoc, CompileMode, SubCanvasBundle } from '../types'
import {
  CompileDiffResult,
  CompileOptions,
  DEFAULT_MAX_SUB_CANVASES,
  DEFAULT_MAX_SUB_DEPTH,
  DiffCardChange,
  NormalizedEdge,
  NormalizedNode,
  ReachableSubInfo,
  SingleDocDiffResult,
  SubMarkerFormatter
} from './types'
import {
  defaultSubMarkerFormatter,
  formatCardMetaSuffix,
  linkedFileLine,
  normalizeDoc,
  sanitizeSubLabel,
  subCanvasLine
} from './normalize'
import {
  SubGraphTracker,
  formatBodyLines,
  mdHeading,
  renderDocumentBody,
  truncateBody
} from './renderMarkdown'

function formatDiffIncidentRef(target: NormalizedNode, edge: NormalizedEdge): string {
  return edge.label ? `[${target.cid}] (${edge.label})` : `[${target.cid}]`
}

function renderDiffCard(
  node: NormalizedNode,
  edges: NormalizedEdge[],
  nodeById: Map<string, NormalizedNode>,
  maxBodyChars: number,
  headingOffset = 0,
  formatSubMarker: SubMarkerFormatter = defaultSubMarkerFormatter,
  previousCid?: string,
  baseDir?: string
): string {
  // Card IDs can be renumbered while the internal node id stays put. Surface the old
  // ID right after the new one so Agents can still trace references from older feeds.
  const renameNote = previousCid ? ` (renamed from [${previousCid}])` : ''
  const lines: string[] = [
    `${mdHeading(3, headingOffset)} [${node.cid}]${renameNote} ${node.title}${formatCardMetaSuffix(node)}`
  ]

  if (node.body) {
    lines.push(...formatBodyLines(truncateBody(node.body, maxBodyChars), 'section'))
  }
  lines.push(...subCanvasLine(node, '', formatSubMarker))
  lines.push(...linkedFileLine(node, '', baseDir))

  const incoming = edges.filter((e) => e.to === node.id)
  const outgoing = edges.filter((e) => e.from === node.id)
  const parts: string[] = []
  if (incoming.length > 0) {
    parts.push(
      `← ${incoming.map((e) => formatDiffIncidentRef(nodeById.get(e.from)!, e)).join(', ')}`
    )
  }
  if (outgoing.length > 0) {
    parts.push(
      `→ ${outgoing.map((e) => formatDiffIncidentRef(nodeById.get(e.to)!, e)).join(', ')}`
    )
  }
  if (parts.length > 0) lines.push(parts.join(' | '))

  return lines.join('\n')
}

/** Content digest used to decide whether a card changed between two compiles. */
export function cardDigest(node: NormalizedNode): string {
  return [
    node.cid,
    node.title,
    node.body,
    node.tag ?? '',
    node.linkedCanvasFile ?? '',
    node.linkedFile ?? '',
    node.aiEditable ? '1' : '0',
    node.subCanvasReadOnly ? '1' : '0'
  ].join('\u0000')
}

function edgeSignature(fromCid: string, toCid: string, label: string): string {
  return `${fromCid}::${toCid}::${label}`
}

export function computeSingleDocDiff(
  prevDoc: CanvasDoc,
  nextDoc: CanvasDoc,
  maxBodyChars: number,
  headingOffset: number,
  formatSubMarker: SubMarkerFormatter,
  baseDir?: string
): SingleDocDiffResult {
  const prev = normalizeDoc(prevDoc)
  const next = normalizeDoc(nextDoc)

  const prevById = new Map<string, NormalizedNode>(prev.nodes.map((n) => [n.id, n]))
  const prevByCid = new Map<string, NormalizedNode>(prev.nodes.map((n) => [n.cid, n]))
  const matchedPrev = new Set<NormalizedNode>()
  const added: NormalizedNode[] = []
  const updated: DiffCardChange[] = []

  for (const node of next.nodes) {
    const before = prevById.get(node.id) ?? prevByCid.get(node.cid)
    if (!before) {
      added.push(node)
      continue
    }
    matchedPrev.add(before)
    // A CID renumber on an otherwise identical card still counts as an update:
    // Agents holding the old ID need to learn the card now answers to a new one.
    const renamed = before.cid !== node.cid
    if (renamed || cardDigest(before) !== cardDigest(node)) {
      updated.push(renamed ? { node, previousCid: before.cid } : { node })
    }
  }

  const removed = prev.nodes.filter((n) => !matchedPrev.has(n))

  const prevCidById = new Map<string, string>(prev.nodes.map((n) => [n.id, n.cid]))
  const nextCidById = new Map<string, string>(next.nodes.map((n) => [n.id, n.cid]))
  const prevSignatures = new Set<string>(
    prev.edges.map((e) =>
      edgeSignature(prevCidById.get(e.from)!, prevCidById.get(e.to)!, e.label)
    )
  )
  const nextSignatures = new Set<string>(
    next.edges.map((e) =>
      edgeSignature(nextCidById.get(e.from)!, nextCidById.get(e.to)!, e.label)
    )
  )
  const addedEdges = next.edges.filter(
    (e) =>
      !prevSignatures.has(edgeSignature(nextCidById.get(e.from)!, nextCidById.get(e.to)!, e.label))
  )
  const removedEdges = prev.edges.filter(
    (e) =>
      !nextSignatures.has(edgeSignature(prevCidById.get(e.from)!, prevCidById.get(e.to)!, e.label))
  )

  const edgeDeltaCount = addedEdges.length + removedEdges.length
  const hasChanges =
    added.length > 0 || updated.length > 0 || removed.length > 0 || edgeDeltaCount > 0

  const h2 = mdHeading(2, headingOffset)
  const sections: string[] = []

  if (added.length > 0) {
    sections.push(
      `${h2} Added Cards\n${added
        .map((n) =>
          renderDiffCard(
            n,
            next.edges,
            next.nodeById,
            maxBodyChars,
            headingOffset,
            formatSubMarker,
            undefined,
            baseDir
          )
        )
        .join('\n\n')}`
    )
  }

  if (updated.length > 0) {
    sections.push(
      `${h2} Updated Cards\n${updated
        .map((change) =>
          renderDiffCard(
            change.node,
            next.edges,
            next.nodeById,
            maxBodyChars,
            headingOffset,
            formatSubMarker,
            change.previousCid,
            baseDir
          )
        )
        .join('\n\n')}`
    )
  }

  if (removed.length > 0) {
    sections.push(
      `${h2} Removed Cards\n${removed.map((n) => `- [${n.cid}] ${n.title}`).join('\n')}`
    )
  }

  if (edgeDeltaCount > 0) {
    const edgeLines: string[] = []
    for (const e of addedEdges) {
      const label = e.label ? ` (${e.label})` : ''
      edgeLines.push(`+ [${nextCidById.get(e.from)}] -> [${nextCidById.get(e.to)}]${label}`)
    }
    for (const e of removedEdges) {
      const label = e.label ? ` (${e.label})` : ''
      edgeLines.push(`- [${prevCidById.get(e.from)}] -> [${prevCidById.get(e.to)}]${label}`)
    }
    sections.push(`${h2} Edge Changes\n${edgeLines.join('\n')}`)
  }

  return {
    sections,
    hasChanges,
    addedCount: added.length,
    updatedCount: updated.length,
    removedCount: removed.length,
    edgeDeltaCount
  }
}

/**
 * Map sub-canvas key -> CIDs of the current root cards that link to it.
 * Used to anchor `### Sub<n>: <label> (diff)` sections back to their parent card.
 */
function collectRootLinkCids(
  rootDoc: CanvasDoc,
  bundle: SubCanvasBundle
): Map<string, string[]> {
  const result = new Map<string, string[]>()
  const normalized = normalizeDoc(rootDoc)
  for (const node of normalized.nodes) {
    if (!node.linkedCanvasFile) continue
    const targetKey = bundle.refMap[`${bundle.rootKey}::${node.linkedCanvasFile.trim()}`]
    if (!targetKey || targetKey === bundle.rootKey) continue
    const list = result.get(targetKey) ?? []
    if (!list.includes(node.cid)) list.push(node.cid)
    result.set(targetKey, list)
  }
  return result
}

export function collectReachableSubCanvases(
  rootDoc: CanvasDoc,
  rootTitle: string,
  bundle: SubCanvasBundle,
  tracker: SubGraphTracker,
  maxDepth: number,
  maxSubs: number
): ReachableSubInfo[] {
  const result: ReachableSubInfo[] = []
  const byKey = new Map<string, ReachableSubInfo>()
  const seen = new Set<string>([bundle.rootKey])
  const queue: {
    key: string
    label: string
    doc: CanvasDoc
    depth: number
    ancestors: Set<string>
  }[] = [
    {
      key: bundle.rootKey,
      label: sanitizeSubLabel(rootTitle) || 'Root',
      doc: rootDoc,
      depth: 0,
      ancestors: new Set([bundle.rootKey])
    }
  ]

  let cursor = 0
  while (cursor < queue.length) {
    const cur = queue[cursor++]
    if (cur.depth >= maxDepth) continue
    const normalized = normalizeDoc(cur.doc)
    for (const node of normalized.nodes) {
      if (!node.linkedCanvasFile) continue
      const targetKey = bundle.refMap[`${cur.key}::${node.linkedCanvasFile.trim()}`]
      if (!targetKey) continue
      const entry = bundle.entries[targetKey]
      if (!entry) continue
      const isRo = node.subCanvasReadOnly === true || entry.doc['x-wb']?.readOnly === true
      const existing = byKey.get(targetKey)
      if (existing) {
        if (isRo) existing.readOnly = true
        continue
      }
      if (seen.has(targetKey) || result.length >= maxSubs) continue
      seen.add(targetKey)
      const nextAncestors = new Set(cur.ancestors)
      nextAncestors.add(targetKey)
      const info: ReachableSubInfo = {
        key: targetKey,
        entry,
        parentLabel: cur.label,
        depth: cur.depth + 1,
        ancestors: nextAncestors,
        readOnly: isRo
      }
      byKey.set(targetKey, info)
      result.push(info)
      queue.push({
        key: targetKey,
        label: tracker.displayLabel(entry),
        doc: entry.doc,
        depth: cur.depth + 1,
        ancestors: nextAncestors
      })
    }
  }

  return result
}

export function compileCanvasDiffToMarkdown(
  prevDoc: CanvasDoc,
  nextDoc: CanvasDoc,
  options: CompileOptions = {}
): CompileDiffResult {
  const maxBodyChars = options.maxBodyChars ?? 1200
  const mode: CompileMode = options.mode ?? 'concise'
  const verbose = mode === 'verbose'
  const title = options.canvasName?.trim() || 'Canvas'
  const maxSubDepth = options.maxSubDepth ?? DEFAULT_MAX_SUB_DEPTH
  const maxSubCanvases = options.maxSubCanvases ?? DEFAULT_MAX_SUB_CANVASES

  const tracker = options.subCanvases
    ? new SubGraphTracker(options.subCanvases, title, maxSubDepth, maxSubCanvases)
    : null

  const rootFormatter = tracker
    ? tracker.createFormatter(
        options.subCanvases!.rootKey,
        sanitizeSubLabel(title) || 'Root',
        0,
        new Set([options.subCanvases!.rootKey])
      )
    : defaultSubMarkerFormatter

  const rootDiff = computeSingleDocDiff(
    prevDoc,
    nextDoc,
    maxBodyChars,
    0,
    rootFormatter,
    options.baseDir
  )

  const subBlocks: string[] = []
  let subCanvasChangedCount = 0

  if (tracker && options.subCanvases) {
    // Root cards that link each sub-canvas, so diff blocks can name their parent card.
    const rootLinkCids = collectRootLinkCids(nextDoc, options.subCanvases)

    // 1. Expand any sub-canvases referenced by added/updated root cards (and their nested subs).
    let idx = 0
    while (idx < tracker.queue.length) {
      const item = tracker.queue[idx++]
      const subFormatter = tracker.createFormatter(
        item.key,
        item.label,
        item.depth,
        item.ancestors
      )
      const subBody = renderDocumentBody(item.entry.doc, {
        maxBodyChars,
        verbose,
        headingOffset: 2,
        formatSubMarker: subFormatter,
        emptyLabel: '(empty)',
        baseDir: options.baseDir
      })
      subBlocks.push(`${tracker.formatHeading(item)}\n${subBody.sections.join('\n\n')}`)
    }

    // 2. Detect edits inside already-linked sub-canvases even when the root card itself didn't change.
    if (options.prevSubCanvases) {
      const reachable = collectReachableSubCanvases(
        nextDoc,
        title,
        options.subCanvases,
        tracker,
        maxSubDepth,
        maxSubCanvases
      )
      for (const info of reachable) {
        if (tracker.hasAssigned(info.key)) continue
        const prevEntry = options.prevSubCanvases.entries[info.key]
        if (!prevEntry) {
          const item = tracker.assignExternal(
            info.key,
            info.entry,
            info.parentLabel,
            info.depth,
            info.ancestors,
            info.readOnly
          )
          if (!item) continue
          subCanvasChangedCount += 1
          // Drain newly assigned item (and any nested subs it links to)
          while (idx < tracker.queue.length) {
            const cur = tracker.queue[idx++]
            const subFormatter = tracker.createFormatter(
              cur.key,
              cur.label,
              cur.depth,
              cur.ancestors
            )
            const subBody = renderDocumentBody(cur.entry.doc, {
              maxBodyChars,
              verbose,
              headingOffset: 2,
              formatSubMarker: subFormatter,
              emptyLabel: '(empty)',
              baseDir: options.baseDir
            })
            const suffix = cur.key === info.key ? '(added)' : undefined
            subBlocks.push(`${tracker.formatHeading(cur, suffix)}\n${subBody.sections.join('\n\n')}`)
          }
          continue
        }

        // Compare prevEntry.doc vs info.entry.doc without pre-assigning an ID unless it actually changed.
        const probeDiff = computeSingleDocDiff(
          prevEntry.doc,
          info.entry.doc,
          maxBodyChars,
          2,
          defaultSubMarkerFormatter,
          options.baseDir
        )
        if (!probeDiff.hasChanges) continue

        const item = tracker.assignExternal(
          info.key,
          info.entry,
          info.parentLabel,
          info.depth,
          info.ancestors,
          info.readOnly
        )
        if (!item) continue
        subCanvasChangedCount += 1
        idx = tracker.queue.length // consume `item` itself as a diff block below
        const subFormatter = tracker.createFormatter(
          item.key,
          item.label,
          item.depth,
          item.ancestors
        )
        const subDiff = computeSingleDocDiff(
          prevEntry.doc,
          info.entry.doc,
          maxBodyChars,
          2,
          subFormatter,
          options.baseDir
        )
        subBlocks.push(
          `${tracker.formatHeading(item, '(diff)', rootLinkCids.get(info.key))}\n${subDiff.sections.join('\n\n')}`
        )

        // Any newly added/updated card inside the sub-canvas that points to a deeper sub gets expanded too.
        while (idx < tracker.queue.length) {
          const nested = tracker.queue[idx++]
          const nestedFormatter = tracker.createFormatter(
            nested.key,
            nested.label,
            nested.depth,
            nested.ancestors
          )
          const nestedBody = renderDocumentBody(nested.entry.doc, {
            maxBodyChars,
            verbose,
            headingOffset: 2,
            formatSubMarker: nestedFormatter,
            emptyLabel: '(empty)',
            baseDir: options.baseDir
          })
          subBlocks.push(`${tracker.formatHeading(nested)}\n${nestedBody.sections.join('\n\n')}`)
        }
      }
    }
  }

  const hasChanges = rootDiff.hasChanges || subCanvasChangedCount > 0
  const rootReadOnlyNotice =
    nextDoc['x-wb']?.readOnly === true ? '\n> Read-only canvas (CLI writes blocked).' : ''

  if (!hasChanges) {
    return {
      markdown: `# ${title} (Incremental Diff)${rootReadOnlyNotice}\n\n(no changes since last feed)\n`,
      hasChanges: false,
      addedCount: 0,
      updatedCount: 0,
      removedCount: 0,
      edgeDeltaCount: 0,
      ...(subCanvasChangedCount > 0 ? { subCanvasChangedCount } : {})
    }
  }

  const summaryParts = [
    `+${rootDiff.addedCount} added`,
    `~${rootDiff.updatedCount} updated`,
    `-${rootDiff.removedCount} removed`,
    `${rootDiff.edgeDeltaCount} edge changes`
  ]
  if (subCanvasChangedCount > 0) {
    summaryParts.push(`${subCanvasChangedCount} sub changes`)
  }

  const lines: string[] = [
    `# ${title} (Incremental Diff)${rootReadOnlyNotice}`,
    `> ${summaryParts.join(' · ')} (refer to full canvas file if broader context is needed)`,
    ...rootDiff.sections
  ]

  if (subBlocks.length > 0) {
    lines.push(`## Sub\n\n${subBlocks.join('\n\n')}`)
  }

  return {
    markdown: lines.join('\n\n') + '\n',
    hasChanges: true,
    addedCount: rootDiff.addedCount,
    updatedCount: rootDiff.updatedCount,
    removedCount: rootDiff.removedCount,
    edgeDeltaCount: rootDiff.edgeDeltaCount,
    ...(subCanvasChangedCount > 0 ? { subCanvasChangedCount } : {})
  }
}
