import fs from 'fs'
import path from 'path'
import { compileCanvasToMarkdown } from '@shared/compiler'
import { computeCanvasBounds, type LayoutDirection } from '@shared/canvasLayout'
import {
  appendCardToDoc,
  appendEdgeToDoc,
  appendSubgraphToDoc,
  resolveNodeByRef,
  validateCanvasSide,
  validateCardColor,
  validateEdgeColor,
  validateEdgePattern,
  type BatchGraphSpec
} from '@shared/canvasMutation'
import {
  LEGACY_KIND_LABEL,
  extractNodeTitleAndBody,
  normalizeCardCid,
  type CanvasDoc,
  type CanvasNodeRaw,
  type CompileMode
} from '@shared/types'
import {
  assertInsideWorkspace,
  createEmptyCanvasDoc,
  duplicateCanvasFile,
  listWorkspaceCanvases,
  readCanvasFile,
  readWorkspaceSessionState,
  sanitizeCanvasBaseName,
  saveCanvasFile,
  writeCompiledMarkdown
} from '../main/fs'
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

function formatOut(data: unknown, asJson: boolean, textFallback: string): string {
  if (asJson) return JSON.stringify(data, null, 2) + '\n'
  return textFallback.endsWith('\n') ? textFallback : textFallback + '\n'
}

function formatError(message: string, asJson: boolean, code = 'ERROR'): string {
  if (asJson) return JSON.stringify({ ok: false, code, error: message }, null, 2) + '\n'
  return `Error: ${message}\n`
}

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
    // 1. Direct path inside workspace (relative or absolute)
    const candidatePath = path.isAbsolute(rawRef)
      ? rawRef
      : path.resolve(workspaceFolder, rawRef)
    const withExt = candidatePath.toLowerCase().endsWith('.canvas')
      ? candidatePath
      : `${candidatePath}.canvas`
    for (const p of [candidatePath, withExt]) {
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

    const available = info.canvases.map((c) => c.name).join('、') || '（空）'
    throw new Error(`未找到画布「${rawRef}」。当前工作区可用画布：${available}`)
  }

  // 3. Explicit env active canvas
  const envActive = env.WORKHOME_ACTIVE_CANVAS?.trim()
  if (envActive) {
    const safe = assertInsideWorkspace(workspaceFolder, envActive)
    if (fs.existsSync(safe)) return safe
  }

  // 4. Live session state written by Workhome desktop
  const session = readWorkspaceSessionState(workspaceFolder)
  if (session?.activeCanvasPath) {
    try {
      const safe = assertInsideWorkspace(workspaceFolder, session.activeCanvasPath)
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
      `工作区 ${workspaceFolder} 下尚无 .canvas 文件；请先执行 \`workhome canvas create <名称>\``
    )
  }

  const names = info.canvases.map((c) => c.name).join('、')
  throw new Error(
    `当前未指定活动画布且工作区存在多张画布，请通过 --canvas <名称> 指定：${names}`
  )
}

function parseLayoutDirection(raw?: string): LayoutDirection {
  if (!raw) return 'lr'
  if (raw === 'lr' || raw === 'tb' || raw === 'grid') return raw
  throw new Error(`无效排版方向 "${raw}"，可选值：lr | tb | grid`)
}

