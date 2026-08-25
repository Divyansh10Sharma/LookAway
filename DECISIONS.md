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

## Phase 4 — Overlay

### D27. The countdown ring is animated by CSS, not by JavaScript

The obvious implementation is a `requestAnimationFrame` loop recomputing the arc every frame. That
burns CPU sixty times a second to move a 20-minute countdown by one 1200th of a circle — invisible
work, on a widget that is supposed to sit at under 1% idle CPU.

Instead React writes a new `stroke-dashoffset` once per second, when the main process broadcasts,
and a `1000ms linear` transition carries the arc between the two values. The browser interpolates
on its own, and the overlay runs _no JavaScript at all_ between updates. The ring is keyed by
phase, so a phase change re-mounts it and the arc jumps to its new position instead of sliding
across the dial.

### D28. Dragging goes through IPC, and only the main process knows about edges

The renderer captures the pointer and reports absolute screen coordinates; the main process owns
every decision about where the widget may land, because only it can see work areas, display
boundaries and DPI scaling. `-webkit-app-region: drag` is not used at all, as SPEC.md §5 requires:
it swallows pointer events on everything inside the draggable region, which would cost the widget
its buttons.

Moves are coalesced to one per animation frame, so a fast drag sends about 60 messages a second
rather than one per pointer event.

### D29. Snapping happens on release, not during the drag

Snapping mid-drag makes the pointer and the widget disagree about where they are — the widget
jumps to an edge while the cursor is still 15 pixels away, and every subsequent move fights it. So
`setPosition` tracks the pointer exactly while the button is down (`commit: false`) and snaps once
on release (`commit: true`), easing into place over 140ms. That eased move _is_ the magnet
animation.

### D30. Overlay positions are keyed by a hash of the display arrangement

`overlay.positions` maps a layout hash to a position. The hash is built from each display's
geometry and scale factor, sorted, so it identifies "this exact monitor arrangement" rather than
relying on display ids, which are not stable across reboots on every platform. Undocking a laptop
therefore restores where the widget sat when undocked, and re-docking restores the docked spot,
because both entries survive independently. Verified end to end: dragged to (36, 29), quit,
relaunched, and the widget came back at (36, 29).

### D31. Click-through reads Alt off mouse-move events, not the keyboard

A window with `setIgnoreMouseEvents(true)` never takes keyboard focus, so a `keydown` listener for
the Alt modifier would never fire. But `forward: true` keeps delivering _mouse_ events to the
renderer even while clicks pass through, and every one of them carries `altKey`. Reading the
modifier off the movement is what makes the requirement implementable at all. The 400ms dwell
restarts on each move, so it fires when the pointer comes to rest rather than merely crossing the
widget.

### D32. The overlay window is `focusable: false`

Clicking the widget's pause button must not pull focus out of whatever the user is typing in. A
non-focusable window still receives mouse and pointer events on Windows, macOS and Linux, so the
drag handler and the buttons work as normal.

### D33. `OverlayService` is a new file, not in the spec's tree

SPEC.md §4 lists `windows/overlayWindow.ts` but no service to go with it. Position persistence,
display-change recovery, size re-anchoring and the snap animation are behaviour with state, not
window construction, and putting them in the window factory would have made it a god file. The
factory now does nothing but build a `BrowserWindow` with the right options.

### D34. The expanded widget is 232px, not the ~200px in the spec

Verified by screenshotting the running app: at 208px the "TO BREAK" caption truncated to an
ellipsis and the countdown clipped. 232px fits the ring, an `MM:SS` countdown in tabular numerals,
the caption and three 28px controls with room to breathe.

### D35. The coach-mark is deferred to Phase 9

SPEC.md §8 asks for a one-time "Drag me anywhere" coach-mark when the overlay first appears, and
§9 ties it to the end of the setup wizard. It cannot render inside a 64px transparent window — it
would be clipped — so it needs a window of its own, which belongs with the setup flow that
triggers it. Shipping a clipped version now would have been worse than shipping it in the phase
that owns it.

## Phase 5 — Break screen

### D36. Break screens are shown exactly when the timer is in `BREAK`

The first implementation opened them on `breakStarted` and closed them on `breakEnded`. That is
wrong, and a test caught it: postponing from the break screen calls `postpone()`, which moves the
machine to `WORK` without ever ending a break — so the screens stayed up, covering every display,
with a countdown frozen at whatever it read. Pausing mid-break had the same effect.

`BreakService` now keys off `phaseChange`: entering `BREAK` opens the screens, leaving it closes
them, whatever the reason. `breakEnded` still arrives first when there is one, and is used only to
decide _how_ to close — with the confirmation, or immediately.

