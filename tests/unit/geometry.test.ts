import { describe, expect, it } from 'vitest'
import type { Bounds, DisplayInfo } from '@shared/types/window'
import type { Corner } from '@shared/utils/geometry'
import {
  CORNERS,
  EDGE_INSET_PX,
  SNAP_THRESHOLD_PX,
  clampToArea,
  cornerPosition,
  displayById,
  findDisplayForRect,
  isFullyInside,
  nearestCorner,
  nextCorner,
  resolveOverlayPosition,
  snapToEdges,
} from '@shared/utils/geometry'

const WIDGET = { width: 208, height: 64 }

function area(x: number, y: number, width: number, height: number): Bounds {
  return { x, y, width, height }
}

function display(id: number, bounds: Bounds, workArea = bounds): DisplayInfo {
  return { id, bounds, workArea, scaleFactor: 1, isPrimary: id === 1 }
}

/** A laptop screen with a taskbar, plus a second monitor to its right. */
const PRIMARY = display(1, area(0, 0, 1920, 1080), area(0, 0, 1920, 1040))
const SECONDARY = display(2, area(1920, 0, 1280, 1024))
const TWO_SCREENS = [PRIMARY, SECONDARY]

describe('clampToArea', () => {
  it('leaves a position that is already inside alone', () => {
    expect(clampToArea({ x: 500, y: 400 }, WIDGET, PRIMARY.workArea)).toEqual({ x: 500, y: 400 })
  })

  it.each([
    ['off the left', { x: -300, y: 400 }, { x: 0, y: 400 }],
    ['off the top', { x: 500, y: -80 }, { x: 500, y: 0 }],
    ['off the right', { x: 5000, y: 400 }, { x: 1920 - 208, y: 400 }],
    ['off the bottom', { x: 500, y: 5000 }, { x: 500, y: 1040 - 64 }],
    ['off two edges at once', { x: -50, y: -50 }, { x: 0, y: 0 }],
  ])('pulls a widget %s back on-screen', (_label, input, expected) => {
    expect(clampToArea(input, WIDGET, PRIMARY.workArea)).toEqual(expected)
  })

  it('respects the work area rather than the full screen bounds', () => {
    // The taskbar occupies the bottom 40px; the widget must stay above it.
    const clamped = clampToArea({ x: 100, y: 2000 }, WIDGET, PRIMARY.workArea)
    expect(clamped.y).toBe(1040 - 64)
  })

  it('pins a widget too large for the area to the origin', () => {
    const huge = { width: 3000, height: 2000 }
    expect(clampToArea({ x: 500, y: 500 }, huge, PRIMARY.workArea)).toEqual({ x: 0, y: 0 })
  })

  it('works on a display with a non-zero origin', () => {
    const clamped = clampToArea({ x: 0, y: 0 }, WIDGET, SECONDARY.workArea)
    expect(clamped).toEqual({ x: 1920, y: 0 })
  })
})

describe('isFullyInside', () => {
  it.each([
    ['inside', { x: 100, y: 100 }, true],
    ['flush with the origin', { x: 0, y: 0 }, true],
    ['flush with the far edge', { x: 1920 - 208, y: 1040 - 64 }, true],
    ['one pixel past the right edge', { x: 1920 - 207, y: 100 }, false],
    ['one pixel above the top', { x: 100, y: -1 }, false],
  ])('reports %s correctly', (_label, position, expected) => {
    expect(isFullyInside(position, WIDGET, PRIMARY.workArea)).toBe(expected)
  })
})

