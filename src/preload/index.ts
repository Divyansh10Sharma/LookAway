import { contextBridge } from 'electron'

/**
 * Minimal bridge for Phase 1. The full, allow-listed, typed API is introduced
 * in Phase 2 alongside the IPC contract.
 */
const api = {
  version: process.versions.electron,
} as const

contextBridge.exposeInMainWorld('lookaway', api)
