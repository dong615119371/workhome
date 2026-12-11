import {
  appendCardToDoc,
  editAuthorizedCardInDoc,
  resolveNodeByRef,
  validateCardColor,
  type CardEditPatch
} from '@shared/canvasMutation'
import type { CardColorPreset } from '@shared/types'
import { readCanvasFile, saveCanvasFile } from '../../main/fs'
import { withFileLockSync } from '../../main/fs/pathGuard'
import { getBoolFlag, getNumberFlag, getStringFlag } from '../argParser'
import {
  assertWritableCanvas,
  CliPermissionError,
  formatOut,
  getOptionalStringValueFlag,
  parseOptionalBoolFlag,
  resolveCanvasPath,
  summarizeDocForRead,
  type CliHandlerContext,
  type CliRunResult
} from '../context'

export function handleCardCommand(
  action: string | undefined,
  rest: string[],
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
    const filterColor = getStringFlag(flags, 'color')
    const filterPrefix = getStringFlag(flags, 'prefix')?.toUpperCase()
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
        ? 'No matching cards'
        : cards.map((c) => `[${c.cid}] ${c.title || '(untitled)'} (${c.color})`).join('\n')
    return {
      exitCode: 0,
      stdout: formatOut({ canvasPath, count: cards.length, cards }, asJson, text),
      stderr: ''
    }
  }

  if (action === 'get') {
    const doc = readCanvasFile(canvasPath, workspaceFolder)
    const ref = rest[0]
    if (!ref) throw new Error('Missing card CID or node ID: workhome card get <cid|id>')
    const node = resolveNodeByRef(doc.nodes ?? [], ref)
    if (!node) throw new Error(`Card not found: "${ref}"`)
    const summary = summarizeDocForRead(canvasPath, doc)
    const card = (
      summary.cards as Array<{
        id: string
        cid: string
        title: string
        body: string
        aiEditable: boolean
        locked: boolean
      }>
    ).find((c) => c.id === node.id)!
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
    const perms = [card.aiEditable ? 'editable' : '', card.locked ? 'locked' : ''].filter(Boolean)
    const permSuffix = perms.length > 0 ? ` [${perms.join(', ')}]` : ''
    const text = [
      `[${card.cid}] ${card.title}${permSuffix}`,
      card.body ? card.body : '(no body)',
      ...incoming.map((e) => `  <- ${e.fromCid}${e.label ? ` (${e.label})` : ''}`),
      ...outgoing.map((e) => `  -> ${e.toCid}${e.label ? ` (${e.label})` : ''}`)
    ].join('\n')
    return { exitCode: 0, stdout: formatOut(payload, asJson, text), stderr: '' }
  }

  if (action === 'add') {
    const title = getStringFlag(flags, 'title') ?? ''
    const body = getStringFlag(flags, 'body') ?? ''
    const color = validateCardColor(getStringFlag(flags, 'color'))
    const cardInput = {
      title,
      body,
      cid: getStringFlag(flags, 'cid'),
      cidPrefix: getStringFlag(flags, 'prefix'),
      tag: getStringFlag(flags, 'tag'),
      color,
      collapsed: getBoolFlag(flags, 'collapsed'),
      x: getNumberFlag(flags, 'x'),
      y: getNumberFlag(flags, 'y'),
      width: getNumberFlag(flags, 'width'),
      height: getNumberFlag(flags, 'height'),
      near: getStringFlag(flags, 'near')
    }
    const res = withFileLockSync(canvasPath, () => {
      const doc = readCanvasFile(canvasPath, workspaceFolder)
      assertWritableCanvas(doc, canvasPath)
      const next = appendCardToDoc(doc, cardInput)
      saveCanvasFile(canvasPath, next.nextDoc, workspaceFolder)
      return next
    })
    const payload = { ok: true, action: 'card.add', canvasPath, card: res.card }
    const text = `Added card [${res.card.cid}] ${res.card.title} (${res.card.color}) @ (${res.card.x}, ${res.card.y})`
    return { exitCode: 0, stdout: formatOut(payload, asJson, text), stderr: '' }
  }

  if (action === 'edit') {
    const ref = rest[0]
    if (!ref) {
      throw new Error('Missing card CID or node ID: workhome card edit <cid|id> [options]')
    }
    if (rest.length > 1) {
      throw new Error(`Unexpected positional argument "${rest[1]}"`)
    }
    const patch: CardEditPatch = {
      title: getOptionalStringValueFlag(flags, 'title'),
      body: getOptionalStringValueFlag(flags, 'body'),
      tag: getOptionalStringValueFlag(flags, 'tag'),
      color: getOptionalStringValueFlag(flags, 'color') as CardColorPreset | undefined,
      collapsed: parseOptionalBoolFlag(flags, 'collapsed')
    }
    const res = withFileLockSync(canvasPath, () => {
      const doc = readCanvasFile(canvasPath, workspaceFolder)
      assertWritableCanvas(doc, canvasPath)
      const target = resolveNodeByRef(doc.nodes ?? [], ref)
      if (!target) {
        throw new Error(`Card not found: "${ref}"`)
      }
      const cid = target['x-wb']?.cid || target.id
      if (target['x-wb']?.aiEditable !== true) {
        throw new CliPermissionError(
          'CARD_NOT_AI_EDITABLE',
          `Card [${cid}] is protected (not marked AI-editable). Use \`workhome canvas propose\` to annotate side-by-side, or ask the user to authorize AI editing on this card.`
        )
      }
      if (target['x-wb']?.locked === true) {
        throw new CliPermissionError(
          'CARD_LOCKED',
          `Card [${cid}] is locked and cannot be edited.`
        )
      }
      const next = editAuthorizedCardInDoc(doc, ref, patch)
      saveCanvasFile(canvasPath, next.nextDoc, workspaceFolder)
      return next
    })
    const payload = { ok: true, action: 'card.edit', canvasPath, card: res.updatedCard }
    const text = `Edited AI-editable card [${res.updatedCard.cid}] ${res.updatedCard.title} (${res.updatedCard.color})`
    return { exitCode: 0, stdout: formatOut(payload, asJson, text), stderr: '' }
  }

  throw new Error(`Unknown card subcommand "${action ?? ''}"; run \`workhome --help\` for all commands`)
}
