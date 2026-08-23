/**
 * Synthetic frames, for testing the vision maths without a camera.
 *
 * These are not photographs and are not pretending to be. They reproduce the
 * *structure* the heuristic actually measures — a long horizontal bar across
 * the nose bridge, rims around the eyes, bright specular dots — over a base of
 * skin-toned gradient and noise. That is enough to prove the feature
 * extractors respond to what they claim to and stay quiet otherwise, which is
 * what a unit test can honestly establish (SPEC.md §6).
 *
 * Whether the heuristic works on real faces is a question for the calibration
 * flow and a real camera, not for this file.
 */

import type { Landmark } from '@vision/landmarks'
import { FACE_MESH } from '@vision/landmarks'
import type { RgbaImage } from '@vision/imageOps'

export const FRAME_WIDTH = 320
export const FRAME_HEIGHT = 240

/** A deterministic generator, so a failing test fails the same way twice. */
function makeRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 0x1_0000_0000
  }
}

class Canvas {
  readonly data: Uint8ClampedArray

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.data = new Uint8ClampedArray(width * height * 4)
  }

  set(x: number, y: number, value: number): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return
    const index = (Math.round(y) * this.width + Math.round(x)) * 4
    this.data[index] = value
    this.data[index + 1] = value
    this.data[index + 2] = value
    this.data[index + 3] = 255
  }

  get(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0
    return this.data[(Math.round(y) * this.width + Math.round(x)) * 4] ?? 0
  }

  /** A filled rectangle. */
  rect(x: number, y: number, width: number, height: number, value: number): void {
    for (let row = 0; row < height; row += 1) {
      for (let column = 0; column < width; column += 1) {
        this.set(x + column, y + row, value)
      }
    }
  }

  /** An unfilled ellipse outline, `thickness` pixels wide. */
  ellipse(cx: number, cy: number, rx: number, ry: number, value: number, thickness = 2): void {
    for (let angle = 0; angle < Math.PI * 2; angle += 0.01) {
      for (let t = 0; t < thickness; t += 0.5) {
        this.set(cx + Math.cos(angle) * (rx + t), cy + Math.sin(angle) * (ry + t), value)
      }
    }
  }

  /** A filled disc, used for specular highlights. */
  disc(cx: number, cy: number, radius: number, value: number): void {
    for (let y = -radius; y <= radius; y += 1) {
      for (let x = -radius; x <= radius; x += 1) {
        if (x * x + y * y <= radius * radius) this.set(cx + x, cy + y, value)
      }
    }
  }

  toImage(): RgbaImage {
    return { width: this.width, height: this.height, data: this.data }
  }
}

export interface FaceOptions {
  /** Draw a pair of spectacles over the eyes and nose bridge. */
  readonly glasses?: boolean
  /** Rimless: lenses and bridge, but no rims around the eyes. */
  readonly rimless?: boolean
  /** How much sensor noise to add, 0–40. */
  readonly noise?: number
  readonly seed?: number
  /** A busy background, to check the crops are not picking up the room. */
  readonly busyBackground?: boolean
}

/**
 * Draws a face-like frame.
 *
 * The layout matches `faceLandmarks()` below, so the regions the detector crops
 * land on the features drawn here.
 */
export function makeFaceFrame(options: FaceOptions = {}): RgbaImage {
  const { glasses = false, rimless = false, noise = 8, seed = 1, busyBackground = false } = options
  const random = makeRandom(seed)
  const canvas = new Canvas(FRAME_WIDTH, FRAME_HEIGHT)

  // Background, then a soft oval of "skin" with a vertical brightness gradient.
  canvas.rect(0, 0, FRAME_WIDTH, FRAME_HEIGHT, busyBackground ? 70 : 48)

  if (busyBackground) {
    // Vertical stripes: plenty of edges, but none of them horizontal.
    for (let x = 0; x < FRAME_WIDTH; x += 9) {
      canvas.rect(x, 0, 3, FRAME_HEIGHT, 120)
    }
  }

  const faceCx = FRAME_WIDTH / 2
  const faceCy = FRAME_HEIGHT / 2
  for (let y = 0; y < FRAME_HEIGHT; y += 1) {
    for (let x = 0; x < FRAME_WIDTH; x += 1) {
      const nx = (x - faceCx) / 92
      const ny = (y - faceCy) / 112
      if (nx * nx + ny * ny <= 1) {
        canvas.set(x, y, 150 + (y - faceCy) * 0.12)
      }
    }
  }

  const eyeY = FRAME_HEIGHT * 0.44
  const leftEyeX = FRAME_WIDTH * 0.38
  const rightEyeX = FRAME_WIDTH * 0.62

  // Brows: soft, curved, and darker than skin — the thing most likely to be
  // mistaken for a frame, which is exactly why they are here.
  for (let side = 0; side < 2; side += 1) {
    const cx = side === 0 ? leftEyeX : rightEyeX
    for (let x = -20; x <= 20; x += 1) {
      const y = eyeY - 17 - Math.cos(x / 22) * 4
      for (let t = 0; t < 3; t += 1) canvas.set(cx + x, y + t, 96)
    }
  }

  // Eyes.
  for (let side = 0; side < 2; side += 1) {
    const cx = side === 0 ? leftEyeX : rightEyeX
    canvas.ellipse(cx, eyeY, 15, 8, 110, 1)
    canvas.disc(cx, eyeY, 5, 60)
  }

  if (glasses) {
    // The bridge: one long, straight, horizontal bar between the lenses. This
    // is the single most distinctive thing about a pair of glasses.
    canvas.rect(leftEyeX + 14, eyeY - 5, rightEyeX - leftEyeX - 28, 3, 30)

    if (!rimless) {
      // Rims, and the top bar running the full width of both lenses.
      for (let side = 0; side < 2; side += 1) {
        const cx = side === 0 ? leftEyeX : rightEyeX
        canvas.ellipse(cx, eyeY, 24, 15, 30, 2)
        canvas.rect(cx - 24, eyeY - 16, 48, 3, 30)
      }
    }

    // Temple arms, heading off towards the ears.
    canvas.rect(leftEyeX - 46, eyeY - 14, 22, 2, 40)
    canvas.rect(rightEyeX + 24, eyeY - 14, 22, 2, 40)

    // Specular highlights: small, very bright, on the lenses.
    canvas.disc(leftEyeX - 8, eyeY - 5, 3, 252)
    canvas.disc(rightEyeX + 7, eyeY - 4, 3, 250)
  }

  if (noise > 0) {
    for (let i = 0; i < canvas.data.length; i += 4) {
      const jitter = (random() - 0.5) * noise
      canvas.data[i] = (canvas.data[i] ?? 0) + jitter
      canvas.data[i + 1] = (canvas.data[i + 1] ?? 0) + jitter
      canvas.data[i + 2] = (canvas.data[i + 2] ?? 0) + jitter
    }
  }

  return canvas.toImage()
}

