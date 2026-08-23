/**
 * Turning face landmarks into the three regions the heuristic measures.
 *
 * Cropping in landmark space rather than pixel space is what makes the
 * measurements comparable between frames: the regions follow the face as it
 * moves nearer, further, or tilts, so a feature vector taken at arm's length
 * means the same thing as one taken leaning in (SPEC.md §6).
 *
 * The landmark *provider* is an interface, not an import. MediaPipe needs a
 * DOM and a WASM runtime; keeping it behind this boundary is what lets every
 * function below be tested in Node against hand-written landmarks.
 */

import type { Rect, RgbaImage } from './imageOps'

/** A normalised landmark: 0–1 across the image, origin top-left. */
export interface Landmark {
  readonly x: number
  readonly y: number
  readonly z?: number
}

/** Whatever can find a face. Implemented by MediaPipe in the camera window. */
export interface FaceLandmarkProvider {
  init(): Promise<void>
  /** The landmarks of the most prominent face, or null if there is none. */
  detect(image: RgbaImage): Promise<readonly Landmark[] | null>
  dispose(): void
}

/**
 * Indices into MediaPipe's 478-point face mesh.
 *
 * Named rather than inlined because the numbers are meaningless on sight, and
 * a wrong one produces a plausible-looking crop of the wrong part of the face.
 */
export const FACE_MESH = {
  /** Inner corners of each eye, either side of the nose bridge. */
  leftInnerCanthus: 133,
  rightInnerCanthus: 362,
  /** Outer corners. */
  leftOuterCanthus: 33,
  rightOuterCanthus: 263,
  /** Upper and lower lids, for eye height. */
  leftUpperLid: 159,
  leftLowerLid: 145,
  rightUpperLid: 386,
  rightLowerLid: 374,
  /** Brow centres, so the crop reaches above the eye. */
  leftBrow: 105,
  rightBrow: 334,
  /** The bridge of the nose, between the eyes. */
  noseBridge: 168,
  noseTip: 4,
} as const

/** The three regions the feature vector is measured over. */
export interface FaceRegions {
  readonly leftEye: Rect
  readonly rightEye: Rect
  readonly noseBridge: Rect
  /** Distance between the outer eye corners, in pixels. The face's scale. */
  readonly eyeSpanPx: number
}

function at(landmarks: readonly Landmark[], index: number): Landmark | null {
  return landmarks[index] ?? null
}

/** A rectangle around a set of points, padded by a fraction of the eye span. */
function boxAround(
  points: readonly Landmark[],
  width: number,
  height: number,
  padX: number,
  padY: number,
): Rect {
  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY

  for (const point of points) {
    const x = point.x * width
    const y = point.y * height
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }

  return {
    x: minX - padX,
    y: minY - padY,
    width: maxX - minX + padX * 2,
    height: maxY - minY + padY * 2,
  }
}

/**
 * The eye and nose-bridge crops for one face.
 *
 * Returns null when the landmarks are missing or the face is too small to
 * measure — a face fifteen pixels across carries no usable evidence either way,
 * and guessing from it would be worse than saying nothing.
 */
export function faceRegions(
  landmarks: readonly Landmark[],
  imageWidth: number,
  imageHeight: number,
  minimumEyeSpanPx = 40,
): FaceRegions | null {
  const leftOuter = at(landmarks, FACE_MESH.leftOuterCanthus)
  const rightOuter = at(landmarks, FACE_MESH.rightOuterCanthus)
  const leftInner = at(landmarks, FACE_MESH.leftInnerCanthus)
  const rightInner = at(landmarks, FACE_MESH.rightInnerCanthus)
  const leftBrow = at(landmarks, FACE_MESH.leftBrow)
  const rightBrow = at(landmarks, FACE_MESH.rightBrow)
  const bridge = at(landmarks, FACE_MESH.noseBridge)

  if (
    !leftOuter ||
    !rightOuter ||
    !leftInner ||
    !rightInner ||
    !leftBrow ||
    !rightBrow ||
    !bridge
  ) {
    return null
  }

  const eyeSpanPx = Math.hypot(
    (rightOuter.x - leftOuter.x) * imageWidth,
    (rightOuter.y - leftOuter.y) * imageHeight,
  )
  if (!Number.isFinite(eyeSpanPx) || eyeSpanPx < minimumEyeSpanPx) return null

  // Padding is a fraction of the face's own scale, so the crops cover the same
  // anatomy whatever the distance to the camera.
  const padX = eyeSpanPx * 0.06
  const padY = eyeSpanPx * 0.05

  return {
    leftEye: boxAround([leftOuter, leftInner, leftBrow], imageWidth, imageHeight, padX, padY),
    rightEye: boxAround([rightOuter, rightInner, rightBrow], imageWidth, imageHeight, padX, padY),
    // The bridge crop is deliberately wide and short: it is looking for the bar
    // between two lenses, which is a horizontal line and nothing else.
    noseBridge: boxAround(
      [leftInner, rightInner, bridge],
      imageWidth,
      imageHeight,
      padX * 0.5,
      padY * 1.6,
    ),
    eyeSpanPx,
  }
}
