/**
 * Rotating subtext for the break screen.
 *
 * One is chosen per break rather than cycling during it: twenty seconds is not
 * long enough to read two, and text changing under the eye is the opposite of
 * restful.
 */

export const BREAK_TIPS: readonly string[] = [
  'Find something out a window — distance matters more than direction.',
  'Blink slowly a few times. Screens cut your blink rate roughly in half.',
  'Roll your shoulders back and let them drop.',
  'Unclench your jaw. It is probably clenched.',
  'Sit back. Let your eyes settle on the furthest thing in the room.',
  'Take one slow breath in, and a slower one out.',
  'Look left, look right, look up. Let your eyes travel.',
  'Rest your gaze somewhere green if you can find it.',
  'Drop your chin gently towards your chest, then lift it.',
  'Let your eyes lose focus for a moment. Nothing needs looking at.',
]

/** Picks the tip for this break. */
export function pickTip(random: () => number = Math.random): string {
  const index = Math.floor(random() * BREAK_TIPS.length) % BREAK_TIPS.length
  return BREAK_TIPS[index] ?? BREAK_TIPS[0] ?? ''
}
