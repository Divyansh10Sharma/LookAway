/**
 * The one place IPC handlers are registered.
 *
 * Responsibility: bind each declared invoke channel to exactly one typed
 * handler, validate every incoming payload with Zod before the handler sees it,
 * turn thrown errors into logged failures rather than renderer crashes, and
 * assert at startup that no declared channel was left unhandled.
 *
 * Lifecycle: created during bootstrap, populated by the domain modules in
 * `handlers/`, then sealed with `assertComplete()`.
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { z } from 'zod'
import { ALL_INVOKE_CHANNELS, type InvokeChannel } from '@shared/ipc/channels'
import type { IpcRequest, IpcResponse } from '@shared/ipc/contract'
import { createLogger, type Logger } from '@main/app/logging'

/** Context every handler receives alongside its validated request. */
export interface IpcContext {
  readonly event: IpcMainInvokeEvent
}

export type IpcHandler<C extends InvokeChannel> = (
  request: IpcRequest<C>,
  context: IpcContext,
) => IpcResponse<C> | Promise<IpcResponse<C>>

/** Thrown by a handler to report an expected failure with a safe message. */
export class IpcError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'IpcError'
  }
}

export class IpcRegistry {
  private readonly registered = new Set<InvokeChannel>()
  private readonly log: Logger

  constructor(logger?: Logger) {
    this.log = logger ?? createLogger('ipc')
  }

  /**
   * Registers a handler for `channel`.
   *
   * `schema` validates the request payload; channels whose request type is
   * `void` pass `null` and are registered with {@link handleVoid}.
   */
  handle<C extends InvokeChannel>(
    channel: C,
    schema: z.ZodType<IpcRequest<C>>,
    handler: IpcHandler<C>,
  ): void {
    if (this.registered.has(channel)) {
      throw new Error(`IPC channel registered twice: ${channel}`)
    }
    this.registered.add(channel)

    ipcMain.handle(channel, async (event, rawRequest: unknown) => {
      const parsed = schema.safeParse(rawRequest)
      if (!parsed.success) {
        const detail = parsed.error.issues.map((issue) => issue.path.join('.')).join(', ')
        this.log.warn(`Rejected malformed request on ${channel}: ${detail}`)
        throw new Error(`Invalid request payload for ${channel}`)
      }

      try {
        return await handler(parsed.data, { event })
      } catch (error) {
        if (error instanceof IpcError) {
          this.log.warn(`${channel}: ${error.message}`)
          throw error
        }
        this.log.error(`Unhandled error in ${channel}`, error)
        throw new Error(`${channel} failed`)
      }
    })
  }

  /** Registers a handler for a channel that takes no request payload. */
  handleVoid<C extends InvokeChannel>(
    channel: C,
    handler: (context: IpcContext) => IpcResponse<C> | Promise<IpcResponse<C>>,
  ): void {
    if (this.registered.has(channel)) {
      throw new Error(`IPC channel registered twice: ${channel}`)
    }
    this.registered.add(channel)

    ipcMain.handle(channel, async (event) => {
      try {
        return await handler({ event })
      } catch (error) {
        if (error instanceof IpcError) {
          this.log.warn(`${channel}: ${error.message}`)
          throw error
        }
        this.log.error(`Unhandled error in ${channel}`, error)
        throw new Error(`${channel} failed`)
      }
    })
  }

  /**
   * Fails loudly if a declared channel has no handler. Called at the end of
   * bootstrap: a missing handler is a build-time mistake that would otherwise
   * only show up as a rejected promise in the renderer, much later.
   */
  assertComplete(): void {
    const missing = ALL_INVOKE_CHANNELS.filter((channel) => !this.registered.has(channel))
    if (missing.length > 0) {
      throw new Error(`IPC channels declared but not handled: ${missing.join(', ')}`)
    }
    this.log.info(`Registered ${this.registered.size} IPC handlers`)
  }

  /** Removes every handler. Used on quit and by integration tests. */
  dispose(): void {
    for (const channel of this.registered) ipcMain.removeHandler(channel)
    this.registered.clear()
  }
}