function readBatchPayload(
  flags: Record<string, string | boolean>,
  cwd: string,
  stdinText?: string
): BatchGraphSpec | null {
  const inlineData = getStringFlag(flags, 'data')
  const filePath = getStringFlag(flags, 'file')
  const useStdin = getBoolFlag(flags, 'stdin')

  let rawJson: string | undefined
  if (inlineData !== undefined) {
    rawJson = inlineData
  } else if (filePath !== undefined) {
    const resolved = path.resolve(cwd, filePath)
    if (!fs.existsSync(resolved)) {
      throw new Error(`JSON 文件不存在：${resolved}`)
    }
    rawJson = fs.readFileSync(resolved, 'utf8')
  } else if (useStdin || (stdinText && stdinText.trim().length > 0)) {
    rawJson = stdinText ?? ''
  }

  if (rawJson === undefined) return null
  const trimmed = rawJson.trim()
  if (!trimmed) {
    throw new Error('传入的批量 JSON 内容为空')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch (err) {
    throw new Error(`JSON 解析失败：${err instanceof Error ? err.message : String(err)}`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('批量 JSON 顶层必须是对象，格式为 { "cards": [...], "edges": [...] }')
  }
  const obj = parsed as Record<string, unknown>
  if (obj.cards !== undefined && !Array.isArray(obj.cards)) {
    throw new Error('批量 JSON 中 "cards" 必须是数组')
  }
  if (obj.edges !== undefined && !Array.isArray(obj.edges)) {
    throw new Error('批量 JSON 中 "edges" 必须是数组')
  }
  return obj as BatchGraphSpec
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
  const parsed = parseArgv(argv)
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

    if (resource === 'guide') {
      const workspaceFolder = resolveWorkspaceFolder(parsed.flags, cwd, env)
      let activeCanvasPath: string | null = null
      let canvases: { name: string; nodeCount: number; isActive: boolean }[] = []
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
          isActive: samePath(c.fullPath, activeCanvasPath)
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
    if (FORBIDDEN_VERBS.has(resource.toLowerCase()) || (action && FORBIDDEN_VERBS.has(action.toLowerCase()))) {
      return {
        exitCode: 2,
        stdout: '',
        stderr: formatError(NON_DESTRUCTIVE_ERROR, asJson, 'FORBIDDEN_DESTRUCTIVE_OP')
      }
    }

    const workspaceFolder = resolveWorkspaceFolder(parsed.flags, cwd, env)

    if (resource === 'status') {
      const info = listWorkspaceCanvases(workspaceFolder)
      const session = readWorkspaceSessionState(workspaceFolder)
      let activeCanvasPath: string | null = null
      try {
        activeCanvasPath = resolveCanvasPath(
          workspaceFolder,
          getStringFlag(parsed.flags, 'canvas'),
          env
        )
      } catch {
        activeCanvasPath = session?.activeCanvasPath ?? null
      }
      const payload = {
        version: CLI_VERSION,
        workspaceFolder,
        activeCanvasPath,
        activeCanvasName: activeCanvasPath
          ? path.basename(activeCanvasPath, path.extname(activeCanvasPath))
          : null,
        canvasCount: info.canvases.length,
        canvases: info.canvases.map((c) => ({
          name: c.name,
          fileName: c.fileName,
          nodeCount: c.nodeCount,
          isActive: samePath(c.fullPath, activeCanvasPath)
        }))
      }
      const text = [
        `工作区: ${workspaceFolder}`,
        `活动画布: ${payload.activeCanvasName ?? '（未指定）'}`,
        `画布数: ${payload.canvasCount}`,
        ...payload.canvases.map(
          (c) => `  ${c.isActive ? '*' : '-'} ${c.name} (${c.nodeCount} cards)`
        )
      ].join('\n')
      return { exitCode: 0, stdout: formatOut(payload, asJson, text), stderr: '' }
    }

    if (resource === 'canvas') {
      if (action === 'list') {
        const info = listWorkspaceCanvases(workspaceFolder)
        const session = readWorkspaceSessionState(workspaceFolder)
        const activePath = env.WORKHOME_ACTIVE_CANVAS || session?.activeCanvasPath || null
        const items = info.canvases.map((c) => ({
          ...c,
          isActive: samePath(c.fullPath, activePath)
        }))
        const text =
          items.length === 0
            ? '工作区暂无画布'
            : items
                .map((c) => `${c.isActive ? '*' : ' '} ${c.name}\t(${c.nodeCount} cards)\t${c.fileName}`)
                .join('\n')
        return {
          exitCode: 0,
          stdout: formatOut({ workspaceFolder, canvases: items }, asJson, text),
          stderr: ''
        }
      }

      if (action === 'read' || action === 'inspect') {
        const canvasPath = resolveCanvasPath(
          workspaceFolder,
          getStringFlag(parsed.flags, 'canvas') ?? rest[0],
          env
        )
        const doc = readCanvasFile(canvasPath, workspaceFolder)
        const summary = summarizeDocForRead(canvasPath, doc)
        const cards = summary.cards as Array<{ cid: string; title: string; color: string }>
        const edges = summary.edges as Array<{ fromCid: string; toCid: string; label: string }>
        const bounds = summary.bounds as { recommendedAppendX: number; empty: boolean }
        const text = [
          `画布: ${summary.canvasName} (${summary.cardCount} cards, ${summary.edgeCount} edges)`,
          `推荐右侧追加起始 X: ${bounds.recommendedAppendX}`,
          ...cards.map((c) => `  [${c.cid}] ${c.title || '(无标题)'} (${c.color})`),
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
          throw new Error(`无效 --mode "${modeRaw}"，可选值：concise | verbose`)
        }
        const maxBodyChars = getNumberFlag(parsed.flags, 'max-body') ?? 1200
        const canvasName = path.basename(canvasPath, path.extname(canvasPath))
        const compiled = compileCanvasToMarkdown(doc, {
          canvasName,
          mode: modeRaw as CompileMode,
          maxBodyChars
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
          throw new Error('请提供新画布名称：workhome canvas create <名称>')
        }
        fs.mkdirSync(workspaceFolder, { recursive: true })
        const base = sanitizeCanvasBaseName(desiredName)
        const allowSuffix = getBoolFlag(parsed.flags, 'allow-suffix')
        let candidate = `${base}.canvas`
        if (fs.existsSync(path.join(workspaceFolder, candidate))) {
          if (!allowSuffix) {
            throw new Error(
              `画布「${candidate}」已存在，CLI 禁止覆盖已有画布；请换一个名称或加 --allow-suffix 自动编号`
            )
          }
          let suffix = 2
          while (fs.existsSync(path.join(workspaceFolder, candidate))) {
            candidate = `${base}-${suffix}.canvas`
            suffix += 1
          }
        }
        const targetPath = assertInsideWorkspace(
          workspaceFolder,
          path.join(workspaceFolder, candidate)
        )
        const batch = readBatchPayload(parsed.flags, cwd, io.stdinText)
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
        const text = `已创建新画布「${payload.canvasName}」（${payload.addedCardCount} 张卡片，${payload.addedEdgeCount} 条连线） -> ${targetPath}`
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
            throw new Error(`目标画布「${fileName}」已存在，CLI 禁止覆盖已有画布`)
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
          stdout: formatOut(payload, asJson, `已无损复制画布为「${resultName}」 -> ${resultPath}`),
          stderr: ''
        }
      }

      if (action === 'propose') {
        const canvasPath = resolveCanvasPath(
          workspaceFolder,
          getStringFlag(parsed.flags, 'canvas') ?? rest[0],
          env
        )
        const batch = readBatchPayload(parsed.flags, cwd, io.stdinText)
        if (!batch) {
          throw new Error(
            '请通过 --stdin、--file <path> 或 --data <json> 提供要追加的卡片与连线 JSON（可用 `workhome schema` 查看格式）'
          )
        }
        const baseDoc = readCanvasFile(canvasPath, workspaceFolder)
        const applied = appendSubgraphToDoc(baseDoc, batch, {
          cidPrefix: getStringFlag(parsed.flags, 'prefix'),
          direction: parseLayoutDirection(getStringFlag(parsed.flags, 'layout')),
          gap: getNumberFlag(parsed.flags, 'gap') ?? 180
        })
        saveCanvasFile(canvasPath, applied.nextDoc, workspaceFolder)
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
          `已在「${payload.canvasName}」右侧空白区非破坏性追加 ${payload.addedCardCount} 张卡片、${payload.addedEdgeCount} 条连线：`,
          ...applied.addedCards.map((c) => `  + [${c.cid}] ${c.title} (${c.color}) @ (${c.x}, ${c.y})`),
          ...applied.addedEdges.map(
            (e) => `  + ${e.fromCid} -> ${e.toCid}${e.label ? ` : ${e.label}` : ''} (${e.color}/${e.pattern})`
          )
        ].join('\n')
        return { exitCode: 0, stdout: formatOut(payload, asJson, text), stderr: '' }
      }

      throw new Error(`未知 canvas 子命令 "${action ?? ''}"；运行 \`workhome --help\` 查看全部命令`)
    }

    if (resource === 'card') {
      const canvasPath = resolveCanvasPath(
        workspaceFolder,
        getStringFlag(parsed.flags, 'canvas'),
        env
      )
      const doc = readCanvasFile(canvasPath, workspaceFolder)

      if (action === 'list') {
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
            ? '无匹配卡片'
            : cards.map((c) => `[${c.cid}] ${c.title || '(无标题)'} (${c.color})`).join('\n')
        return {
          exitCode: 0,
          stdout: formatOut({ canvasPath, count: cards.length, cards }, asJson, text),
          stderr: ''
        }
      }

      if (action === 'get') {
        const ref = rest[0]
        if (!ref) throw new Error('请指定卡片编号或 ID：workhome card get <cid|id>')
        const node = resolveNodeByRef(doc.nodes ?? [], ref)
        if (!node) throw new Error(`未找到卡片："${ref}"`)
        const summary = summarizeDocForRead(canvasPath, doc)
        const card = (summary.cards as Array<{ id: string; cid: string; title: string; body: string }>).find(
          (c) => c.id === node.id
        )!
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
        const text = [
          `[${card.cid}] ${card.title}`,
          card.body ? card.body : '（无正文）',
          ...incoming.map((e) => `  <- ${e.fromCid}${e.label ? ` (${e.label})` : ''}`),
          ...outgoing.map((e) => `  -> ${e.toCid}${e.label ? ` (${e.label})` : ''}`)
        ].join('\n')
        return { exitCode: 0, stdout: formatOut(payload, asJson, text), stderr: '' }
      }

      if (action === 'add') {
        const title = getStringFlag(parsed.flags, 'title') ?? ''
        const body = getStringFlag(parsed.flags, 'body') ?? ''
        const color = validateCardColor(getStringFlag(parsed.flags, 'color'))
        const res = appendCardToDoc(doc, {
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
        })
        saveCanvasFile(canvasPath, res.nextDoc, workspaceFolder)
        const payload = { ok: true, action: 'card.add', canvasPath, card: res.card }
        const text = `已追加卡片 [${res.card.cid}] ${res.card.title} (${res.card.color}) @ (${res.card.x}, ${res.card.y})`
        return { exitCode: 0, stdout: formatOut(payload, asJson, text), stderr: '' }
      }

      throw new Error(`未知 card 子命令 "${action ?? ''}"；运行 \`workhome --help\` 查看全部命令`)
    }

    if (resource === 'edge') {
      const canvasPath = resolveCanvasPath(
        workspaceFolder,
        getStringFlag(parsed.flags, 'canvas'),
        env
      )
      const doc = readCanvasFile(canvasPath, workspaceFolder)

      if (action === 'list') {
        const nodeFilter = getStringFlag(parsed.flags, 'node')
        let targetNode: CanvasNodeRaw | undefined
        if (nodeFilter) {
          targetNode = resolveNodeByRef(doc.nodes ?? [], nodeFilter)
          if (!targetNode) throw new Error(`未找到筛选卡片："${nodeFilter}"`)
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
            ? '无匹配连线'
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
          throw new Error('请指定连线起点和终点：workhome edge add --from <cid> --to <cid>')
        }
        const res = appendEdgeToDoc(doc, {
          from,
          to,
          label: getStringFlag(parsed.flags, 'label'),
          color: validateEdgeColor(getStringFlag(parsed.flags, 'color')),
          pattern: validateEdgePattern(getStringFlag(parsed.flags, 'pattern')),
          fromSide: validateCanvasSide(getStringFlag(parsed.flags, 'from-side')),
          toSide: validateCanvasSide(getStringFlag(parsed.flags, 'to-side'))
        })
        if (!res.skipped) {
          saveCanvasFile(canvasPath, res.nextDoc, workspaceFolder)
        }
        const payload = {
          ok: true,
          action: 'edge.add',
          canvasPath,
          skipped: res.skipped,
          edge: res.edge
        }
        const text = res.skipped
          ? `已存在相同连线（${normalizeCardCid(from) ?? from} -> ${normalizeCardCid(to) ?? to}），已跳过重复添加`
          : `已追加连线 ${res.edge!.fromCid} -> ${res.edge!.toCid}${res.edge!.label ? ` : ${res.edge!.label}` : ''} (${res.edge!.color}/${res.edge!.pattern})`
        return { exitCode: 0, stdout: formatOut(payload, asJson, text), stderr: '' }
      }

      throw new Error(`未知 edge 子命令 "${action ?? ''}"；运行 \`workhome --help\` 查看全部命令`)
    }

    throw new Error(`未知命令 "${resource}"；运行 \`workhome --help\` 查看全部命令`)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return {
      exitCode: 1,
      stdout: '',
      stderr: formatError(msg, asJson)
    }
  }
}
