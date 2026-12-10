import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

// Fonts are bundled locally (woff2 only) so the app works offline.
import './styles/fonts.css'
import './styles/index.css'

import { App } from './App'
import { MiniApp } from './MiniApp'
import { QuickApp } from './QuickApp'

// The mini clock window loads the same page with #mini, the quick-add box with #quick.
const hash = window.location.hash
const isMini = hash === '#mini'
const isQuick = hash === '#quick'
if (isMini || isQuick) document.documentElement.dataset.mini = 'true'

createRoot(document.getElementById('root')!).render(
  <StrictMode>{isMini ? <MiniApp /> : isQuick ? <QuickApp /> : <App />}</StrictMode>
)
