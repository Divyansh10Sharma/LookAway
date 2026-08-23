/**
 * Catches render errors so one broken surface cannot take the app with it.
 *
 * Every renderer root is wrapped in one (SPEC.md §11). The fallback is
 * deliberately plain: an overlay that fails should shrink to something quiet
 * and dismissible, not paint an error dialog over the user's work.
 */

import { Component, type ErrorInfo, type ReactNode } from 'react'

export interface ErrorBoundaryProps {
  /** Which window this is, for the console message. */
  readonly surface: string
  readonly children: ReactNode
  readonly fallback?: ReactNode
}

interface ErrorBoundaryState {
  readonly error: Error | null
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[${this.props.surface}] render failed`, error, info.componentStack)
  }

  override render(): ReactNode {
    if (!this.state.error) return this.props.children
    if (this.props.fallback !== undefined) return this.props.fallback

    return (
      <div
        role="alert"
        className="flex h-full w-full items-center justify-center p-4 text-center text-xs text-zinc-400"
      >
        Something went wrong here. Reopen this window from the dashboard.
      </div>
    )
  }
}
