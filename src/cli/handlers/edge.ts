import {
  appendEdgeToDoc,
  resolveNodeByRef,
  validateCanvasSide,
  validateEdgeColor,
  validateEdgePattern
} from '@shared/canvasMutation'
import { normalizeCardCid, type CanvasNodeRaw } from '@shared/types'
import { readCanvasFile, saveCanvasFile } from '../../main/fs'
import { withFileLockSync } from '../../main/fs/pathGuard'
import { getStringFlag } from '../argParser'
import {
  assertWritableCanvas,
  formatOut,
  resolveCanvasPath,
  summarizeDocForRead,
  type CliHandlerContext,
  type CliRunResult
} from '../context'

export function handleEdgeCommand(
  action: string | undefined,
  ctx: CliHandlerContext
): CliRunResult {
  const { workspaceFolder, flags, env, asJson } = ctx
  const canvasPath = resolveCanvasPath(
    workspaceFolder,
    getStringFlag(flags, 'canvas'),
    env
  )

  if (action === 'list') {
    const doc = readCanvasFile(canvasPath, workspaceFolder)
    const nodeFilter = getStringFlag(flags, 'node')
    let targetNode: CanvasNodeRaw | undefined
    if (nodeFilter) {
      targetNode = resolveNodeByRef(doc.nodes ?? [], nodeFilter)
      if (!targetNode) throw new Error(`Filter card not found: "${nodeFilter}"`)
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
        ? 'No matching edges'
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
    const from = getStringFlag(flags, 'from')
    const to = getStringFlag(flags, 'to')
    if (!from || !to) {
      throw new Error('Missing edge endpoints: workhome edge add --from <cid> --to <cid>')
    }
    const edgeInput = {
      from,
      to,
      label: getStringFlag(flags, 'label'),
      color: validateEdgeColor(getStringFlag(flags, 'color')),
      pattern: validateEdgePattern(getStringFlag(flags, 'pattern')),
      fromSide: validateCanvasSide(getStringFlag(flags, 'from-side')),
      toSide: validateCanvasSide(getStringFlag(flags, 'to-side'))
    }
    const res = withFileLockSync(canvasPath, () => {
      const doc = readCanvasFile(canvasPath, workspaceFolder)
      assertWritableCanvas(doc, canvasPath)
      const next = appendEdgeToDoc(doc, edgeInput)
      if (!next.skipped) {
        saveCanvasFile(canvasPath, next.nextDoc, workspaceFolder)
      }
      return next
    })
    const payload = {
      ok: true,
      action: 'edge.add',
      canvasPath,
      skipped: res.skipped,
      edge: res.edge
    }
    const text = res.skipped
      ? `Identical edge already exists (${normalizeCardCid(from) ?? from} -> ${normalizeCardCid(to) ?? to}); skipped duplicate`
      : `Added edge ${res.edge!.fromCid} -> ${res.edge!.toCid}${res.edge!.label ? ` : ${res.edge!.label}` : ''} (${res.edge!.color}/${res.edge!.pattern})`
    return { exitCode: 0, stdout: formatOut(payload, asJson, text), stderr: '' }
  }

  throw new Error(`Unknown edge subcommand "${action ?? ''}"; run \`workhome --help\` for all commands`)
}
