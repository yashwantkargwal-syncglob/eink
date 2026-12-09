import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

// Fonts are bundled locally (woff2 only) so the app works offline.
import './styles/fonts.css'
import './styles/index.css'

import { App } from './App'
import { MiniApp } from './MiniApp'

// The mini clock window loads the same page with #mini.
const isMini = window.location.hash === '#mini'
if (isMini) document.documentElement.dataset.mini = 'true'

createRoot(document.getElementById('root')!).render(<StrictMode>{isMini ? <MiniApp /> : <App />}</StrictMode>)
