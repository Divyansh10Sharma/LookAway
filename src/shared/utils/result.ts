/**
 * A tiny result type for operations that fail in expected ways — registering a
 * global shortcut, opening the camera, writing settings. Reserving exceptions
 * for genuine bugs keeps the error paths visible in the type signature.
 */

export type Result<T, E = string> = { ok: true; value: T } | { ok: false; error: E }

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value }
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error }
}

export function isOk<T, E>(result: Result<T, E>): result is { ok: true; value: T } {
  return result.ok
}

/** The value if successful, otherwise `fallback`. */
export function unwrapOr<T, E>(result: Result<T, E>, fallback: T): T {
  return result.ok ? result.value : fallback
}
