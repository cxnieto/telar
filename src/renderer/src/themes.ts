import { bundledThemes, bundledThemesInfo } from 'shiki'
import type { ThemeRegistrationRaw } from 'shiki'

type Dye = { name: string; light?: boolean; bg: string; panel: string; deep: string; fg: string; dim: string; accent: string; key: string; str: string; num: string; fn: string; type: string; cst: string; tag: string; op: string; ambient: Ambient }
export type Ambient = 'threads' | 'embers' | 'rain' | 'fireflies' | 'snow' | 'stars'

export const dyes: Record<string, Dye> = {
  anil: { name: 'Añil', bg: '#1c2038', panel: '#181b31', deep: '#13162a', fg: '#dfe3f5', dim: '#8089b3', accent: '#f2b84b', key: '#f08ca0', str: '#a8cf8f', num: '#f2a65a', fn: '#8fb8ff', type: '#7fd0c8', cst: '#c3a6ff', tag: '#f08ca0', op: '#aeb6d9', ambient: 'threads' },
  cochinilla: { name: 'Cochinilla', bg: '#2a1420', panel: '#24101b', deep: '#1c0b14', fg: '#f7e3e8', dim: '#a87d8c', accent: '#ff8a7a', key: '#ff7a9a', str: '#f0c987', num: '#ffa66b', fn: '#ffc2a1', type: '#8fd6c0', cst: '#d9a8ff', tag: '#ff7a9a', op: '#d8b0bc', ambient: 'embers' },
  nogal: { name: 'Nogal', bg: '#251e19', panel: '#201914', deep: '#18120e', fg: '#efe4d6', dim: '#9c8973', accent: '#dba45c', key: '#e58a6b', str: '#b5bf72', num: '#e0a458', fn: '#efc98b', type: '#86b8a5', cst: '#cf9fc0', tag: '#e58a6b', op: '#c9b8a3', ambient: 'embers' },
  musgo: { name: 'Musgo', bg: '#17231d', panel: '#131e18', deep: '#0e1712', fg: '#dfece2', dim: '#7e9a88', accent: '#c5d86d', key: '#f0a08a', str: '#a9d18e', num: '#e8c26a', fn: '#9fd8e0', type: '#74cfa8', cst: '#d6b0e6', tag: '#f0a08a', op: '#aec4b5', ambient: 'fireflies' },
  marea: { name: 'Marea', bg: '#0f2630', panel: '#0c2029', deep: '#081820', fg: '#d8edf0', dim: '#6f98a3', accent: '#5fd3c4', key: '#ff9e8a', str: '#b9dc8c', num: '#ffc56e', fn: '#7cc6ff', type: '#5fd3c4', cst: '#c7b0ff', tag: '#ff9e8a', op: '#a4c4cb', ambient: 'rain' },
  carbon: { name: 'Carbón', bg: '#242628', panel: '#1f2123', deep: '#18191b', fg: '#e6e6e3', dim: '#8d9193', accent: '#ff8b52', key: '#ff8b7a', str: '#a9c98b', num: '#e8b76a', fn: '#8dbde0', type: '#7fcabb', cst: '#c4abdf', tag: '#ff8b7a', op: '#b7babb', ambient: 'embers' },
  feria: { name: 'Feria', bg: '#1f1038', panel: '#1a0c30', deep: '#130724', fg: '#f3e8ff', dim: '#9379bd', accent: '#ff5cad', key: '#ff5cad', str: '#8cf0a4', num: '#ffc24a', fn: '#5fd8ff', type: '#b18cff', cst: '#ff9a5c', tag: '#ff5cad', op: '#c8b0e8', ambient: 'stars' },
  nodo: { name: 'Nodo', bg: '#0a0f1e', panel: '#0c1326', deep: '#070b17', fg: '#e8edf7', dim: '#8892b0', accent: '#64ffda', key: '#c79bff', str: '#64ffda', num: '#ffb86b', fn: '#82b1ff', type: '#7fe3ff', cst: '#ff8fa3', tag: '#c79bff', op: '#a8b2d1', ambient: 'threads' },
  lino: { name: 'Lino', light: true, bg: '#f6f8f5', panel: '#eaeee9', deep: '#dfe5de', fg: '#22302a', dim: '#5f7168', accent: '#1f6f5c', key: '#a8324a', str: '#3f7326', num: '#a35210', fn: '#1f5fae', type: '#17736b', cst: '#6b45a8', tag: '#a8324a', op: '#4d5f57', ambient: 'threads' },
  jacaranda: { name: 'Jacaranda', light: true, bg: '#f8f6fc', panel: '#ece8f5', deep: '#e1dbef', fg: '#2a2340', dim: '#6a6285', accent: '#6b3fc0', key: '#b02f6d', str: '#35742f', num: '#a4540a', fn: '#2a5cc2', type: '#14737a', cst: '#6b3fc0', tag: '#b02f6d', op: '#5b5378', ambient: 'snow' },
  contraste: { name: 'Alto contraste', bg: '#000000', panel: '#000000', deep: '#000000', fg: '#ffffff', dim: '#c8c8c8', accent: '#ffe14d', key: '#ff9db0', str: '#a6ff9d', num: '#ffcf70', fn: '#8fd3ff', type: '#7dffe6', cst: '#dcb8ff', tag: '#ff9db0', op: '#ffffff', ambient: 'stars' }
}