describe('snapToEdges', () => {
  it('does not snap from the middle of the screen', () => {
    const result = snapToEdges({ x: 800, y: 500 }, WIDGET, PRIMARY.workArea)
    expect(result).toMatchObject({ x: 800, y: 500, snappedX: false, snappedY: false })
  })

  it('snaps to the left edge from within the threshold', () => {
    const result = snapToEdges({ x: 10, y: 500 }, WIDGET, PRIMARY.workArea)
    expect(result.x).toBe(EDGE_INSET_PX)
    expect(result.snappedX).toBe(true)
    expect(result.snappedY).toBe(false)
  })

  it('snaps to the right edge, insetting inwards', () => {
    const rightEdge = 1920 - 208
    const result = snapToEdges({ x: rightEdge - 5, y: 500 }, WIDGET, PRIMARY.workArea)
    expect(result.x).toBe(rightEdge - EDGE_INSET_PX)
    expect(result.snappedX).toBe(true)
  })

  it('snaps the two axes independently', () => {
    // Near the top, but nowhere near a side: only the vertical axis moves.
    const result = snapToEdges({ x: 800, y: 8 }, WIDGET, PRIMARY.workArea)
    expect(result.x).toBe(800)
    expect(result.y).toBe(EDGE_INSET_PX)
    expect(result.snappedX).toBe(false)
    expect(result.snappedY).toBe(true)
  })

  it('snaps both axes in a corner', () => {
    const result = snapToEdges({ x: 6, y: 6 }, WIDGET, PRIMARY.workArea)
    expect(result).toMatchObject({ snappedX: true, snappedY: true })
  })

  it('ignores an edge just outside the threshold', () => {
    const justOutside = SNAP_THRESHOLD_PX + 1
    const result = snapToEdges({ x: justOutside, y: 500 }, WIDGET, PRIMARY.workArea)
    expect(result.x).toBe(justOutside)
    expect(result.snappedX).toBe(false)
  })

  it('snaps against the work area, so the taskbar is respected', () => {
    const bottomEdge = 1040 - 64
    const result = snapToEdges({ x: 800, y: bottomEdge - 4 }, WIDGET, PRIMARY.workArea)
    expect(result.y).toBe(bottomEdge - EDGE_INSET_PX)
  })
})

describe('findDisplayForRect', () => {
  it('finds the display containing the widget centre', () => {
    expect(findDisplayForRect({ x: 100, y: 100, ...WIDGET }, TWO_SCREENS)?.id).toBe(1)
    expect(findDisplayForRect({ x: 2000, y: 100, ...WIDGET }, TWO_SCREENS)?.id).toBe(2)
  })

  it('falls back to the nearest display when the centre is nowhere', () => {
    // Where a now-unplugged third monitor used to be.
    const orphan = { x: 4000, y: 300, ...WIDGET }
    expect(findDisplayForRect(orphan, TWO_SCREENS)?.id).toBe(2)
  })

  it('picks the nearer of two when the position is off to the left', () => {
    expect(findDisplayForRect({ x: -900, y: 300, ...WIDGET }, TWO_SCREENS)?.id).toBe(1)
  })

  it('returns null when there are no displays at all', () => {
    expect(findDisplayForRect({ x: 0, y: 0, ...WIDGET }, [])).toBeNull()
  })

  it('assigns by centre, not by top-left corner', () => {
    // Left corner sits on the primary, but most of the widget is on the second.
    const straddling = { x: 1900, y: 300, ...WIDGET }
    expect(findDisplayForRect(straddling, TWO_SCREENS)?.id).toBe(2)
  })
})

describe('displayById', () => {
  it('finds a display that is still connected', () => {
    expect(displayById(TWO_SCREENS, 2)?.id).toBe(2)
  })

  it('returns null for one that is gone', () => {
    expect(displayById(TWO_SCREENS, 99)).toBeNull()
  })
})

