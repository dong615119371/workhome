/**
 * Pure helpers for terminal tab titles:
 * - de-duplicating a base title against the titles already in use;
 * - deriving a concise, human-friendly title from the very first command a
 *   user submits in a terminal session;
 * - a lightweight stateful tracker that watches raw terminal keystrokes /
 *   pastes until the first meaningful command line is submitted.
 *
 * Nothing here touches DOM, Electron, or `fs`.
 */

export const DEFAULT_TAB_TITLE = 'Terminal'

export const DEFAULT_COMMAND_TITLE_MAX_LEN = 22

/** Commands where the first meaningful argument is worth keeping. */
const RUNNER_COMMANDS = new Set([
  'pnpm',
  'npm',
  'yarn',
  'npx',
  'git',
  'python',
  'py',
  'node',
  'cargo',
  'go',
  'docker',
  'gh',
  'workhome',
  'cd'
])

/**
 * Interactive CLI agents / full-screen tools: flags are noisy, so the tab
 * should only carry the clean command name.
 */
const AGENT_COMMANDS = new Set([
  'claude',
  'codex',
  'gemini',
  'agy',
  'pi',
  'opencode',
  'aider',
  'vim',
  'nvim',
  'vi',
  'nano',
  'emacs',
  'htop',
  'btop',
  'top',
  'tmux',
  'less',
  'more',
  'man',
  'ssh',
  'bash',
  'zsh',
  'fish',
  'pwsh',
  'powershell'
])