### D37. The confirmation only follows a break that ran its course

A completed break gets the closing note and "Nice — back to it", fading over 800ms before the
windows close. A break the user cut short — skipped, postponed, paused — gets neither: they asked
for their screen back, and making them watch an animation first would be the app having the last
word. Verified frame by frame against the running app.

### D38. Break windows cover the work area, not the whole screen

Leaving the taskbar and dock visible is deliberate. Combined with a backdrop that never reaches
full opacity, the break reads as a curtain drawn over the work rather than a kiosk the user has
been locked into — which matters for an app whose whole job is interrupting people.

### D39. Strict mode refocuses; it does not trap

"Blocks input for the break duration" cannot be honestly implemented on a desktop OS, and should
not be. Strict mode hides the skip button and pulls focus back to the break window if the user
clicks away — and the screen states its own escape hatch in plain words, because the triple-Esc
exit is not a secret to be discovered. Only the focused display refocuses, so a second monitor
stays usable for reading.

### D40. Skipping needs a hold or a second click

A single reflexive click must not dismiss a break; that is how a break reminder becomes something
you swat away without noticing. `SkipButton` accepts a 600ms press-and-hold — with a fill showing
the progress, so nothing feels stuck — or two clicks within two seconds. It stays styled as a
quiet tertiary control: always available, never the obvious thing to press.

### D41. The sounds are synthesised by a script in the repository

`scripts/generate-sounds.mjs` writes `chime.wav` and `soft-ding.wav` from a few sine waves under
an exponential decay. Nothing was downloaded, so there is no CDN dependency and no licence
question. Both are deliberately soft, with a 12ms attack: an app that interrupts people should not
also startle them.

### D42. One window plays each sound, chosen by the main process

The main process has no audio output, so `SoundService` decides _whether_ a sound plays and hands
it to exactly one renderer. Picking one matters: break screens are created per display, and three
monitors must not mean the same chime three times, slightly out of phase. A break window is
preferred while a break is running because it is guaranteed to exist at both ends of one.

### D43. Chromium's autoplay policy is disabled for the app's own windows

Break screens and toasts appear without a click, so their chime would be blocked as unrequested
autoplay under the default policy. `autoplay-policy=no-user-gesture-required` is set before the
app is ready. The sounds are the user's own setting, bundled locally, and play only in the app's
own windows. (The switch was set as a guarantee; audio output itself was not verifiable in this
environment.)

### D44. `index.ts` is a launcher; `app/bootstrap.ts` is the composition root

Wiring five services and four handler modules pushed `index.ts` past the ~80-line budget in
SPEC.md §4. The dependency graph moved to an `Application` class, leaving `index.ts` at 37 lines
that do nothing but set up logging, take the single-instance lock, and hand over to `Lifecycle`.
The two hold mutual references — `Application` needs `quit`, `Lifecycle` needs `start` — so both
consts carry explicit type annotations, which TypeScript cannot infer through the cycle.

## Phase 6 — Tray, shortcuts, idle, power

### D45. The full-screen guard works on macOS and says so plainly elsewhere

Electron exposes nothing about another application's foreground window, and this project takes no
native dependencies. On macOS there is a real signal: a full-screen app hides the menu bar and the
dock, which makes the primary display's work area equal its full bounds. `FullscreenWatcher` reads
that. On Windows and Linux there is no equivalent without calling the platform API through native
code, so the watcher reports `supported: false`, never starts its poller, and the dashboard will
say the guard is unavailable rather than offering a switch that quietly does nothing.

SPEC.md §5 asks to "detect per-OS as best you can; degrade gracefully where you can't". Pretending
to support it everywhere would have been the worse reading.

### D46. Releasing an automatic pause is never gated on the setting that caused it

Found by a test. `notifyFullscreen(false)` used to return early when `pauseOnFullscreen` was off —
so turning the setting off while the guard was applied stranded the timer in `AUTO_PAUSED` with
nothing left that could release it. Releasing now always runs, and `notifySettingsChanged` also
releases the guard the moment the setting is switched off, rather than waiting up to three seconds
for the watcher's next poll.

The general rule: a guard must be at least as easy to remove as it was to apply.

### D47. Settings version 2 adds a `hints` section

One-time hints — the Windows "your app is still in the tray" balloon, and the overlay coach-mark
in Phase 9 — each need a flag that flips once and never flips back. They live in a new `hints`
section, which meant a real migration rather than a hypothetical one.

The v1 → v2 migration marks _existing_ users as having already seen every hint. Someone upgrading
has been running the app for weeks; explaining where the window went would be noise. A fresh
install starts with both flags false and gets the hints properly.

