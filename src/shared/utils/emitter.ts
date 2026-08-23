/**
 * A minimal typed event emitter.
 *
 * Node's `EventEmitter` is untyped and pulls a Node dependency into modules
 * that are meant to run anywhere. This is the whole feature set the app needs:
 * subscribe, unsubscribe, emit, and a listener that throws does not take the
 * emitter — or the other listeners — down with it.
 */

export type Listener<Payload> = (payload: Payload) => void

/** Call to stop listening. */
export type Unsubscribe = () => void

/** Reports a listener that threw, so the owner can log it. */
export type EmitterErrorHandler = (event: string, error: unknown) => void

export class Emitter<Events extends object> {
  private readonly listeners = new Map<keyof Events, Set<Listener<never>>>()

  constructor(private readonly onError?: EmitterErrorHandler) {}

  on<E extends keyof Events>(event: E, listener: Listener<Events[E]>): Unsubscribe {
    let set = this.listeners.get(event)
    if (!set) {
      set = new Set()
      this.listeners.set(event, set)
    }
    set.add(listener as Listener<never>)
    return () => {
      set?.delete(listener as Listener<never>)
    }
  }

  /** Subscribes for a single emission. */
  once<E extends keyof Events>(event: E, listener: Listener<Events[E]>): Unsubscribe {
    const unsubscribe = this.on(event, (payload) => {
      unsubscribe()
      listener(payload)
    })
    return unsubscribe
  }

  emit<E extends keyof Events>(event: E, payload: Events[E]): void {
    const set = this.listeners.get(event)
    if (!set || set.size === 0) return

    // Copy first: a listener may unsubscribe itself while we iterate.
    for (const listener of [...set]) {
      try {
        ;(listener as Listener<Events[E]>)(payload)
      } catch (error) {
        this.onError?.(String(event), error)
      }
    }
  }

  listenerCount<E extends keyof Events>(event: E): number {
    return this.listeners.get(event)?.size ?? 0
  }

  removeAll(): void {
    this.listeners.clear()
  }
}
