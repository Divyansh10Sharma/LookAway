/**
 * Thirty days of local history: four stat cards and a seven-day bar chart.
 *
 * The chart is hand-rolled SVG, as SPEC.md §7 requires. For a stacked bar
 * chart of seven days that is about forty lines — a charting library would be
 * several hundred kilobytes to draw seven rectangles.
 */

import { useCallback, useEffect, useState } from 'react'
import { BarChart3, Check, Download, Trash2, X } from 'lucide-react'
import { formatDuration, formatPercent } from '@shared/utils/format'
import type { Settings } from '@shared/schema/settings'
import type { DailyStats, StatsSummary } from '@shared/types/stats'
import { ipc } from '@renderer/lib/ipc'
import { cn } from '@renderer/lib/cn'
import type { SettingWriter } from '@renderer/hooks/useSettingWriter'
import { Badge, Button, Card, CardHeader, EmptyState, Modal, Toggle } from '@renderer/components/ui'

export interface StatsPageProps {
  readonly settings: Settings
  readonly writer: SettingWriter
}

const CHART_DAYS = 7

export function StatsPage({ settings, writer }: StatsPageProps): React.JSX.Element {
  const [summary, setSummary] = useState<StatsSummary | null>(null)
  const [daily, setDaily] = useState<readonly DailyStats[]>([])
  const [confirmingClear, setConfirmingClear] = useState(false)
  const [exported, setExported] = useState<string | null>(null)

  const refresh = useCallback(() => {
    void Promise.all([ipc.stats.getSummary(), ipc.stats.getDaily(CHART_DAYS)]).then(
      ([nextSummary, nextDaily]) => {
        setSummary(nextSummary)
        setDaily(nextDaily)
      },
    )
  }, [])

  useEffect(() => {
    refresh()
    // Stats change slowly; a poll while the page is open is enough and costs
    // nothing next to a subscription for something read this rarely.
    const handle = setInterval(refresh, 15_000)
    return () => clearInterval(handle)
  }, [refresh])

  const handleExport = useCallback(() => {
    void ipc.stats.export().then((data) => {
      setExported(JSON.stringify(data, null, 2))
    })
  }, [])

  const hasHistory = summary !== null && summary.breaksCompleted + summary.breaksSkipped > 0

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-start justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Stats</h1>
          <p className="mt-0.5 text-[13px] text-[var(--fg-muted)]">
            The last 30 days, kept on this machine and nowhere else.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button icon={<Download className="h-4 w-4" />} onClick={handleExport}>
            Export
          </Button>
          <Button
            variant="danger"
            icon={<Trash2 className="h-4 w-4" />}
            onClick={() => setConfirmingClear(true)}
          >
            Clear
          </Button>
        </div>
      </header>

      {!settings.stats.enabled ? (
        <Card>
          <div className="flex items-center justify-between gap-6 px-5 py-4">
            <div>
              <p className="text-sm font-medium">Statistics are turned off</p>
              <p className="mt-0.5 text-[13px] text-[var(--fg-muted)]">
                Nothing new is being recorded. Anything already here is kept.
              </p>
            </div>
            <Toggle
              label="Keep statistics"
              checked={settings.stats.enabled}
              onChange={(value) => writer.write('stats.enabled', value)}
            />
          </div>
        </Card>
      ) : null}

      <div className="grid grid-cols-4 gap-4">
        <StatCard
          label="Breaks taken"
          value={summary ? String(summary.breaksCompleted) : '—'}
          tone="success"
        />
        <StatCard
          label="Breaks skipped"
          value={summary ? String(summary.breaksSkipped) : '—'}
          tone={summary && summary.breaksSkipped > summary.breaksCompleted ? 'warning' : 'neutral'}
        />
        <StatCard
          label="Longest streak"
          value={summary ? String(summary.longestStreak) : '—'}
          hint="Breaks taken in a row"
        />
        <StatCard
          label="Screen time"
          value={summary ? formatDuration(summary.screenTimeMs) : '—'}
          hint="Tracked while working"
        />
      </div>

      <Card>
        <CardHeader
          title="The last seven days"
          description="Breaks taken against breaks skipped."
          action={
            summary?.adherence != null ? (
              <Badge tone={summary.adherence >= 0.7 ? 'success' : 'warning'}>
                {formatPercent(summary.adherence)} taken
              </Badge>
            ) : null
          }
        />
        {hasHistory ? (
          <div className="px-5 pt-1 pb-5">
            <WeekChart days={daily} />
          </div>
        ) : (
          <EmptyState
            icon={<BarChart3 className="h-5 w-5" />}
            title="No breaks recorded yet"
            description="Once you have taken — or skipped — your first break, it will show up here."
          />
        )}
      </Card>

      <Card>
        <CardHeader
          title="Glasses compliance"
          description="Checks where you had your glasses on, out of checks where a face was found."
        />
        <div className="px-5 pb-5">
          {summary?.glassesCompliance == null ? (
            <p className="text-[13px] text-[var(--fg-muted)]">
              {settings.glasses.enabled
                ? 'No checks with a face in frame yet.'
                : 'Glasses mode is off, so nothing is being checked.'}
            </p>
          ) : (
            <div className="flex items-center gap-4">
              <div className="tnum text-3xl font-semibold">
                {formatPercent(summary.glassesCompliance)}
              </div>
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--track)]">
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-300"
                  style={{ width: `${Math.round(summary.glassesCompliance * 100)}%` }}
                />
              </div>
            </div>
          )}
        </div>
      </Card>

      {exported !== null ? (
        <Card>
          <CardHeader
            title="Exported data"
            description="Copy this out and keep it wherever you like. It never left the machine."
            action={
              <Button size="sm" onClick={() => setExported(null)} icon={<X className="h-4 w-4" />}>
                Close
              </Button>
            }
          />
          <pre className="mx-5 mb-5 max-h-64 overflow-auto rounded-[var(--radius-control)] bg-[var(--bg-sunken)] p-4 text-[11px] leading-relaxed">
            {exported}
          </pre>
        </Card>
      ) : null}

      <Modal
        open={confirmingClear}
        title="Delete every statistic?"
        description="Thirty days of history goes for good. Your settings are untouched."
        confirmLabel="Delete statistics"
        confirmVariant="danger"
        onCancel={() => setConfirmingClear(false)}
        onConfirm={() => {
          setConfirmingClear(false)
          void ipc.stats.clear().then(refresh)
        }}
      />
    </div>
  )
}

