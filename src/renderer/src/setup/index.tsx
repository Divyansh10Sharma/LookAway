import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@renderer/styles/globals.css'
import { ErrorBoundary } from '@renderer/components/ErrorBoundary'
import { SetupApp } from './SetupApp'

const container = document.getElementById('root')
if (!container) throw new Error('Root container missing in setup.html')

createRoot(container).render(
  <StrictMode>
    <ErrorBoundary surface="setup">
      <SetupApp />
    </ErrorBoundary>
  </StrictMode>,
)
