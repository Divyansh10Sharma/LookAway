/**
 * Joins class names, dropping anything falsy.
 *
 * A dependency-free stand-in for `clsx`: the app never needs conditional
 * objects or nested arrays, so twelve lines beats another package.
 */
export function cn(...parts: Array<string | false | null | undefined>): string {
  let result = ''
  for (const part of parts) {
    if (!part) continue
    result = result === '' ? part : `${result} ${part}`
  }
  return result
}