const ANSI_OSC = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g
const ANSI_CSI = /\x1b\[[0-?]*[ -/]*[@-~]/g
const ANSI_OTHER = /\x1b[@-_]/g
const CONTROL_CHARS = /[\x00-\x08\x0b-\x1f\x7f]/g
const WHITESPACE_RUN = /[\s\u00a0]+/g
const ALNUM = /[A-Za-z0-9\u00c0-\u024f\u0370-\u04ff\u4e00-\u9fff]/

/** Allocate a title that is unique (case-insensitively) among `existingTitles`. */
export function allocateUniqueTabTitle(
  baseTitle: string,
  existingTitles: Iterable<string>
): string {
  const base = (baseTitle ?? '').trim() || DEFAULT_TAB_TITLE
  const taken = new Set<string>()
  if (existingTitles) {
    for (const title of existingTitles) {
      if (typeof title !== 'string') continue
      const key = title.trim().toLowerCase()
      if (key) taken.add(key)
    }
  }
  if (!taken.has(base.toLowerCase())) return base
  const limit = 10_000
  for (let index = 1; index < limit; index += 1) {
    const candidate = `${base} ${index}`
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
  return `${base} ${limit}`
}

/** Strip ANSI escape sequences / control characters and collapse whitespace. */
function cleanTerminalText(input: string): string {
  if (!input) return ''
  return input
    .replace(ANSI_OSC, ' ')
    .replace(ANSI_CSI, ' ')
    .replace(ANSI_OTHER, ' ')
    .replace(CONTROL_CHARS, ' ')
    .replace(WHITESPACE_RUN, ' ')
    .trim()
}

const PROMPT_PREFIX_PATTERNS: RegExp[] = [
  // PowerShell: `PS C:\Users\me> `
  /^PS\s+[A-Za-z]:\\[^>]*>\s*/i,
  // cmd.exe: `C:\Users\me>`
  /^[A-Za-z]:\\[^>]*>\s*/,
  // bash/zsh: `user@host:~$ ` / `root@host:/var# `
  /^[\w.\-]+@[\w.\-]+(?::[^\s$#]*)?[$#]\s*/,
  // virtualenv prefix: `(venv) `
  /^\([^)\n]{0,40}\)\s*/,
  // bare prompt glyphs: `❯ `, `λ `, `> `, `$ `, `# ` ...
  /^[❯λ→›»$#>]\s*/
]

/** Remove leading shell-prompt noise so the command itself is what remains. */
function stripPromptNoise(line: string): string {
  let out = line.trim()
  let guard = 0
  let changed = true
  while (changed && guard < 8) {
    changed = false
    guard += 1
    for (const pattern of PROMPT_PREFIX_PATTERNS) {
      const next = out.replace(pattern, '').trimStart()
      if (next !== out) {
        out = next
        changed = true
      }
    }
  }
  return out.trim()
}

interface FirstToken {
  token: string
  rest: string
  quoted: boolean
}

/** Read the first (possibly quoted) shell token and return whatever follows. */
function readFirstToken(input: string): FirstToken {
  const text = input.trimStart()
  if (!text) return { token: '', rest: '', quoted: false }
  const quote = text[0]
  if (quote === '"' || quote === "'") {
    const end = text.indexOf(quote, 1)
    if (end > 0) {
      return { token: text.slice(1, end), rest: text.slice(end + 1).trim(), quoted: true }
    }
  }
  const match = /^\S+/.exec(text)
  const token = match ? match[0] : text
  return { token, rest: text.slice(token.length).trim(), quoted: false }
}

/** Split a shell-ish argument string into tokens, honouring single/double quotes. */
function tokenizeArgs(input: string): string[] {
  const tokens: string[] = []
  let current = ''
  let quote: string | null = null
  for (const ch of input) {
    if (quote) {
      if (ch === quote) quote = null
      else current += ch
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current)
        current = ''
      }
      continue
    }
    current += ch
  }
  if (current) tokens.push(current)
  return tokens
}

function basenameOfToken(token: string): string {
  const normalized = token.replace(/\\/g, '/').replace(/\/+$/, '')
  const parts = normalized.split('/').filter(Boolean)
  return parts.length ? parts[parts.length - 1] : normalized
}

function stripShellExtension(name: string): string {
  return name.replace(/\.(?:exe|cmd|bat|ps1)$/i, '')
}

function stripGenericExtension(name: string): string {
  return name.replace(/\.[A-Za-z0-9]{1,8}$/, '')
}

/** Turn an argument into a short, title-friendly basename (paths -> last segment). */
function shortenArg(token: string): string {
  if (!token || token.startsWith('-') || token.includes('://')) return ''
  const normalized = token.replace(/\\/g, '/').replace(/\/+$/, '')
  const parts = normalized.split('/').filter((part) => part && part !== '.' && part !== '..')
  const base = parts.length ? parts[parts.length - 1] : ''
  return stripGenericExtension(base)
}

function fitTitle(text: string, maxLen: number): string {
  const limit = Math.max(1, Math.floor(Number.isFinite(maxLen) ? maxLen : DEFAULT_COMMAND_TITLE_MAX_LEN))
  const value = text.trim()
  if (value.length <= limit) return value
  return `${value.slice(0, Math.max(0, limit - 1)).trimEnd()}…`
}

function firstMeaningfulArg(rest: string): string {
  const tokens = tokenizeArgs(rest)
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token.startsWith('-')) {
      // Flags often take a value (`--filter web`, `-f app.log`); skip that too.
      const next = tokens[index + 1]
      if (next && !next.startsWith('-') && !token.includes('=')) index += 1
      continue
    }
    if (token.includes('://') || /^\d+$/.test(token)) continue
    return shortenArg(token)
  }
  return ''
}

/**
 * Extract a concise tab title from the first command line a user submits.
 * Returns `null` for blank input, prompt noise, or pure control sequences.
 */
export function extractFirstCommandTitle(
  rawLine: string,
  maxLen = DEFAULT_COMMAND_TITLE_MAX_LEN
): string | null {
  const cleaned = stripPromptNoise(cleanTerminalText(rawLine ?? ''))
  if (!cleaned) return null
  if (!ALNUM.test(cleaned)) return null

  let body = cleaned
  // PowerShell call operator: `& "C:\path\to\codex.exe" --flags`
  if (/^&\s/.test(body)) body = body.slice(1).trimStart()
  const first = readFirstToken(body)
  if (!first.token) return null

  const rawBase = basenameOfToken(first.token)
  const commandName = stripShellExtension(rawBase).toLowerCase()
  if (!commandName) return null

  if (AGENT_COMMANDS.has(commandName)) return fitTitle(commandName, maxLen)

  const argBase = firstMeaningfulArg(first.rest)

  if (RUNNER_COMMANDS.has(commandName)) {
    const candidate = argBase ? `${commandName} ${argBase}` : commandName
    return fitTitle(candidate, maxLen)
  }

  const display = stripGenericExtension(commandName)
  if (!display) return null
  const limit = Math.max(1, Math.floor(Number.isFinite(maxLen) ? maxLen : DEFAULT_COMMAND_TITLE_MAX_LEN))
  if (argBase && argBase.length <= 12 && `${display} ${argBase}`.length <= limit) {
    return fitTitle(`${display} ${argBase}`, maxLen)
  }
  return fitTitle(display, maxLen)
}

