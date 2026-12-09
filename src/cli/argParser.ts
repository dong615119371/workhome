export interface ParsedArgs {
  positionals: string[]
  flags: Record<string, string | boolean>
}

const BOOLEAN_FLAGS = new Set([
  'json',
  'help',
  'h',
  'version',
  'v',
  'collapsed',
  'write',
  'stdin',
  'allow-suffix'
])

export function parseArgv(argv: string[]): ParsedArgs {
  const positionals: string[] = []
  const flags: Record<string, string | boolean> = {}
  let stopFlags = false

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (stopFlags) {
      positionals.push(token)
      continue
    }
    if (token === '--') {
      stopFlags = true
      continue
    }
    if (token === '-h') {
      flags.help = true
      continue
    }
    if (token === '-v') {
      flags.version = true
      continue
    }
    if (token.startsWith('--')) {
      const body = token.slice(2)
      const eqIdx = body.indexOf('=')
      if (eqIdx !== -1) {
        const key = body.slice(0, eqIdx)
        const val = body.slice(eqIdx + 1)
        flags[key] = val
        continue
      }
      if (BOOLEAN_FLAGS.has(body)) {
        flags[body] = true
        continue
      }
      const next = argv[i + 1]
      if (next !== undefined && !next.startsWith('--')) {
        flags[body] = next
        i += 1
      } else {
        flags[body] = true
      }
      continue
    }
    positionals.push(token)
  }

  return { positionals, flags }
}

export function getStringFlag(flags: Record<string, string | boolean>, key: string): string | undefined {
  const v = flags[key]
  if (typeof v === 'string') return v
  return undefined
}

export function getBoolFlag(flags: Record<string, string | boolean>, key: string): boolean {
  const v = flags[key]
  if (v === true) return true
  if (typeof v === 'string') return v.toLowerCase() === 'true' || v === '1'
  return false
}

export function getNumberFlag(
  flags: Record<string, string | boolean>,
  key: string
): number | undefined {
  const v = flags[key]
  if (typeof v !== 'string') return undefined
  const n = Number(v)
  if (!Number.isFinite(n)) {
    throw new Error(`Flag --${key} expects a number, received "${v}"`)
  }
  return n
}
