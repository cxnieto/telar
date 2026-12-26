import { get, set, settings } from './store'
import { ambientOf, type Ambient } from './themes'

type P = { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string; spin: number; kind: 0 | 1 }
let canvas: HTMLCanvasElement
let g: CanvasRenderingContext2D
let parts: P[] = []
let running = false
let last = 0
const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim()
const calm = () => settings().motion !== 'full' || matchMedia('(prefers-reduced-motion: reduce)').matches

const size = () => {
  const d = Math.min(devicePixelRatio, 2)
  canvas.width = innerWidth * d
  canvas.height = innerHeight * d
  g.setTransform(d, 0, 0, d, 0, 0)
}
export function initFx() {
  canvas = document.createElement('canvas')
  canvas.className = 'fx'
  document.body.append(canvas)
  g = canvas.getContext('2d')!
  size()
  addEventListener('resize', size)
}
function frame(now: number) {
  const dt = Math.min((now - last) / 1000, 0.05)
  last = now
  g.clearRect(0, 0, innerWidth, innerHeight)
  parts = parts.filter(p => (p.life += dt) < p.max)
  for (const p of parts) {
    p.vy += 420 * dt
    p.x += p.vx * dt
    p.y += p.vy * dt
    g.globalAlpha = 1 - p.life / p.max
    g.fillStyle = g.strokeStyle = p.color
    if (p.kind) {
      const a = p.spin * p.life
      g.lineWidth = 1.6
      g.beginPath()
      g.moveTo(p.x - Math.cos(a) * p.size * 2, p.y - Math.sin(a) * p.size * 2)
      g.quadraticCurveTo(p.x + Math.sin(a) * p.size, p.y - Math.cos(a) * p.size, p.x + Math.cos(a) * p.size * 2, p.y + Math.sin(a) * p.size * 2)
      g.stroke()
    } else g.fillRect(p.x, p.y, p.size, p.size)
  }
  g.globalAlpha = 1
  if (parts.length) requestAnimationFrame(frame)
  else { running = false; g.clearRect(0, 0, innerWidth, innerHeight) }
}
const go = () => { if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame) } }
const rnd = (a: number, b: number) => a + Math.random() * (b - a)

let comboTimer = 0
export function typed(x: number, y: number, color: string) {
  if (settings().sounds) click()
  if (settings().particles === 'off' || calm() || parts.length > 500) return
  const strong = settings().particles === 'strong'
  if (strong) {
    set(s => ({ combo: s.combo + 1 }))
    clearTimeout(comboTimer)
    comboTimer = window.setTimeout(() => set({ combo: 0 }), 2500)
  }
  const n = strong ? 7 + Math.min(get().combo / 25, 8) : 2
  for (let i = 0; i < n; i++) parts.push({ x, y: y + rnd(4, 14), vx: rnd(-70, 70) * (strong ? 1.8 : 1), vy: rnd(-130, -30) * (strong ? 1.4 : 1), life: 0, max: rnd(0.35, strong ? 0.9 : 0.6), size: rnd(1.5, strong ? 3.6 : 2.4), color, spin: rnd(-9, 9), kind: Math.random() < 0.5 ? 1 : 0 })
  go()
}
export function burst(kind: 'ok' | 'fail', x = innerWidth / 2, y = innerHeight - 40) {
  if (settings().sounds) tone(kind === 'ok' ? [660, 880] : [220, 180])
  if (settings().particles === 'off' || calm()) return
  const colors = kind === 'ok' ? [css('--accent'), css('--ok'), css('--info'), css('--warn')] : [css('--err')]
  const n = kind === 'ok' ? (settings().particles === 'strong' ? 130 : 60) : 22
  for (let i = 0; i < n; i++) parts.push({ x: x + rnd(-180, 180), y, vx: rnd(-170, 170), vy: kind === 'ok' ? rnd(-620, -260) : rnd(-160, -40), life: 0, max: rnd(0.8, 1.7), size: rnd(2.5, 5), color: colors[i % colors.length], spin: rnd(-10, 10), kind: i % 3 ? 1 : 0 })
  go()
}

export function reveal(x: number, y: number, change: () => void) {
  const d = document as Document & { startViewTransition?: (f: () => void) => { ready: Promise<void> } }
  if (calm() || !d.startViewTransition) return change()
  const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
  d.startViewTransition(change).ready.then(() => document.documentElement.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] }, { duration: 520, easing: 'cubic-bezier(.3,.7,.2,1)', pseudoElement: '::view-transition-new(root)' })).catch(() => undefined)
}

let audio: AudioContext | null = null
function click() {
  audio ??= new AudioContext()
  const b = audio.createBuffer(1, 900, audio.sampleRate)
  const d = b.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / 110)
  const s = audio.createBufferSource()
  const f = audio.createBiquadFilter()
  const v = audio.createGain()
  f.type = 'bandpass'
  f.frequency.value = rnd(1500, 2400)
  v.gain.value = 0.22
  s.buffer = b
  s.connect(f).connect(v).connect(audio.destination)
  s.start()
}
function tone(notes: number[]) {
  audio ??= new AudioContext()
  notes.forEach((n, i) => {
    const o = audio!.createOscillator()
    const v = audio!.createGain()
    const at = audio!.currentTime + i * 0.09
    o.frequency.value = n
    v.gain.setValueAtTime(0.07, at)
    v.gain.exponentialRampToValueAtTime(0.0001, at + 0.25)
    o.connect(v).connect(audio!.destination)
    o.start(at)
    o.stop(at + 0.26)
  })
}

