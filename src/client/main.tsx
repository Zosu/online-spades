/**
 * @file The browser's starting point: shows the app, reports crashes, and sets up the offline page.
 */

import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { reportErrors } from './reportErrors.ts'
import './styles.css'

if (import.meta.env.PROD) reportErrors()

createRoot(document.getElementById('root')!).render(<App />)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => { /* Only the offline page is lost. */ })
}