### D48. Idle is polled, because no platform reports it as an event

There is no "the user went idle" notification anywhere. `getSystemIdleTime` is cheap and the
shortest threshold the schema allows is 30 seconds, so a five-second poll notices an absence well
inside the resolution anyone perceives. A platform that cannot report idle time at all (some Linux
sessions) logs a warning and keeps the timer running rather than failing.

### D49. Shortcut failures are data, not errors

A global shortcut is a shared resource: another application may already own the combination.
`ShortcutService` reports a typed status per action — registered, or `taken-by-another-app`,
`duplicate`, or `invalid` — and the dashboard turns that into the inline warning SPEC.md §7 asks
for. One clash costs only that shortcut; the other three still register. Accelerators are sanity-
checked before being handed to Electron, which throws rather than returning false on a malformed
string.

### D50. One menu template, two surfaces

SPEC.md §7 asks for the tray menu to mirror the overlay's, so `windows/appMenu.ts` (renamed from
`overlayMenu.ts`) owns one template that both build from. "Hide overlay" became a "Show overlay"
checkbox in the process: from the tray, that is the only way back once the overlay is hidden.

The tray tooltip updates about once a second, which is cheap. The native menu is rebuilt only when
the phase changes or a setting it displays changes, because rebuilding a native menu every second
is not.

### D51. Icons are drawn by a script, not downloaded

`scripts/generate-icons.mjs` rasterises the eye mark — a vesica outline with a filled pupil — and
writes the PNGs with a small encoder built on `node:zlib`. The mark was chosen because it survives
being sixteen pixels wide, which most eye glyphs do not. 4×4 supersampling gives the antialiasing
that keeps it legible at tray size. Same reasoning as the sounds: nothing downloaded, no licence
question.

macOS gets black-on-alpha `Template` variants so the icon follows the menu bar's theme; Windows
and Linux get the coloured pair. **Packaging note for Phase 11:** `resources/tray/` must be listed
in `extraResources`, since `TrayService` reads it from `process.resourcesPath` in production.

## Phase 7 — Dashboard UI

### D52. Controls own no copy of their value

Every control writes straight to the main process, which validates, persists and broadcasts; the
`settings` prop the page renders from _is_ that broadcast. There is no local mirror to drift, and
a rejected write simply leaves the control where it was — the UI cannot show a value the store
does not hold.

The one exception is `Slider`, and it has to be: dragging fires dozens of changes a second, and
each would be a schema validation and a disk flush. It holds the value locally while the pointer
is down and calls `onCommit` once, on release. The number box beside it commits on blur or Enter,
which also stops a half-typed `2` on its way to `25` being rejected as below the minimum.

### D53. Two thousand-word settings pages are made scannable by one repeated shape

`SettingRow` is label, a single line saying what the setting does, and the control — used for all
twenty-odd settings. That regularity is what makes a page this long readable, and it is what
SPEC.md §8 is describing.

Dependent controls dim rather than vanish: the glasses interval is visible but disabled while
glasses mode is off, so the page does not reflow as you toggle things and you can see what
enabling it would give you.

### D54. `Slider` adjusts state during render, not in an effect

Syncing a prop into state inside `useEffect` is a lint error under `react-hooks`, and rightly so:
it paints the stale value first and the correct one a frame later. The component compares the
prop against a `lastCommitted` state value during render and adjusts if they differ — React's own
documented shape for "reset state when a prop changes".

### D55. Native `<select>` and native `<dialog>`

`Select` is a styled native `<select>`, and `Modal` is a real `<dialog>`. Both bring keyboard
navigation, type-ahead, focus trapping and Escape handling that a div-based reimplementation gets
subtly wrong, and SPEC.md §8 asks for full keyboard navigation. The styling covers the parts that
are stylable and leaves the popup itself to the platform, which is also what makes it feel native.

### D56. The theme is CSS variables and one attribute

`useTheme` resolves `system` against `prefers-color-scheme`, _follows_ it live, and writes
`data-theme` onto the document element. Every colour in the app is a variable, so a theme change
is one attribute write and no component re-renders at all. The accent works the same way: setting
`--accent` repaints every control that references it.

Verified against the running app: switching Theme to Light and the accent to emerald repainted
the whole window immediately, with no restart.

### D57. The chart is forty lines of SVG

SPEC.md §7 asks for a hand-rolled chart, and for seven stacked bars that is the right call by a
wide margin — a charting library is hundreds of kilobytes to draw seven rectangles. Taken breaks
sit below skipped ones so the useful comparison is read off the base line, which is the only place
a stacked bar is honest. A day with no activity gets a thin stub rather than nothing, so the
absence is visibly a zero rather than a gap.

