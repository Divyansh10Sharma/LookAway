import { readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * LookAway must work with zero network access. This guards SPEC.md §2 by
 * statically scanning every runtime source file for networking entry points.
 */

const projectRoot = fileURLToPath(new URL('../..', import.meta.url))
const runtimeRoots = ['src/main', 'src/preload', 'src/renderer', 'src/shared', 'src/vision']
const sourceExtensions = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'])

/** Modules that would let runtime code reach the network. */
const forbiddenModules = [
  'http',
  'https',
  'node:http',
  'node:https',
  'node:net',
  'node:dgram',
  'axios',
  'node-fetch',
  'got',
  'undici',
  'ws',
]

const importPattern = /(?:import[^'"]*?from\s*|import\s*\(\s*|require\s*\(\s*)['"]([^'"]+)['"]/g
const networkCallPattern =
  /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|navigator\.sendBeacon)\b/

function collectSourceFiles(dir: string): string[] {
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return []
  }
  return entries.flatMap((entry) => {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) return collectSourceFiles(full)
    return sourceExtensions.has(extname(full)) ? [full] : []
  })
}

const runtimeFiles = runtimeRoots.flatMap((root) => collectSourceFiles(join(projectRoot, root)))

describe('network purity', () => {
  it('scans at least one runtime source file', () => {
    expect(runtimeFiles.length).toBeGreaterThan(0)
  })

  it.each(runtimeFiles.map((file) => [relative(projectRoot, file).split(sep).join('/'), file]))(
    '%s imports no networking module and makes no network call',
    (_label, file) => {
      const source = readFileSync(file, 'utf8')

      const imported: string[] = []
      for (const match of source.matchAll(importPattern)) {
        const specifier = match[1]
        if (specifier && forbiddenModules.includes(specifier)) imported.push(specifier)
      }
      expect(imported).toEqual([])

      // Strip comments so prose mentioning `fetch` does not trip the scan.
      const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
      expect(networkCallPattern.test(code)).toBe(false)
    },
  )
})