/** Read the first non-empty (and non-ANSI-only) line out of a multi-line buffer. */
function firstNonEmptyLine(text: string): string {
  if (!text) return ''
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue
    if (cleanTerminalText(line)) return line
  }
  return ''
}

export interface FirstCommandTracker {
  /** Feed raw terminal input (keystrokes or pasted data). Returns a title once captured. */
  feedInput(data: string): string | null
  /** Feed a programmatically submitted line (e.g. from the floating composer). */
  submitLine(text: string): string | null
  /** True once a first command has been captured (further input is ignored). */
  isCaptured(): boolean
  /** Clear buffer and captured state so the next command can be tracked again. */
  reset(): void
}

/**
 * Stateful, framework-free tracker for the first submitted command line.
 * Understands backspace, Ctrl+C / Ctrl+U, bracketed paste markers, CSI escape
 * sequences (arrow keys) and Meta+Enter line continuations.
 */
export function createFirstCommandTracker(
  maxLen = DEFAULT_COMMAND_TITLE_MAX_LEN
): FirstCommandTracker {
  let buffer = ''
  let captured = false

  const capture = (line: string): string | null => {
    const title = extractFirstCommandTitle(line, maxLen)
    if (!title) return null
    captured = true
    return title
  }

  const submitBuffer = (): string | null => {
    const line = firstNonEmptyLine(buffer)
    buffer = ''
    if (!line) return null
    return capture(line)
  }

  const feedInput = (data: string): string | null => {
    if (captured) return null
    if (!data) return null

    for (let index = 0; index < data.length; index += 1) {
      const ch = data[index]

      if (ch === '\x1b') {
        const next = data[index + 1]
        if (next === '[') {
          // CSI sequence, including bracketed-paste markers (\x1b[200~ / \x1b[201~)
          let scan = index + 2
          while (scan < data.length) {
            const code = data.charCodeAt(scan)
            if (code >= 0x40 && code <= 0x7e) break
            scan += 1
          }
          index = scan
          continue
        }
        if (next === ']') {
          // OSC sequence: swallow until BEL or ST
          let scan = index + 2
          while (scan < data.length) {
            if (data[scan] === '\x07') break
            if (data[scan] === '\x1b' && data[scan + 1] === '\\') {
              scan += 1
              break
            }
            scan += 1
          }
          index = scan
          continue
        }
        if (next === '\r' || next === '\n') {
          // Meta+Enter produces a literal newline: never treat it as submit.
          buffer += '\n'
          index += 1
          continue
        }
        if (next === undefined) continue
        // Other escape sequence (SS3, charset, alt-key): drop both bytes.
        index += 1
        continue
      }

      if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && data[index + 1] === '\n') index += 1
        const title = submitBuffer()
        if (title) return title
        continue
      }

      if (ch === '\x7f' || ch === '\b') {
        buffer = buffer.slice(0, -1)
        continue
      }

      if (ch === '\x03' || ch === '\x15') {
        buffer = ''
        continue
      }

      // Ignore remaining control characters, but keep tabs as spaces.
      if (ch === '\t') {
        buffer += ' '
        continue
      }
      if (ch < ' ') continue

      buffer += ch
    }

    return null
  }

  const submitLine = (text: string): string | null => {
    if (captured) return null
    buffer = ''
    if (!text) return null
    const line = firstNonEmptyLine(text)
    if (!line) return null
    return capture(line)
  }

  return {
    feedInput,
    submitLine,
    isCaptured: () => captured,
    reset: () => {
      buffer = ''
      captured = false
    }
  }
}