describe('corner presets', () => {
  it.each([
    ['top-left', { x: 12, y: 12 }],
    ['top-right', { x: 1920 - 208 - 12, y: 12 }],
    ['bottom-right', { x: 1920 - 208 - 12, y: 1040 - 64 - 12 }],
    ['bottom-left', { x: 12, y: 1040 - 64 - 12 }],
  ] as const)('places the widget in %s', (corner, expected) => {
    expect(cornerPosition(corner, WIDGET, PRIMARY.workArea)).toEqual(expected)
  })

  it('cycles clockwise and returns to where it started', () => {
    let corner: Corner = CORNERS[0]
    const visited: Corner[] = [corner]
    for (let step = 0; step < 3; step += 1) {
      corner = nextCorner(corner)
      visited.push(corner)
    }
    expect(visited).toEqual(['top-left', 'top-right', 'bottom-right', 'bottom-left'])
    expect(nextCorner(corner)).toBe('top-left')
  })

  it.each([
    ['near the top left', { x: 40, y: 40 }, 'top-left'],
    ['near the top right', { x: 1600, y: 40 }, 'top-right'],
    ['near the bottom right', { x: 1600, y: 900 }, 'bottom-right'],
    ['near the bottom left', { x: 40, y: 900 }, 'bottom-left'],
  ] as const)('reports the nearest corner %s', (_label, position, expected) => {
    expect(nearestCorner(position, WIDGET, PRIMARY.workArea)).toBe(expected)
  })

  it('every preset leaves the widget fully on-screen', () => {
    for (const corner of CORNERS) {
      const position = cornerPosition(corner, WIDGET, PRIMARY.workArea)
      expect(isFullyInside(position, WIDGET, PRIMARY.workArea)).toBe(true)
    }
  })
})

describe('resolveOverlayPosition', () => {
  it('keeps a mid-screen drag exactly where it was dropped', () => {
    const result = resolveOverlayPosition({ x: 700, y: 400 }, WIDGET, TWO_SCREENS)
    expect(result).toMatchObject({ x: 700, y: 400, displayId: 1, snappedX: false })
  })

  it('snaps near an edge and reports which axis snapped', () => {
    const result = resolveOverlayPosition({ x: 4, y: 400 }, WIDGET, TWO_SCREENS)
    expect(result?.x).toBe(EDGE_INSET_PX)
    expect(result?.snappedX).toBe(true)
  })

  it('never leaves the widget partly off-screen', () => {
    const cases = [
      { x: -500, y: -500 },
      { x: 1919, y: 1039 },
      { x: 0, y: 5000 },
    ]
    for (const requested of cases) {
      const result = resolveOverlayPosition(requested, WIDGET, TWO_SCREENS)
      expect(result).not.toBeNull()
      const display = TWO_SCREENS.find((d) => d.id === result?.displayId)
      expect(display).toBeDefined()
      expect(isFullyInside({ x: result!.x, y: result!.y }, WIDGET, display!.workArea)).toBe(true)
    }
  })

  it('moves a widget onto the second monitor when dragged there', () => {
    const result = resolveOverlayPosition({ x: 2100, y: 300 }, WIDGET, TWO_SCREENS)
    expect(result?.displayId).toBe(2)
    expect(result?.x).toBe(2100)
  })

  it('rescues a position left behind by an unplugged monitor', () => {
    // Saved while a monitor sat at x=3200; only the two screens remain.
    const result = resolveOverlayPosition({ x: 3400, y: 500 }, WIDGET, TWO_SCREENS)
    expect(result?.displayId).toBe(2)
    expect(isFullyInside({ x: result!.x, y: result!.y }, WIDGET, SECONDARY.workArea)).toBe(true)
  })

  it('can be asked not to snap, for a drag still in progress', () => {
    const result = resolveOverlayPosition({ x: 4, y: 400 }, WIDGET, TWO_SCREENS, { snap: false })
    expect(result?.x).toBe(4)
    expect(result?.snappedX).toBe(false)
  })

  it('returns whole pixels', () => {
    const result = resolveOverlayPosition({ x: 700.6, y: 400.2 }, WIDGET, TWO_SCREENS)
    expect(result).toMatchObject({ x: 701, y: 400 })
  })

  it('returns null when no display is connected', () => {
    expect(resolveOverlayPosition({ x: 0, y: 0 }, WIDGET, [])).toBeNull()
  })

  it('resolves to a stable position when applied twice', () => {
    // Dragging then re-resolving must not creep the widget across the screen.
    const first = resolveOverlayPosition({ x: 6, y: 6 }, WIDGET, TWO_SCREENS)
    const second = resolveOverlayPosition({ x: first!.x, y: first!.y }, WIDGET, TWO_SCREENS)
    expect(second).toMatchObject({ x: first!.x, y: first!.y })
  })
})
