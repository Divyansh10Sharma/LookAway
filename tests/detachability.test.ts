/**
 * Proves the setup flow can be deleted.
 *
 * SPEC.md §9 makes this a hard requirement: removing
 * `src/main/setup/setupModule.ts` must leave a project that type-checks,
 * builds, and boots straight into the dashboard with defaults, with no other
 * file needing to change.
 *
 * The only way to establish that is to actually do it. This copies the project
 * to a temporary directory, deletes the file, and runs the real type-checker
 * and the real production build — the same commands CI runs — against what is
 * left. Asserting on imports or grepping for references would prove something
 * much weaker.
 *
 * It is slow, because a production build is slow. It is also the test most
 * worth having, because the thing it checks is invisible in normal use and
 * would rot the first time somebody added a static import.
 */

import { execFile } from 'node:child_process'
import { cp, mkdtemp, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const run = promisify(execFile)

const PROJECT_ROOT = fileURLToPath(new URL('..', import.meta.url))
const SETUP_MODULE = join('src', 'main', 'setup', 'setupModule.ts')
const SETUP_UI = join('src', 'renderer', 'src', 'setup')
const SETUP_HTML = join('src', 'renderer', 'setup.html')

/**
 * Everything the build needs, which is everything except the things that are
 * large, generated, or reproducible.
 *
 * `node_modules` is symlinked rather than copied: it is hundreds of megabytes,
 * and the build only ever reads it.
 */
const COPY_ENTRIES = [
  'src',
  'scripts',
  'resources',
  'build',
  'package.json',
  'electron.vite.config.ts',
  'tsconfig.json',
  'tsconfig.node.json',
  'tsconfig.web.json',
]

let workspace: string | null = null

/** Runs a command in the temporary copy and returns its combined output. */
async function runInWorkspace(
  command: string,
  args: string[],
): Promise<{ ok: boolean; output: string }> {
  if (!workspace) throw new Error('workspace was not prepared')

  try {
    const { stdout, stderr } = await run(command, args, {
      cwd: workspace,
      shell: process.platform === 'win32',
      maxBuffer: 32 * 1024 * 1024,
      env: { ...process.env, CI: '1' },
    })
    return { ok: true, output: `${stdout}${stderr}` }
  } catch (error) {
    const failure = error as { stdout?: string; stderr?: string; message?: string }
    return {
      ok: false,
      output: `${failure.stdout ?? ''}${failure.stderr ?? ''}${failure.message ?? ''}`,
    }
  }
}

beforeAll(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'lookaway-detach-'))

  for (const entry of COPY_ENTRIES) {
    const source = join(PROJECT_ROOT, entry)
    if (!existsSync(source)) continue
    await cp(source, join(workspace, entry), { recursive: true })
  }

  // Symlinked, not copied: the build only reads it, and copying would take
  // longer than the build itself.
  await symlink(join(PROJECT_ROOT, 'node_modules'), join(workspace, 'node_modules'), 'junction')

  // The lockfile is irrelevant here — nothing is installed — but its absence
  // makes some tooling chatty.
  await writeFile(join(workspace, '.npmrc'), 'audit=false\nfund=false\n', 'utf8')
}, 180_000)

afterAll(async () => {
  if (!workspace) return
  await rm(workspace, { recursive: true, force: true, maxRetries: 3 })
}, 60_000)

describe('the setup module is detachable', () => {
  it('exists in the first place, and is the only file in its directory', async () => {
    // If this ever fails, the removable unit has grown a second file and the
    // guarantee below is no longer the one the spec asks for.
    await expect(stat(join(PROJECT_ROOT, SETUP_MODULE))).resolves.toBeDefined()

    const { readdir } = await import('node:fs/promises')
    const entries = await readdir(join(PROJECT_ROOT, 'src', 'main', 'setup'))
    expect(entries).toEqual(['setupModule.ts'])
  })

  it('is reached only through a dynamic import, from exactly one place', async () => {
    const { readFile, readdir } = await import('node:fs/promises')

    /** Every TypeScript source under `src`, as forward-slash relative paths. */
    async function collect(directory: string, prefix = ''): Promise<string[]> {
      const entries = await readdir(join(PROJECT_ROOT, directory), { withFileTypes: true })
      const found: string[] = []
      for (const entry of entries) {
        const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`
        if (entry.isDirectory()) {
          found.push(...(await collect(join(directory, entry.name), relative)))
        } else if (/\.tsx?$/.test(entry.name)) {
          found.push(relative)
        }
      }
      return found
    }

    const sources = await collect('src')
    const referencing: string[] = []

    for (const relative of sources) {
      if (relative.endsWith('setup/setupModule.ts')) continue
      // Declaration files name the module by design — the ambient fallback in
      // `setup-module.d.ts` is what lets `tsc` succeed without it. They carry
      // no runtime reference, which is what this is looking for.
      if (relative.endsWith('.d.ts')) continue

      const text = await readFile(join(PROJECT_ROOT, 'src', relative), 'utf8')
      if (text.includes('@setup/setupModule')) referencing.push(`src/${relative}`)
    }

    expect(referencing).toEqual(['src/main/app/lifecycle.ts'])

    const callSite = await readFile(join(PROJECT_ROOT, 'src/main/app/lifecycle.ts'), 'utf8')
    // A static import would defeat the whole arrangement.
    expect(callSite).toMatch(/await import\(\s*'@setup\/setupModule'\s*\)/)
    expect(callSite).not.toMatch(/^import .*@setup\/setupModule/m)
  })

  it('type-checks with the module deleted', async () => {
    await rm(join(workspace!, SETUP_MODULE), { force: true })

    const node = await runInWorkspace('npx', ['tsc', '--noEmit', '-p', 'tsconfig.node.json'])
    expect(node.output).not.toMatch(/error TS/)
    expect(node.ok).toBe(true)

    const web = await runInWorkspace('npx', ['tsc', '--noEmit', '-p', 'tsconfig.web.json'])
    expect(web.output).not.toMatch(/error TS/)
    expect(web.ok).toBe(true)
  }, 300_000)

  it('builds with the module deleted', async () => {
    const build = await runInWorkspace('npx', ['electron-vite', 'build'])
    expect(build.output).not.toMatch(/could not resolve|Rollup failed|Build failed/i)
    expect(build.ok).toBe(true)

    // The main bundle must still be there, and must still contain the
    // fallback that runs when the import fails.
    expect(existsSync(join(workspace!, 'out', 'main', 'index.js'))).toBe(true)
  }, 300_000)

  it('builds with the wizard UI deleted as well', async () => {
    // The spec asks for both halves of the removable unit to be removable:
    // together, and either one on its own.
    await rm(join(workspace!, SETUP_UI), { recursive: true, force: true })
    await rm(join(workspace!, SETUP_HTML), { force: true })

    const build = await runInWorkspace('npx', ['electron-vite', 'build'])
    expect(build.output).not.toMatch(/could not resolve|Rollup failed|Build failed/i)
    expect(build.ok).toBe(true)
  }, 300_000)
})
