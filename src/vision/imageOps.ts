/**
 * Pure image operations: crop, grayscale, blur, Sobel, and the measurements the
 * glasses heuristic is built from.
 *
 * Nothing here imports Electron, and nothing references a DOM global. Images
 * are described structurally — a width, a height, and a byte array — which a
 * browser `ImageData` satisfies without being one, so the same functions run
 * against a real camera frame in the renderer and against a synthetic fixture
 * in Node (SPEC.md §6).
 *
 * Everything works on `Float32Array` intensity planes rather than RGBA, because
 * every operation after the first is single-channel and the conversion is done
 * once.
 */

/** Anything shaped like an `ImageData`. */
export interface RgbaImage {
  readonly width: number
  readonly height: number
  readonly data: Uint8ClampedArray
}

/** A single-channel intensity plane, 0–255. */
export interface GrayImage {
  readonly width: number
  readonly height: number
  readonly data: Float32Array
}

/** A rectangle in pixel coordinates. */
export interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** Sobel output: gradient magnitude and direction, per pixel. */
export interface EdgeField {
  readonly width: number
  readonly height: number
  readonly magnitude: Float32Array
  /** Radians, −π to π, measured from the positive x axis. */
  readonly angle: Float32Array
}

/**
 * Rec. 601 luma. The green weighting matters here: eyeglass frames are usually
 * dark against skin, and green carries most of the perceived contrast.
 */
export function toGrayscale(image: RgbaImage): GrayImage {
  const { width, height, data } = image
  const out = new Float32Array(width * height)

  for (let i = 0, p = 0; p < out.length; i += 4, p += 1) {
    out[p] = 0.299 * (data[i] ?? 0) + 0.587 * (data[i + 1] ?? 0) + 0.114 * (data[i + 2] ?? 0)
  }

  return { width, height, data: out }
}

/** Clamps a rectangle so it lies inside an image of `width` × `height`. */
export function clampRect(rect: Rect, width: number, height: number): Rect {
  const x = Math.max(0, Math.min(Math.floor(rect.x), width))
  const y = Math.max(0, Math.min(Math.floor(rect.y), height))
  return {
    x,
    y,
    width: Math.max(0, Math.min(Math.ceil(rect.width), width - x)),
    height: Math.max(0, Math.min(Math.ceil(rect.height), height - y)),
  }
}

/** Copies a rectangle out of an intensity plane. */
export function cropGray(image: GrayImage, rect: Rect): GrayImage {
  const bounds = clampRect(rect, image.width, image.height)
  const out = new Float32Array(bounds.width * bounds.height)

  for (let row = 0; row < bounds.height; row += 1) {
    const source = (bounds.y + row) * image.width + bounds.x
    out.set(image.data.subarray(source, source + bounds.width), row * bounds.width)
  }

  return { width: bounds.width, height: bounds.height, data: out }
}

/**
 * A 3×3 Gaussian, applied separably.
 *
 * Sensor noise produces exactly the kind of short, high-contrast speckle that
 * a Sobel filter reports as an edge, so the blur is what stops noise being
 * counted as spectacle frames. It is deliberately light: too much and the thin
 * wire of a rimless pair disappears with it.
 */
export function gaussianBlur3(image: GrayImage): GrayImage {
  const { width, height, data } = image
  if (width < 3 || height < 3) return { width, height, data: Float32Array.from(data) }

  const kernel = [0.25, 0.5, 0.25]
  const horizontal = new Float32Array(width * height)

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sum = 0
      for (let k = -1; k <= 1; k += 1) {
        const sx = Math.min(width - 1, Math.max(0, x + k))
        sum += (data[y * width + sx] ?? 0) * (kernel[k + 1] ?? 0)
      }
      horizontal[y * width + x] = sum
    }
  }

  const out = new Float32Array(width * height)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sum = 0
      for (let k = -1; k <= 1; k += 1) {
        const sy = Math.min(height - 1, Math.max(0, y + k))
        sum += (horizontal[sy * width + x] ?? 0) * (kernel[k + 1] ?? 0)
      }
      out[y * width + x] = sum
    }
  }

  return { width, height, data: out }
}

/** The 3×3 Sobel operator. Border pixels are left at zero. */
export function sobel(image: GrayImage): EdgeField {
  const { width, height, data } = image
  const magnitude = new Float32Array(width * height)
  const angle = new Float32Array(width * height)

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const tl = data[(y - 1) * width + (x - 1)] ?? 0
      const tc = data[(y - 1) * width + x] ?? 0
      const tr = data[(y - 1) * width + (x + 1)] ?? 0
      const ml = data[y * width + (x - 1)] ?? 0
      const mr = data[y * width + (x + 1)] ?? 0
      const bl = data[(y + 1) * width + (x - 1)] ?? 0
      const bc = data[(y + 1) * width + x] ?? 0
      const br = data[(y + 1) * width + (x + 1)] ?? 0

      const gx = tr + 2 * mr + br - (tl + 2 * ml + bl)
      const gy = bl + 2 * bc + br - (tl + 2 * tc + tr)

      const index = y * width + x
      magnitude[index] = Math.hypot(gx, gy)
      angle[index] = Math.atan2(gy, gx)
    }
  }

  return { width, height, magnitude, angle }
}

