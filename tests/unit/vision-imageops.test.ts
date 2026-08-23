/**
 * The pixel-level operators, checked against images whose correct answer can
 * be worked out by hand.
 */

import { describe, expect, it } from 'vitest'
import {
  clampRect,
  cropGray,
  edgeDensity,
  gaussianBlur3,
  horizontalEdgeEnergy,
  longestHorizontalRun,
  meanAndDeviation,
  sobel,
  specularHighlightRatio,
  toGrayscale,
  zeroImage,
  type RgbaImage,
} from '@vision/imageOps'
import {
  makeHorizontalLineImage,
  makeSolidImage,
  makeVerticalLineImage,
} from '../fixtures/syntheticFace'

function rgba(
  width: number,
  height: number,
  pixels: ReadonlyArray<[number, number, number]>,
): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4)
  pixels.forEach(([r, g, b], index) => {
    data[index * 4] = r
    data[index * 4 + 1] = g
    data[index * 4 + 2] = b
    data[index * 4 + 3] = 255
  })
  return { width, height, data }
}

describe('toGrayscale', () => {
  it('uses Rec. 601 luma weights', () => {
    const image = rgba(3, 1, [
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
    ])
    const gray = toGrayscale(image)

    expect(gray.data[0]).toBeCloseTo(76.245, 2)
    expect(gray.data[1]).toBeCloseTo(149.685, 2)
    expect(gray.data[2]).toBeCloseTo(29.07, 2)
  })

  it('leaves a neutral grey unchanged', () => {
    const gray = toGrayscale(rgba(1, 1, [[128, 128, 128]]))
    expect(gray.data[0]).toBeCloseTo(128, 3)
  })

  it('keeps the dimensions', () => {
    const gray = toGrayscale(makeSolidImage(7, 5, 100))
    expect(gray.width).toBe(7)
    expect(gray.height).toBe(5)
    expect(gray.data).toHaveLength(35)
  })
})

describe('clampRect', () => {
  it.each([
    ['inside', { x: 2, y: 2, width: 4, height: 4 }, { x: 2, y: 2, width: 4, height: 4 }],
    ['off the left', { x: -5, y: 0, width: 4, height: 4 }, { x: 0, y: 0, width: 4, height: 4 }],
    ['past the right', { x: 8, y: 0, width: 8, height: 4 }, { x: 8, y: 0, width: 2, height: 4 }],
    [
      'entirely outside',
      { x: 20, y: 20, width: 4, height: 4 },
      { x: 10, y: 10, width: 0, height: 0 },
    ],
  ])('clamps a rect %s', (_label, input, expected) => {
    expect(clampRect(input, 10, 10)).toEqual(expected)
  })
})

describe('cropGray', () => {
  it('copies the requested window', () => {
    const gray = toGrayscale(
      rgba(3, 2, [
        [10, 10, 10],
        [20, 20, 20],
        [30, 30, 30],
        [40, 40, 40],
        [50, 50, 50],
        [60, 60, 60],
      ]),
    )

    const crop = cropGray(gray, { x: 1, y: 0, width: 2, height: 2 })

    expect(crop.width).toBe(2)
    expect(crop.height).toBe(2)
    expect(Array.from(crop.data).map(Math.round)).toEqual([20, 30, 50, 60])
  })

  it('returns an empty image for a rect entirely off-frame', () => {
    const gray = toGrayscale(makeSolidImage(10, 10, 100))
    const crop = cropGray(gray, { x: 50, y: 50, width: 5, height: 5 })
    expect(crop.data).toHaveLength(0)
  })
})

describe('gaussianBlur3', () => {
  it('leaves a flat field flat', () => {
    const gray = toGrayscale(makeSolidImage(8, 8, 120))
    const blurred = gaussianBlur3(gray)
    for (const value of blurred.data) expect(value).toBeCloseTo(120, 3)
  })

  it('softens a single bright pixel without moving its peak', () => {
    const data = new Uint8ClampedArray(5 * 5 * 4)
    for (let i = 3; i < data.length; i += 4) data[i] = 255
    const centre = (2 * 5 + 2) * 4
    data[centre] = 255
    data[centre + 1] = 255
    data[centre + 2] = 255

    const blurred = gaussianBlur3(toGrayscale({ width: 5, height: 5, data }))

    const peak = blurred.data[2 * 5 + 2] ?? 0
    const neighbour = blurred.data[2 * 5 + 1] ?? 0
    expect(peak).toBeGreaterThan(neighbour)
    expect(peak).toBeLessThan(255)
    expect(neighbour).toBeGreaterThan(0)
  })

  it('passes tiny images through untouched', () => {
    const gray = toGrayscale(makeSolidImage(2, 2, 50))
    expect(Array.from(gaussianBlur3(gray).data)).toEqual(Array.from(gray.data))
  })
})

