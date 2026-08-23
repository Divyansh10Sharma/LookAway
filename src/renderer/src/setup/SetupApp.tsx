/**
 * The first-run wizard.
 *
 * Part of the removable unit: `src/renderer/src/setup/` goes with
 * `src/main/setup/setupModule.ts`, and removing either — or both — must leave a
 * working app (SPEC.md §9).
 *
 * Five steps, a step indicator, back and next, and a skip that is always
 * available and never hidden. Every choice writes straight through to settings
 * as it is made, so the preview surfaces show the real thing and closing the
 * window half-way keeps what was decided so far.
 */

import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react'
import type { Settings } from '@shared/schema/settings'
import { ipc } from '@renderer/lib/ipc'
import { cn } from '@renderer/lib/cn'
import { useSettings } from '@renderer/hooks/useSettings'
import { useTheme } from '@renderer/hooks/useTheme'
import { useSettingWriter } from '@renderer/hooks/useSettingWriter'
import { Button } from '@renderer/components/ui'
import { WelcomeStep } from './steps/WelcomeStep'
import { RhythmStep } from './steps/RhythmStep'
import { GlassesStep } from './steps/GlassesStep'
import { PreferencesStep } from './steps/PreferencesStep'
import { DoneStep } from './steps/DoneStep'

const STEPS = ['Welcome', 'Rhythm', 'Glasses', 'Preferences', 'Done'] as const

export function SetupApp(): React.JSX.Element {
  const settings = useSettings()
  const { write } = useSettingWriter()
  const [step, setStep] = useState(0)

  useTheme(settings?.theme, settings?.accent)

  const back = useCallback(() => setStep((current) => Math.max(0, current - 1)), [])
  const next = useCallback(() => setStep((current) => Math.min(STEPS.length - 1, current + 1)), [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') void ipc.setup.skip()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!settings) {
    return (
      <div className="grid h-full place-items-center text-sm text-[var(--fg-muted)]">
        Starting up…
      </div>
    )
  }

  const isLast = step === STEPS.length - 1

  return (
    <div className="flex h-full flex-col bg-[var(--bg)]">
      <TitleBar />

      <div className="flex-1 overflow-y-auto px-10 pb-4">
        <StepBody step={step} settings={settings} write={write} />
      </div>

      <footer className="flex items-center justify-between gap-4 border-t border-[var(--border)] px-10 py-4">
        <StepDots current={step} />

        <div className="flex items-center gap-2">
          {isLast ? null : (
            <Button variant="ghost" size="sm" onClick={() => void ipc.setup.skip()}>
              Skip setup
            </Button>
          )}
          {step > 0 ? (
            <Button icon={<ArrowLeft className="h-4 w-4" />} onClick={back}>
              Back
            </Button>
          ) : null}
          {isLast ? (
            <Button
              variant="primary"
              icon={<Check className="h-4 w-4" />}
              onClick={() => void ipc.setup.complete()}
            >
              Start protecting my eyes
            </Button>
          ) : (
            <Button variant="primary" icon={<ArrowRight className="h-4 w-4" />} onClick={next}>
              Next
            </Button>
          )}
        </div>
      </footer>
    </div>
  )
}

interface StepBodyProps {
  readonly step: number
  readonly settings: Settings
  readonly write: ReturnType<typeof useSettingWriter>['write']
}

function StepBody({ step, settings, write }: StepBodyProps): React.JSX.Element {
  switch (step) {
    case 0:
      return <WelcomeStep />
    case 1:
      return <RhythmStep settings={settings} write={write} />
    case 2:
      return <GlassesStep settings={settings} write={write} />
    case 3:
      return <PreferencesStep settings={settings} write={write} />
    default:
      return <DoneStep settings={settings} />
  }
}

/** A frameless window needs somewhere to drag it by, and a way out. */
function TitleBar(): React.JSX.Element {
  return (
    <header
      className="flex h-11 shrink-0 items-center justify-between px-3"
      style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
    >
      <span className="pl-2 text-[12px] font-medium text-[var(--fg-subtle)]">
        Setting up LookAway
      </span>
      <button
        type="button"
        aria-label="Close setup"
        onClick={() => void ipc.setup.skip()}
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        className={cn(
          'grid h-7 w-7 place-items-center rounded-lg text-[var(--fg-subtle)]',
          'transition-colors duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--fg)]',
        )}
      >
        <X className="h-4 w-4" />
      </button>
    </header>
  )
}

function StepDots({ current }: { current: number }): React.JSX.Element {
  return (
    <ol className="flex items-center gap-2" aria-label={`Step ${current + 1} of ${STEPS.length}`}>
      {STEPS.map((label, index) => (
        <li key={label} className="flex items-center gap-2">
          <span
            aria-current={index === current ? 'step' : undefined}
            title={label}
            className={cn(
              'h-1.5 rounded-full transition-all duration-200',
              index === current
                ? 'w-6 bg-[var(--accent)]'
                : index < current
                  ? 'w-1.5 bg-[var(--accent)]/50'
                  : 'w-1.5 bg-[var(--track)]',
            )}
          />
        </li>
      ))}
    </ol>
  )
}
