import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@renderer/styles/globals.css'
import '@renderer/styles/break.css'
import { ErrorBoundary } from '@renderer/components/ErrorBoundary'
import { BreakApp } from './BreakApp'

const container = document.getElementById('root')
if (!container) throw new Error('Root container missing in break.html')

createRoot(container).render(
  <StrictMode>
    <ErrorBoundary surface="break">
      <BreakApp />
    </ErrorBoundary>
  </StrictMode>,
)
