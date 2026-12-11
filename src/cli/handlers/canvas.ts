import fs from 'fs'
import path from 'path'
import { compileCanvasToMarkdown } from '@shared/compiler'
import { appendSubgraphToDoc } from '@shared/canvasMutation'
import type { CompileMode } from '@shared/types'
import {
  assertInsideWorkspace,
  createEmptyCanvasDoc,
  duplicateCanvasFile,
  getWorkspaceCanvasesDir,
  listWorkspaceCanvases,
  loadSubCanvasBundle,
  readCanvasFile,
  sanitizeCanvasBaseName,
  saveCanvasFile,
  writeCompiledMarkdown
} from '../../main/fs'
import { withFileLockSync } from '../../main/fs/pathGuard'
import { ensureWorkbenchGitignore } from '../../main/fs/sessionState'
import { getBoolFlag, getNumberFlag, getStringFlag } from '../argParser'
import {
  assertWritableCanvas,
  buildEnrichedCanvases,
  formatLinkedSubCanvases,
  formatOut,
  inspectCanvasFileLinks,
  parseLayoutDirection,
  readBatchPayload,
  resolveActiveCanvasPath,
  resolveCanvasPath,
  summarizeDocForRead,
  type CliHandlerContext,
  type CliRunResult
} from '../context'

export function handleCanvasCommand(
  action: string | undefined,
  rest: string[],
  ctx: CliHandlerContext
): CliRunResult {
  const { cwd, env, stdinText, flags, asJson, workspaceFolder } = ctx

  if (action === 'list') {
    const info = listWorkspaceCanvases(workspaceFolder)
    const activePath = resolveActiveCanvasPath(workspaceFolder, flags, env)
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
      getStringFlag(flags, 'canvas') ?? rest[0],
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
      getStringFlag(flags, 'canvas') ?? rest[0],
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
      getStringFlag(flags, 'canvas') ?? rest[0],
      env
    )
    const doc = readCanvasFile(canvasPath, workspaceFolder)
    const modeRaw = getStringFlag(flags, 'mode') ?? 'concise'
    if (modeRaw !== 'concise' && modeRaw !== 'verbose') {
      throw new Error(`Invalid --mode "${modeRaw}" (expected: concise | verbose)`)
    }
    const maxBodyChars = getNumberFlag(flags, 'max-body') ?? 1200
    const canvasName = path.basename(canvasPath, path.extname(canvasPath))
    const subCanvases = loadSubCanvasBundle(workspaceFolder, canvasPath, doc)
    const compiled = compileCanvasToMarkdown(doc, {
      canvasName,
      mode: modeRaw as CompileMode,
      maxBodyChars,
      subCanvases,
      baseDir: workspaceFolder
    })
    const shouldWrite = getBoolFlag(flags, 'write')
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
    const desiredName = rest[0] ?? getStringFlag(flags, 'name')
    if (!desiredName || !desiredName.trim()) {
      throw new Error('Missing new canvas name: workhome canvas create <name>')
    }
    const canvasesDir = getWorkspaceCanvasesDir(workspaceFolder)
    fs.mkdirSync(canvasesDir, { recursive: true })
    ensureWorkbenchGitignore(workspaceFolder)
    const base = sanitizeCanvasBaseName(desiredName)
    const allowSuffix = getBoolFlag(flags, 'allow-suffix')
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
    const batch = readBatchPayload(flags, cwd, workspaceFolder, stdinText)
    let doc = createEmptyCanvasDoc()
    let addedCards: unknown[] = []
    let addedEdges: unknown[] = []
    let skippedEdges = 0

    if (batch) {
      const applied = appendSubgraphToDoc(doc, batch, {
        cidPrefix: getStringFlag(flags, 'prefix') ?? 'C',
        direction: parseLayoutDirection(getStringFlag(flags, 'layout')),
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
    const sourceRef = rest[0] ?? getStringFlag(flags, 'canvas')
    const sourcePath = resolveCanvasPath(workspaceFolder, sourceRef, env)
    const customName = getStringFlag(flags, 'name')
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
      getStringFlag(flags, 'canvas') ?? rest[0],
      env
    )
    const batch = readBatchPayload(flags, cwd, workspaceFolder, stdinText)
    if (!batch) {
      throw new Error(
        'Provide the cards and edges JSON to append via --stdin, --file <path>, or --data <json> (see `workhome schema` for the format)'
      )
    }
    const cidPrefix = getStringFlag(flags, 'prefix')
    const direction = parseLayoutDirection(getStringFlag(flags, 'layout'))
    const gap = getNumberFlag(flags, 'gap') ?? 180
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
