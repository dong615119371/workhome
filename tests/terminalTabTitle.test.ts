import { describe, expect, it } from 'vitest'
import {
  allocateUniqueTabTitle,
  createFirstCommandTracker,
  extractFirstCommandTitle
} from '@/lib/terminalTabTitle'

describe('allocateUniqueTabTitle', () => {
  it('returns the trimmed base title when it is free', () => {
    expect(allocateUniqueTabTitle('PowerShell', [])).toBe('PowerShell')
    expect(allocateUniqueTabTitle('  Codex  ', new Set(['pwsh']))).toBe('Codex')
  })

  it('falls back to Terminal for empty input', () => {
    expect(allocateUniqueTabTitle('', [])).toBe('Terminal')
    expect(allocateUniqueTabTitle('   ', [])).toBe('Terminal')
    expect(allocateUniqueTabTitle('Terminal', ['Terminal'])).toBe('Terminal 1')
  })

  it('suffixes free indexes for taken titles', () => {
    expect(allocateUniqueTabTitle('PowerShell', ['PowerShell'])).toBe('PowerShell 1')
    expect(allocateUniqueTabTitle('PowerShell', ['PowerShell', 'PowerShell 1'])).toBe(
      'PowerShell 2'
    )
    expect(
      allocateUniqueTabTitle('PowerShell', new Set(['PowerShell 1', 'powershell', 'POWERSHELL 2']))
    ).toBe('PowerShell 3')
  })

  it('compares case-insensitively and accepts any iterable', () => {
    function* titles(): Generator<string> {
      yield 'codex'
      yield '  CODEX 1  '
    }
    expect(allocateUniqueTabTitle('Codex', titles())).toBe('Codex 2')
    expect(allocateUniqueTabTitle('Codex', ['codex'])).toBe('Codex 1')
  })

  it('ignores blank existing titles', () => {
    expect(allocateUniqueTabTitle('PowerShell', ['', '   '])).toBe('PowerShell')
  })
})

