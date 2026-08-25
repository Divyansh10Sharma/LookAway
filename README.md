# LookAway

A calm, privacy-first eye-care companion for long screen sessions.

Every twenty minutes, LookAway asks you to look at something about twenty feet away for twenty
seconds. That is the 20-20-20 rule, and it is the one piece of screen-hygiene advice with
reasonable evidence behind it. Optionally, it will also remind you to put your glasses on — using
a camera check that runs entirely on your own machine.

It runs on Windows, macOS and Linux, and it makes no network requests at all.

---

## Screenshots

> _Placeholders. Replace with captures from your own machine._

|                                                                |                                                          |
| -------------------------------------------------------------- | -------------------------------------------------------- |
| ![Dashboard](docs/screenshots/dashboard.png)                   | ![Settings](docs/screenshots/settings.png)               |
| The dashboard: current cycle, primary actions, shortcut status | Settings: every option, each with a one-line explanation |
| ![Break screen](docs/screenshots/break.png)                    | ![Overlay](docs/screenshots/overlay.png)                 |
| The break screen, on every display                             | The floating timer, draggable anywhere                   |

---

## What it does

**The 20-20-20 timer.** A small, semi-transparent widget floats above your windows showing the
countdown. When the interval runs out, a break screen appears on every display with a breathing
animation to pace you, and gets out of your way when you are done. Walk away for a few minutes and
it notices, counts that as your break, and starts the interval over rather than nagging you the
moment you sit back down.

**Glasses mode**, off by default. Every few minutes it opens the camera for about a second, checks
whether you are wearing your glasses, and closes it again. If you are not, a small notice appears
in the corner. If you are — or if it cannot tell — nothing happens at all.

---

## Install

Download the installer for your platform from `release/`, or build it yourself (below).

**Nothing is code-signed**, so the first run needs one extra step:

- **Windows** — SmartScreen warns you. Choose _More info_ → _Run anyway_.
- **macOS** — Gatekeeper refuses outright. Right-click the app in Finder → _Open_ → _Open_, or run
  `xattr -dr com.apple.quarantine /Applications/LookAway.app`.
- **Linux** — mark the AppImage executable: `chmod +x LookAway-*.AppImage`.

---

## Development

```bash
npm install
npm run dev
```

Requires Node 20.19 or newer. Everything else is in `package.json`.

| Script                                 | What it does                                              |
| -------------------------------------- | --------------------------------------------------------- |
| `npm run dev`                          | Runs the app with hot reload                              |
| `npm run build`                        | Builds main, preload and renderers into `out/`            |
| `npm run typecheck`                    | Type-checks the Node and web projects                     |
| `npm run lint`                         | Lints every source file                                   |
| `npm test`                             | Unit, integration and detachability suites                |
| `npm run test:e2e`                     | Playwright end-to-end suite (needs `npm run build` first) |
| `npm run dist:win` / `:mac` / `:linux` | Builds installers into `release/`                         |
| `npm run fetch-model`                  | Re-downloads the MediaPipe model and WASM runtime         |
| `npm run generate-assets`              | Re-renders the sounds and icons                           |

### Building installers

```bash
npm run dist:win     # NSIS installer + portable .exe
npm run dist:mac     # universal .dmg (arm64 + x64)
npm run dist:linux   # AppImage
```

The Windows installer is about 110MB, most of which is the bundled MediaPipe runtime — that is
what lets glasses mode work with no network access.