/**
 * Landmarks matching the drawn face.
 *
 * Only the indices `faceRegions` reads are populated; the rest of the 478-point
 * mesh is filled with the face centre, which is what MediaPipe would return for
 * a point this synthetic face does not have.
 */
export function faceLandmarks(scale = 1): Landmark[] {
  const centre = { x: 0.5, y: 0.5 }
  const landmarks: Landmark[] = new Array(478).fill(centre)

  const eyeY = 0.44
  const halfSpan = 0.12 * scale
  const leftX = 0.5 - halfSpan
  const rightX = 0.5 + halfSpan

  landmarks[FACE_MESH.leftOuterCanthus] = { x: leftX - 0.05 * scale, y: eyeY }
  landmarks[FACE_MESH.rightOuterCanthus] = { x: rightX + 0.05 * scale, y: eyeY }
  landmarks[FACE_MESH.leftInnerCanthus] = { x: leftX + 0.045 * scale, y: eyeY }
  landmarks[FACE_MESH.rightInnerCanthus] = { x: rightX - 0.045 * scale, y: eyeY }
  landmarks[FACE_MESH.leftUpperLid] = { x: leftX, y: eyeY - 0.03 * scale }
  landmarks[FACE_MESH.leftLowerLid] = { x: leftX, y: eyeY + 0.03 * scale }
  landmarks[FACE_MESH.rightUpperLid] = { x: rightX, y: eyeY - 0.03 * scale }
  landmarks[FACE_MESH.rightLowerLid] = { x: rightX, y: eyeY + 0.03 * scale }
  landmarks[FACE_MESH.leftBrow] = { x: leftX, y: eyeY - 0.075 * scale }
  landmarks[FACE_MESH.rightBrow] = { x: rightX, y: eyeY - 0.075 * scale }
  landmarks[FACE_MESH.noseBridge] = { x: 0.5, y: eyeY - 0.01 }
  landmarks[FACE_MESH.noseTip] = { x: 0.5, y: eyeY + 0.12 }

  return landmarks
}

/** A flat grey frame with no face in it. */
export function makeBlankFrame(value = 90): RgbaImage {
  const canvas = new Canvas(FRAME_WIDTH, FRAME_HEIGHT)
  canvas.rect(0, 0, FRAME_WIDTH, FRAME_HEIGHT, value)
  return canvas.toImage()
}

/** A small solid-colour image, for the pixel-level operator tests. */
export function makeSolidImage(width: number, height: number, value: number): RgbaImage {
  const canvas = new Canvas(width, height)
  canvas.rect(0, 0, width, height, value)
  return canvas.toImage()
}

/** A dark horizontal line across a light field. */
export function makeHorizontalLineImage(width: number, height: number): RgbaImage {
  const canvas = new Canvas(width, height)
  canvas.rect(0, 0, width, height, 200)
  canvas.rect(0, Math.floor(height / 2), width, 2, 20)
  return canvas.toImage()
}

/** A dark vertical line down a light field. */
export function makeVerticalLineImage(width: number, height: number): RgbaImage {
  const canvas = new Canvas(width, height)
  canvas.rect(0, 0, width, height, 200)
  canvas.rect(Math.floor(width / 2), 0, 2, height, 20)
  return canvas.toImage()
}
