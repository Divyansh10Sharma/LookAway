/**
 * Screen geometry for the floating overlay: clamping, edge snapping, corner
 * presets, and choosing a display.
 *
 * Every function here is pure and takes plain rectangles, so the rules that
 * decide where the widget may sit are unit-testable without an Electron screen.
 */

import type { Bounds, DisplayInfo } from '../types/window'

export interface Point {
  x: number
  y: number
}

export interface Size {
  width: number
  height: number
}

/** How close to an edge the widget must come before it snaps to it. */
export const SNAP_THRESHOLD_PX = 16

/** Gap left between the widget and the edge it is parked against. */
export const EDGE_INSET_PX = 12

export const CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left'] as const
export type Corner = (typeof CORNERS)[number]

/** Which edges a position ended up snapped to. Drives the magnet animation. */
export interface SnapResult {
  readonly x: number
  readonly y: number
  readonly snappedX: boolean
  readonly snappedY: boolean
}

export function rectOf(position: Point, size: Size): Bounds {
  return { x: position.x, y: position.y, width: size.width, height: size.height }
}

export function centerOf(rect: Bounds): Point {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
}

/**
 * Moves `position` so a widget of `size` sits entirely inside `area`.
 *
 * A widget larger than the area in some dimension is pinned to that area's
 * origin rather than being pushed off the opposite edge.
 */
export function clampToArea(position: Point, size: Size, area: Bounds): Point {
  const maxX = area.x + area.width - size.width
  const maxY = area.y + area.height - size.height
  return {
    x: maxX < area.x ? area.x : Math.min(Math.max(position.x, area.x), maxX),
    y: maxY < area.y ? area.y : Math.min(Math.max(position.y, area.y), maxY),
  }
}

/** True when a widget of `size` at `position` lies wholly within `area`. */
export function isFullyInside(position: Point, size: Size, area: Bounds): boolean {
  return (
    position.x >= area.x &&
    position.y >= area.y &&
    position.x + size.width <= area.x + area.width &&
    position.y + size.height <= area.y + area.height
  )
}

/**
 * Pulls a position onto an edge of `area` when it comes within `threshold`.
 *
 * Each axis snaps independently, so dragging along the top of the screen holds
 * the widget against the top edge without also yanking it sideways. A snapped
 * edge sits `inset` away from it, not flush against it.
 */
export function snapToEdges(
  position: Point,
  size: Size,
  area: Bounds,
  threshold = SNAP_THRESHOLD_PX,
  inset = EDGE_INSET_PX,
): SnapResult {
  const left = area.x
  const right = area.x + area.width - size.width
  const top = area.y
  const bottom = area.y + area.height - size.height

  let { x, y } = position
  let snappedX = false
  let snappedY = false

  if (Math.abs(position.x - left) <= threshold) {
    x = left + inset
    snappedX = true
  } else if (Math.abs(position.x - right) <= threshold) {
    x = right - inset
    snappedX = true
  }

  if (Math.abs(position.y - top) <= threshold) {
    y = top + inset
    snappedY = true
  } else if (Math.abs(position.y - bottom) <= threshold) {
    y = bottom - inset
    snappedY = true
  }

  return { x, y, snappedX, snappedY }
}

/** Squared distance from a point to the nearest point of a rectangle. */
function squaredDistanceToRect(point: Point, rect: Bounds): number {
  const dx = Math.max(rect.x - point.x, 0, point.x - (rect.x + rect.width))
  const dy = Math.max(rect.y - point.y, 0, point.y - (rect.y + rect.height))
  return dx * dx + dy * dy
}

/**
 * The display a widget belongs to: the one containing its centre, or failing
 * that the nearest one. Used after a monitor is unplugged, when the remembered
 * position may point into empty space.
 */
export function findDisplayForRect(
  rect: Bounds,
  displays: readonly DisplayInfo[],
): DisplayInfo | null {
  if (displays.length === 0) return null

  const centre = centerOf(rect)

  for (const display of displays) {
    const { workArea } = display
    if (
      centre.x >= workArea.x &&
      centre.x < workArea.x + workArea.width &&
      centre.y >= workArea.y &&
      centre.y < workArea.y + workArea.height
    ) {
      return display
    }
  }

  let nearest = displays[0] as DisplayInfo
  let best = squaredDistanceToRect(centre, nearest.workArea)
  for (const display of displays.slice(1)) {
    const distance = squaredDistanceToRect(centre, display.workArea)
    if (distance < best) {
      best = distance
      nearest = display
    }
  }
  return nearest
}

export function displayById(displays: readonly DisplayInfo[], id: number): DisplayInfo | null {
  return displays.find((display) => display.id === id) ?? null
}

/** Where a widget of `size` sits when parked in `corner` of `area`. */
export function cornerPosition(
  corner: Corner,
  size: Size,
  area: Bounds,
  inset = EDGE_INSET_PX,
): Point {
  const left = area.x + inset
  const right = area.x + area.width - size.width - inset
  const top = area.y + inset
  const bottom = area.y + area.height - size.height - inset

  switch (corner) {
    case 'top-left':
      return { x: left, y: top }
    case 'top-right':
      return { x: right, y: top }
    case 'bottom-right':
      return { x: right, y: bottom }
    case 'bottom-left':
      return { x: left, y: bottom }
  }
}

/** The corner a position is closest to. */
export function nearestCorner(position: Point, size: Size, area: Bounds): Corner {
  const centre = centerOf(rectOf(position, size))
  const isLeft = centre.x < area.x + area.width / 2
  const isTop = centre.y < area.y + area.height / 2

  if (isTop) return isLeft ? 'top-left' : 'top-right'
  return isLeft ? 'bottom-left' : 'bottom-right'
}

/** The next corner clockwise. Double-clicking the widget walks this cycle. */
export function nextCorner(corner: Corner): Corner {
  const index = CORNERS.indexOf(corner)
  return CORNERS[(index + 1) % CORNERS.length] as Corner
}

export interface ResolvedPosition {
  readonly x: number
  readonly y: number
  readonly displayId: number
  readonly snappedX: boolean
  readonly snappedY: boolean
}

/**
 * The single rule for "where may the widget actually go".
 *
 * Picks the display the requested position belongs to, snaps to that display's
 * edges, then clamps so the widget cannot end up even partly off-screen. Used
 * for live dragging, for restoring a saved position, and for recovering after
 * a monitor is unplugged — all three want exactly these rules.
 */
export function resolveOverlayPosition(
  requested: Point,
  size: Size,
  displays: readonly DisplayInfo[],
  options: { snap?: boolean; threshold?: number; inset?: number } = {},
): ResolvedPosition | null {
  const display = findDisplayForRect(rectOf(requested, size), displays)
  if (!display) return null

  const area = display.workArea
  const snap = options.snap ?? true

  const snapped = snap
    ? snapToEdges(requested, size, area, options.threshold, options.inset)
    : { x: requested.x, y: requested.y, snappedX: false, snappedY: false }

  const clamped = clampToArea({ x: snapped.x, y: snapped.y }, size, area)

  return {
    x: Math.round(clamped.x),
    y: Math.round(clamped.y),
    displayId: display.id,
    snappedX: snapped.snappedX,
    snappedY: snapped.snappedY,
  }
}