`dist:win` works on any platform. `dist:mac` must run on macOS (the universal binary and `.icns`
need Apple's tooling). `dist:linux` packages anywhere, but assembling the AppImage needs symlinks,
so on Windows it wants Developer Mode or an elevated shell.

---

## How it works

The app is one main process and several renderers, each a separate window with a single job.

```
src/
├── shared/       imported by BOTH main and renderer — no Node, no DOM
│   ├── ipc/      channel names, request/response contract, the preload API shape
│   ├── schema/   Zod settings schema, defaults, migrations, field-by-field repair
│   ├── types/    the domain: timer, glasses, stats, windows, setup
│   └── utils/    pure helpers — time, formatting, geometry, results
│
├── main/         the Electron main process
│   ├── app/      lifecycle, the composition root, logging, permissions, auto-launch
│   ├── services/ one class per concern (below)
│   ├── windows/  a factory per window, plus the shared action menu
│   ├── ipc/      one registration point, one handler file per domain
│   └── setup/    the detachable first-run module — see below
│
├── preload/      the context bridge: hand-written, allow-listed, no passthrough
│
├── renderer/     one entry per surface
│   └── src/
│       ├── main/     the dashboard (Dashboard / Settings / Stats / About)
│       ├── overlay/  the floating timer widget
│       ├── break/    the break screen
│       ├── toast/    the glasses reminder and the overlay coach-mark
│       ├── camera/   hidden; owns getUserMedia and the inference worker
│       ├── setup/    the wizard — part of the detachable unit
│       └── components/ui/  the design system
│
└── vision/       pure image maths — no Electron, no DOM, fully unit-tested
```

### The subsystems

**`TimerService`** is the 20-20-20 state machine: `IDLE → WORK → PRE_BREAK → BREAK`, plus paused
and auto-paused. It stores a deadline rather than counting ticks, so a late timer callback costs
nothing and a machine that slept for an hour wakes up knowing exactly where it is. Time is
injected, which is what makes every transition — including sleep, wake and idle — testable.

**`OverlayService`** owns the floating widget: where it sits, how big it is, and what happens when
monitors change. Positions are remembered per _display arrangement_, keyed by a hash of the
layout, so docking and undocking each restore their own spot. The rules about where the widget may
go are pure functions in `shared/utils/geometry.ts`.

**`BreakService`** puts a break screen on every display. It keys off the timer's phase rather than
its events, so postponing or pausing mid-break closes the screens too — which reacting to
`breakEnded` alone did not.

**`GlassesService`** schedules checks with jitter, defers them rather than dropping them when the
user is on a break or away, requires two agreeing checks before it acts, and rate-limits reminders.
The camera work happens in a hidden window: it opens the device, grabs three frames, and stops the
tracks _before_ anything looks at them, so inference time is never camera-on time.

**`src/vision/`** is the maths — grayscale, Sobel, edge density, horizontal run length, specular
highlights — measured over three regions cropped in landmark space so the numbers mean the same
thing at any distance from the camera. It refuses to answer when there is no face, when the frames
of one capture disagree, or when an uncalibrated model lands too near its own boundary.

**`SettingsService`** validates every write against the Zod schema, persists it, and broadcasts the
result. Nothing in the UI holds its own copy. A corrupt store is repaired field by field rather
than discarded, and a file that is not JSON at all is moved aside so the app can still start.

---

## Privacy

The short version: nothing leaves your machine, because nothing can.

- **There is no networking code in the app.** `tests/unit/network-purity.test.ts` scans every
  runtime source file and fails the build if an HTTP client or a `fetch` call appears in one. The
  macOS build does not even request the network entitlement, so the sandbox would refuse a request
  if some dependency attempted one.
- **Camera frames never leave the renderer that captured them.** They are read into memory, passed
  to a worker, and zeroed as soon as the check finishes. No frame is written to disk, logged, or
  included in any error report — and the IPC contract between the camera window and the main
  process carries only numbers, so it _cannot_ transmit one.
- **Calibration stores thresholds, not pictures.** A handful of numbers describing how your
  glasses separate from your bare face. The frames they were measured from are gone before the fit
  runs.
- **Statistics are counts and durations**, kept for thirty days, with nothing identifying in them.
  Export and delete are both one click in Settings.
- **The log never contains image data**, and settings are redacted before they are logged so
  calibration data cannot reach it.

The MediaPipe model and its runtime are committed to this repository and loaded from disk, which
is what makes all of the above true on a machine with no internet connection at all.

---

## Removing the setup flow

The first-run wizard is deliberately detachable. Deleting it leaves an app that compiles, builds
and boots straight into the dashboard with sensible defaults — no other file needs to change.

```bash
# The whole removable unit:
rm src/main/setup/setupModule.ts        # the module itself
rm -r src/renderer/src/setup            # the wizard's UI
rm src/renderer/setup.html              # its entry point
```

Either half can go on its own. Removing only `setupModule.ts` leaves the UI orphaned and simply
never loaded; removing only the UI leaves a module whose window would have nothing to show, so
remove both if you are removing either.

Afterwards:

```bash
npm run typecheck && npm run build && npm run dev
```

The app starts, `setup.completed` is written as `true` on first launch, and the dashboard opens
directly. `tests/detachability.test.ts` performs exactly this deletion against a copy of the
project on every test run, so the guarantee cannot rot unnoticed.

Three things make it work, and all three live outside the removable unit:

| What                              | Where                                         | Why                                                                            |
| --------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------ |
| A failure-tolerant dynamic import | `src/main/app/lifecycle.ts` — `maybeRunSetup` | The single call site. A missing module is treated as "there is no setup flow". |
| The shared types                  | `src/shared/types/setup.ts`                   | `lifecycle.ts` has to describe the shape of something that may not exist.      |
| An ambient fallback declaration   | `src/shared/types/setup-module.d.ts`          | Lets `tsc --noEmit` succeed when the file is gone.                             |

The build handles it too: `electron-builder.yml` marks the module path as external when the file is
absent, because an unresolved _dynamic_ import is a hard Rollup error rather than a warning.

---

## Troubleshooting

**The overlay is behind other windows.** Some Linux window managers ignore always-on-top requests.
Toggle the overlay off and on from the tray menu, or turn on "Show on every desktop" in Settings.

**A keyboard shortcut does nothing.** Another application has almost certainly claimed it. The
Dashboard lists all four shortcuts and says which failed to register and why; pick a different
combination in Settings.

**Glasses mode never runs a check.** Checks are deliberately skipped during a break, while the
timer is paused, and while you are away from the machine — a check only happens when you are
actually at your desk. If something is genuinely wrong, the Settings page says what:

| Platform    | Camera permission                                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------------------ |
| **Windows** | Settings → Privacy & security → Camera. Both "Camera access" and "Let desktop apps access your camera" must be on. |
| **macOS**   | System Settings → Privacy & Security → Camera → enable LookAway. The prompt appears the first time a check runs.   |
| **Linux**   | No permission system; if another application holds the device, LookAway waits and tries again at the next check.   |

**"The face-detection model is not installed."** Run `npm run fetch-model`. This only happens in a
development checkout where the model was removed.

**Glasses mode says "no face in frame" every time.** That is the safe answer, not a failure — it
never guesses. Better light on your face helps most; calibrating from Settings helps more.

**The camera light stays on for about two seconds.** Most of that is your camera's driver bringing
the device up, which no application can shorten. LookAway's own frame grabbing takes around 350ms
of it, and the alternative — holding the device open between checks — is precisely what this
feature must not do.

---

## Roadmap

Things deliberately left out of 1.0, in rough order of usefulness:

- **A learned glasses detector.** The current heuristic is a linear boundary over six hand-designed
  features. A small trained model would be more robust to unusual frames and difficult lighting.
- **Per-application rules** — pause automatically during a video call or a presentation, on
  platforms where that is detectable.
- **Break content beyond breathing** — optional eye exercises, or a longer "proper break" every
  few cycles.
- **Full-screen detection on Windows and Linux.** Currently macOS only; see `FullscreenWatcher`
  for why, and what it would take.
- **Localisation.** Every string is currently inline English; `language` exists in the schema but
  has one value.
- **Signed builds**, which would remove the first-run warnings on Windows and macOS.

---

## License

MIT — see [LICENSE](LICENSE).

Inter is used under the SIL Open Font License; see `resources/fonts/`. The MediaPipe face-landmark
model is Google's, under the Apache License 2.0. Everything else — the sounds, the icons, the
artwork — is generated by scripts in this repository.
