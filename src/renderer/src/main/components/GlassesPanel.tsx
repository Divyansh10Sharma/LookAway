/**
 * The glasses-mode status chip, camera picker, and calibration.
 *
 * The status is a chip and nothing more: a camera that is denied, missing, or
 * in use by something else must never produce a dialog or interrupt anything
 * (SPEC.md §6). It says what happened and what to do about it, quietly.
 *
 * Calibration lives here as well as in the setup wizard, because it is the
 * thing most worth re-running — new glasses, a new desk, different light.
 */

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Camera, Check, CircleDot, Clock, Loader2 } from 'lucide-react'
import { CALIBRATION_TARGET_PER_CLASS } from '@vision/calibration'
import type { Settings } from '@shared/schema/settings'
import type {
  CalibrationOutcome,
  CalibrationProgress,
  CameraDevice,
  GlassesStatus,
  GlassesUnavailableReason,
} from '@shared/types/glasses'
import { ipc } from '@renderer/lib/ipc'
import { Badge, Button, Card, CardHeader, Select, SettingRow } from '@renderer/components/ui'
import type { BadgeTone } from '@renderer/components/ui'

/** What each failure means, and what the user can do about it. */
const REASONS: Record<GlassesUnavailableReason, string> = {
  disabled: 'Glasses mode is off.',
  'permission-denied':
    'The camera is blocked. Allow camera access for LookAway in your system privacy settings.',
  'no-camera': 'No camera was found. Plug one in, or pick a different one below.',
  'camera-busy': 'Another app is using the camera. LookAway will try again at the next check.',
  'model-unavailable':
    'The face-detection model is not installed. Run “npm run fetch-model” in the project folder.',
  'unknown-error': 'Something went wrong opening the camera. LookAway will try again.',
}

function statusChip(status: GlassesStatus): { tone: BadgeTone; label: string; icon: JSX.Element } {
  switch (status.kind) {
    case 'checking':
      return {
        tone: 'accent',
        label: 'Checking',
        icon: <Loader2 className="h-3 w-3 animate-spin" aria-hidden />,
      }
    case 'unavailable':
      return {
        tone: 'warning',
        label: 'Unavailable',
        icon: <AlertTriangle className="h-3 w-3" aria-hidden />,
      }
    case 'snoozed':
      return { tone: 'neutral', label: 'Snoozed', icon: <Clock className="h-3 w-3" aria-hidden /> }
    case 'ok':
      return { tone: 'success', label: 'Working', icon: <Check className="h-3 w-3" aria-hidden /> }
    case 'idle':
      return {
        tone: 'neutral',
        label: status.enabled ? 'Waiting' : 'Off',
        icon: <CircleDot className="h-3 w-3" aria-hidden />,
      }
  }
}

/** The last verdict, in words. */
function describeLast(status: GlassesStatus): string {
  if (!status.lastResult) return 'No check has run yet.'
  const { wearing, cameraOnMs } = status.lastResult
  const camera = `Camera on for ${(cameraOnMs / 1000).toFixed(1)}s.`

  if (wearing === null) return `Last check: no face in frame — nothing was assumed. ${camera}`
  return `Last check: glasses ${wearing ? 'on' : 'off'}. ${camera}`
}

export interface GlassesPanelProps {
  readonly settings: Settings
  readonly write: (path: 'glasses.deviceId', value: string | null) => void
}

