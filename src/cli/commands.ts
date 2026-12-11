import { getBoolFlag, parseArgv } from './argParser'
import {
  CliPermissionError,
  formatError,
  formatOut,
  normalizeCliArgv,
  resolveWorkspaceFolder,
  type CliHandlerContext,
  type CliIo,
  type CliRunResult
} from './context'
import {
  buildHelpText,
  buildSchemaPayload,
  CLI_VERSION,
  NON_DESTRUCTIVE_ERROR
} from './docs'
import { handleCanvasCommand } from './handlers/canvas'
import { handleCardCommand } from './handlers/card'
import { handleEdgeCommand } from './handlers/edge'
import {
  handleFilesCommand,
  handleGuideCommand,
  handleStatusCommand
} from './handlers/workspace'

export type { CliIo, CliRunResult }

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

export function runCli(argv: string[], io: CliIo = {}): CliRunResult {
  const cwd = io.cwd ?? process.cwd()
  const env = io.env ?? process.env
  const parsed = parseArgv(normalizeCliArgv(argv))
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

    if (resource === 'guide' || resource === 'helper') {
      return handleGuideCommand(parsed.flags, cwd, env, asJson)
    }

    // Hard block any destructive verbs at top-level or subcommand level
    // (carving out ONLY `workhome card edit` for user-authorized `[editable]` cards)
    const isAuthorizedCardEdit = resource === 'card' && action === 'edit'
    if (
      !isAuthorizedCardEdit &&
      (FORBIDDEN_VERBS.has(resource.toLowerCase()) ||
        (action && FORBIDDEN_VERBS.has(action.toLowerCase())))
    ) {
      return {
        exitCode: 2,
        stdout: '',
        stderr: formatError(NON_DESTRUCTIVE_ERROR, asJson, 'FORBIDDEN_DESTRUCTIVE_OP')
      }
    }

    const workspaceFolder = resolveWorkspaceFolder(parsed.flags, cwd, env)
    const ctx: CliHandlerContext = {
      cwd,
      env,
      stdinText: io.stdinText,
      flags: parsed.flags,
      asJson,
      workspaceFolder
    }

    switch (resource) {
      case 'status':
        return handleStatusCommand(ctx)
      case 'files':
        return handleFilesCommand(action, rest, ctx)
      case 'canvas':
        return handleCanvasCommand(action, rest, ctx)
      case 'card':
        return handleCardCommand(action, rest, ctx)
      case 'edge':
        return handleEdgeCommand(action, ctx)
      default:
        throw new Error(`Unknown command "${resource}"; run \`workhome --help\` for all commands`)
    }
  } catch (err) {
    if (err instanceof CliPermissionError) {
      return {
        exitCode: err.exitCode,
        stdout: '',
        stderr: formatError(err.message, asJson, err.code)
      }
    }
    const msg = err instanceof Error ? err.message : String(err)
    return {
      exitCode: 1,
      stdout: '',
      stderr: formatError(msg, asJson)
    }
  }
}
