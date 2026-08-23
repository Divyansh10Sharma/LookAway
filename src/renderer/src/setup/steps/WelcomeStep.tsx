/** Step one: what the app does, in three lines. */

import { Coffee, Eye, Glasses } from 'lucide-react'

const POINTS = [
  {
    icon: Eye,
    title: 'Every twenty minutes',
    body: 'A small floating timer counts down to your next break, wherever you are working.',
  },
  {
    icon: Coffee,
    title: 'Look twenty feet away',
    body: 'For twenty seconds. Long enough for the muscles that focus your eyes to let go.',
  },
  {
    icon: Glasses,
    title: 'Optionally, glasses too',
    body: 'A quiet reminder if you own a pair and keep forgetting them. Off unless you ask.',
  },
]

export function WelcomeStep(): React.JSX.Element {
  return (
    <div className="pt-6">
      <div
        className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]"
        aria-hidden
      >
        <Eye className="h-8 w-8" />
      </div>

      <h1 className="mt-5 text-center text-2xl font-semibold tracking-tight">
        Let&rsquo;s look after your eyes
      </h1>
      <p className="mx-auto mt-2 max-w-md text-center text-[13px] leading-relaxed text-[var(--fg-muted)]">
        This takes about a minute, and every choice can be changed later.
      </p>

      <ul className="mx-auto mt-7 flex max-w-lg flex-col gap-4">
        {POINTS.map(({ icon: Icon, title, body }) => (
          <li key={title} className="flex gap-3.5">
            <span
              className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[var(--bg-sunken)] text-[var(--fg-subtle)]"
              aria-hidden
            >
              <Icon className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-medium">{title}</p>
              <p className="mt-0.5 text-[13px] leading-relaxed text-[var(--fg-muted)]">{body}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