export function ambient(c: HTMLCanvasElement, quiet: boolean) {
  const x = c.getContext('2d')!
  let w = 0
  let h = 0
  let raf = 0
  let prev = performance.now()
  let mouse = { x: -999, y: -999, v: 0 }
  const kind = (): Ambient => { const a = settings().ambient; return a === 'auto' || a === 'off' ? ambientOf(settings().theme) : a }
  type Mote = { x: number; y: number; s: number; p: number }
  let motes: Mote[] = []
  let strings: { x: number; amp: number; phase: number; hit: number; c: number }[] = []
  const fit = () => {
    const d = Math.min(devicePixelRatio, 2)
    w = c.clientWidth
    h = c.clientHeight
    c.width = w * d
    c.height = h * d
    x.setTransform(d, 0, 0, d, 0, 0)
    motes = Array.from({ length: Math.round((w * h) / (quiet ? 26000 : 12000)) }, () => ({ x: Math.random() * w, y: Math.random() * h, s: Math.random(), p: Math.random() * 7 }))
    const gap = quiet ? 34 : 17
    strings = Array.from({ length: Math.ceil(w / gap) }, (_, i) => ({ x: i * gap + gap / 2, amp: 0, phase: 0, hit: h / 2, c: [0, 0, 1, 0, 2, 0, 0, 3][i % 8] }))
  }
  const move = (e: PointerEvent) => {
    const r = c.getBoundingClientRect()
    const nx = e.clientX - r.left
    const y = e.clientY - r.top
    if (y > 0 && y < h) for (const s of strings) if ((mouse.x - s.x) * (nx - s.x) <= 0 && mouse.x > -900) { s.amp = Math.min(11, Math.abs(nx - mouse.x) * 0.5 + 3); s.phase = 0; s.hit = y }
    mouse = { x: nx, y, v: 1 }
  }
  const draw = (now: number) => {
    raf = requestAnimationFrame(draw)
    if (document.hidden || now - prev < (quiet ? 40 : 15)) return
    const dt = Math.min((now - prev) / 1000, 0.06)
    prev = now
    x.clearRect(0, 0, w, h)
    const k = kind()
    const cols = [css('--line'), css('--accent'), css('--err'), css('--info')]
    if (k === 'threads') {
      for (const s of strings) {
        s.amp *= Math.exp(-2.6 * dt)
        s.phase += 34 * dt
        x.strokeStyle = cols[s.c]
        x.globalAlpha = (s.c ? 0.42 : 0.9) * (quiet ? 0.4 : 1) + Math.min(s.amp / 14, 0.5)
        x.lineWidth = 1.2
        x.beginPath()
        x.moveTo(s.x, 0)
        if (s.amp < 0.15) x.lineTo(s.x, h)
        else x.bezierCurveTo(s.x, s.hit * 0.5, s.x + Math.sin(s.phase) * s.amp * 1.6, s.hit, s.x, h)
        x.stroke()
      }
    } else for (const m of motes) {
      const color = k === 'embers' || k === 'fireflies' ? css('--accent') : k === 'rain' ? css('--info') : css('--fg')
      x.fillStyle = x.strokeStyle = color
      if (k === 'rain') { m.y += (420 + m.s * 380) * dt; m.x -= 40 * dt; x.globalAlpha = 0.1 + m.s * 0.22; x.lineWidth = 1; x.beginPath(); x.moveTo(m.x, m.y); x.lineTo(m.x + 1.6, m.y - 14 - m.s * 12); x.stroke() }
      else {
        m.p += dt * (0.6 + m.s)
        if (k === 'embers') { m.y -= (12 + m.s * 34) * dt; m.x += Math.sin(m.p) * 9 * dt }
        if (k === 'snow') { m.y += (14 + m.s * 26) * dt; m.x += Math.sin(m.p) * 12 * dt }
        if (k === 'fireflies') { m.x += Math.cos(m.p * 0.7) * 16 * dt; m.y += Math.sin(m.p) * 13 * dt }
        x.globalAlpha = (k === 'snow' ? 0.16 : 0.12) + (Math.sin(m.p * 1.7) * 0.5 + 0.5) * (k === 'stars' ? 0.5 : 0.45)
        x.beginPath()
        x.arc(m.x, m.y, 0.6 + m.s * (k === 'stars' ? 1 : 1.7), 0, 7)
        x.fill()
      }
      if (m.y > h + 20) { m.y = -10; m.x = Math.random() * w * 1.1 }
      if (m.y < -20) { m.y = h + 10; m.x = Math.random() * w }
      if (m.x < -20) m.x = w + 10
      if (m.x > w + 20) m.x = -10
    }
    x.globalAlpha = 1
    if (calm()) { cancelAnimationFrame(raf); raf = 0 }
  }
  const o = new ResizeObserver(() => { fit(); if (!raf) raf = requestAnimationFrame(draw) })
  o.observe(c)
  addEventListener('pointermove', move)
  return () => { cancelAnimationFrame(raf); o.disconnect(); removeEventListener('pointermove', move) }
}
