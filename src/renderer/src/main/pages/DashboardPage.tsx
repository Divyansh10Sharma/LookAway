/**
 * The dashboard's landing page: where the cycle is right now, and the three
 * things you might want to do about it.
 */

import { Coffee, Eye, EyeOff, Pause, Play, SkipForward } from 'lucide-react'
import { formatCountdown, formatDuration } from '@shared/utils/format'
import type { Settings } from '@shared/schema/settings'
import type { TimerPhase, TimerSnapshot } from '@shared/types/timer'
import { ipc } from '@renderer/lib/ipc'
import { cn } from '@renderer/lib/cn'
import { ringColor } from '@renderer/lib/accent'
import { ringTransitionMs } from '@renderer/lib/ringMotion'
import { Badge, Button, Card, Ring } from '@renderer/components/ui'
import { ShortcutSummary } from '../components/ShortcutSummary'

export interface DashboardPageProps {
  readonly settings: Settings
  readonly timer: TimerSnapshot | null
}

function phaseCopy(phase: TimerPhase): { heading: string; caption: string } {
  switch (phase) {
    case 'IDLE':
      return { heading: 'Not running', caption: 'Start the timer when you are ready.' }
    case 'WORK':
      return { heading: 'Until your next break', caption: 'Keep going — you have time.' }
    case 'PRE_BREAK':
      return { heading: 'Break coming up', caption: 'Good moment to reach a stopping point.' }
    case 'BREAK':
      return { heading: 'Look 20 feet away', caption: 'Let your eyes rest on something distant.' }
    case 'PAUSED':
      return { heading: 'Paused', caption: 'The countdown is held where you left it.' }
    case 'AUTO_PAUSED':
      return { heading: 'Paused automatically', caption: 'It will pick up when you are back.' }
  }
}

function pauseBadge(state: TimerSnapshot): React.JSX.Element | null {
  if (state.phase !== 'AUTO_PAUSED') return null
  const reason =
    {
      idle: 'You stepped away',
      fullscreen: 'A full-screen app is in front',
      suspend: 'The machine was asleep',
      lock: 'The screen was locked',
    }[state.autoPauseReason ?? 'idle'] ?? 'Paused automatically'
  return <Badge tone="warning">{reason}</Badge>
}

export function DashboardPage({ settings, timer }: DashboardPageProps): React.JSX.Element {
  const state: TimerSnapshot = timer ?? {
    phase: 'IDLE',
    remainingMs: 0,
    totalMs: 0,
    progress: 0,
    resumePhase: null,
    autoPauseReason: null,
    postponesUsed: 0,
    canPostpone: true,
    endsAt: null,
  }

  const { heading, caption } = phaseCopy(state.phase)
  const paused = state.phase === 'PAUSED' || state.phase === 'AUTO_PAUSED'
  const running = state.phase !== 'IDLE'
  const fraction = state.totalMs > 0 ? state.remainingMs / state.totalMs : 0
  const color = ringColor(state.phase, settings.accent)

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Dashboard</h1>
          <p className="mt-0.5 text-[13px] text-[var(--fg-muted)]">
            A {settings.timer.workMinutes}-minute cycle with a {settings.timer.breakSeconds}-second
            break.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {pauseBadge(state)}
          <Badge tone={settings.overlay.visible ? 'accent' : 'neutral'}>
            {settings.overlay.visible ? 'Overlay on' : 'Overlay off'}
          </Badge>
        </div>
      </header>

      <Card className="px-6 py-7">
        <div className="flex items-center gap-8">
          <Ring
            key={state.phase}
            fraction={fraction}
            size={168}
            thickness={10}
            color={color}
            transitionMs={ringTransitionMs(state.totalMs, running)}
          >
            <div className="text-center">
              <div className="tnum text-3xl font-semibold tracking-tight">
                {formatCountdown(state.remainingMs)}
              </div>
              <div className="mt-1 text-[11px] tracking-[0.16em] text-[var(--fg-subtle)] uppercase">
                {state.phase === 'BREAK' ? 'break' : 'remaining'}
              </div>
            </div>
          </Ring>

          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold tracking-tight">{heading}</h2>
            <p className="mt-1 text-[13px] leading-relaxed text-[var(--fg-muted)]">{caption}</p>

            <div className="mt-5 flex flex-wrap gap-2">
              <Button
                variant="primary"
                icon={
                  paused || !running ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />
                }
                onClick={() => void ipc.timer.togglePause()}
              >
                {!running ? 'Start' : paused ? 'Resume' : 'Pause'}
              </Button>
              <Button
                icon={<Coffee className="h-4 w-4" />}
                disabled={state.phase === 'BREAK'}
                onClick={() => void ipc.timer.breakNow()}
              >
                Break now
              </Button>
              <Button
                icon={<SkipForward className="h-4 w-4" />}
                disabled={!running}
                onClick={() => void ipc.timer.skipBreak()}
              >
                Skip next
              </Button>
              <Button
                variant="ghost"
                icon={
                  settings.overlay.visible ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )
                }
                onClick={() => void ipc.settings.set('overlay.visible', !settings.overlay.visible)}
              >
                {settings.overlay.visible ? 'Hide overlay' : 'Show overlay'}
              </Button>
            </div>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-3 gap-4">
        <MiniStat
          label="Work interval"
          value={formatDuration(settings.timer.workMinutes * 60_000)}
        />
        <MiniStat label="Break length" value={`${settings.timer.breakSeconds}s`} />
        <MiniStat
          label="Postpones left"
          value={`${Math.max(0, settings.timer.maxPostpones - state.postponesUsed)}`}
          muted={!state.canPostpone}
        />
      </div>

      <ShortcutSummary />
    </div>
  )
}

function MiniStat({
  label,
  value,
  muted = false,
}: {
  label: string
  value: string
  muted?: boolean
}): React.JSX.Element {
  return (
    <Card className="px-4 py-3.5">
      <p className="text-[11px] tracking-[0.12em] text-[var(--fg-subtle)] uppercase">{label}</p>
      <p className={cn('tnum mt-1.5 text-lg font-semibold', muted && 'text-[var(--fg-subtle)]')}>
        {value}
      </p>
    </Card>
  )
}