### D58. Inter is committed to the repository, not installed as a dependency

`resources/fonts/` holds the two Latin subsets of Inter Variable, lifted from
`@fontsource-variable/inter` and committed alongside the SIL licence, with a README recording
exactly how to refresh them. The package itself is _not_ a dependency: the files never change, and
carrying a dependency to supply two static files that must be bundled anyway is not worth it.

### D59. The full-screen toggle is disabled where the guard cannot work

Following D45: on Windows and Linux the switch is disabled, carries a tooltip explaining that
detecting another app's full-screen state needs an API the platform does not offer, and shows a
"macOS only" badge. Offering a switch that silently does nothing would be worse than not offering
one.

### D60. The network-purity scan matches call syntax, not bare words

The About page explains to the user, in prose, that the app makes no `fetch` calls — and the
original scan flagged it, because it matched the word. The pattern now requires call syntax
(`fetch(`, `new WebSocket`, `navigator.sendBeacon(`, `.open('POST'`), and the test carries eight
positive and four negative cases pinning down that it still catches every real violation. A test
that fires on prose is a test people learn to work around.

## Phase 8 — Vision

### D61. `src/vision/` describes images structurally, not as `ImageData`

SPEC.md §6 asks for the vision maths to be unit-testable in Node against fixture images, but
`ImageData` is a DOM type that Node does not have. Every function there takes an `RgbaImage` — a
width, a height, and a byte array — which a browser `ImageData` satisfies structurally without
being one. The same code runs against a real camera frame in the renderer and a synthetic fixture
in Node, with no adapter and no `any`.

The same reasoning drives `FaceLandmarkProvider`: MediaPipe needs a DOM and a WASM runtime, so it
sits behind an interface, and the detector is tested against hand-written landmarks.

### D62. A feature that saturates is not a feature

The first feature vector measured "longest horizontal run" in the eye regions. Probing the
fixtures showed it reading 0.955 for a bare face and 0.955 with glasses on: an eyebrow is a
shallow curve a few pixels thick, so every row through it contains a long contiguous run and the
measure pins. It contributed nothing but a large constant.

It was replaced with a count of distinct horizontal _bands_, which separates one brow from a brow
plus a top bar plus a lower rim — the thing that actually differs. The lesson generalises: a
feature has to be checked against both classes before it is trusted, not just against the one it
was designed for.

### D63. The built-in weights are a starting point, and the detector knows it

The default model was set from measurements on the synthetic fixtures. Those reproduce the
_structure_ the features look for, but they are drawings, and a real face's absolute values will
differ. Rather than pretend otherwise, an uncalibrated detector refuses to commit unless it is
well clear of the boundary — `UNCALIBRATED_CONFIDENCE_FLOOR`, a third refusal rule alongside "no
face" and "the frames disagreed".

That is what "bias toward not notifying" means in practice: no verdict, so no reminder. It is also
why calibration exists, and why the Settings panel says plainly when it has not been run.

### D64. Calibration is a nearest-mean classifier scaled by within-class spread

Ten samples a side is not enough data for anything with more capacity, and anything with more
capacity would fit the lighting in the room the samples were taken in. Fisher's linear
discriminant with a diagonal covariance needs no iteration, cannot fail to converge, and leaves
the weights interpretable. The fit is rejected outright when the two classes overlap, and the
built-in defaults are used instead — a bad fit is worse than no fit.

### D65. Camera-on time is dominated by the driver, not by this app

The spec targets under 600ms with the camera live. Measured on Windows, a check splits into about
**1600–2100ms inside `getUserMedia`** while the driver brings the device up, and **~350ms**
actually grabbing frames. Only the second half is under this app's control, and it was tightened
(one warm-up frame instead of two, 100ms spacing instead of 120ms).

The first half is the camera taking as long as it takes. The only way to avoid paying it every
check would be to hold the device open between checks, which is precisely what this feature must
not do. Both numbers are logged separately so the distinction is visible rather than buried, and
the honest total is what the dashboard reports. On hardware that opens instantly — most Macs, many
UVC devices — the 600ms target is met; on this Windows laptop it is not, and it cannot be.

### D66. The frames are stopped before anything looks at them

`captureFrames` puts every step after `getUserMedia` inside a `try`, with `track.stop()` in the
`finally`. Inference happens _after_ that block returns, so however long it takes, it is not
camera-on time — and a failure part-way through still closes the camera. Both the camera window's
copies and the worker's copies are zeroed when the check finishes.

### D67. MediaPipe's ES-module WASM build, loaded from blobs

This took four attempts and each failure was informative, so it is worth recording.

