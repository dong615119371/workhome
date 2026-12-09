import {
  allocateNextCid,
  normalizeCardCid,
  parseCardCid,
  serializeNodeMarkdownText,
  type CanvasDoc,
  type CanvasEdgeRaw,
  type CanvasNodeRaw,
  type CanvasSide,
  type CardColorPreset,
  type EdgeColorPreset,
  type EdgeStrokePattern
} from './types'
import {
  computeCanvasBounds,
  estimateCardSize,
  findFreeSpot,
  inferEdgeSides,
  layoutSubgraph,
  type LayoutDirection
} from './canvasLayout'

export const VALID_CARD_COLORS: readonly CardColorPreset[] = [
  'none',
  'stone',
  'amber',
  'sage',
  'rust',
  'slate',
  'glow'
]

export const VALID_EDGE_COLORS: readonly EdgeColorPreset[] = [
  'default',
  'sage',
  'amber',
  'rust',
  'slate',
  'glow'
]

export const VALID_EDGE_PATTERNS: readonly EdgeStrokePattern[] = ['solid', 'dashed', 'dotted']

export const VALID_CANVAS_SIDES: readonly CanvasSide[] = ['top', 'right', 'bottom', 'left']

export interface CardCreateSpec {
  ref?: string
  cid?: string
  cidPrefix?: string
  title: string
  body?: string
  tag?: string
  color?: CardColorPreset
  collapsed?: boolean
  x?: number
  y?: number
  width?: number
  height?: number
}

export interface EdgeCreateSpec {
  from: string
  to: string
  label?: string
  color?: EdgeColorPreset
  pattern?: EdgeStrokePattern
  fromSide?: CanvasSide
  toSide?: CanvasSide
}

export interface BatchGraphSpec {
  cards?: CardCreateSpec[]
  edges?: EdgeCreateSpec[]
}

export interface AddedCardSummary {
  ref?: string
  id: string
  cid: string
  title: string
  color: CardColorPreset
  x: number
  y: number
  width: number
  height: number
}

export interface AddedEdgeSummary {
  id: string
  fromNode: string
  fromCid: string
  toNode: string
  toCid: string
  label: string
  color: EdgeColorPreset
  pattern: EdgeStrokePattern
  fromSide: CanvasSide
  toSide: CanvasSide
}

