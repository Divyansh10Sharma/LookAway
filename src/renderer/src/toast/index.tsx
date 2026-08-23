import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@renderer/styles/globals.css'
import '@renderer/styles/toast.css'
import { ErrorBoundary } from '@renderer/components/ErrorBoundary'
import { ToastApp } from './ToastApp'

const container = document.getElementById('root')
if (!container) throw new Error('Root container missing in toast.html')

createRoot(container).render(
  <StrictMode>
    <ErrorBoundary surface="toast" fallback={null}>
      <ToastApp />
    </ErrorBoundary>
  </StrictMode>,
)