MediaPipe ships two WASM runtimes. The classic one publishes its Emscripten factory by declaring a
top-level `var`, which only becomes a global under `importScripts` in a _classic_ worker. Vite's
development server produces a **module** worker whatever `worker.format` says, and in a module
worker `importScripts` throws `TypeError` — which MediaPipe catches and silently falls back to a
dynamic `import()`, leaving the factory in module scope and failing with "ModuleFactory not set".
Forcing a classic worker in dev instead produced "Cannot use import statement outside a module",
and hand-patching the glue produced "custom_dbg is not defined", because the generated code
expects several top-level names to be globals.

`vision_wasm_module_internal.js` is MediaPipe's ES-module build, and its tail is exactly
`globalThis.ModuleFactory = ModuleFactory; globalThis.custom_dbg = ...`. It is the file intended
for this case. The worker is a module worker in development and in the build, so both behave the
same.

All three artefacts — model, loader, WASM binary — are read from disk by the main process and
handed to the worker as bytes, which it serves to MediaPipe as blob URLs. A path would make
MediaPipe `fetch` it, and this app makes no requests; and the development server rewrites `.js` it
serves, which corrupts a glue script that has to arrive verbatim.

### D68. The model is committed, not downloaded on install

`resources/models/` holds 16MB: the pinned float16 FaceLandmarker bundle and MediaPipe's WASM
runtime. `scripts/fetch-model.mjs` reproduces it, but the files themselves are committed so a
clean clone runs entirely offline — which is what makes "zero network requests at runtime"
trivially true rather than dependent on a successful postinstall.

A missing runtime is handled anyway: `ModelLoader` reports it, glasses mode shows
`model-unavailable` with the command to fix it, and nothing else is affected.

### D69. Renderer consoles are mirrored into the main log

The camera window has no UI at all. When its first capture failed, there was nowhere for the
reason to appear — the main process saw only a timeout. `WindowManager` now forwards every
renderer's warnings and errors into the main log, tagged with the window they came from, with
everything quieter included only in development. Diagnosing the WASM loading above would have been
guesswork without it.

## Phase 9 — The detachable setup module

### D70. Three things live outside the removable unit, and each earns its place

`src/main/setup/` holds exactly one file, as SPEC.md §9 requires. Three pieces that the setup flow
needs are deliberately _not_ in it, because deleting it must not break them:

- **`maybeRunSetup` in `lifecycle.ts`** — the single call site, and the only place in the main
  process that knows a setup flow can exist at all.
- **`src/shared/types/setup.ts`** — `lifecycle.ts` has to describe the shape of something that may
  not be there. `SetupDeps` is expressed purely as functions, so the module depends on
  capabilities rather than on any service.
- **`src/main/ipc/handlers/setup.ts`** — `IpcRegistry.assertComplete()` refuses to start an app
  with a declared channel and no handler. This is not a workaround for that check: marking setup
  done is a settings write, and settings outlive the wizard that writes them.

### D71. An unresolved _dynamic_ import is a Rollup error, not a warning

The spec suggests configuring the build so a missing module is a warning. It is not: `onwarn`
never sees it, and the build fails with "Could not resolve". The detachability test caught this
immediately, which is the entire reason for writing it as a real build rather than a static check.

The fix is the other half of the spec's sentence — mark the path external. It is marked external
only when the file is _absent_, so a present module is still bundled normally. The build config
consults the filesystem for exactly two things, and both are this same case.

### D72. TypeScript needs an ambient fallback, which forces a path alias

`tsc --noEmit` has to keep succeeding with the module deleted, and a relative import of a missing
file is an error nothing suppresses — not `skipLibCheck`, not `onwarn`, not a comment. Ambient
`declare module` only applies to non-relative specifiers, so the call site imports through a
`@setup/*` alias and `src/shared/types/setup-module.d.ts` declares the fallback.

When the real file exists, path resolution finds it and the declaration is ignored — so the module
is still fully type-checked against `SetupModule` and `SetupDeps`, and a mismatch is still a
compile error. The declaration uses inline `import()` types because a top-level `import` would
make the file a module, and `declare module` inside a module means augmentation, which requires
the target to exist.

### D73. "Run setup again" restarts rather than reopening the window

Settings clears `setup.completed` and relaunches, so the wizard is only ever reached through
`maybeRunSetup`. A second path to open it would be a second thing to get wrong when the module has
been deleted — and this way the re-run exercises exactly the code path the detachability test
covers.

### D74. Skipping is an answer, not a deferral

Closing the wizard, pressing Escape, and clicking "Skip setup" all mark setup complete. Someone
who dismissed it does not want it again at every launch; Settings → "Run setup again" is the way
back. The window's close button therefore means the same as skipping, which is also why
`setupModule.run()` reads `setup.completed` back rather than trusting how the window closed.

