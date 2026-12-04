import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { ConfigErrorPage } from './ConfigErrorPage'
import { env } from './config/env'
import { initI18n } from './i18n'
import { applyThemeToDom, useUiStore } from './store/uiStore'
import './index.css'
import './i18n/rtl.css'

applyThemeToDom(useUiStore.getState().theme)

// The saved interface language is loaded before the first render, so the app never flashes English first.
void initI18n().finally(() => createRoot(document.getElementById('root')!).render(<StrictMode>{env.misconfigured ? <ConfigErrorPage /> : <App />}</StrictMode>))