describe('sobel', () => {
  it('finds no edges in a flat field', () => {
    const edges = sobel(toGrayscale(makeSolidImage(10, 10, 100)))
    expect(Math.max(...edges.magnitude)).toBe(0)
  })

  it('responds to a horizontal line with a vertical gradient', () => {
    const edges = sobel(toGrayscale(makeHorizontalLineImage(20, 20)))
    const strongest = Math.max(...edges.magnitude)
    expect(strongest).toBeGreaterThan(100)

    // A horizontal edge has a gradient pointing up or down: |sin| near 1.
    const index = edges.magnitude.indexOf(strongest)
    expect(Math.abs(Math.sin(edges.angle[index] ?? 0))).toBeGreaterThan(0.9)
  })

  it('responds to a vertical line with a horizontal gradient', () => {
    const edges = sobel(toGrayscale(makeVerticalLineImage(20, 20)))
    const strongest = Math.max(...edges.magnitude)
    const index = edges.magnitude.indexOf(strongest)
    expect(Math.abs(Math.cos(edges.angle[index] ?? 0))).toBeGreaterThan(0.9)
  })

  it('leaves the border at zero', () => {
    const edges = sobel(toGrayscale(makeHorizontalLineImage(20, 20)))
    for (let x = 0; x < 20; x += 1) {
      expect(edges.magnitude[x]).toBe(0)
      expect(edges.magnitude[19 * 20 + x]).toBe(0)
    }
  })
})

describe('edgeDensity', () => {
  it('is zero for a flat field', () => {
    expect(edgeDensity(sobel(toGrayscale(makeSolidImage(20, 20, 100))))).toBe(0)
  })

  it('rises with the number of edges', () => {
    const oneLine = edgeDensity(sobel(toGrayscale(makeHorizontalLineImage(40, 40))))

    const manyLines = makeSolidImage(40, 40, 200)
    for (let y = 4; y < 36; y += 4) {
      for (let x = 0; x < 40; x += 1) {
        const index = (y * 40 + x) * 4
        manyLines.data[index] = 20
        manyLines.data[index + 1] = 20
        manyLines.data[index + 2] = 20
      }
    }

    expect(edgeDensity(sobel(toGrayscale(manyLines)))).toBeGreaterThan(oneLine)
  })
})

describe('horizontalEdgeEnergy', () => {
  it('is near one for a purely horizontal edge', () => {
    const energy = horizontalEdgeEnergy(sobel(toGrayscale(makeHorizontalLineImage(30, 30))))
    expect(energy).toBeGreaterThan(0.9)
  })

  it('is near zero for a purely vertical edge', () => {
    const energy = horizontalEdgeEnergy(sobel(toGrayscale(makeVerticalLineImage(30, 30))))
    expect(energy).toBeLessThan(0.1)
  })

  it('is zero when there are no edges at all', () => {
    expect(horizontalEdgeEnergy(sobel(toGrayscale(makeSolidImage(20, 20, 100))))).toBe(0)
  })
})

describe('longestHorizontalRun', () => {
  it('reports a line spanning the image as nearly the full width', () => {
    const run = longestHorizontalRun(sobel(toGrayscale(makeHorizontalLineImage(40, 20))))
    // The border column is excluded by Sobel, so the run is width − 2.
    expect(run).toBeGreaterThan(0.9)
  })

  it('is small for a short dash, at the same edge density', () => {
    const dashed = makeSolidImage(40, 20, 200)
    for (let x = 4; x < 12; x += 1) {
      const index = (10 * 40 + x) * 4
      dashed.data[index] = 20
      dashed.data[index + 1] = 20
      dashed.data[index + 2] = 20
    }

    expect(longestHorizontalRun(sobel(toGrayscale(dashed)))).toBeLessThan(0.4)
  })

  it('ignores a vertical line, however long', () => {
    expect(longestHorizontalRun(sobel(toGrayscale(makeVerticalLineImage(40, 40))))).toBeLessThan(
      0.1,
    )
  })
})

describe('specularHighlightRatio', () => {
  it('is zero for a flat field, however bright', () => {
    expect(specularHighlightRatio(toGrayscale(makeSolidImage(20, 20, 250)))).toBe(0)
  })

  it('finds a small very bright spot', () => {
    const image = makeSolidImage(30, 30, 90)
    for (let y = 14; y < 17; y += 1) {
      for (let x = 14; x < 17; x += 1) {
        const index = (y * 30 + x) * 4
        image.data[index] = 255
        image.data[index + 1] = 255
        image.data[index + 2] = 255
      }
    }

    const ratio = specularHighlightRatio(toGrayscale(image))
    expect(ratio).toBeGreaterThan(0)
    expect(ratio).toBeLessThan(0.05)
  })

  it('does not count a merely bright region as a highlight', () => {
    const image = makeSolidImage(30, 30, 100)
    for (let y = 0; y < 15; y += 1) {
      for (let x = 0; x < 30; x += 1) {
        const index = (y * 30 + x) * 4
        image.data[index] = 150
        image.data[index + 1] = 150
        image.data[index + 2] = 150
      }
    }

    // Half the image is brighter, but nothing is near white.
    expect(specularHighlightRatio(toGrayscale(image))).toBe(0)
  })
})

describe('meanAndDeviation', () => {
  it('computes both', () => {
    const { mean, deviation } = meanAndDeviation([2, 4, 4, 4, 5, 5, 7, 9])
    expect(mean).toBe(5)
    expect(deviation).toBe(2)
  })

  it('handles an empty sample', () => {
    expect(meanAndDeviation([])).toEqual({ mean: 0, deviation: 0 })
  })

  it('reports zero spread for identical values', () => {
    expect(meanAndDeviation([3, 3, 3]).deviation).toBe(0)
  })
})

describe('zeroImage', () => {
  it('wipes every byte', () => {
    const image = makeSolidImage(4, 4, 200)
    expect(image.data.some((byte) => byte !== 0)).toBe(true)

    zeroImage(image)

    expect(image.data.every((byte) => byte === 0)).toBe(true)
  })
})