function makeUniqueId(prefix: 'n' | 'e', used: Set<string>, seq: number): string {
  const base = `${prefix}-${Date.now().toString(36)}-${seq.toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  if (!used.has(base)) {
    used.add(base)
    return base
  }
  let idx = 1
  while (used.has(`${base}-${idx}`)) idx += 1
  const id = `${base}-${idx}`
  used.add(id)
  return id
}

export function validateCardColor(raw?: string): CardColorPreset {
  if (!raw) return 'none'
  if ((VALID_CARD_COLORS as readonly string[]).includes(raw)) {
    return raw as CardColorPreset
  }
  throw new Error(`无效卡片色标 "${raw}"，可选值：${VALID_CARD_COLORS.join(' | ')}`)
}

export function validateEdgeColor(raw?: string): EdgeColorPreset {
  if (!raw) return 'default'
  if ((VALID_EDGE_COLORS as readonly string[]).includes(raw)) {
    return raw as EdgeColorPreset
  }
  throw new Error(`无效连线颜色 "${raw}"，可选值：${VALID_EDGE_COLORS.join(' | ')}`)
}

export function validateEdgePattern(raw?: string): EdgeStrokePattern {
  if (!raw) return 'solid'
  if ((VALID_EDGE_PATTERNS as readonly string[]).includes(raw)) {
    return raw as EdgeStrokePattern
  }
  throw new Error(`无效连线线型 "${raw}"，可选值：${VALID_EDGE_PATTERNS.join(' | ')}`)
}

export function validateCanvasSide(raw?: string): CanvasSide | undefined {
  if (!raw) return undefined
  if ((VALID_CANVAS_SIDES as readonly string[]).includes(raw)) {
    return raw as CanvasSide
  }
  throw new Error(`无效锚点方向 "${raw}"，可选值：${VALID_CANVAS_SIDES.join(' | ')}`)
}

function collectUsedCids(nodes: CanvasNodeRaw[]): Set<string> {
  const used = new Set<string>()
  for (const n of nodes) {
    if (n.type === 'group') continue
    const norm = normalizeCardCid(n['x-wb']?.cid)
    if (norm) used.add(norm)
  }
  return used
}

/**
 * Picks a distinct single-letter CID prefix for AI proposals so newly appended cards
 * visually distinguish themselves from human cards (which default to 'C').
 */
export function pickDistinctPrefix(existingNodes: CanvasNodeRaw[], preferred?: string): string {
  if (preferred && /^[A-Za-z]$/.test(preferred.trim())) {
    return preferred.trim().toUpperCase()
  }
  const usedPrefixes = new Set<string>()
  for (const n of existingNodes) {
    if (n.type === 'group') continue
    const parsed = n['x-wb']?.cid ? parseCardCid(n['x-wb'].cid) : null
    if (parsed) usedPrefixes.add(parsed.prefix)
  }
  if (usedPrefixes.size === 0) return 'C'
  const candidates = 'BADEFGHIJKLMNOPQRSTUVWXYZC'.split('')
  for (const ch of candidates) {
    if (!usedPrefixes.has(ch)) return ch
  }
  return 'B'
}

export function resolveNodeByRef(
  nodes: CanvasNodeRaw[],
  ref: string,
  batchRefMap?: Map<string, CanvasNodeRaw>
): CanvasNodeRaw | undefined {
  const trimmed = ref.trim()
  if (!trimmed) return undefined
  if (batchRefMap?.has(trimmed)) return batchRefMap.get(trimmed)

  const byId = nodes.find((n) => n.type !== 'group' && n.id === trimmed)
  if (byId) return byId

  const normCid = normalizeCardCid(trimmed)
  if (normCid) {
    return nodes.find((n) => n.type !== 'group' && normalizeCardCid(n['x-wb']?.cid) === normCid)
  }
  return undefined
}

function computeNextCidCounter(nodes: CanvasNodeRaw[], prevNextCid?: number): number {
  let maxC = 0
  for (const n of nodes) {
    const parsed = n['x-wb']?.cid ? parseCardCid(n['x-wb'].cid) : null
    if (parsed && parsed.prefix === 'C' && parsed.num > maxC) {
      maxC = parsed.num
    }
  }
  return Math.max(prevNextCid ?? 1, maxC + 1)
}

function assertNonDestructiveAppend(before: CanvasDoc, after: CanvasDoc): void {
  const prevNodes = before.nodes ?? []
  const prevEdges = before.edges ?? []
  if (after.nodes.length < prevNodes.length || after.edges.length < prevEdges.length) {
    throw new Error('非破坏性守卫触发：禁止删除已有卡片或连线')
  }
  for (let i = 0; i < prevNodes.length; i += 1) {
    if (JSON.stringify(after.nodes[i]) !== JSON.stringify(prevNodes[i])) {
      throw new Error(`非破坏性守卫触发：已有卡片 ${prevNodes[i].id} 不允许被修改`)
    }
  }
  for (let i = 0; i < prevEdges.length; i += 1) {
    if (JSON.stringify(after.edges[i]) !== JSON.stringify(prevEdges[i])) {
      throw new Error(`非破坏性守卫触发：已有连线 ${prevEdges[i].id} 不允许被修改`)
    }
  }
}

function buildRawEdge(
  id: string,
  fromNode: CanvasNodeRaw,
  toNode: CanvasNodeRaw,
  spec: EdgeCreateSpec
): { raw: CanvasEdgeRaw; summary: AddedEdgeSummary } {
  const color = validateEdgeColor(spec.color)
  const pattern = validateEdgePattern(spec.pattern)
  const inferred = inferEdgeSides(
    {
      x: fromNode.x ?? 0,
      y: fromNode.y ?? 0,
      width: fromNode.width ?? 260,
      height: fromNode.height ?? 130
    },
    {
      x: toNode.x ?? 0,
      y: toNode.y ?? 0,
      width: toNode.width ?? 260,
      height: toNode.height ?? 130
    }
  )
  const fromSide = validateCanvasSide(spec.fromSide) ?? inferred.fromSide
  const toSide = validateCanvasSide(spec.toSide) ?? inferred.toSide
  const label = (spec.label ?? '').trim()

  const hasWbExt = color !== 'default' || pattern !== 'solid'
  const raw: CanvasEdgeRaw = {
    id,
    fromNode: fromNode.id,
    fromSide,
    toNode: toNode.id,
    toSide,
    fromEnd: 'none',
    toEnd: 'arrow',
    label: label || undefined,
    ...(hasWbExt
      ? {
          'x-wb': {
            colorPreset: color !== 'default' ? color : undefined,
            strokePattern: pattern !== 'solid' ? pattern : undefined
          }
        }
      : {})
  }

  return {
    raw,
    summary: {
      id,
      fromNode: fromNode.id,
      fromCid: fromNode['x-wb']?.cid ?? fromNode.id,
      toNode: toNode.id,
      toCid: toNode['x-wb']?.cid ?? toNode.id,
      label,
      color,
      pattern,
      fromSide,
      toSide
    }
  }
}

export interface AppendSubgraphOptions {
  cidPrefix?: string
  direction?: LayoutDirection
  gap?: number
  originX?: number
  originY?: number
}

/**
 * Strictly non-destructive batch append: places new cards in empty space (defaulting to
 * the right of existing bounding box) using layered auto-layout, connects new and/or
 * existing cards, and guarantees every existing node & edge remains byte-for-byte untouched.
 */
export function appendSubgraphToDoc(
  baseDoc: CanvasDoc,
  spec: BatchGraphSpec,
  options: AppendSubgraphOptions = {}
): {
  nextDoc: CanvasDoc
  addedCards: AddedCardSummary[]
  addedEdges: AddedEdgeSummary[]
  skippedEdges: number
} {
  const cards = spec.cards ?? []
  const edges = spec.edges ?? []
  if (cards.length === 0 && edges.length === 0) {
    throw new Error('批量写入内容为空：至少需要提供 1 张卡片或 1 条连线')
  }

  const prevNodes = baseDoc.nodes ?? []
  const prevEdges = baseDoc.edges ?? []
  const usedIds = new Set<string>([...prevNodes.map((n) => n.id), ...prevEdges.map((e) => e.id)])
  const usedCids = collectUsedCids(prevNodes)
  const defaultPrefix = pickDistinctPrefix(prevNodes, options.cidPrefix)

  // First pass: validate card specs & allocate IDs / CIDs
  const preparedCards: {
    key: string
    spec: CardCreateSpec
    id: string
    cid: string
    color: CardColorPreset
    title: string
    body: string
  }[] = []
  const refToKey = new Map<string, string>()

  cards.forEach((card, idx) => {
    const title = (card.title ?? '').trim()
    const body = card.body ?? ''
    if (!title && !body.trim()) {
      throw new Error(`第 ${idx + 1} 张卡片缺少 title 或 body`)
    }
    const color = validateCardColor(card.color)
    let cid: string
    if (card.cid) {
      const norm = normalizeCardCid(card.cid)
      if (!norm) {
        throw new Error(`无效卡片编号 "${card.cid}"（需为单字母 + 0~999，如 B1、A0）`)
      }
      if (usedCids.has(norm)) {
        throw new Error(`卡片编号 ${norm} 已存在，禁止覆盖已有卡片`)
      }
      cid = norm
    } else {
      const prefix =
        card.cidPrefix && /^[A-Za-z]$/.test(card.cidPrefix.trim())
          ? card.cidPrefix.trim().toUpperCase()
          : defaultPrefix
      cid = allocateNextCid(usedCids, prefix)
    }
    usedCids.add(cid)

    const id = makeUniqueId('n', usedIds, idx + 1)
    const key = card.ref?.trim() || cid
    if (card.ref?.trim()) {
      if (refToKey.has(card.ref.trim())) {
        throw new Error(`批量卡片中存在重复 ref: "${card.ref.trim()}"`)
      }
      refToKey.set(card.ref.trim(), key)
    }
    refToKey.set(cid, key)
    refToKey.set(id, key)

    preparedCards.push({
      key,
      spec: card,
      id,
      cid,
      color,
      title,
      body
    })
  })

  // Compute origin to the right of existing bounding box unless explicit origin provided.
  // Use generous spacing when bridging complex subgraphs so cross-zone routing stays airy.
  const bounds = computeCanvasBounds(prevNodes)
  const hasCrossZoneEdges = edges.some((e) => {
    const fromInBatch = refToKey.has(e.from.trim()) || refToKey.has(normalizeCardCid(e.from) ?? '')
    const toInBatch = refToKey.has(e.to.trim()) || refToKey.has(normalizeCardCid(e.to) ?? '')
    return fromInBatch !== toInBatch
  })
  const defaultGap = hasCrossZoneEdges || preparedCards.length >= 5 ? 280 : 220
  const gap = options.gap ?? defaultGap
  const originX = options.originX ?? (bounds.empty ? 60 : bounds.maxX + gap)
  const originY = options.originY ?? (bounds.empty ? 60 : bounds.minY)

  const layoutEdges = edges
    .map((e) => ({
      fromKey: refToKey.get(e.from.trim()) ?? refToKey.get(normalizeCardCid(e.from) ?? '') ?? '',
      toKey: refToKey.get(e.to.trim()) ?? refToKey.get(normalizeCardCid(e.to) ?? '') ?? ''
    }))
    .filter((e) => e.fromKey && e.toKey)

  const boxes = layoutSubgraph(
    preparedCards.map((c) => ({
      key: c.key,
      title: c.title,
      body: c.body,
      collapsed: c.spec.collapsed,
      width: c.spec.width,
      height: c.spec.height,
      x: c.spec.x,
      y: c.spec.y
    })),
    layoutEdges,
    {
      direction: options.direction ?? 'lr',
      originX,
      originY
    }
  )

  const newNodes: CanvasNodeRaw[] = []
  const addedCards: AddedCardSummary[] = []
  const batchRefMap = new Map<string, CanvasNodeRaw>()

  for (const item of preparedCards) {
    const box = boxes.get(item.key)!
    const rawNode: CanvasNodeRaw = {
      id: item.id,
      type: 'text',
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      text: serializeNodeMarkdownText(item.title, item.body),
      'x-wb': {
        cid: item.cid,
        title: item.title,
        body: item.body,
        ...(item.spec.tag?.trim() ? { tag: item.spec.tag.trim() } : {}),
        colorPreset: item.color,
        collapsed: Boolean(item.spec.collapsed)
      }
    }
    newNodes.push(rawNode)
    if (item.spec.ref?.trim()) batchRefMap.set(item.spec.ref.trim(), rawNode)
    batchRefMap.set(item.cid, rawNode)
    batchRefMap.set(item.id, rawNode)

    addedCards.push({
      ...(item.spec.ref?.trim() ? { ref: item.spec.ref.trim() } : {}),
      id: item.id,
      cid: item.cid,
      title: item.title,
      color: item.color,
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height
    })
  }

  const allNodes = [...prevNodes, ...newNodes]
  const existingEdgeKeys = new Set<string>(
    prevEdges.map((e) => `${e.fromNode}::${e.toNode}::${(e.label ?? '').trim()}`)
  )

  const newEdges: CanvasEdgeRaw[] = []
  const addedEdges: AddedEdgeSummary[] = []
  let skippedEdges = 0

  edges.forEach((edgeSpec, idx) => {
    const fromNode = resolveNodeByRef(allNodes, edgeSpec.from, batchRefMap)
    if (!fromNode) {
      throw new Error(`连线起点未找到卡片："${edgeSpec.from}"`)
    }
    const toNode = resolveNodeByRef(allNodes, edgeSpec.to, batchRefMap)
    if (!toNode) {
      throw new Error(`连线终点未找到卡片："${edgeSpec.to}"`)
    }
    if (fromNode.id === toNode.id) {
      throw new Error(`禁止创建自环连线："${edgeSpec.from}" -> "${edgeSpec.to}"`)
    }
    const dedupKey = `${fromNode.id}::${toNode.id}::${(edgeSpec.label ?? '').trim()}`
    if (existingEdgeKeys.has(dedupKey)) {
      skippedEdges += 1
      return
    }
    existingEdgeKeys.add(dedupKey)

    const edgeId = makeUniqueId('e', usedIds, idx + 1)
    const built = buildRawEdge(edgeId, fromNode, toNode, edgeSpec)
    newEdges.push(built.raw)
    addedEdges.push(built.summary)
  })

  const nextDoc: CanvasDoc = {
    'x-wb': {
      version: 1,
      nextCid: computeNextCidCounter(allNodes, baseDoc['x-wb']?.nextCid),
      ...(baseDoc['x-wb']?.viewport ? { viewport: baseDoc['x-wb'].viewport } : {})
    },
    nodes: allNodes,
    edges: [...prevEdges, ...newEdges]
  }

  assertNonDestructiveAppend(baseDoc, nextDoc)
  return { nextDoc, addedCards, addedEdges, skippedEdges }
}

export function appendCardToDoc(
  baseDoc: CanvasDoc,
  spec: CardCreateSpec & { near?: string }
): { nextDoc: CanvasDoc; card: AddedCardSummary } {
  const prevNodes = baseDoc.nodes ?? []
  const title = (spec.title ?? '').trim()
  const body = spec.body ?? ''
  if (!title && !body.trim()) {
    throw new Error('卡片至少需要提供 title 或 body')
  }

  let x = spec.x
  let y = spec.y
  const size = estimateCardSize(title, body, Boolean(spec.collapsed), {
    width: spec.width,
    height: spec.height
  })

  if (x === undefined || y === undefined) {
    let nearNode: CanvasNodeRaw | undefined
    if (spec.near) {
      nearNode = resolveNodeByRef(prevNodes, spec.near)
      if (!nearNode) {
        throw new Error(`--near 目标卡片未找到："${spec.near}"`)
      }
    }
    const spot = findFreeSpot(prevNodes, size, { nearNode })
    x = x ?? spot.x
    y = y ?? spot.y
  }

  const res = appendSubgraphToDoc(
    baseDoc,
    {
      cards: [{ ...spec, x, y, width: size.width, height: size.height }]
    },
    { cidPrefix: spec.cidPrefix }
  )
  return { nextDoc: res.nextDoc, card: res.addedCards[0] }
}

export function appendEdgeToDoc(
  baseDoc: CanvasDoc,
  spec: EdgeCreateSpec
): { nextDoc: CanvasDoc; edge: AddedEdgeSummary | null; skipped: boolean } {
  const res = appendSubgraphToDoc(baseDoc, { edges: [spec] })
  return {
    nextDoc: res.nextDoc,
    edge: res.addedEdges[0] ?? null,
    skipped: res.skippedEdges > 0
  }
}
