import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { badge } from './langs'
import { get, set, type MenuItem } from './store'

const P: Record<string, string> = {
  files: 'M4 4h6l2 3h8v13H4z', search: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.5 15.5 20 20', git: 'M6 4v16M6 8h7a4 4 0 0 1 4 4v1M6 4m-2 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0M6 20m-2 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0M17 15m-2 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  debug: 'M8 9a4 4 0 0 1 8 0M7 10h10v5a5 5 0 0 1-10 0zM12 10v10M7 13H3M21 13h-4M7.5 17 4.5 20M16.5 17l3 3M7 10 4.5 7M17 10l2.5-3', outline: 'M4 6h4M4 12h4M4 18h4M11 6h9M11 12h9M11 18h6', tools: 'M14 6a4 4 0 0 0-5.5 4.7L3.5 15.7a1.8 1.8 0 0 0 0 2.5l2.3 2.3a1.8 1.8 0 0 0 2.5 0l5-5A4 4 0 0 0 18 10l-2.5 2.5L12 12l-.5-3.5z',
  settings: 'M4 7h9M17 7h3M15 5v4M4 12h3M11 12h9M9 10v4M4 17h7M15 17h5M13 15v4', play: 'M7 4.5v15l12-7.5z', stop: 'M6 6h12v12H6z', ai: 'M12 3c.6 5 3.5 8 9 9-5.5 1-8.4 4-9 9-.6-5-3.5-8-9-9 5.5-1 8.4-4 9-9z', close: 'M6 6l12 12M18 6 6 18', plus: 'M12 5v14M5 12h14', more: 'M5 12h.01M12 12h.01M19 12h.01', chevron: 'M9 6l6 6-6 6', down: 'M6 9l6 6 6-6',
  split: 'M4 5h16v14H4zM12 5v14', terminal: 'M4 6l6 6-6 6M12 18h8', problems: 'M12 4l9 16H3zM12 10v5M12 17.5v.5', eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z', newfile: 'M6 3h8l4 4v14H6zM12 11v6M9 14h6', newfolder: 'M4 5h6l2 3h8v11H4zM12 11v5M9.5 13.5h5', refresh: 'M19 8a8 8 0 1 0 1 5M20 4v5h-5', collapse: 'M7 4l5 5 5-5M7 20l5-5 5 5',
  check: 'M5 12.5l5 5L19 7', minus: 'M5 12h14', undo: 'M8 5 4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3', pull: 'M12 4v14M6 12l6 6 6-6M5 21h14', push: 'M12 20V6M6 12l6-6 6 6M5 3h14', branch: 'M6 4v16M18 4v3a5 5 0 0 1-5 5H6', next: 'M4 10a8 8 0 0 1 15-1M20 4v5h-5M12 16v4', into: 'M12 3v10M7 9l5 5 5-5M12 19v.5', out: 'M12 14V4M7 8l5-5 5 5M12 19v.5', pause: 'M8 5v14M16 5v14', send: 'M4 12l16-8-6 17-3-7z', copy: 'M8 8h12v12H8zM16 8V4H4v12h4', trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13', attach: 'M19 11l-7.5 7.5a4.5 4.5 0 0 1-6.5-6.5L13 4a3 3 0 0 1 4.3 4.3l-7.8 7.8a1.5 1.5 0 0 1-2.2-2.2L14 7.5', home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', regex: 'M12 4v8M8.5 6l7 4M15.5 6l-7 4M6 18h.01', pin: 'M9 4h6l-1 6 3 3H7l3-3zM12 13v7', palette: 'M12 3a9 9 0 1 0 0 18c2 0 1.5-2 1-3s0-2.5 2-2.5h2.5A3.5 3.5 0 0 0 21 12a9 9 0 0 0-9-9zM7.5 11h.01M10 7.5h.01M14.5 7.5h.01M17 11h.01', zen: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3'
}
export const Icon = ({ n, s = 17 }: { n: string; s?: number }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill={n === 'play' || n === 'stop' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={n === 'more' ? 2.8 : 1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[n]} /></svg>
)
export const Btn = ({ icon, label, onClick, on, disabled, className = '', text, s }: { icon?: string; label: string; onClick?: (e: React.MouseEvent) => void; on?: boolean; disabled?: boolean; className?: string; text?: string; s?: number }) => (
  <button type="button" className={`btn ${on ? 'on' : ''} ${text ? 'has-text' : ''} ${className}`} title={label} aria-label={label} aria-pressed={on} disabled={disabled} onClick={onClick}>{icon && <Icon n={icon} s={s} />}{text}</button>
)
export const Badge = ({ path }: { path: string }) => { const [t, c] = badge(path); return <span className="badge" style={{ '--c': c } as CSSProperties}>{t}</span> }
export const FolderMark = ({ open }: { open: boolean }) => <span className="folder"><Icon n={open ? 'down' : 'chevron'} s={13} /></span>

export const menu = (e: { clientX: number; clientY: number; preventDefault?: () => void; stopPropagation?: () => void }, items: MenuItem[]) => { e.preventDefault?.(); e.stopPropagation?.(); set({ menu: { x: e.clientX, y: e.clientY, items } }) }

export function Resizer({ axis, value, apply, min, max, invert }: { axis: 'x' | 'y'; value: number; apply: (v: number) => void; min: number; max: number; invert?: boolean }) {
  const move = (v: number) => apply(Math.max(min, Math.min(max, v)))
  return (
    <div
      className={`resizer ${axis}`} role="separator" tabIndex={0} aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'} aria-valuenow={value}
      onKeyDown={e => { const d = { ArrowLeft: -16, ArrowUp: -16, ArrowRight: 16, ArrowDown: 16 }[e.key]; if (d) { e.preventDefault(); move(value + (invert ? -d : d)) } }}
      onPointerDown={e => {
        const from = axis === 'x' ? e.clientX : e.clientY
        const el = e.currentTarget
        el.setPointerCapture(e.pointerId)
        const go = (m: PointerEvent) => { const d = (axis === 'x' ? m.clientX : m.clientY) - from; move(value + (invert ? -d : d)) }
        const end = () => { el.removeEventListener('pointermove', go); el.removeEventListener('pointerup', end) }
        el.addEventListener('pointermove', go)
        el.addEventListener('pointerup', end)
      }}
    />
  )
}

export function Overlay({ children, onClose, className = '' }: { children: ReactNode; onClose: () => void; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { const old = document.activeElement as HTMLElement | null; return () => { if (!get().palette && !get().dialog) old?.focus?.() } }, [])
  return (
    <div className={`overlay ${className}`} ref={ref} onPointerDown={e => { if (e.target === ref.current) onClose() }} onKeyDown={e => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose() }
      if (e.key !== 'Tab') return
      const f = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled),input,select,textarea,[tabindex="0"]')]
      if (!f.length) return
      const last = e.shiftKey ? f[0] : f.at(-1)!
      if (document.activeElement === last) { e.preventDefault(); (e.shiftKey ? f.at(-1)! : f[0]).focus() }
    }}>{children}</div>
  )
}
export const Empty = ({ title, text, children }: { title: string; text?: string; children?: ReactNode }) => <div className="empty"><strong>{title}</strong>{text && <p>{text}</p>}{children}</div>
