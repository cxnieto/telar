import { useEffect, useRef } from 'react'
import { change, createFrom, openFolder, openSettings } from './actions'
import { keyOf, run } from './commands'
import { ambient } from './fx'
import { templates } from './langs'
import { base, dirname, set, t, use } from './store'
import { Badge, Icon } from './ui'

export function Loom({ quiet = false }: { quiet?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const s = use(x => `${x.settings.theme}${x.settings.accent}${x.settings.ambient}${x.settings.motion}`)
  useEffect(() => ambient(ref.current!, quiet), [s, quiet])
  return <canvas ref={ref} className={`loom ${quiet ? 'quiet' : ''}`} aria-hidden="true" />
}
export function Home() {
  const s = use(x => x.settings)
  return (
    <div className="home">
      {s.ambient !== 'off' && <Loom />}
      <div className="home-in">
        <header><h1>Telar</h1><p>{t('Un solo lugar para escribir, ejecutar y entender código en cualquier lenguaje.', 'One place to write, run and understand code in any language.')}</p></header>
        <div className="home-cols">
          <section>
            <h2>{t('Empezar', 'Start')}</h2>
            <button className="line-btn" onClick={() => void openFolder()}><Icon n="files" />{t('Abrir una carpeta', 'Open a folder')}<kbd>{keyOf('folder.open')}</kbd></button>
            <button className="line-btn" onClick={() => void run('file.open')}><Icon n="newfile" />{t('Abrir un archivo', 'Open a file')}<kbd>{keyOf('file.open')}</kbd></button>
            <button className="line-btn" onClick={() => void run('file.new')}><Icon n="plus" />{t('Archivo nuevo', 'New file')}<kbd>{keyOf('file.new')}</kbd></button>
            <button className="line-btn" onClick={() => set({ side: 'tools', sideOpen: true })}><Icon n="tools" />{t('Ver qué lenguajes tengo instalados', 'See which languages I have installed')}</button>
            <button className="line-btn" onClick={() => openSettings('look')}><Icon n="palette" />{t('Cambiar tema y letra', 'Change theme and font')}</button>
            <button className="line-btn" onClick={() => set({ tour: 0 })}><Icon n="eye" />{t('Ver el recorrido', 'Take the tour')}</button>
          </section>
          <section>
            <h2>{t('Recientes', 'Recent')}</h2>
            {s.recents.length ? s.recents.slice(0, 7).map(r => <div className="recent" key={r}><button className="line-btn" onClick={() => void openFolder(r)}><span><b>{base(r)}</b><small>{dirname(r)}</small></span></button><button className="btn" aria-label={t(`Quitar ${base(r)}`, `Remove ${base(r)}`)} title={t('Quitar de la lista', 'Remove from the list')} onClick={() => change({ recents: s.recents.filter(x => x !== r) })}><Icon n="close" s={13} /></button></div>) : <p className="soft">{t('Las carpetas que abras quedarán aquí.', 'Folders you open will stay here.')}</p>}
          </section>
          <section className="wide">
            <h2>{t('Proyecto nuevo', 'New project')}</h2>
            <div className="templates">{templates.map(x => <button key={x.id} onClick={() => void createFrom(x.id)}><Badge path={x.open} /><span><b>{x.id === 'notebook' ? t(x.name, 'Python notebook') : x.name}</b><small>{t(x.es, x.en)}</small></span></button>)}</div>
          </section>
        </div>
      </div>
    </div>
  )
}
