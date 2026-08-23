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
/**
 * Matches a network *call*, not a mention of one.
 *
 * The first version matched the bare words, which flagged the About page for
 * explaining to the user — in prose — that the app makes no `fetch` calls.
 * Requiring call syntax keeps every real violation and drops the false ones.
 * The cases below pin down both halves of that.
 */
const networkCallPattern = new RegExp(
  [
    String.raw`(?:^|[^.\w])(?:fetch|window\.fetch|globalThis\.fetch)\s*\(`,
    String.raw`new\s+(?:WebSocket|XMLHttpRequest|EventSource)\b`,
    String.raw`\bnavigator\.sendBeacon\s*\(`,
    String.raw`\.open\s*\(\s*['"](?:GET|POST|PUT|DELETE|PATCH)['"]`,
  ].join('|'),
)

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

  it.each([
    ['a bare fetch', "await fetch('https://example.com')"],
    ['a window fetch', 'window.fetch(url)'],
    ['a globalThis fetch', 'void globalThis.fetch(url)'],
    ['a websocket', "const socket = new WebSocket('wss://example.com')"],
    ['an XHR', 'const request = new XMLHttpRequest()'],
    ['an event source', "new EventSource('/stream')"],
    ['a beacon', 'navigator.sendBeacon(url, body)'],
    ['an XHR open', "request.open('POST', url)"],
  ])('the scan still catches %s', (_label, code) => {
    expect(networkCallPattern.test(code)).toBe(true)
  })

  it.each([
    ['prose about fetch', 'the app makes no fetch call anywhere'],
    ['a method that merely ends in fetch', 'store.prefetch(key)'],
    ['an unrelated open', "dialog.open('settings')"],
    ['a property named fetch', 'const { fetch: label } = strings'],
  ])('the scan does not flag %s', (_label, code) => {
    expect(networkCallPattern.test(code)).toBe(false)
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
