import fs from 'fs'
import path from 'path'
import { isCanvasReadOnly } from '@shared/canvasMutation'
import {
  assertInsideWorkspace,
  getCompiledMarkdownPath,
  listWorkspaceCanvases,
  listWorkspaceDir,
  readCanvasFile,
  readWorkspaceSessionState,
  searchWorkspaceFiles
} from '../../main/fs'
import { getBoolFlag, getStringFlag } from '../argParser'
import {
  buildEnrichedCanvases,
  formatLinkedSubCanvases,
  formatOut,
  inspectCanvasFileLinks,
  isHiddenRelPath,
  readMaxEntriesFlag,
  resolveActiveCanvasPath,
  resolveCanvasPath,
  resolveWorkspaceFolder,
  resolveWorkspaceSubpath,
  samePath,
  toLinkedSubCanvases,
  type CliHandlerContext,
  type CliRunResult,
  type EnrichedCanvasInfo
} from '../context'
import { buildGuideText, buildSchemaPayload, CLI_VERSION } from '../docs'

export function handleGuideCommand(
  flags: Record<string, string | boolean>,
  cwd: string,
  env: NodeJS.ProcessEnv,
  asJson: boolean
): CliRunResult {
  const workspaceFolder = resolveWorkspaceFolder(flags, cwd, env)
  let activeCanvasPath: string | null = null
  let canvases: { name: string; nodeCount: number; isActive: boolean; readOnly?: boolean }[] = []
  try {
    const info = listWorkspaceCanvases(workspaceFolder)
    try {
      activeCanvasPath = resolveCanvasPath(
        workspaceFolder,
        getStringFlag(flags, 'canvas'),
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
      stdout: JSON.stringify({ context: ctx, schema: buildSchemaPayload() }, null, 2) + '\n',
      stderr: ''
    }
  }
  return {
    exitCode: 0,
    stdout: buildGuideText(ctx) + '\n',
    stderr: ''
  }
}

export function handleStatusCommand(ctx: CliHandlerContext): CliRunResult {
  const { workspaceFolder, flags, env, asJson } = ctx
  const info = listWorkspaceCanvases(workspaceFolder)
  const activeCanvasPath = resolveActiveCanvasPath(workspaceFolder, flags, env)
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

export function handleFilesCommand(
  action: string | undefined,
  rest: string[],
  ctx: CliHandlerContext
): CliRunResult {
  const { workspaceFolder, flags, asJson } = ctx
  if (rest.length > 0) {
    throw new Error('Too many path arguments; usage: workhome files [subpath] [options]')
  }
  if (flags.search === true) throw new Error('Flag --search expects a query')
  const searchQuery = getStringFlag(flags, 'search')
  const showHidden = getBoolFlag(flags, 'hidden')
  const max = readMaxEntriesFlag(flags, searchQuery ? 24 : 200)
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
