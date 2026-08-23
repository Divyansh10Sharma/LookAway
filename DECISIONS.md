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

## Phase 2 — Foundations

### D10. `SettingsService` is the only Electron-aware part of persistence

Everything that decides what a valid setting _is_ — the schema, the defaults, the migration chain
and the repair logic — lives in `src/shared/schema/`, which imports nothing from Electron or Node.
`SettingsService` is a thin shell around `electron-store` that treats the store as a dumb blob:
it reads one key, hands the raw value to `parseSettings`, and writes the result back.

The payoff is that the entire persistence contract is unit-testable in plain Node with a
seven-line fake store, including the failure modes that matter — a locked file, a truncated file,
a store written by a future version. `tests/unit/settings-service.test.ts` covers all of them
without launching an app.

### D11. A corrupt store is repaired field by field, not discarded

The obvious implementation of "fall back to defaults" throws away every setting the user has ever
changed because one number went bad. `parseSettings` instead validates each key on its own and
recurses one level into nested sections, so a corrupt `timer.breakSeconds` costs the user that one
field and nothing else. Repaired paths are returned to the caller and logged by name.

Verified against a real launch: hand-corrupting `timer.workMinutes` and the whole `overlay`
section in `settings.json` left `theme: dark` intact and logged
`Repaired invalid settings: timer.workMinutes, overlay`.

### D12. Settings paths reject inherited keys and over-deep paths

Settings paths arrive over IPC as plain strings, and the first implementation resolved
`__proto__` to `Object.prototype` (making it look like a valid path) and silently accepted
`timer.workMinutes.extra` by ignoring the third segment. `splitPath` now rejects anything that is
not one or two non-empty segments, and shape lookups go through `Object.hasOwn`. Both cases are
covered by tests in `tests/unit/settings-schema.test.ts` and at the IPC boundary in
`tests/integration/ipc-contract.test.ts`.

### D13. Channels are declared per phase, and the registry asserts completeness at startup

`src/shared/ipc/channels.ts` lists only channels that have a handler today; each phase adds its
own. `IpcRegistry.assertComplete()` runs at the end of bootstrap and throws if any declared
channel was left unhandled, which turns "the renderer gets a rejected promise three screens deep"
into "the app refuses to start". Two type-level assertions in `contract.ts` keep the channel enum
and the contract map from drifting apart in either direction.

### D14. `app:getInfo` replaces `app:getVersion` and `app:getPlatform`

SPEC.md §10 lists the two separately. Version, platform, Electron and Chrome versions are always
wanted together (the About page shows all four) and never change during a run, so one round trip
returns an `AppInfo` record instead of two.

### D15. `settings:set` carries its value unvalidated across the wire, on purpose

The registry validates every payload with Zod before a handler sees it, but the schema for a
settings _value_ depends on which path is being written. So the channel schema checks that `path`
is a real settings path and lets `value` through, and `SettingsService.set` re-validates it
against the schema for that exact path, rejecting the write if it fails. Validation still happens
before anything is stored — it just happens one layer in, where the path is known.

### D16. `IpcChannel` is a frozen object, not a `const enum`

SPEC.md §4 asks for a `const enum`. TypeScript's `const enum` is incompatible with
`isolatedModules`, which every bundler in this stack requires. A frozen object with
`as const` plus a derived union type gives the same call-site ergonomics and the same exhaustive
union, and it survives being imported across the main/preload/renderer boundary.

### D17. Services that touch `screen` or `powerMonitor` are built inside `start()`

Constructing `DisplayService` at module scope crashed the app on launch: Electron's `screen`
module throws if it is touched before the `ready` event. `src/main/index.ts` therefore builds the
window manager and the IPC registry at module scope (both are inert until used) and everything
else inside `start()`, which runs after `app.whenReady()`.

## Phase 3 — Timer core

### D18. The machine stores a deadline, never a tick count

`TimerService` keeps an absolute `phaseEndsAt` and derives remaining time from the clock on every
read. A tick that arrives late — the event loop was blocked, the machine was busy — costs no
accuracy, where a counter of elapsed ticks would drift by exactly the amount it was late. There is
a test for this: jump the clock eight seconds with no tick firing, let one tick land, and the
remaining time is still correct to the millisecond.

Remaining time is clamped to `[0, totalMs]` on read, because an NTP correction mid-interval can
otherwise push a deadline outside its own phase.

### D19. Time is injected, not mocked

The constructor takes `now`, `setInterval` and `clearInterval`. Tests supply a `FakeClock` that
can either _advance_ time with intervals firing (the machine running normally) or _jump_ time with
no interval firing at all (the machine asleep). Global timer mocking cannot express that
difference, and that difference is precisely what the sleep/wake requirements are about.

### D20. `setPhase` is the only place the phase changes, and it emits the event

The first implementation emitted `phaseChange` from `transitionTo`. Two paths change phase without
setting a new deadline — pausing, and crossing the PRE_BREAK boundary — so both changed the phase
silently, and nothing downstream would ever have learned about a pause. Emission moved into
`setPhase`, which every path already goes through. Caught by the transition-sequence test, not by
inspection.

### D21. PRE_BREAK shares the work deadline

The heads-up window is not a phase with its own countdown; it is the last N seconds of the work
interval. `remainingMs` and `totalMs` in PRE_BREAK are still the work interval's, so the overlay's
progress ring sweeps continuously through the boundary instead of snapping to a new scale.

### D22. Changing an interval's length restarts that interval

Scaling the remaining time proportionally means dragging the work slider from 30 down to 20 while
25 minutes in fires a break the instant you let go. Restarting is what every eye-care app the
author has used does, and it is what people expect from a slider. Only the interval you are
currently in is affected, and only when its own length changed.

### D23. "Skip break" during work arms a flag rather than doing nothing

The tray and overlay menus both offer "Skip next break" while work is running. Calling
`skipBreak()` during WORK sets `skipNextBreak`, so when the break falls due it is logged as skipped
and work restarts without the break screen ever appearing. During PRE_BREAK or BREAK the same call
ends the break immediately. One method, two sensible readings of the same verb.

### D24. Screen time lives in its own accumulator

`ElapsedAccumulator` tracks elapsed wall-clock time across start/stop episodes and drains on read,
so `StatsService` can poll it on its own schedule without double-counting. Pulling it out of the
state machine removed a second concern from `setPhase` and made both halves testable on their own.

### D25. `TimerService` is 335 lines, and stays one file

Over the ~300-line guidance in SPEC.md §2. The alternative is splitting the system inputs — idle,
sleep, fullscreen — away from the transitions they trigger, which would leave no single place
where the machine's behaviour can be read off and checked against the spec. For a finite state
machine whose transitions must be exhaustive and reviewable, one file is the more maintainable
choice. The two genuinely separable pieces (the typed emitter and the screen-time accumulator) are
already extracted.

### D26. The timer's IPC channels land with the timer, not with the overlay

Phase 3 is specified as the state machine "before any timer UI exists", and there is none: no
window renders a countdown yet. But wiring `timer:*` now means the machine is exercised by the
running app from the moment it exists — a real 1-minute cycle was verified end to end in the log
before this phase was committed — and Phase 4 can be purely about the overlay window.
