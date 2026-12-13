import { createRoot } from 'react-dom/client'
import { App } from './app/App.js'
import { setupTheme } from './app/theme.js'
import { ensureKatex } from './services/markdown/katex.js'
import { initializeApi } from './services/api/config.js'
import './app/theme.css'
import './app/global.css'

ensureKatex()
setupTheme()

// 页面加载完成后由宿主调用：window.initialize({ endpoint, apikey, name })
window.initialize = initializeApi

createRoot(document.getElementById('root') as HTMLElement).render(<App />)
