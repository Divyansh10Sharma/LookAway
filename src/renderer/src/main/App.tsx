/**
 * The dashboard.
 *
 * A sidebar of four pages and a content area, exactly as SPEC.md §8 lays out.
 * Every page reads from the same live `settings` and `timer` state, so a
 * change made in Settings is visible on the Dashboard before the mouse has
 * moved.
 */

import { useState } from 'react'
import { BarChart3, Gauge, Info, Settings as SettingsIcon } from 'lucide-react'
import { cn } from '@renderer/lib/cn'
import { useSettings } from '@renderer/hooks/useSettings'
import { useTimerState } from '@renderer/hooks/useTimerState'
import { useTheme } from '@renderer/hooks/useTheme'
import { useSettingWriter } from '@renderer/hooks/useSettingWriter'
import { DashboardPage } from './pages/DashboardPage'
import { SettingsPage } from './pages/SettingsPage'
import { StatsPage } from './pages/StatsPage'
import { AboutPage } from './pages/AboutPage'

const PAGES = [
  { id: 'dashboard', label: 'Dashboard', icon: Gauge },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
  { id: 'stats', label: 'Stats', icon: BarChart3 },
  { id: 'about', label: 'About', icon: Info },
] as const

type PageId = (typeof PAGES)[number]['id']

export function App(): React.JSX.Element {
  const settings = useSettings()
  const timer = useTimerState()
  const writer = useSettingWriter()
  const [page, setPage] = useState<PageId>('dashboard')

  useTheme(settings?.theme, settings?.accent)

  if (!settings) {
    return (
      <div className="grid h-full place-items-center text-sm text-[var(--fg-muted)]">
        Starting up…
      </div>
    )
  }

  return (
    <div className="flex h-full">
      <nav
        aria-label="Sections"
        className="flex w-52 shrink-0 flex-col gap-1 border-r border-[var(--border)] bg-[var(--bg-sunken)] p-3"
      >
        <div className="px-2 pt-1 pb-4">
          <p className="text-[13px] font-semibold tracking-tight">LookAway</p>
          <p className="text-[11px] text-[var(--fg-subtle)]">Eye care, quietly</p>
        </div>

        {PAGES.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-current={page === id ? 'page' : undefined}
            onClick={() => setPage(id)}
            className={cn(
              'flex items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2',
              'text-left text-[13px] font-medium transition-colors duration-150',
              page === id
                ? 'bg-[var(--bg-elevated)] text-[var(--fg)] shadow-sm'
                : 'text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg)]',
            )}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden />
            {label}
          </button>
        ))}
      </nav>

      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-7 py-7">
          {page === 'dashboard' ? <DashboardPage settings={settings} timer={timer} /> : null}
          {page === 'settings' ? <SettingsPage settings={settings} writer={writer} /> : null}
          {page === 'stats' ? <StatsPage settings={settings} writer={writer} /> : null}
          {page === 'about' ? <AboutPage /> : null}
        </div>
      </main>
    </div>
  )
}
