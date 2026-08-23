/**
 * About: what the app is, what it does with the camera, and where to look when
 * something is wrong.
 *
 * The privacy section is not boilerplate. Glasses mode asks to use a webcam,
 * and the only reasonable way to ask is to say exactly what happens to the
 * picture — in the app, not only in a README nobody opens.
 */

import { useEffect, useState } from 'react'
import { Eye, Package, ShieldCheck, WifiOff } from 'lucide-react'
import type { AppInfo } from '@shared/types/app'
import { ipc } from '@renderer/lib/ipc'
import { Card, CardHeader } from '@renderer/components/ui'

export function AboutPage(): React.JSX.Element {
  const [info, setInfo] = useState<AppInfo | null>(null)

  useEffect(() => {
    let cancelled = false
    void ipc.app.getInfo().then((next) => {
      if (!cancelled) setInfo(next)
    })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-xl font-semibold tracking-tight">About</h1>
        <p className="mt-0.5 text-[13px] text-[var(--fg-muted)]">
          What this app does, and what it does not.
        </p>
      </header>

      <Card className="px-6 py-6">
        <div className="flex items-center gap-4">
          <div className="grid h-12 w-12 place-items-center rounded-[var(--radius-card)] bg-[var(--accent-soft)] text-[var(--accent)]">
            <Eye className="h-6 w-6" aria-hidden />
          </div>
          <div>
            <p className="text-base font-semibold tracking-tight">LookAway</p>
            <p className="tnum text-[13px] text-[var(--fg-muted)]">
              {info ? `Version ${info.version}` : 'Loading…'}
              {info ? ` · Electron ${info.electronVersion} · ${info.platform}` : ''}
            </p>
          </div>
        </div>

        <p className="mt-5 text-[13px] leading-relaxed text-[var(--fg-muted)]">
          Every twenty minutes, LookAway asks you to look at something about twenty feet away for
          twenty seconds. That is the whole 20-20-20 rule, and it is the one piece of screen-hygiene
          advice with reasonable evidence behind it. Glasses mode is an optional extra for people
          who own a pair and keep forgetting them.
        </p>
      </Card>

      <Card>
        <CardHeader
          title="Privacy"
          description="The short version: nothing leaves this machine, because nothing can."
        />
        <ul className="flex flex-col gap-3 px-5 pb-5 text-[13px] leading-relaxed text-[var(--fg-muted)]">
          <li className="flex gap-2.5">
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-[var(--fg-subtle)]" aria-hidden />
            <span>
              There is no networking code in the app at all. A test in the repository scans every
              runtime source file and fails the build if an HTTP client or a <code>fetch</code> call
              appears in one.
            </span>
          </li>
          <li className="flex gap-2.5">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--fg-subtle)]" aria-hidden />
            <span>
              With glasses mode on, the camera opens for well under a second, a few frames are read
              into memory, the camera is released <em>before</em> anything looks at them, and the
              buffers are zeroed straight after. No image is written to disk, logged, or included in
              any error report.
            </span>
          </li>
          <li className="flex gap-2.5">
            <Eye className="mt-0.5 h-4 w-4 shrink-0 text-[var(--fg-subtle)]" aria-hidden />
            <span>
              Calibration stores a handful of numeric thresholds — never the pictures they were
              measured from. Statistics are counts and durations, with nothing identifying in them.
            </span>
          </li>
        </ul>
      </Card>

      <Card>
        <CardHeader title="If something is not working" />
        <dl className="flex flex-col gap-3.5 px-5 pb-5 text-[13px] leading-relaxed">
          <div>
            <dt className="font-medium">The overlay is behind other windows</dt>
            <dd className="text-[var(--fg-muted)]">
              Some window managers ignore always-on-top. Try toggling the overlay off and on from
              the tray menu.
            </dd>
          </div>
          <div>
            <dt className="font-medium">A keyboard shortcut does nothing</dt>
            <dd className="text-[var(--fg-muted)]">
              Another application has probably claimed it. The Dashboard lists which ones registered
              and which did not.
            </dd>
          </div>
          <div>
            <dt className="font-medium">Glasses mode never checks</dt>
            <dd className="text-[var(--fg-muted)]">
              Checks are skipped during breaks, while the timer is paused, and while you are away
              from the machine. If the camera is denied or in use by another app, the Dashboard says
              so and the timer carries on regardless.
            </dd>
          </div>
        </dl>
      </Card>

      <Card>
        <CardHeader title="Licence" description="MIT. Inter is under the SIL Open Font License." />
        <div className="flex items-center gap-2 px-5 pb-5 text-[13px] text-[var(--fg-muted)]">
          <Package className="h-4 w-4" aria-hidden />
          Built as a self-contained project — the sounds and icons are generated by scripts in the
          repository rather than downloaded.
        </div>
      </Card>
    </div>
  )
}