function StatCard({
  label,
  value,
  hint,
  tone = 'neutral',
}: {
  label: string
  value: string
  hint?: string
  tone?: 'neutral' | 'success' | 'warning'
}): React.JSX.Element {
  return (
    <Card className="px-4 py-3.5">
      <p className="text-[11px] tracking-[0.12em] text-[var(--fg-subtle)] uppercase">{label}</p>
      <p
        className={cn(
          'tnum mt-1.5 text-2xl font-semibold',
          tone === 'success' && 'text-[var(--success)]',
          tone === 'warning' && 'text-[var(--warning)]',
        )}
      >
        {value}
      </p>
      {hint ? <p className="mt-0.5 text-[11px] text-[var(--fg-subtle)]">{hint}</p> : null}
    </Card>
  )
}

/**
 * Seven stacked bars, drawn by hand.
 *
 * Taken breaks sit below skipped ones so the useful comparison — how much of
 * each day's column is the good colour — is read off the base line, which is
 * the only place a stacked bar is honest.
 */
function WeekChart({ days }: { days: readonly DailyStats[] }): React.JSX.Element {
  const height = 132
  const barWidth = 28
  const gap = 18
  const width = days.length * barWidth + (days.length - 1) * gap
  const peak = Math.max(1, ...days.map((day) => day.breaksCompleted + day.breaksSkipped))

  return (
    <figure className="m-0">
      <figcaption className="sr-only">
        Breaks taken and skipped on each of the last {days.length} days.
      </figcaption>
      <div className="overflow-x-auto">
        <svg
          width={width}
          height={height + 22}
          viewBox={`0 0 ${width} ${height + 22}`}
          role="img"
          aria-label={days
            .map((day) => `${day.day}: ${day.breaksCompleted} taken, ${day.breaksSkipped} skipped`)
            .join('. ')}
        >
          <line x1={0} y1={height} x2={width} y2={height} stroke="var(--border)" strokeWidth={1} />

          {days.map((day, index) => {
            const x = index * (barWidth + gap)
            const takenHeight = (day.breaksCompleted / peak) * (height - 8)
            const skippedHeight = (day.breaksSkipped / peak) * (height - 8)
            const label = new Date(`${day.day}T00:00:00`).toLocaleDateString(undefined, {
              weekday: 'short',
            })

            return (
              <g key={day.day}>
                {skippedHeight > 0 ? (
                  <rect
                    x={x}
                    y={height - takenHeight - skippedHeight}
                    width={barWidth}
                    height={skippedHeight}
                    rx={4}
                    fill="var(--track)"
                  />
                ) : null}
                {takenHeight > 0 ? (
                  <rect
                    x={x}
                    y={height - takenHeight}
                    width={barWidth}
                    height={takenHeight}
                    rx={4}
                    fill="var(--accent)"
                  />
                ) : (
                  <rect
                    x={x}
                    y={height - 3}
                    width={barWidth}
                    height={3}
                    rx={1.5}
                    fill="var(--border)"
                  />
                )}
                <text
                  x={x + barWidth / 2}
                  y={height + 16}
                  textAnchor="middle"
                  className="fill-[var(--fg-subtle)] text-[10px]"
                >
                  {label}
                </text>
              </g>
            )
          })}
        </svg>
      </div>

      <div className="mt-3 flex items-center gap-4 text-[12px] text-[var(--fg-muted)]">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[var(--accent)]" aria-hidden />
          <Check className="h-3 w-3" aria-hidden /> Taken
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[var(--track)]" aria-hidden />
          <X className="h-3 w-3" aria-hidden /> Skipped
        </span>
      </div>
    </figure>
  )
}