### D75. The coach-mark reuses the toast window

SPEC.md §8 asks for a one-time "Drag me anywhere" hint beside the overlay. It wants exactly what
the toast already does — slide in, count itself down on a thin line, pause on hover, never take
focus — and differs only in where it sits and what it says. So `ToastPayload` gained a `variant`
and `createToastWindow` an optional position, rather than a fourth near-identical window surface
being written.

It cannot live _inside_ the overlay window: that window is sized exactly to its content, because a
transparent window is hit-testable across its whole rectangle and any padding would swallow clicks
meant for what is behind it.

The flag flips when the hint is _shown_, not when it is dismissed — a user who never notices it
should still not be shown it again next launch.

### D76. Verifying the wizard took three attempts, and none of them were app bugs

Worth recording because the failure mode is easy to repeat: a window search matching titles by
substring found an unrelated window; a stale window handle from a killed instance reported
`-32000,-32000`, the signature of a minimised window; and a capture eight pixels off the window
origin returned a uniform dark rectangle that looked exactly like a blank render.

The app was correct each time. What settled it was a log line from inside Electron reporting the
window's own bounds and visibility — `setupWindow.ts` still logs it. When verifying a GUI from
outside, the application's own account of itself beats a screenshot.

## Phase 10 — Polish

### D77. The countdown ring cost 78% of a core, and the fix was to animate less

Profiling the running app found idle CPU at **78% of one core**: 54% in the GPU process, 26% in a
renderer. Against a target of 1%.

The cause was D27's own design. Animating `stroke-dashoffset` with a one-second CSS transition
does avoid a JavaScript frame loop — but it replaces it with a _continuous repaint_, and for the
overlay that repaint lands on a transparent always-on-top window, which the compositor must blend
with everything beneath it, sixty times a second, forever.

`ringTransitionMs` now asks what the animation is worth. Over a twenty-minute interval the arc
advances 0.08% per second — invisible, and paid for at 60fps. Over a twenty-second break it
advances 5% per second, which reads as motion. So short intervals animate and long ones step, once
a second, when the broadcast arrives.

Measured after: **4.0% of a core in development, 2.4% in the production bundles** — 0.30% of an
eight-core machine. The GPU process went from 54% to 1.0%.

The lesson is not "CSS transitions are slow". It is that "no JavaScript runs" was the wrong thing
to be measuring, and I only found that out by profiling rather than reasoning.

### D78. Closing the dashboard closes it

The window was hidden on close and kept alive, costing a whole renderer process — measured at
82MB — to display nothing. It holds no state of its own; everything it shows is read from the main
process when it opens. Destroying it costs a few hundred milliseconds on next open and takes the
resident set from 416MB to 334MB, which is the state the app is in most of the time.

With `minimizeToTrayOnClose` off, closing the last window now quits, which is what turning that
setting off is asking for.

### D79. Memory: 334MB against a 200MB target, and that is the floor

Measured on the production bundles with the app in its normal state — tray, overlay, no dashboard:

| Process           | RSS       |
| ----------------- | --------- |
| browser           | 104MB     |
| GPU               | 96MB      |
| overlay renderer  | 83MB      |
| utility (network) | 49MB      |
| **total**         | **334MB** |

There is nothing left to remove without removing a window. Chromium's per-process baseline on
Windows is 50–100MB, and four processes is the minimum for one Electron app with one transparent
always-on-top window. The 200MB target is not reachable on this platform; on macOS and Linux the
same build measures lower, but not by enough to change the conclusion. Recorded rather than
quietly dropped.

### D80. Each accent needs two shades, because one cannot serve both themes

The contrast audit found white text on the emerald button at **2.54:1** and on amber at
**2.15:1** — genuinely hard to read, against a 4.5:1 requirement. The cause was a single hex per
accent, used both as a ring on a near-black card and as a button fill carrying white text. A
colour bright enough for the first is too light for the second.

Each accent now carries a light-theme shade and a dark-theme shade, and each shade carries the
foreground that reads on it. All ten combinations clear 4.5:1 for text and 3:1 as a ring.
`useTheme` applies the pair for the resolved theme, so switching theme changes both.

### D81. Accessibility claims are computed, not asserted

The first version of the contrast note in `globals.css` stated ratios in a comment. Comments do
not fail when someone adjusts a colour.

`tests/unit/contrast.test.ts` parses the real tokens out of `globals.css` and the real palette out
of `accent.ts`, computes WCAG luminance, and asserts the ratios — 43 checks. It found six genuine
failures on its first run, including the two accents above and a border at 1.45:1 that had been
described as adequate.

