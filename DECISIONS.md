# Architecture decisions

Every non-obvious choice, with the reasoning behind it. Newest phase last.

## Phase 1 — Scaffold

### D1. The main process is ESM; the preload script is CommonJS

`package.json` sets `"type": "module"`, so `electron-vite` emits `out/main/index.js` as an ES
module. Electron 43 supports ESM in the main process, and it lets us keep `electron-store` v11
(which is ESM-only) as a plain external dependency instead of bundling its whole tree — `conf`,
`ajv`, `atomically`, `dot-prop` and friends — into the main bundle.

Preload is the exception. Electron does not support ES-module preload scripts when
`sandbox: true`, and SPEC.md §3 asks for sandboxing wherever possible. So the preload build
overrides Rollup's output to `format: 'cjs'` with the extension `.cjs`, and the main process
loads `../preload/index.cjs`. This is the only place in the project where module formats differ,
and it is configured in exactly one place (`electron.vite.config.ts`).

Verified empirically before committing: named imports (`import { app, BrowserWindow } from
'electron'`) work correctly from an ESM main process in Electron 43.

### D2. `import.meta.dirname` instead of `__dirname`

ESM has no `__dirname`. Electron 43 ships Node 24, where `import.meta.dirname` is available, so
main-process path resolution uses it directly rather than the `fileURLToPath(import.meta.url)`
dance.

### D3. Tailwind CSS v4 uses CSS-first configuration, so there is no `tailwind.config.ts`

SPEC.md §4 lists a `tailwind.config.ts`. Tailwind v4 (4.3.3, the current stable) replaced the
JavaScript config with CSS-native `@theme` / `@utility` directives and the first-party
`@tailwindcss/vite` plugin. Writing a v3-style config file would mean opting back into a legacy
path. The design tokens therefore live in `src/renderer/src/styles/globals.css`, which is also
where the CSS variables that drive theming live — one file, one source of truth.

### D4. React 18, not React 19

SPEC.md §3 locks React 18 while §14 asks for the latest stable of each dependency. The explicit
stack lock wins: React is pinned at 18.3.1. Every other dependency resolves to its current
stable release. `framer-motion` 13 and `lucide-react` 1.x both declare React 18 support.

### D5. Vite 7, not Vite 8

`electron-vite` 5.0.0 declares a peer range of `vite@^5 || ^6 || ^7`, and `@vitejs/plugin-react`
6.x requires Vite 8. The consistent set is Vite 7.3.6 with `@vitejs/plugin-react` 5.2.0. Revisit
when `electron-vite` adds Vite 8 support.

### D6. TypeScript 5.9, not TypeScript 7

TypeScript 7.0.2 (the native port) is the current `latest` tag, but `typescript-eslint` 8.67
declares a peer range of `>=4.8.4 <6.1.0`. Linting the codebase matters more than being on the
newest compiler, so TypeScript is pinned at 5.9.3.

### D7. ESLint 9, and the config file is `eslint.config.mjs`

ESLint 10 is current, but the surrounding plugin ecosystem (`eslint-plugin-react` in particular)
is still settling on it. ESLint 9.39.5 is the flat-config baseline every plugin here supports.
The config carries the `.mjs` extension so it stays an ES module regardless of what
`package.json` says about `type`.

### D8. Renderer entry points are added to the build config as each surface lands

`electron.vite.config.ts` declares one Rollup input per renderer HTML entry. Rather than commit
six entries pointing at files that do not exist yet, entries are added in the phase that builds
the surface. The alternative — probing the filesystem from the build config — hides which
surfaces exist behind indirection.

### D9. `strict` is not the whole story

`tsconfig.node.json` and `tsconfig.web.json` both enable `noUncheckedIndexedAccess`,
`noImplicitOverride` and `noFallthroughCasesInSwitch` on top of `strict`. The first matters for
the vision code, where pixel-buffer indexing is everywhere; the last matters for the timer state
machine, whose transitions are exhaustive `switch` statements.
