import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { ConfigErrorPage } from './ConfigErrorPage'
import { env } from './config/env'
import { applyThemeToDom, useUiStore } from './store/uiStore'
import './index.css'

applyThemeToDom(useUiStore.getState().theme)

createRoot(document.getElementById('root')!).render(<StrictMode>{env.misconfigured ? <ConfigErrorPage /> : <App />}</StrictMode>)