`tests/unit/reduced-motion.test.ts` does the same for motion: every stylesheet that animates
anything must carry a `prefers-reduced-motion` block, and the global override must use
`!important`, because the countdown rings set their transition as an inline style that no ordinary
selector can beat.

It parses the sources rather than importing them — `tests/` compiles under the Node project, which
deliberately has no `@renderer` path.

### D82. Screenshots are a poor way to verify a GUI from outside, and I overused them

Three separate captures this phase returned unrelated windows: a substring title match, a refused
`SetForegroundWindow`, and a stale window handle. Each time the app was fine and the measurement
was wrong — and each capture took an image of whatever else happened to be on the screen.

What actually settled every question was the application's own account of itself: a log line
reporting window bounds and visibility, a profiler reading process CPU, a test computing contrast
from the shipped tokens. Screenshots were useful for judging _design_; they were the wrong
instrument for judging _correctness_, and the numeric checks are both more reliable and repeatable
in CI.

## Phase 11 — Packaging

### D83. A settings file that is not JSON stopped the app from starting

Found by verifying the installer, and the most valuable thing this phase turned up.

`electron-store` reads and parses the settings file inside its **constructor**. `SettingsService`
had a try/catch around `store.get()`, which is too late — the throw happens before any method is
called. A file that is not valid JSON therefore took the app down at boot, with nothing but an
unhandled rejection in the log.

The trigger was mundane: a UTF-8 byte-order mark. PowerShell's `Set-Content -Encoding utf8` writes
one, as do several Windows editors. `parseSettings` handles settings that are structurally wrong;
this needed handling a file that is not JSON at all.

`openStore` now catches it, moves the unreadable file aside as
`settings.corrupt-<timestamp>.json` rather than deleting it, and starts fresh. If even that fails —
a locked profile, a read-only volume — it falls back to an in-memory store, so the app runs and
simply cannot remember anything. Verified end to end against the packaged build with a genuinely
corrupt file in place.

### D84. The `.ico` is generated, not converted

electron-builder can derive a Windows icon from a PNG, but the sizes it picks are its own.
`generate-icons.mjs` now writes a proper multi-resolution `.ico` — 16, 32, 48, 64, 128 and 256 —
chosen for where Windows actually uses them: the taskbar and title bar, the desktop, and the large
view in Explorer and the installer. Same reasoning as the sounds and the tray icons: the artwork
in the shipped installer is something this repository produced.

### D85. Uninstalling asks before deleting user data

`deleteAppDataOnUninstall` is either true or false, and both are wrong. Keeping data silently
leaves a stale config for the next install to inherit; deleting it silently loses thirty days of
history on what may have been a reinstall. `installer.nsh` asks, defaults to keeping on a silent
uninstall, and skips the question entirely during an upgrade.

It also closes a running instance before replacing files — without which the installer either
fails on a locked executable or leaves the old version running against new resources — and removes
the login-item registry value whatever the user chose about their data, because leaving it would
have Windows try to launch an application that is gone.

### D86. What was verified, and on what

The full Windows cycle was run against the real installer: silent install, install directory,
Start Menu and desktop shortcuts, uninstall registry entry, launch from the Start Menu shortcut,
launch-at-login registering the correct path in `HKCU\...\Run`, and a silent uninstall that left
nothing behind but the user data it was told to keep.

The packaged app was also confirmed to load the vision runtime from `process.resourcesPath` —
`Loaded the vision runtime (15.8 MB)`, MediaPipe initialised, a capture completed — which is the
part of the resource layout that only packaging exercises.

**Not verified here:** the macOS `.dmg` and the Linux `AppImage`. `dist:linux` packages correctly
(`release/linux-unpacked/` is complete, resources and all) but the AppImage step itself needs
symlinks, which Windows refuses without elevation; `dist:mac` needs macOS for the universal binary
and the `.icns`. Both configurations are written and reviewed, and neither has been run.

### D87. Nothing is signed, and the README says so

Signing needs certificates this project does not have. Rather than leave users to discover it,
the README states what each platform does on first run and how to get past it — SmartScreen on
Windows, Gatekeeper's outright refusal on macOS with both ways round it, and `chmod +x` for the
AppImage.

The macOS entitlements request the camera and nothing else. `com.apple.security.network.client` is
deliberately absent: the app makes no network requests, and its absence means the sandbox would
refuse one even if some dependency tried.

## Phase 12 — Docs and final QA

### D88. The tray icon path used the wrong signal for "am I packaged?"