describe('extractFirstCommandTitle', () => {
  it('keeps runners plus their first meaningful argument', () => {
    expect(extractFirstCommandTitle('pnpm dev')).toBe('pnpm dev')
    expect(extractFirstCommandTitle('git status')).toBe('git status')
    expect(extractFirstCommandTitle('npm run dev')).toBe('npm run')
    expect(extractFirstCommandTitle('pnpm --filter web dev')).toBe('pnpm dev')
    expect(extractFirstCommandTitle('python train.py --epochs 3')).toBe('python train')
    expect(extractFirstCommandTitle('node server.js')).toBe('node server')
    expect(extractFirstCommandTitle('docker compose up -d')).toBe('docker compose')
    expect(extractFirstCommandTitle('npx create-vite')).toBe('npx create-vite')
    expect(extractFirstCommandTitle('workhome propose --from a.canvas')).toBe('workhome propose')
  })

  it('reduces path arguments to their basename for cd', () => {
    expect(extractFirstCommandTitle('cd /home/user/projects/backend/')).toBe('cd backend')
    expect(extractFirstCommandTitle('cd C:\\Users\\me\\proj')).toBe('cd proj')
    expect(extractFirstCommandTitle('cd backend')).toBe('cd backend')
    expect(extractFirstCommandTitle('cd ..')).toBe('cd')
  })

  it('keeps only the clean command name for CLI agents and full-screen tools', () => {
    expect(extractFirstCommandTitle('claude --dangerously-skip-permissions')).toBe('claude')
    expect(extractFirstCommandTitle('codex --model gpt-5 --full-auto')).toBe('codex')
    expect(extractFirstCommandTitle('gemini --sandbox')).toBe('gemini')
    expect(extractFirstCommandTitle('agy')).toBe('agy')
    expect(extractFirstCommandTitle('vim notes.md')).toBe('vim')
    expect(extractFirstCommandTitle('htop -d 10')).toBe('htop')
  })

  it('handles the PowerShell call operator and quoted executable paths', () => {
    expect(
      extractFirstCommandTitle('& "C:\\Program Files\\codex\\codex.exe" --dangerously-skip-permissions')
    ).toBe('codex')
    expect(extractFirstCommandTitle('& "C:\\path\\to\\agy.exe" run')).toBe('agy')
    expect(extractFirstCommandTitle('"C:\\Tools\\claude.exe" --resume')).toBe('claude')
    expect(extractFirstCommandTitle('C:\\Users\\me\\AppData\\Local\\Programs\\codex\\codex.exe')).toBe(
      'codex'
    )
    expect(extractFirstCommandTitle('codex.cmd --full-auto')).toBe('codex')
  })

  it('handles other commands with a short second token', () => {
    expect(extractFirstCommandTitle('ls')).toBe('ls')
    expect(extractFirstCommandTitle('ls -la')).toBe('ls')
    expect(extractFirstCommandTitle('mycmd sub')).toBe('mycmd sub')
    expect(extractFirstCommandTitle('mycmd --flag value')).toBe('mycmd')
    expect(extractFirstCommandTitle('myscript.sh --fast')).toBe('myscript')
    expect(extractFirstCommandTitle('mycmd --flag averyveryverylongvalue')).toBe('mycmd')
    expect(extractFirstCommandTitle('mycmd averyveryverylongvalue')).toBe('mycmd')
    expect(extractFirstCommandTitle('notepad')).toBe('notepad')
  })

  it('strips ANSI sequences, control chars and shell prompt noise', () => {
    expect(extractFirstCommandTitle('\x1b[32mpnpm dev\x1b[0m')).toBe('pnpm dev')
    expect(extractFirstCommandTitle('PS C:\\Users\\me> npm run dev')).toBe('npm run')
    expect(extractFirstCommandTitle('user@host:~$ ls -la')).toBe('ls')
    expect(extractFirstCommandTitle('root@host:/var/log# tail -f app.log')).toBe('tail')
    expect(extractFirstCommandTitle('❯ git checkout -b feature/x')).toBe('git checkout')
    expect(extractFirstCommandTitle('(venv) python app.py')).toBe('python app')
    expect(extractFirstCommandTitle('\x03\x15')).toBeNull()
  })

  it('returns null for blank, punctuation-only or prompt-only input', () => {
    expect(extractFirstCommandTitle('')).toBeNull()
    expect(extractFirstCommandTitle('   ')).toBeNull()
    expect(extractFirstCommandTitle('\x1b[32m\x1b[0m')).toBeNull()
    expect(extractFirstCommandTitle('\x1b[200~')).toBeNull()
    expect(extractFirstCommandTitle('$ ')).toBeNull()
    expect(extractFirstCommandTitle('> ')).toBeNull()
    expect(extractFirstCommandTitle('...')).toBeNull()
    expect(extractFirstCommandTitle('—')).toBeNull()
    expect(extractFirstCommandTitle('PS C:\\Users\\me>')).toBeNull()
  })

  it('truncates cleanly to maxLen with an ellipsis', () => {
    const long = extractFirstCommandTitle('verylongcommandnamethatiswaytoolong')
    expect(long).toBe('verylongcommandnameth…')
    expect(long?.length).toBe(22)

    expect(extractFirstCommandTitle('pnpm dev', 5)).toBe('pnpm…')
    expect(extractFirstCommandTitle('pnpm dev', 8)).toBe('pnpm dev')
    expect(extractFirstCommandTitle('claude --foo', 4)).toBe('cla…')
  })
})

