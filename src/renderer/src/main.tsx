import './fonts'
import './style.css'
import { createRoot } from 'react-dom/client'
import { boot } from './actions'
import { App } from './App'
import { installKeys } from './commands'
import './extras'
import { initFx } from './fx'
import { initHighlighter } from './monaco'

await initHighlighter()
initFx()
installKeys()
createRoot(document.getElementById('root')!).render(<App />)
await boot()
await document.fonts.ready