`TrayService` tested `process.env.ELECTRON_RENDERER_URL`, which is set only by the _dev server_.
`electron-vite preview` runs the production bundles from the project directory without it, so the
check took the packaged branch and looked for the icons inside Electron's own resources folder.
The app started with no tray at all — logged, survivable, and silently wrong.

`ModelLoader` had used `app.isPackaged` all along. Both now do. The lesson is narrow but general:
an environment variable set by one particular tool is not the same question as "is this a packaged
build", and only the second one has a reliable answer.

Found while running the acceptance checklist rather than by a test, because no test runs the app
through `preview`.

### D89. Playwright's `close()` cannot end an app that outlives its windows

The e2e teardown hung for a minute and then failed. `electronApp.close()` shuts every window and
waits for the process to exit — but this app deliberately keeps running with no windows open, which
is the entire point of minimise-to-tray. So `close()` waits for something that will never happen.

Teardown now calls `app.exit(0)` through `evaluate` first. Worth recording because the failure
looks like a bug in the app and is in fact a correct behaviour meeting a test-harness assumption.

### D90. The e2e assertions run in the main process

Everything the end-to-end suite actually cares about — always-on-top, non-movable, sized to its
content, one break window per display — is `BrowserWindow` state, which is invisible from inside a
renderer. `electronApp.evaluate` runs in the main process and can see all of it. The renderer-side
Playwright API is used only for the things a user clicks.

### D91. Zero network was verified twice, in different ways

The static scan (`network-purity.test.ts`) proves no runtime source file imports an HTTP client or
calls `fetch`. That is necessary but not sufficient: it says nothing about what the Electron
runtime itself might do.

So it was also checked live — `Get-NetTCPConnection` filtered to the app's own process IDs while
it ran, which reported no external connections at all. Two different kinds of evidence for the
claim the README makes most loudly.

## Phase 12b — Closing the gaps a file-tree audit found

Asked whether anything was left, I compared the spec's file tree in §4 against what actually
existed rather than answering from memory. Three things were missing, two of them plainly
specified.

### D92. `UpdateService` existed only as a comment referring to it

SPEC.md §4 lists `services/UpdateService.ts`, `electron-updater` was installed in Phase 1, and
`electron-builder.yml` carried the line "electron-updater is wired but disabled by default (see
UpdateService)". The file did not exist. That comment had been untrue since Phase 11.

It now exists, and is inert by construction rather than by a flag: `electron-updater` is behind a
dynamic `import()` that never runs while updates are disabled, so the module is not even loaded.
That matters here more than it usually would — this is the one file in the app that could
legitimately open a network connection, and `network-purity.test.ts` cannot help with a dependency
that does it internally.

It stays off for two reasons, both recorded in the file: there is no publish feed configured, and
the app is unsigned. An update channel that cannot verify what it downloaded is worse than no
update channel.

### D93. Shortcuts were rebindable, but only by editing a JSON file

SPEC.md §7 asks for rebinding "via a key-capture component, detect conflicts, and handle
registration failure gracefully with an inline warning". Conflict detection and the inline warning
had been done in Phase 6; the key-capture component had not. The accelerators were reachable
through `settings:set` and nothing in the UI wrote to them.

`ShortcutInput` records a combination by listening for it, swallowing every key press while it does
— including ones the OS would otherwise act on, so recording `Ctrl+W` does not close the window on
the way past. It refuses a plain key with no modifier, because registering one would take that key
away from every application on the machine.

The accelerator logic moved to `shared/utils/accelerator.ts` so the capture box and the main
process share one definition. They have to agree: the alternative is a UI that records shortcuts
the main process then rejects. A test asserts exactly that round trip, and an e2e test drives the
real control — click, press `Ctrl+Alt+K`, and confirm `CmdOrCtrl+Alt+K` was persisted.

### D94. `setContentProtection` was the third gap, and it was cheap

SPEC.md §5 calls it optional. It is one API call, one setting and one migration, and it is a real
privacy nicety — the widget disappears from screen shares and recordings. Schema version 3 adds
`overlay.excludeFromCapture`, defaulting to off for upgrading users as well as new ones: silently
changing what somebody's screen shares look like would be a surprise, not a feature.

Supported on Windows and macOS. On Linux the call is accepted and does nothing, which is why the
setting's description says "where the platform supports it" rather than promising.

### D95. Auditing beats remembering

All three had been through a phase summary that said the phase was complete, and I believed it.
What found them was `ls`, and a loop checking each filename the spec lists. Two of the three were
explicit requirements; one was referenced by name in a config comment I had written myself.

Worth recording as a working note: at the end of a long build, compare the artefact to the
specification directly. Recollection of having done something is not evidence that it is there.