/** The fraction of pixels whose gradient exceeds `threshold`. */
export function edgeDensity(edges: EdgeField, threshold = 40): number {
  let count = 0
  for (const value of edges.magnitude) {
    if (value >= threshold) count += 1
  }
  return edges.magnitude.length === 0 ? 0 : count / edges.magnitude.length
}

/**
 * How much of the edge energy runs horizontally.
 *
 * The single most useful signal for spectacles. A frame's top bar, and the
 * bridge between the lenses, are long near-horizontal contours; brows are
 * softer and curved, and skin has almost no oriented structure at all.
 *
 * A Sobel gradient is perpendicular to the edge it sits on, so a *horizontal*
 * edge has a gradient pointing up or down — an angle near ±π/2.
 */
export function horizontalEdgeEnergy(edges: EdgeField, threshold = 40): number {
  let horizontal = 0
  let total = 0

  for (let i = 0; i < edges.magnitude.length; i += 1) {
    const magnitude = edges.magnitude[i] ?? 0
    if (magnitude < threshold) continue
    total += magnitude

    // |sin(angle)| is 1 when the gradient is vertical, i.e. the edge is horizontal.
    horizontal += magnitude * Math.abs(Math.sin(edges.angle[i] ?? 0))
  }

  return total === 0 ? 0 : horizontal / total
}

/**
 * The longest unbroken run of strong horizontal edge pixels found on any row,
 * as a fraction of the region's width.
 *
 * This is what separates a spectacle frame from a busy texture with the same
 * edge density: the frame is *one long line*. A count of edge pixels cannot
 * tell those apart; a run length can.
 */
export function longestHorizontalRun(edges: EdgeField, threshold = 40): number {
  if (edges.width === 0) return 0
  let longest = 0

  for (let y = 0; y < edges.height; y += 1) {
    let run = 0
    for (let x = 0; x < edges.width; x += 1) {
      const index = y * edges.width + x
      const magnitude = edges.magnitude[index] ?? 0
      const horizontalish = Math.abs(Math.sin(edges.angle[index] ?? 0)) > 0.7

      if (magnitude >= threshold && horizontalish) {
        run += 1
        if (run > longest) longest = run
      } else {
        run = 0
      }
    }
  }

  return longest / edges.width
}

/**
 * How many distinct horizontal bands of edge run across a region.
 *
 * `longestHorizontalRun` cannot tell a spectacle frame from an eyebrow: a brow
 * is a shallow curve a few pixels thick, so every row through it contains a
 * long contiguous run, and the measure saturates. Counting *bands* separates
 * them on the thing that actually differs — a bare eye has one long horizontal
 * structure above it, and a pair of glasses adds the top bar and the lower rim.
 *
 * Rows are collapsed into bands so one thick line is counted once. The result
 * is capped and scaled to 0–1 to keep the feature vector uniform.
 */
export function horizontalBandCount(
  edges: EdgeField,
  threshold = 40,
  minRunFraction = 0.45,
  cap = 4,
): number {
  if (edges.width === 0 || edges.height === 0) return 0
  const minimumRun = Math.max(3, Math.floor(edges.width * minRunFraction))

  let bands = 0
  let inBand = false

  for (let y = 0; y < edges.height; y += 1) {
    let run = 0
    let longEnough = false

    for (let x = 0; x < edges.width; x += 1) {
      const index = y * edges.width + x
      const magnitude = edges.magnitude[index] ?? 0
      const horizontalish = Math.abs(Math.sin(edges.angle[index] ?? 0)) > 0.7

      if (magnitude >= threshold && horizontalish) {
        run += 1
        if (run >= minimumRun) {
          longEnough = true
          break
        }
      } else {
        run = 0
      }
    }

    if (longEnough && !inBand) bands += 1
    inBand = longEnough
  }

  return Math.min(bands, cap) / cap
}

/**
 * The fraction of pixels bright enough to be a specular highlight.
 *
 * Lenses catch the light from a screen and throw back small very bright spots
 * that skin does not produce. Measured against the region's own brightness
 * rather than a fixed value, so it survives a dim room and a bright one.
 */
export function specularHighlightRatio(image: GrayImage, sigmas = 2.5): number {
  if (image.data.length === 0) return 0

  const { mean, deviation } = meanAndDeviation(image.data)
  // A flat region has no highlights by definition; without this a uniform grey
  // patch would report every pixel as a highlight.
  if (deviation < 1) return 0

  const cutoff = Math.max(mean + sigmas * deviation, 200)
  let count = 0
  for (const value of image.data) {
    if (value >= cutoff) count += 1
  }

  return count / image.data.length
}

/** Mean and population standard deviation of a sample. */
export function meanAndDeviation(values: ArrayLike<number>): {
  mean: number
  deviation: number
} {
  if (values.length === 0) return { mean: 0, deviation: 0 }

  let sum = 0
  for (let i = 0; i < values.length; i += 1) sum += values[i] ?? 0
  const mean = sum / values.length

  let variance = 0
  for (let i = 0; i < values.length; i += 1) {
    const delta = (values[i] ?? 0) - mean
    variance += delta * delta
  }

  return { mean, deviation: Math.sqrt(variance / values.length) }
}

/**
 * Overwrites an image's bytes with zeroes.
 *
 * Called on every captured frame the moment inference is done. A frame that no
 * longer exists cannot be leaked by a later bug, a crash dump, or a heap
 * snapshot (SPEC.md §6).
 */
export function zeroImage(image: RgbaImage): void {
  image.data.fill(0)
}
