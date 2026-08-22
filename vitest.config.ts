import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const rootDir = dirname(fileURLToPath(import.meta.url))
const r = (...segments: string[]): string => resolve(rootDir, ...segments)

export default defineConfig({
  resolve: {
    alias: {
      '@shared': r('src/shared'),
      '@vision': r('src/vision'),
      '@main': r('src/main'),
      '@renderer': r('src/renderer/src'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts', 'tests/*.test.ts'],
    exclude: ['tests/e2e/**', 'node_modules/**'],
    testTimeout: 20_000,
    coverage: {
      provider: 'v8',
      reportsDirectory: 'coverage',
      include: ['src/shared/**', 'src/vision/**', 'src/main/services/**'],
    },
  },
})