const hex = (c: string) => { let h = c.replace('#', ''); if (h.length < 6) h = [...h].map(x => x + x).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)) }
export const mix = (a: string, b: string, k: number) => '#' + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * k).toString(16).padStart(2, '0')).join('')
const lum = (c: string) => hex(c).map(v => v / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0)
export const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }
export const readable = (c: string, bg: string, min: number) => {
  const to = lum(bg) > 0.4 ? '#000000' : '#ffffff'
  let out = c
  for (let k = 0.1; contrast(out, bg) < min && k <= 1; k += 0.1) out = mix(c, to, k)
  return out
}
const solid = (c: string | undefined, bg: string) => {
  if (!c || !/^#[0-9a-f]{3,8}$/i.test(c)) return undefined
  if (c.length === 9) return mix(bg, c.slice(0, 7), parseInt(c.slice(7), 16) / 255)
  return c.length === 5 ? mix(bg, c.slice(0, 4), parseInt(c[4] + c[4], 16) / 255) : c
}

function dyeTheme(id: string, d: Dye): ThemeRegistrationRaw {
  const rule = (scope: string[], foreground: string, fontStyle?: string) => ({ scope, settings: { foreground, ...(fontStyle ? { fontStyle } : {}) } })
  const line = mix(d.bg, d.fg, 0.08)
  const settings = [
    { settings: { foreground: d.fg, background: d.bg } },
    rule(['comment', 'punctuation.definition.comment'], d.dim, 'italic'),
    rule(['string', 'punctuation.definition.string', 'markup.inline.raw', 'constant.other.symbol'], d.str),
    rule(['constant.numeric', 'constant.language', 'constant.character', 'support.constant'], d.num),
    rule(['variable.other.constant', 'constant.other', 'entity.name.constant', 'variable.other.enummember'], d.cst),
    rule(['keyword', 'storage', 'storage.type', 'storage.modifier', 'keyword.control', 'variable.language'], d.key),
    rule(['keyword.operator', 'punctuation', 'meta.brace'], d.op),
    rule(['entity.name.function', 'support.function', 'meta.function-call.generic', 'entity.name.command'], d.fn),
    rule(['entity.name.type', 'entity.name.class', 'entity.other.inherited-class', 'support.type', 'support.class', 'entity.name.namespace', 'storage.type.cs', 'storage.type.java'], d.type),
    rule(['entity.name.tag', 'support.type.property-name.json', 'support.type.property-name.toml'], d.tag),
    rule(['entity.other.attribute-name', 'support.type.property-name', 'variable.other.property', 'variable.other.member', 'meta.object-literal.key'], mix(d.fn, d.fg, 0.45)),
    rule(['variable.parameter'], mix(d.num, d.fg, 0.5)),
    rule(['variable', 'variable.other'], d.fg),
    rule(['markup.heading', 'entity.name.section'], d.accent, 'bold'),
    rule(['markup.bold'], d.fg, 'bold'),
    rule(['markup.italic'], d.fg, 'italic'),
    rule(['markup.underline.link', 'string.other.link'], d.fn, 'underline'),
    rule(['markup.inserted'], d.str),
    rule(['markup.deleted', 'invalid'], d.key),
    rule(['meta.decorator', 'entity.name.function.decorator', 'punctuation.definition.decorator', 'meta.annotation'], d.cst)
  ]
  return {
    name: id, displayName: d.name, type: d.light ? 'light' : 'dark', settings, fg: d.fg, bg: d.bg,
    colors: {
      'editor.background': d.bg, 'editor.foreground': d.fg, 'sideBar.background': d.panel, 'activityBar.background': d.deep, 'focusBorder': d.accent, 'button.background': d.accent,
      'editorLineNumber.foreground': mix(d.bg, d.dim, 0.7), 'editorLineNumber.activeForeground': d.fg, 'descriptionForeground': d.dim, 'panel.border': line,
      'editor.selectionBackground': d.accent + '3d', 'editor.lineHighlightBackground': mix(d.bg, d.fg, 0.035), 'editorCursor.foreground': d.accent, 'editorIndentGuide.background1': mix(d.bg, d.fg, 0.09), 'editorIndentGuide.activeBackground1': mix(d.bg, d.accent, 0.5),
      'editorBracketMatch.border': d.accent, 'editorBracketMatch.background': d.accent + '22', 'editor.findMatchBackground': d.accent + '66', 'editor.findMatchHighlightBackground': d.accent + '30', 'editor.wordHighlightBackground': d.fn + '26', 'editor.wordHighlightStrongBackground': d.fn + '3a',
      'editorBracketHighlight.foreground1': d.accent, 'editorBracketHighlight.foreground2': d.key, 'editorBracketHighlight.foreground3': d.fn,
      'terminal.ansiBlack': mix(d.bg, d.fg, 0.2), 'terminal.ansiRed': d.key, 'terminal.ansiGreen': d.str, 'terminal.ansiYellow': d.num, 'terminal.ansiBlue': d.fn, 'terminal.ansiMagenta': d.cst, 'terminal.ansiCyan': d.type, 'terminal.ansiWhite': d.fg
    }
  } as ThemeRegistrationRaw
}

export interface ThemeInfo { id: string; name: string; light: boolean; own: boolean }
export const themeList = (custom: Record<string, any>): ThemeInfo[] => [
  ...Object.entries(dyes).map(([id, d]) => ({ id, name: d.name, light: !!d.light, own: true })),
  ...Object.entries(custom).map(([id, c]) => ({ id, name: c.displayName ?? c.name ?? id, light: c.type === 'light', own: true })),
  ...bundledThemesInfo.map(i => ({ id: i.id, name: i.displayName, light: i.type === 'light', own: false }))
]
export const loadTheme = async (id: string, custom: Record<string, any>): Promise<ThemeRegistrationRaw> => {
  if (custom[id]) return { ...custom[id], name: id }
  if (dyes[id]) return dyeTheme(id, dyes[id])
  const m = await bundledThemes[id as keyof typeof bundledThemes]?.()
  return (m?.default as ThemeRegistrationRaw) ?? dyeTheme('anil', dyes.anil)
}
export const ambientOf = (id: string): Ambient => dyes[id]?.ambient ?? 'threads'

export interface Palette { bg: string; panel: string; deep: string; fg: string; dim: string; line: string; accent: string; onAccent: string; ok: string; warn: string; err: string; info: string; light: boolean }
export function paletteOf(theme: ThemeRegistrationRaw, accent: string): Palette {
  const c = (theme.colors ?? {}) as Record<string, string>
  const bg = solid(c['editor.background'] ?? theme.bg, '#000000') ?? '#1e1e1e'
  const light = theme.type ? theme.type === 'light' : lum(bg) > 0.4
  const fg = readable(solid(c['editor.foreground'] ?? theme.fg, bg) ?? (light ? '#222222' : '#dddddd'), bg, 7)
  const surface = (k: string, from: string, shade: number) => { const v = solid(c[k], bg); return v && contrast(fg, v) >= 5.5 ? v : mix(from, '#000000', shade) }
  const panel = surface('sideBar.background', bg, light ? 0.04 : 0.15)
  const deep = surface('activityBar.background', panel, light ? 0.05 : 0.2)
  const a = readable(accent || solid(c['button.background'], bg) || solid(c['focusBorder'], bg) || solid(c['textLink.foreground'], bg) || (light ? '#2f5fb3' : '#8fb8ff'), bg, 3)
  const pick = (k: string, f: string) => readable(solid(c[k], bg) ?? f, panel, 4.5)
  return {
    bg, panel, deep, fg, light, accent: a, onAccent: contrast(a, '#10131f') > contrast(a, '#ffffff') ? '#10131f' : '#ffffff',
    dim: readable(mix(fg, bg, 0.42), contrast(fg, deep) < contrast(fg, bg) ? deep : panel, 4.5), line: mix(bg, fg, light ? 0.14 : 0.1),
    ok: pick('terminal.ansiGreen', light ? '#2f7d3b' : '#8fce8f'), warn: pick('terminal.ansiYellow', light ? '#9a6700' : '#f0c060'), err: pick('terminal.ansiRed', light ? '#c03545' : '#ff8a9a'), info: pick('terminal.ansiBlue', light ? '#2a66c0' : '#8fb8ff')
  }
}