export function GlassesPanel({ settings, write }: GlassesPanelProps): React.JSX.Element {
  const [status, setStatus] = useState<GlassesStatus | null>(null)
  const [devices, setDevices] = useState<readonly CameraDevice[]>([])
  const [progress, setProgress] = useState<CalibrationProgress | null>(null)
  const [outcome, setOutcome] = useState<CalibrationOutcome | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    void ipc.glasses.getStatus().then((next) => {
      if (!cancelled) setStatus(next)
    })
    const unsubscribe = ipc.glasses.onStatus((next) => setStatus(next))
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!settings.glasses.enabled) return
    let cancelled = false
    void ipc.glasses.listDevices().then((next) => {
      if (!cancelled) setDevices(next)
    })
    return () => {
      cancelled = true
    }
  }, [settings.glasses.enabled])

  const runCheck = useCallback(() => {
    setBusy(true)
    void ipc.glasses.runCheckNow().finally(() => setBusy(false))
  }, [])

  const takeSample = useCallback((wearing: boolean) => {
    setBusy(true)
    setOutcome(null)
    void ipc.glasses
      .submitSample(wearing)
      .then((next) => setProgress(next))
      .finally(() => setBusy(false))
  }, [])

  const finish = useCallback(() => {
    setBusy(true)
    void ipc.glasses
      .finishCalibration()
      .then((next) => {
        setOutcome(next)
        setProgress(null)
      })
      .finally(() => setBusy(false))
  }, [])

  if (!settings.glasses.enabled) return <></>

  const chip = status ? statusChip(status) : null
  const calibration = settings.glasses.calibration
  const enoughSamples =
    progress !== null && progress.wearingSamples >= 4 && progress.notWearingSamples >= 4

  return (
    <Card>
      <CardHeader
        title="Camera and calibration"
        description="What glasses mode is doing right now, and how to teach it your own glasses."
        action={
          chip ? (
            <Badge tone={chip.tone} icon={chip.icon}>
              {chip.label}
            </Badge>
          ) : null
        }
      />

      <SettingRow
        label="Status"
        description={status ? describeLast(status) : 'Loading…'}
        control={
          <Button
            size="sm"
            disabled={busy}
            onClick={runCheck}
            icon={<Camera className="h-4 w-4" />}
          >
            Check now
          </Button>
        }
      >
        {status?.reason ? (
          <p className="flex items-start gap-2 text-[13px] text-[var(--warning)]" role="status">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            {REASONS[status.reason]}
          </p>
        ) : null}
      </SettingRow>

      <SettingRow
        label="Camera"
        description="Which camera to use, if you have more than one."
        htmlFor="glasses-device"
        control={
          <Select
            id="glasses-device"
            label="Camera"
            value={settings.glasses.deviceId ?? ''}
            options={[
              { value: '', label: devices.length === 0 ? 'No camera found' : 'Default camera' },
              ...devices.map((device) => ({ value: device.deviceId, label: device.label })),
            ]}
            onChange={(value) => write('glasses.deviceId', value === '' ? null : value)}
          />
        }
      />

      <SettingRow
        label="Calibration"
        description={
          calibration
            ? `Calibrated, with a ${Math.round(calibration.margin * 100)}% separation between your two sets.`
            : 'Not calibrated. LookAway is using conservative built-in settings and will keep quiet unless it is sure.'
        }
        control={
          progress === null ? (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => {
                setOutcome(null)
                void ipc.glasses.startCalibration().then(setProgress)
              }}
            >
              {calibration ? 'Recalibrate' : 'Calibrate'}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                void ipc.glasses.cancelCalibration()
                setProgress(null)
              }}
            >
              Cancel
            </Button>
          )
        }
      >
        {progress ? (
          <div className="rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--bg-sunken)] p-4">
            <p className="text-[13px] leading-relaxed text-[var(--fg-muted)]">
              Look straight at the camera and take a few samples each way. Aim for{' '}
              {CALIBRATION_TARGET_PER_CLASS} of each; {4} is the minimum.
            </p>

            <div className="mt-3 flex items-center gap-2">
              <Button size="sm" disabled={busy} onClick={() => takeSample(true)}>
                Wearing them ({progress.wearingSamples})
              </Button>
              <Button size="sm" disabled={busy} onClick={() => takeSample(false)}>
                Not wearing them ({progress.notWearingSamples})
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={busy || !enoughSamples}
                onClick={finish}
              >
                Finish
              </Button>
            </div>

            <p className="mt-2 text-[12px] text-[var(--fg-subtle)]">
              Each sample opens the camera for about a second. Only the resulting numbers are stored
              — never the pictures.
            </p>
          </div>
        ) : null}

        {outcome ? (
          <p
            className={`text-[13px] ${outcome.ok ? 'text-[var(--success)]' : 'text-[var(--warning)]'}`}
            role="status"
          >
            {outcome.message}
          </p>
        ) : null}
      </SettingRow>
    </Card>
  )
}
