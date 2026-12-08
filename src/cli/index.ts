import fs from 'fs'
import { runCli } from './commands'

function readExplicitStdin(argv: string[]): string | undefined {
  // Only read fd 0 when `--stdin` is explicitly requested; non-TTY agent subprocesses
  // frequently keep stdin open without EOF, so implicit reads would hang commands like --help.
  if (!argv.includes('--stdin')) return undefined
  try {
    return fs.readFileSync(0, 'utf8')
  } catch {
    return undefined
  }
}

const argv = process.argv.slice(2)
const stdinText = readExplicitStdin(argv)
const result = runCli(argv, {
  cwd: process.cwd(),
  env: process.env,
  stdinText
})

if (result.stdout) process.stdout.write(result.stdout)
if (result.stderr) process.stderr.write(result.stderr)
process.exitCode = result.exitCode
