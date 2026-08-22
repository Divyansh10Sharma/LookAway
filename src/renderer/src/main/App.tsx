import { useEffect, useState } from 'react'
import { Eye } from 'lucide-react'
import { ipc } from '@renderer/lib/ipc'
import type { AppInfo } from '@shared/types/app'
import type { Settings } from '@shared/schema/settings'

/**
 * Placeholder dashboard.
 *
 * It exists to prove the foundations wire up end to end — preload bridge,
 * typed IPC, settings load and the change event. The real dashboard replaces it
 * in Phase 7.
 */
export function App(): React.JSX.Element {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    void (async () => {
      try {
        const [appInfo, loaded] = await Promise.all([ipc.app.getInfo(), ipc.settings.getAll()])
        if (cancelled) return
        setInfo(appInfo)
        setSettings(loaded)
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause))
      }
    })()

    const unsubscribe = ipc.settings.onChanged((next) => setSettings(next))

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  return (
    <main className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center">
      <Eye className="h-10 w-10 opacity-70" aria-hidden />
      <h1 className="text-2xl font-semibold tracking-tight">LookAway</h1>

      {error ? (
        <p className="max-w-md text-sm text-red-400">{error}</p>
      ) : (
        <p className="text-sm opacity-60">
          {info ? `v${info.version} · ${info.platform}` : 'Connecting…'}
          {settings ? ` · ${settings.timer.workMinutes}-minute cycle` : ''}
        </p>
      )}

      <p className="text-xs opacity-40">Foundations wired. Dashboard arrives in Phase 7.</p>
    </main>
  )
}
