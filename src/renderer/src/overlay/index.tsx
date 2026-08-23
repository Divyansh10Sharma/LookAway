import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@renderer/styles/globals.css'
import '@renderer/styles/overlay.css'
import { ErrorBoundary } from '@renderer/components/ErrorBoundary'
import { OverlayApp } from './OverlayApp'

const container = document.getElementById('root')
if (!container) throw new Error('Root container missing in overlay.html')

createRoot(container).render(
  <StrictMode>
    <ErrorBoundary surface="overlay">
      <OverlayApp />
    </ErrorBoundary>
  </StrictMode>,
)