describe('createFirstCommandTracker', () => {
  it('captures the first command typed character by character', () => {
    const tracker = createFirstCommandTracker()
    expect(tracker.isCaptured()).toBe(false)
    for (const ch of 'pnpm dev') {
      expect(tracker.feedInput(ch)).toBeNull()
    }
    expect(tracker.isCaptured()).toBe(false)
    expect(tracker.feedInput('\r')).toBe('pnpm dev')
    expect(tracker.isCaptured()).toBe(true)
    expect(tracker.feedInput('ls -la\r')).toBeNull()
  })

  it('ignores a blank Enter and keeps waiting for the first command', () => {
    const tracker = createFirstCommandTracker()
    expect(tracker.feedInput('\r')).toBeNull()
    expect(tracker.isCaptured()).toBe(false)
    expect(tracker.feedInput('\n\n')).toBeNull()
    expect(tracker.isCaptured()).toBe(false)
    expect(tracker.feedInput('git status\r')).toBe('git status')
  })

  it('ignores a prompt-noise-only line but still captures the next command', () => {
    const tracker = createFirstCommandTracker()
    expect(tracker.feedInput('$\r')).toBeNull()
    expect(tracker.isCaptured()).toBe(false)
    expect(tracker.feedInput('codex --full-auto\r')).toBe('codex')
  })

  it('handles backspace, Ctrl+C and Ctrl+U editing', () => {
    const backspace = createFirstCommandTracker()
    backspace.feedInput('git stx')
    expect(backspace.feedInput('\x7fatus\r')).toBe('git status')

    const backspaceAlt = createFirstCommandTracker()
    backspaceAlt.feedInput('pnpm dev\b\b\btest')
    expect(backspaceAlt.feedInput('\r')).toBe('pnpm test')

    const ctrlC = createFirstCommandTracker()
    ctrlC.feedInput('rm -rf node_modules')
    expect(ctrlC.feedInput('\x03')).toBeNull()
    expect(ctrlC.feedInput('pnpm dev\r')).toBe('pnpm dev')

    const ctrlU = createFirstCommandTracker()
    ctrlU.feedInput('garbage')
    ctrlU.feedInput('\x15')
    expect(ctrlU.feedInput('ls -la\r')).toBe('ls')
  })

  it('ignores CSI escape sequences (arrow keys) without polluting the buffer', () => {
    const tracker = createFirstCommandTracker()
    expect(tracker.feedInput('\x1b[A\x1b[B\x1b[D')).toBeNull()
    expect(tracker.feedInput('\x1b')).toBeNull()
    expect(tracker.feedInput('pnpm dev\r')).toBe('pnpm dev')
  })

  it('keeps bracketed paste content but drops its markers', () => {
    const tracker = createFirstCommandTracker()
    expect(tracker.feedInput('\x1b[200~git status\x1b[201~')).toBeNull()
    expect(tracker.feedInput('\r')).toBe('git status')
  })

  it('treats Meta+Enter as a line continuation instead of a submit', () => {
    const tracker = createFirstCommandTracker()
    expect(tracker.feedInput('pnpm\x1b\r')).toBeNull()
    expect(tracker.isCaptured()).toBe(false)
    expect(tracker.feedInput('dev\r')).toBe('pnpm')
    expect(tracker.isCaptured()).toBe(true)
  })

  it('does not double-submit on CRLF input', () => {
    const tracker = createFirstCommandTracker()
    expect(tracker.feedInput('git status\r\n')).toBe('git status')
    expect(tracker.feedInput('\r\n')).toBeNull()
  })

  it('resets captured state and pending buffer', () => {
    const tracker = createFirstCommandTracker()
    expect(tracker.feedInput('pnpm dev\r')).toBe('pnpm dev')
    expect(tracker.isCaptured()).toBe(true)
    tracker.reset()
    expect(tracker.isCaptured()).toBe(false)
    expect(tracker.feedInput('stale buffer content')).toBeNull()
    tracker.reset()
    expect(tracker.feedInput('ls\r')).toBe('ls')
  })

  it('supports programmatic submissions via submitLine', () => {
    const tracker = createFirstCommandTracker()
    expect(tracker.submitLine('')).toBeNull()
    expect(tracker.submitLine('   \n\n  ')).toBeNull()
    expect(tracker.isCaptured()).toBe(false)
    expect(tracker.submitLine('  \n git status  ')).toBe('git status')
    expect(tracker.isCaptured()).toBe(true)
    expect(tracker.submitLine('pnpm dev')).toBeNull()
    expect(tracker.feedInput('pnpm dev\r')).toBeNull()
  })

  it('uses the first non-empty line of multi-line submissions', () => {
    const tracker = createFirstCommandTracker()
    expect(tracker.submitLine('\x1b[32m\npnpm dev\nnpm test')).toBe('pnpm dev')

    const other = createFirstCommandTracker()
    expect(other.submitLine('claude --dangerously-skip-permissions\nsecond line')).toBe('claude')
  })

  it('respects a custom maxLen', () => {
    const tracker = createFirstCommandTracker(6)
    expect(tracker.feedInput('pnpm dev\r')).toBe('pnpm…')
  })
})
