import { describe, expect, it } from 'vitest'
import {
  DEFAULT_TERMINAL_COLOR_SCHEME_ID,
  TERMINAL_COLOR_SCHEME_PRESETS,
  getTerminalColorScheme,
  type TerminalPalette
} from '@shared/terminalThemes'

const HEX = /^#[0-9a-fA-F]{6}$/

const PALETTE_KEYS: (keyof TerminalPalette)[] = [
  'background',
  'foreground',
  'cursor',
  'cursorAccent',
  'selectionBackground',
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite'
]

describe('shared/terminalThemes', () => {
  it('ships exactly the five expected presets with campbell first', () => {
    expect(TERMINAL_COLOR_SCHEME_PRESETS).toHaveLength(5)
    expect(TERMINAL_COLOR_SCHEME_PRESETS[0].id).toBe('campbell')
    expect(TERMINAL_COLOR_SCHEME_PRESETS.map((preset) => preset.id)).toEqual([
      'campbell',
      'one-dark',
      'tokyo-night',
      'solarized-dark',
      'paper-light'
    ])
    expect(DEFAULT_TERMINAL_COLOR_SCHEME_ID).toBe('campbell')
  })

  it('preserves the exact deep-black Campbell palette', () => {
    const campbell = getTerminalColorScheme('campbell')
    expect(campbell.palette.background).toBe('#0c0c0c')
    expect(campbell.palette.foreground).toBe('#f2f2f2')
    expect(campbell.palette.cursor).toBe('#ffffff')
    expect(campbell.palette.cursorAccent).toBe('#0c0c0c')
    expect(campbell.palette.selectionBackground).toBe('#264f78')
    expect(campbell.palette.black).toBe('#0c0c0c')
    expect(campbell.palette.red).toBe('#c50f1f')
    expect(campbell.palette.green).toBe('#13a10e')
    expect(campbell.palette.yellow).toBe('#c19c00')
    expect(campbell.palette.blue).toBe('#2472c8')
    expect(campbell.palette.magenta).toBe('#881798')
    expect(campbell.palette.cyan).toBe('#3a96dd')
    expect(campbell.palette.white).toBe('#cccccc')
    expect(campbell.palette.brightBlack).toBe('#767676')
    expect(campbell.palette.brightRed).toBe('#e74856')
    expect(campbell.palette.brightGreen).toBe('#16c60c')
    expect(campbell.palette.brightYellow).toBe('#f9f1a5')
    expect(campbell.palette.brightBlue).toBe('#3b8eea')
    expect(campbell.palette.brightMagenta).toBe('#b4009e')
    expect(campbell.palette.brightCyan).toBe('#61d6d6')
    expect(campbell.palette.brightWhite).toBe('#f2f2f2')
    expect(campbell.isLight).toBe(false)
  })

  it('keeps every palette field a valid #RRGGBB hex string', () => {
    for (const preset of TERMINAL_COLOR_SCHEME_PRESETS) {
      const keys = Object.keys(preset.palette)
      expect(keys.sort()).toEqual([...PALETTE_KEYS].sort())
      for (const key of PALETTE_KEYS) {
        const value = preset.palette[key]
        expect(HEX.test(value), `${preset.id}.${key} -> ${value}`).toBe(true)
      }
    }
  })

  it('exposes a 4-stop preview swatch of valid hex colors per preset', () => {
    for (const preset of TERMINAL_COLOR_SCHEME_PRESETS) {
      expect(preset.swatches).toHaveLength(4)
      for (const swatch of preset.swatches) {
        expect(HEX.test(swatch), `${preset.id} swatch ${swatch}`).toBe(true)
      }
      expect(preset.swatches[0]).toBe(preset.palette.background)
      expect(preset.swatches[1]).toBe(preset.palette.foreground)
    }
  })

  it('marks only paper-light as a light scheme and keeps it high contrast', () => {
    expect(TERMINAL_COLOR_SCHEME_PRESETS.filter((preset) => preset.isLight)).toHaveLength(1)
    const paper = getTerminalColorScheme('paper-light')
    expect(paper.isLight).toBe(true)
    expect(paper.palette.background).toBe('#faf9f5')
    expect(paper.palette.foreground).toBe('#1f2328')
    expect(paper.palette.selectionBackground).toBe('#dbeafe')
  })

  it('falls back to campbell for unknown or undefined ids', () => {
    expect(getTerminalColorScheme('unknown')).toBe(getTerminalColorScheme('campbell'))
    expect(getTerminalColorScheme('unknown').id).toBe('campbell')
    expect(getTerminalColorScheme(undefined).id).toBe('campbell')
    expect(getTerminalColorScheme('').id).toBe('campbell')
    expect(getTerminalColorScheme('Campbell').id).toBe('campbell')
  })

  it('uses unique ids and distinct backgrounds per preset', () => {
    const ids = TERMINAL_COLOR_SCHEME_PRESETS.map((preset) => preset.id)
    expect(new Set(ids).size).toBe(ids.length)
    const backgrounds = TERMINAL_COLOR_SCHEME_PRESETS.map((preset) => preset.palette.background)
    expect(new Set(backgrounds).size).toBe(backgrounds.length)
  })
})
