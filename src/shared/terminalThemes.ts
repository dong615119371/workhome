/**
 * Terminal colour scheme presets.
 *
 * Pure data + pure helpers only: no DOM, Electron, Node `fs`, or xterm runtime
 * imports. The palette shape mirrors the colour keys of xterm's `ITheme` so a
 * renderer can hand it straight to `Terminal.options.theme`.
 */

export type TerminalColorSchemeId =
  | 'campbell'
  | 'one-dark'
  | 'tokyo-night'
  | 'solarized-dark'
  | 'paper-light'

/** Structural clone of xterm's `ITheme` colour keys (all `#RRGGBB`). */
export interface TerminalPalette {
  background: string
  foreground: string
  cursor: string
  cursorAccent: string
  selectionBackground: string
  black: string
  red: string
  green: string
  yellow: string
  blue: string
  magenta: string
  cyan: string
  white: string
  brightBlack: string
  brightRed: string
  brightGreen: string
  brightYellow: string
  brightBlue: string
  brightMagenta: string
  brightCyan: string
  brightWhite: string
}

/** A selectable terminal colour scheme with a compact 4-stop preview swatch. */
export interface TerminalColorSchemePreset {
  id: TerminalColorSchemeId
  isLight: boolean
  /** `[background, foreground, accent, selection]` preview stops. */
  swatches: [string, string, string, string]
  palette: TerminalPalette
}

/**
 * Default scheme. Preserves the exact Windows Terminal "Campbell" deep-black
 * palette previously inlined in `TerminalPane.tsx` (zero gray haze).
 */
const CAMPBELL: TerminalColorSchemePreset = {
  id: 'campbell',
  isLight: false,
  swatches: ['#0c0c0c', '#f2f2f2', '#2472c8', '#264f78'],
  palette: {
    background: '#0c0c0c',
    foreground: '#f2f2f2',
    cursor: '#ffffff',
    cursorAccent: '#0c0c0c',
    selectionBackground: '#264f78',
    black: '#0c0c0c',
    red: '#c50f1f',
    green: '#13a10e',
    yellow: '#c19c00',
    blue: '#2472c8',
    magenta: '#881798',
    cyan: '#3a96dd',
    white: '#cccccc',
    brightBlack: '#767676',
    brightRed: '#e74856',
    brightGreen: '#16c60c',
    brightYellow: '#f9f1a5',
    brightBlue: '#3b8eea',
    brightMagenta: '#b4009e',
    brightCyan: '#61d6d6',
    brightWhite: '#f2f2f2'
  }
}

/** Atom One Dark — cool slate background with crisp, well separated ANSI hues. */
const ONE_DARK: TerminalColorSchemePreset = {
  id: 'one-dark',
  isLight: false,
  swatches: ['#1e2127', '#abb2bf', '#61afef', '#3e4451'],
  palette: {
    background: '#1e2127',
    foreground: '#abb2bf',
    cursor: '#abb2bf',
    cursorAccent: '#1e2127',
    selectionBackground: '#3e4451',
    black: '#21252b',
    red: '#e06c75',
    green: '#98c379',
    yellow: '#e5c07b',
    blue: '#61afef',
    magenta: '#c678dd',
    cyan: '#56b6c2',
    white: '#abb2bf',
    brightBlack: '#5c6370',
    brightRed: '#e06c75',
    brightGreen: '#98c379',
    brightYellow: '#e5c07b',
    brightBlue: '#61afef',
    brightMagenta: '#c678dd',
    brightCyan: '#56b6c2',
    brightWhite: '#ffffff'
  }
}

/** Tokyo Night — midnight blue background with neon-leaning but readable ANSI. */
const TOKYO_NIGHT: TerminalColorSchemePreset = {
  id: 'tokyo-night',
  isLight: false,
  swatches: ['#1a1b26', '#c0caf5', '#7aa2f7', '#283457'],
  palette: {
    background: '#1a1b26',
    foreground: '#c0caf5',
    cursor: '#c0caf5',
    cursorAccent: '#1a1b26',
    selectionBackground: '#283457',
    black: '#15161e',
    red: '#f7768e',
    green: '#9ece6a',
    yellow: '#e0af68',
    blue: '#7aa2f7',
    magenta: '#bb9af7',
    cyan: '#7dcfff',
    white: '#a9b1d6',
    brightBlack: '#414868',
    brightRed: '#f7768e',
    brightGreen: '#9ece6a',
    brightYellow: '#e0af68',
    brightBlue: '#7aa2f7',
    brightMagenta: '#bb9af7',
    brightCyan: '#7dcfff',
    brightWhite: '#c0caf5'
  }
}

/** Ethan Schoonover's classic Solarized Dark ANSI mapping. */
const SOLARIZED_DARK: TerminalColorSchemePreset = {
  id: 'solarized-dark',
  isLight: false,
  swatches: ['#002b36', '#93a1a1', '#268bd2', '#073642'],
  palette: {
    background: '#002b36',
    foreground: '#93a1a1',
    cursor: '#93a1a1',
    cursorAccent: '#002b36',
    selectionBackground: '#073642',
    black: '#073642',
    red: '#dc322f',
    green: '#859900',
    yellow: '#b58900',
    blue: '#268bd2',
    magenta: '#d33682',
    cyan: '#2aa198',
    white: '#eee8d5',
    brightBlack: '#586e75',
    brightRed: '#cb4b16',
    brightGreen: '#586e75',
    brightYellow: '#657b83',
    brightBlue: '#839496',
    brightMagenta: '#6c71c4',
    brightCyan: '#93a1a1',
    brightWhite: '#fdf6e3'
  }
}

/** High-contrast light terminal tuned for the Paper theme (dark readable ANSI). */
const PAPER_LIGHT: TerminalColorSchemePreset = {
  id: 'paper-light',
  isLight: true,
  swatches: ['#faf9f5', '#1f2328', '#0550ae', '#dbeafe'],
  palette: {
    background: '#faf9f5',
    foreground: '#1f2328',
    cursor: '#1f2328',
    cursorAccent: '#faf9f5',
    selectionBackground: '#dbeafe',
    black: '#24292f',
    red: '#b91c1c',
    green: '#116329',
    yellow: '#8a6d00',
    blue: '#0550ae',
    magenta: '#8250df',
    cyan: '#0e7490',
    white: '#57606a',
    brightBlack: '#57606a',
    brightRed: '#a40e26',
    brightGreen: '#1a7f37',
    brightYellow: '#7d4e00',
    brightBlue: '#0969da',
    brightMagenta: '#8250df',
    brightCyan: '#0b7285',
    brightWhite: '#1f2328'
  }
}

/** Order matters: index 0 is the default scheme. */
export const TERMINAL_COLOR_SCHEME_PRESETS: readonly TerminalColorSchemePreset[] = [
  CAMPBELL,
  ONE_DARK,
  TOKYO_NIGHT,
  SOLARIZED_DARK,
  PAPER_LIGHT
]

export const DEFAULT_TERMINAL_COLOR_SCHEME_ID: TerminalColorSchemeId = CAMPBELL.id

/** Resolves a scheme id (possibly unknown/undefined) with a Campbell fallback. */
export function getTerminalColorScheme(id: string | undefined): TerminalColorSchemePreset {
  if (!id) return CAMPBELL
  const match = TERMINAL_COLOR_SCHEME_PRESETS.find((preset) => preset.id === id)
  return match ?? CAMPBELL
}
