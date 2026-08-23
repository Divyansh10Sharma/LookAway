import { describe, expect, it, vi } from 'vitest'
import { Emitter } from '@shared/utils/emitter'
import { ElapsedAccumulator } from '@shared/utils/elapsed'

interface TestEvents {
  ping: { n: number }
  pong: string
}

describe('Emitter', () => {
  it('delivers a payload to every listener', () => {
    const emitter = new Emitter<TestEvents>()
    const first = vi.fn()
    const second = vi.fn()
    emitter.on('ping', first)
    emitter.on('ping', second)

    emitter.emit('ping', { n: 1 })

    expect(first).toHaveBeenCalledWith({ n: 1 })
    expect(second).toHaveBeenCalledWith({ n: 1 })
  })

  it('keeps events apart', () => {
    const emitter = new Emitter<TestEvents>()
    const listener = vi.fn()
    emitter.on('pong', listener)

    emitter.emit('ping', { n: 1 })

    expect(listener).not.toHaveBeenCalled()
  })

  it('stops delivering after unsubscribe', () => {
    const emitter = new Emitter<TestEvents>()
    const listener = vi.fn()
    const unsubscribe = emitter.on('ping', listener)

    emitter.emit('ping', { n: 1 })
    unsubscribe()
    emitter.emit('ping', { n: 2 })

    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('delivers a once-listener exactly once', () => {
    const emitter = new Emitter<TestEvents>()
    const listener = vi.fn()
    emitter.once('ping', listener)

    emitter.emit('ping', { n: 1 })
    emitter.emit('ping', { n: 2 })

    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith({ n: 1 })
  })

  it('survives a listener that unsubscribes itself mid-emit', () => {
    const emitter = new Emitter<TestEvents>()
    const later = vi.fn()
    const unsubscribe = emitter.on('ping', () => unsubscribe())
    emitter.on('ping', later)

    expect(() => emitter.emit('ping', { n: 1 })).not.toThrow()
    expect(later).toHaveBeenCalledTimes(1)
  })

  it('reports a throwing listener and carries on', () => {
    const onError = vi.fn()
    const emitter = new Emitter<TestEvents>(onError)
    const healthy = vi.fn()
    emitter.on('ping', () => {
      throw new Error('boom')
    })
    emitter.on('ping', healthy)

    emitter.emit('ping', { n: 1 })

    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError.mock.calls[0]?.[0]).toBe('ping')
    expect(healthy).toHaveBeenCalledTimes(1)
  })

  it('counts listeners and clears them all', () => {
    const emitter = new Emitter<TestEvents>()
    emitter.on('ping', vi.fn())
    emitter.on('ping', vi.fn())
    expect(emitter.listenerCount('ping')).toBe(2)

    emitter.removeAll()
    expect(emitter.listenerCount('ping')).toBe(0)
  })

  it('emitting with no listeners is harmless', () => {
    const emitter = new Emitter<TestEvents>()
    expect(() => emitter.emit('pong', 'hello')).not.toThrow()
  })
})

describe('ElapsedAccumulator', () => {
  function makeClock(): { now: () => number; advance: (ms: number) => void } {
    let time = 1000
    return {
      now: () => time,
      advance: (ms: number) => {
        time += ms
      },
    }
  }

  it('accumulates across start/stop episodes', () => {
    const clock = makeClock()
    const accumulator = new ElapsedAccumulator(clock.now)

    accumulator.start()
    clock.advance(500)
    accumulator.stop()

    clock.advance(9000) // not running, not counted

    accumulator.start()
    clock.advance(300)
    accumulator.stop()

    expect(accumulator.take()).toBe(800)
  })

  it('includes time still in flight', () => {
    const clock = makeClock()
    const accumulator = new ElapsedAccumulator(clock.now)

    accumulator.start()
    clock.advance(250)

    expect(accumulator.take()).toBe(250)
  })

  it('keeps running after take(), without double-counting', () => {
    const clock = makeClock()
    const accumulator = new ElapsedAccumulator(clock.now)

    accumulator.start()
    clock.advance(100)
    expect(accumulator.take()).toBe(100)

    clock.advance(100)
    expect(accumulator.take()).toBe(100)
    expect(accumulator.isRunning()).toBe(true)
  })

  it('ignores a redundant start or stop', () => {
    const clock = makeClock()
    const accumulator = new ElapsedAccumulator(clock.now)

    accumulator.start()
    clock.advance(100)
    accumulator.start() // must not restart the episode
    clock.advance(100)
    accumulator.stop()
    accumulator.stop()

    expect(accumulator.take()).toBe(200)
  })

  it('reports zero when it never ran', () => {
    const clock = makeClock()
    const accumulator = new ElapsedAccumulator(clock.now)
    clock.advance(5000)
    expect(accumulator.take()).toBe(0)
    expect(accumulator.isRunning()).toBe(false)
  })
})
