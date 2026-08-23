/**
 * Opening the camera, taking a few frames, and shutting it again.
 *
 * The whole design goal is one number: how long the camera hardware indicator
 * stays lit. Everything here serves that, and the ordering is not incidental —
 * the tracks are stopped *before* a single pixel is looked at, so inference
 * time, however long it takes, is not camera-on time (SPEC.md §6).
 *
 * Measured on Windows, the total splits roughly 2000ms inside `getUserMedia`
 * while the driver brings the device up, and ~250ms grabbing frames. Only the
 * second half is ours; the first is the camera taking as long as it takes, and
 * the only way to avoid paying it repeatedly would be to hold the device open
 * between checks — which is precisely what this feature must not do.
 *
 * The sequence is:
 *
 *   1. open the stream
 *   2. wait for the first frame to actually exist
 *   3. throw away two frames while the sensor auto-exposes
 *   4. grab up to three frames, ~120ms apart
 *   5. stop every track and drop the stream        ← camera goes dark here
 *   6. hand the pixels to the worker
 */

/**
 * Frames discarded while the sensor settles on an exposure.
 *
 * One, not several. On Windows `getUserMedia` does not resolve until the driver
 * has the device running, so by the time the first frame arrives the sensor has
 * already auto-exposed; a longer warm-up would be time with the camera on and
 * nothing to show for it.
 */
const WARMUP_FRAMES = 1
const WARMUP_DELAY_MS = 50
/** Frames kept for inference. */
const CAPTURE_FRAMES = 3
/** Spacing between kept frames, so one blink cannot spoil all three. */
const FRAME_INTERVAL_MS = 100
/** Giving up on a camera that never produces a frame. */
const METADATA_TIMEOUT_MS = 3000

export interface CaptureOutcome {
  readonly frames: ImageData[]
  /**
   * Open to close: how long the camera's indicator light is lit. This is the
   * number that matters to the user, and the one reported.
   */
  readonly cameraOnMs: number
  /**
   * The part spent inside `getUserMedia`, waiting for the driver to bring the
   * device up. Not something an application can shorten — on Windows it is
   * around two seconds, and it dominates the total.
   */
  readonly openMs: number
  /** The part spent actually grabbing frames, which is what this file controls. */
  readonly grabMs: number
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Resolves once the video element has a frame to give, or rejects on timeout. */
function waitForFirstFrame(video: HTMLVideoElement): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup()
      reject(new DOMException('The camera produced no frames', 'AbortError'))
    }, METADATA_TIMEOUT_MS)

    const done = (): void => {
      cleanup()
      resolve()
    }

    function cleanup(): void {
      clearTimeout(timer)
      video.removeEventListener('loadeddata', done)
    }

    if (video.readyState >= 2) {
      done()
      return
    }
    video.addEventListener('loadeddata', done, { once: true })
  })
}

/**
 * Runs one capture.
 *
 * Throws a `DOMException` with the standard `getUserMedia` error names, which
 * the main process maps onto the reason shown in the dashboard.
 */
export async function captureFrames(deviceId: string | null): Promise<CaptureOutcome> {
  const constraints: MediaStreamConstraints = {
    video: {
      width: { ideal: 640 },
      height: { ideal: 480 },
      frameRate: { ideal: 15 },
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    },
    audio: false,
  }

  const openedAt = performance.now()
  const stream = await navigator.mediaDevices.getUserMedia(constraints)

  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.srcObject = stream

  const frames: ImageData[] = []
  let cameraOnMs = 0
  let openMs = 0

  try {
    await video.play()
    await waitForFirstFrame(video)
    openMs = performance.now() - openedAt

    const width = video.videoWidth || 640
    const height = video.videoHeight || 480
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new DOMException('No 2D context available', 'NotSupportedError')

    // The very first frame off a webcam is sometimes still black.
    for (let i = 0; i < WARMUP_FRAMES; i += 1) {
      await wait(WARMUP_DELAY_MS)
      context.drawImage(video, 0, 0, width, height)
    }

    for (let i = 0; i < CAPTURE_FRAMES; i += 1) {
      if (i > 0) await wait(FRAME_INTERVAL_MS)
      context.drawImage(video, 0, 0, width, height)
      frames.push(context.getImageData(0, 0, width, height))
    }
  } finally {
    // Everything above is inside a try so that a failure part-way still closes
    // the camera. This is the line that matters most in the file.
    for (const track of stream.getTracks()) track.stop()
    video.srcObject = null
    cameraOnMs = performance.now() - openedAt
  }

  return { frames, cameraOnMs, openMs, grabMs: cameraOnMs - openMs }
}

/** Overwrites the pixels of every frame. Called the moment inference is done. */
export function zeroFrames(frames: readonly ImageData[]): void {
  for (const frame of frames) frame.data.fill(0)
}

/** The cameras the user could choose between. */
export async function listCameras(): Promise<Array<{ deviceId: string; label: string }>> {
  const devices = await navigator.mediaDevices.enumerateDevices()
  return devices
    .filter((device) => device.kind === 'videoinput')
    .map((device, index) => ({
      deviceId: device.deviceId,
      // Labels are empty until permission has been granted at least once.
      label: device.label || `Camera ${index + 1}`,
    }))
}
