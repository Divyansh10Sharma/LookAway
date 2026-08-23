# Claude Code Build Prompt — "LookAway" Eye-Care Desktop App

> Paste this entire document as your first message to Claude Code in an empty directory.
> It is intended to be complete: do not expect follow-up prompts.

---

## 0. Your role

You are the sole engineer building a production-quality, cross-platform desktop application from scratch. Build it end-to-end: architecture, code, assets, tests, docs, and distributable installers. Work autonomously through the phases in §12, committing at each checkpoint. Do not ask me questions unless you hit a genuine blocker; where a decision is ambiguous, pick the option that best serves the acceptance criteria in §13, implement it, and note the choice in `DECISIONS.md`.

---

## 1. Product summary

**LookAway** is a desktop app that protects the user's eyes during long screen sessions. It does two things:

1. **20-20-20 timer** — every 20 minutes of screen time, prompt the user to look at something ~20 feet away for 20 seconds. A small, semi-transparent, draggable timer widget floats above all windows at all times while the app is running.
2. **Glasses mode** (optional, off by default) — every 5 minutes, silently activate the webcam for the *minimum time physically required* to grab a frame, run a **fully local** check for whether the user is wearing glasses, and immediately release the camera. If glasses are **not** detected, show a lightweight notification in the top-right of the screen reminding the user to put them on. If glasses **are** detected, do nothing at all — no notification, no sound, no visual change.

Everything runs offline. No telemetry, no network calls, no image ever written to disk or transmitted.

> **Note on the glasses branch:** the original brief stated the inverse (notify when glasses *are* detected). That reads as a slip of the pen, so the default is as described above. Implement a setting `glasses.notifyWhen: "absent" | "present"` defaulting to `"absent"` so both behaviours are one toggle apart.

---

## 2. Non-negotiable requirements

- **Runs from source** — `npm install && npm run dev` gives a working app on Windows, macOS, and Linux.
- **Ships as installers** — `npm run dist` produces a Windows `.exe` (NSIS installer + portable), a macOS `.dmg` (universal: arm64 + x64), and a Linux `AppImage`. The `.exe` is the primary deliverable.
- **Detachable first-run setup** — the onboarding/setup experience must live in exactly one file (see §9). Deleting that single file must leave the app fully functional: it compiles, runs, and boots straight into the main UI with sane defaults. No other file may need to change. Enforce this with an automated test.
- **Excellent UI/UX** — this is a judged criterion, not a nicety. See §8.
- **Strict TypeScript** — `strict: true`, no `any` outside narrowly-scoped, commented escape hatches, no `@ts-ignore` without a justification comment.
- **Modular architecture** — clear, single-responsibility modules with explicit boundaries. No god files. Any file over ~300 lines needs a good reason.
- **Privacy-first** — camera frames live in memory only, are overwritten immediately after inference, and are never persisted or sent anywhere. The app must function with zero network access; add an assertion test that no runtime code imports `http`, `https`, `axios`, `node-fetch`, or calls `fetch`.

---

## 3. Locked tech stack

Use exactly this stack. Do not substitute.

| Concern | Choice |
|---|---|
| Shell | **Electron** (latest stable), `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` where possible |
| Language | **TypeScript** everywhere (main, preload, renderer) |
| UI | **React 18** + **Vite** |
| Styling | **Tailwind CSS** + CSS variables for theming. **Framer Motion** for animation. |
| Icons | **lucide-react** |
| State (renderer) | **Zustand** |
| Persistence | **electron-store**, schema-validated with **Zod** |
| Scaffolding | **electron-vite** (multi-entry: main / preload / renderer) |
| Packaging | **electron-builder** |
| Vision | **@mediapipe/tasks-vision** (FaceLandmarker, WASM, bundled locally — never CDN) |
| Testing | **Vitest** (unit) + **Playwright** with `_electron` (e2e smoke) |
| Lint/format | **ESLint** (typescript-eslint) + **Prettier** |
| Git hooks | **husky** + **lint-staged** |

---

## 4. Repository structure

Create this structure. Adjust only where a real need arises, and document deviations in `DECISIONS.md`.

```
lookaway/
├── package.json
├── electron.vite.config.ts
├── electron-builder.yml
├── tsconfig.json / tsconfig.node.json / tsconfig.web.json
├── tailwind.config.ts
├── .eslintrc.cjs, .prettierrc, .editorconfig, .gitignore
├── README.md
├── DECISIONS.md
├── CONTRIBUTING.md
├── LICENSE (MIT)
│
├── build/                        # installer assets
│   ├── icon.ico  icon.icns  icon.png (512)
│   ├── installer.nsh             # NSIS customisations
│   └── entitlements.mac.plist    # includes com.apple.security.device.camera
│
├── resources/
│   ├── models/                   # bundled MediaPipe .task + wasm
│   ├── sounds/                   # chime.wav, soft-ding.wav (bundled, no CDN)
│   └── tray/                     # tray icon variants incl. @2x and macOS Template
│
├── src/
│   ├── shared/                   # imported by BOTH main and renderer — zero Node/DOM deps
│   │   ├── ipc/
│   │   │   ├── channels.ts       # const enum of every channel name
│   │   │   └── contract.ts       # request/response types per channel
│   │   ├── types/                # Settings, TimerState, SessionStats, GlassesResult, ...
│   │   ├── schema/settings.ts    # Zod schema + DEFAULT_SETTINGS + migrations
│   │   ├── constants.ts
│   │   └── utils/                # pure helpers: time.ts, format.ts, result.ts
│   │
│   ├── main/
│   │   ├── index.ts              # thin bootstrap only: wires modules, ~80 lines max
│   │   ├── app/
│   │   │   ├── lifecycle.ts      # single-instance lock, ready/quit, macOS activate
│   │   │   ├── autoLaunch.ts     # login-item registration per-OS
│   │   │   └── permissions.ts    # camera permission request + status per-OS
│   │   ├── windows/
│   │   │   ├── WindowManager.ts  # registry, creation, focus, disposal
│   │   │   ├── mainWindow.ts     # dashboard/settings, ~1000x700, resizable
│   │   │   ├── overlayWindow.ts  # the draggable floating timer widget
│   │   │   ├── breakWindow.ts    # per-display break screen(s)
│   │   │   ├── toastWindow.ts    # top-right glasses notification
│   │   │   └── cameraWindow.ts   # hidden, offscreen; owns getUserMedia
│   │   ├── services/
│   │   │   ├── TimerService.ts        # the 20-20-20 state machine (§5)
│   │   │   ├── IdleService.ts         # powerMonitor + getSystemIdleTime polling
│   │   │   ├── GlassesService.ts      # 5-min scheduler, orchestrates camera window
│   │   │   ├── NotificationService.ts # custom toasts + optional native fallback
│   │   │   ├── SoundService.ts        # renderer-side playback via toast window
│   │   │   ├── SettingsService.ts     # electron-store wrapper, typed get/set/watch
│   │   │   ├── StatsService.ts        # rolling 30-day session history
│   │   │   ├── TrayService.ts         # tray icon, dynamic menu, tooltip countdown
│   │   │   ├── ShortcutService.ts     # global hotkeys
│   │   │   ├── DisplayService.ts      # screen add/remove/resize, overlay repositioning
│   │   │   └── UpdateService.ts       # electron-updater, stubbed & disabled by default
│   │   ├── ipc/
│   │   │   ├── registry.ts       # typed handler registration, one place
│   │   │   └── handlers/         # one file per domain: timer, settings, glasses, stats, window, setup
│   │   └── setup/
│   │       └── setupModule.ts    # ⚠ THE ONE DETACHABLE FILE — see §9
│   │
│   ├── preload/
│   │   └── index.ts              # contextBridge.exposeInMainWorld('lookaway', api) — typed, allow-list only
│   │
│   ├── renderer/
│   │   ├── index.html, overlay.html, break.html, toast.html, camera.html
│   │   ├── src/
│   │   │   ├── main/             # dashboard app
│   │   │   │   ├── App.tsx
│   │   │   │   ├── pages/        # Dashboard, Settings, Stats, About
│   │   │   │   └── components/   # feature components
│   │   │   ├── overlay/          # timer widget app
│   │   │   ├── break/            # break screen app
│   │   │   ├── toast/            # notification app
│   │   │   ├── camera/           # hidden capture + inference app
│   │   │   ├── setup/            # onboarding UI, lazily imported by setupModule only
│   │   │   ├── components/ui/    # design-system primitives: Button, Toggle, Slider,
│   │   │   │                     #   Card, Tabs, Tooltip, Modal, Select, Badge, Ring
│   │   │   ├── hooks/            # useSettings, useTimer, useIpcEvent, useTheme, useDrag
│   │   │   ├── stores/           # Zustand slices
│   │   │   ├── lib/              # ipc client wrapper, cn(), motion presets
│   │   │   └── styles/globals.css
│   │
│   └── vision/                   # framework-agnostic, unit-testable, no Electron imports
│       ├── GlassesDetector.ts    # interface + factory
│       ├── detectors/
│       │   ├── LandmarkHeuristicDetector.ts   # default implementation
│       │   └── NullDetector.ts                # always "unknown", used when disabled
│       ├── calibration.ts        # threshold learning from onboarding samples
│       └── imageOps.ts           # crop, grayscale, Sobel, edge-density — pure functions
│
└── tests/
    ├── unit/                     # TimerService, schema/migrations, vision math, imageOps
    ├── integration/              # ipc contract round-trips
    ├── e2e/                      # Playwright launch + smoke flows
    └── detachability.test.ts     # proves the setup file is removable
```

---

## 5. Feature spec — 20-20-20 timer

### State machine

`TimerService` is a finite state machine, implemented as a pure-ish class emitting typed events. States:

- `IDLE` — app running, timer not started
- `WORK` — counting down the work interval (default 20:00)
- `PRE_BREAK` — final N seconds of WORK (default 30s); emits a heads-up
- `BREAK` — counting down the break (default 0:20)
- `PAUSED` — user-initiated pause; remembers prior state and remaining ms
- `AUTO_PAUSED` — system-initiated (idle, fullscreen app, DND); auto-resumes

Transitions must be exhaustive and unit-tested. Use monotonic time (`performance.now()` / `Date.now()` deltas), never a naive `setInterval` tick count — the timer must stay accurate when the tick fires late.

### Behaviour

- **Tick** at 250ms for smooth UI; broadcast state to all windows at most 4×/sec.
- **Sleep/wake**: on `powerMonitor` `suspend`/`lock-screen`, auto-pause. On `resume`/`unlock-screen`, if the machine was asleep longer than the remaining work time, go straight to `BREAK` (or reset the cycle — make this a setting `timer.onWakeBehavior`).
- **Idle detection**: if `powerMonitor.getSystemIdleTime()` exceeds `timer.idleResetSeconds` (default 180), treat the away-time as a break — reset the work interval and log it as a natural break. This is the single most important UX detail: never nag someone who just came back from lunch.
- **Fullscreen guard**: if `timer.pauseOnFullscreen` is on and a fullscreen app is detected, enter `AUTO_PAUSED`. Detect per-OS as best you can; degrade gracefully where you can't.
- **Break completion**: reaching 0 in `BREAK` logs a *completed* break to stats and returns to `WORK`. Skipping logs a *skipped* break.
- **Postpone**: from `PRE_BREAK` or `BREAK`, the user can postpone by 2 / 5 / 10 minutes. Cap consecutive postpones at `timer.maxPostpones` (default 3), after which the postpone buttons disable with a gentle explanatory tooltip.

### Overlay widget (the floating timer)

This is the app's signature surface. Get it right.

- Frameless, transparent, `alwaysOnTop` with level `'screen-saver'`, `skipTaskbar: true`, excluded from screen capture if the platform supports it (`setContentProtection` optional, behind a setting).
- **Base opacity 50%**, configurable 20–100% via a slider. On hover, animate to 100% over 150ms. When a break is imminent (`PRE_BREAK`), pulse gently.
- **Draggable anywhere** on any display. Implement dragging via a custom pointer-event handler in the renderer that calls `setBounds` through IPC (do **not** rely solely on `-webkit-app-region: drag`, which breaks hover targets and multi-monitor precision). Requirements:
  - drag from anywhere on the widget except interactive controls
  - snap to screen edges within 16px, with a subtle magnet animation
  - clamp fully on-screen; if a monitor is unplugged, reposition to the nearest valid display
  - remember position **per display configuration** (key the saved position by a hash of the current display layout)
  - double-click cycles through corner presets
- **Click-through mode**: setting `overlay.clickThrough`. When on, `setIgnoreMouseEvents(true, { forward: true })`, and re-enable hit-testing only while a modifier key (default `Alt`) is held or when the pointer rests on the widget's core for 400ms.
- **Two size modes**: `compact` (a ~64px progress ring with the minute count inside) and `expanded` (a ~200×64 pill: ring + `MM:SS` + inline pause/skip/settings buttons). Toggle by clicking the widget.
- Right-click opens a context menu: Pause/Resume, Take break now, Skip next break, Glasses mode on/off, Size, Opacity, Hide overlay, Open dashboard, Quit.
- Uses `will-change` and CSS transforms; must not repaint the whole widget every tick. Keep idle CPU under 1% on a modern laptop.

### Break screen

- One window per display, covering the full work area of each.
- Background: an animated dark gradient at ~92% opacity, blurred behind if the OS supports vibrancy. Never fully opaque black — the user should retain a sense of their desktop.
- Content: a large breathing-circle animation that expands and contracts on a 4s cycle to pace the user, the instruction **"Look 20 feet away"**, a subtext with a rotating tip, and a large countdown ring.
- Controls: `Skip` (always available, styled as a quiet tertiary button — never trap the user), `Postpone 5 min`, and a `Esc to skip` hint. Skipping requires either a 600ms press-and-hold or a second click, to prevent reflexive dismissal.
- Optional soft chime at break start and end (`sound.enabled`, `sound.volume`).
- Keyboard: `Esc` skips, `Space` postpones.
- On break end: a brief "Nice — back to it" confirmation that fades out over 800ms.
- **Strict mode** (setting, default off): hides the skip button and blocks input for the break duration. Always allow a triple-`Esc` emergency exit, and say so on screen.

---

## 6. Feature spec — Glasses mode

### Scheduler

- Runs only when `glasses.enabled` is true. Default **false**; enabling it requires an explicit in-app consent step explaining exactly what the camera does.
- Interval default 5 minutes, configurable 1–60.
- **Never** capture during `BREAK` (user is looking away), during `PAUSED`/`AUTO_PAUSED`, or while the system is idle.
- If a check is due while suppressed, defer it to the next eligible moment rather than dropping it silently.
- Add jitter of ±10s so captures don't sync to a predictable clock.

### Capture pipeline (minimum camera-on time)

1. `GlassesService` asks the hidden `cameraWindow` to run a check.
2. Renderer calls `getUserMedia({ video: { width: 640, height: 480, frameRate: 15 } })`.
3. Wait for `loadedmetadata`, then discard the first 2 frames (sensors need a moment to auto-expose), then capture up to 3 frames ~120ms apart into an `OffscreenCanvas`.
4. **Immediately** call `track.stop()` on every track and null the stream — before inference runs. Camera-on time target: **under 600ms**.
5. Run inference on the captured `ImageData` off the main thread (Web Worker).
6. Zero the `ImageData` buffers and drop references.
7. Return `{ wearing: boolean | null, confidence: number, faceFound: boolean, durationMs: number }`.

Guarantees to implement and test:
- The camera hardware indicator must be on for well under a second per check.
- No frame is ever written to disk, logged, or included in any error report.
- If the camera is unavailable, in use by another app, or permission is denied, fail **silently** to the user (log internally, surface a single non-blocking status chip in the dashboard, never a modal).
- A visible "camera active" micro-indicator appears on the overlay widget for the duration of any capture. Transparency builds trust.

### Detection

Define and code against this interface:

```ts
export interface GlassesDetector {
  init(): Promise<void>;
  detect(frames: ImageData[]): Promise<GlassesResult>;
  dispose(): void;
}
```

**Default implementation — `LandmarkHeuristicDetector`:**

1. Run MediaPipe `FaceLandmarker` (bundled WASM + `.task` model from `resources/models`, `runningMode: 'IMAGE'`, `numFaces: 1`).
2. If no face is found, return `{ wearing: null, faceFound: false }` and take **no action** — absence of a face is not absence of glasses.
3. Using the landmark set, crop three regions in landmark space (so the crops are pose- and scale-normalised): left eye + brow, right eye + brow, and the nose bridge between the inner canthi.
4. Convert to grayscale, apply a light Gaussian blur, then Sobel. Compute a feature vector: horizontal-edge energy across the nose bridge, edge density in each eye region, the ratio of long straight edges to total edges (frames produce long, near-horizontal contours that skin and brows do not), and specular-highlight count (lens reflections).
5. Score against calibrated thresholds. Return the mean score over the captured frames plus a confidence value.
6. Apply **temporal smoothing**: only change the reported state after 2 consecutive agreeing checks, or a single check with confidence > 0.85. This kills flicker.

**Calibration** (offered during onboarding when glasses mode is enabled, and re-runnable any time from Settings):
- Guide the user through capturing ~10 frames wearing glasses and ~10 without, with clear on-screen framing guidance.
- Fit per-user thresholds (simple linear separation on the feature vector is sufficient — this is a 2-class problem with a per-user decision boundary).
- Store only the resulting **numeric thresholds**, never the images. Show the achieved separation margin so the user knows whether calibration worked.
- If uncalibrated, fall back to conservative built-in defaults and bias toward *not* notifying — a false nag is far worse than a missed one.

Keep `src/vision/` free of Electron and DOM-global imports so the math is unit-testable in Node with fixture `ImageData` objects. Ship fixtures and test the feature extractors on synthetic images with and without drawn frame-like edges.

### Notification

- Custom frameless toast window, top-right of the **active** display, inset 16px from the top-right corner, below the menu bar on macOS.
- ~340×88, rounded, subtle shadow, blurred/translucent background, slides in from the right over 220ms with a spring easing, auto-dismisses after `glasses.toastDurationMs` (default 6000) with a thin progress line showing the remaining time.
- Content: glasses icon, title **"Put your glasses on"**, subtitle "Detected without glasses just now".
- Actions: `Dismiss`, and `Snooze 30 min` (suppresses glasses checks, not the timer).
- Hovering pauses auto-dismiss. Clicking the body opens the dashboard.
- Rate-limit: at most one toast per `glasses.minToastGapMinutes` (default 10), so a user who is genuinely not wearing glasses gets reminded, not harassed. After 3 consecutive ignored toasts, auto-snooze for 30 minutes and note it quietly in the dashboard.
- Fall back to a native OS notification only if the custom window can't be created.

---

## 7. Settings, data, and controls

### Settings schema (Zod, versioned, with migrations)

```
version: number
theme: 'system' | 'light' | 'dark'
accent: 'blue' | 'violet' | 'emerald' | 'amber' | 'rose'
launchAtLogin: boolean            // default false
startTimerOnLaunch: boolean       // default true
minimizeToTrayOnClose: boolean    // default true
language: 'en'

timer: {
  workMinutes: number             // 1–180,  default 20
  breakSeconds: number            // 5–600,  default 20
  preBreakWarningSeconds: number  // 0–120,  default 30
  idleResetSeconds: number        // 30–1800, default 180
  pauseOnFullscreen: boolean      // default true
  onWakeBehavior: 'reset' | 'resume' | 'breakNow'  // default 'reset'
  strictMode: boolean             // default false
  maxPostpones: number            // default 3
}

overlay: {
  visible: boolean                // default true
  opacity: number                 // 0.2–1.0, default 0.5
  size: 'compact' | 'expanded'    // default 'expanded'
  clickThrough: boolean           // default false
  showOnAllWorkspaces: boolean    // default true
  positions: Record<string, { x: number; y: number; displayId: number }>  // keyed by layout hash
}

glasses: {
  enabled: boolean                // default false
  intervalMinutes: number         // 1–60, default 5
  notifyWhen: 'absent' | 'present' // default 'absent'
  deviceId: string | null
  calibration: { thresholds: number[]; margin: number; calibratedAt: string } | null
  toastDurationMs: number         // default 6000
  minToastGapMinutes: number      // default 10
}

sound: { enabled: boolean; volume: number }        // default true, 0.5
shortcuts: { toggleTimer: string; breakNow: string; skipBreak: string; toggleOverlay: string }
stats: { enabled: boolean }                        // default true
setup: { completed: boolean; completedAt: string | null; version: number }
```

Write migrations from v1 onward from day one, and unit-test that an unknown/corrupt store falls back to defaults without crashing.

### Stats

Rolling 30 days, stored locally: breaks completed, breaks skipped, total screen time tracked, longest unbroken streak of completed breaks, glasses-compliance rate (checks with glasses ÷ checks with a face found). Render in the dashboard as a 7-day bar chart (hand-rolled SVG — no chart library) plus four stat cards. Include an "Export data (JSON)" and a "Clear all data" button.

### Global shortcuts

Defaults: `CmdOrCtrl+Shift+P` toggle pause, `CmdOrCtrl+Shift+B` break now, `CmdOrCtrl+Shift+O` toggle overlay. Make them rebindable via a key-capture component, detect conflicts, and handle registration failure gracefully with an inline warning.

### Tray

Always present. Tooltip shows live status ("Next break in 12:04"). Menu mirrors the overlay's context menu. On Windows, also support minimise-to-tray with a first-time balloon explaining where the app went.

---

## 8. Design & UX direction

**Aim:** calm, modern, precise — closer to Linear or Raycast than to a utility from 2011. This app interrupts people; every interruption must feel considerate.

- **Type:** Inter (bundled locally as woff2, not from Google Fonts). Tight tracking on headings, generous line-height in body copy. Tabular numerals for all countdowns so digits don't jitter.
- **Colour:** neutral zinc/slate base, single accent used sparingly. Full dark and light themes driven by CSS variables, following the OS by default and switching live when it changes. Dark is the default look for overlay, break, and toast surfaces regardless of theme.
- **Spacing:** 4px base scale. Consistent 12/16px radii, 1px hairline borders at low alpha rather than heavy shadows.
- **Motion:** 150–250ms, spring easing for entrances, ease-out for exits. Nothing bounces gratuitously. **Respect `prefers-reduced-motion`** — cut to fades.
- **Dashboard layout:** left sidebar (Dashboard / Settings / Stats / About, each with an icon), main content area with a large hero card showing the current cycle as a progress ring plus primary actions (Pause, Break now, Skip). Settings are grouped into cards with clear section headers, each row being label + one-line description + control. Every numeric setting has both a slider and a numeric input.
- **Empty and error states are designed, not default.** Every failure mode (no camera, permission denied, calibration failed, shortcut conflict) gets a specific, human, actionable message. Never show a raw error string.
- **Accessibility:** full keyboard navigation with visible focus rings, ARIA labels on all controls, ≥4.5:1 contrast on text, and no state communicated by colour alone.
- **First 60 seconds matter most:** after setup, the user should see the overlay appear with a one-time coach-mark ("Drag me anywhere") that dismisses on first drag or after 8 seconds.

---

## 9. The detachable setup file — hard requirement

Create exactly one file: **`src/main/setup/setupModule.ts`**.

It must export a single, stable interface consumed by exactly one call site in `src/main/app/lifecycle.ts`:

```ts
export interface SetupModule {
  shouldRun(): boolean;
  run(): Promise<SetupOutcome>;   // 'completed' | 'skipped' | 'unavailable'
}
export default function createSetupModule(deps: SetupDeps): SetupModule;
```

The call site must use a **dynamic, failure-tolerant import** so that when the file is absent, nothing breaks:

```ts
async function maybeRunSetup(deps: SetupDeps): Promise<void> {
  try {
    const mod = await import('../setup/setupModule');
    const setup = mod.default(deps);
    if (setup.shouldRun()) await setup.run();
  } catch (err) {
    if (isModuleNotFound(err)) {
      log.info('Setup module absent — continuing with defaults.');
      deps.settings.set('setup.completed', true);
      return;
    }
    log.error('Setup failed; continuing with defaults.', err);
    deps.settings.set('setup.completed', true);
  }
}
```

Configure the build so a missing module is a warning, not a compile error: mark the path as an external/optional dependency in `electron.vite.config.ts`, and keep the module's own types either inline or declared in `src/shared/types` (which stays). The setup **UI** lives in `src/renderer/src/setup/` and is loaded only by `setupModule.ts` — treat that directory as part of the removable unit; removing it alongside the file must also be safe, and removing only `setupModule.ts` must be safe too (the orphaned UI simply never loads).

`tests/detachability.test.ts` must: copy the project to a temp dir, delete `src/main/setup/setupModule.ts`, run `tsc --noEmit` and the production build, and assert both succeed. Document the removal procedure in `README.md` under **"Removing the setup flow"**.

### What the setup flow actually does

A polished 5-step wizard in its own window (720×560, frameless with custom title bar), with a step indicator, back/next, and a skip-all escape hatch:

1. **Welcome** — what the app does, in three short lines and an illustration.
2. **Rhythm** — pick work/break durations. Offer presets (Classic 20-20-20, Relaxed 30-30, Intense 15-20) plus custom. Show a live preview of the overlay.
3. **Glasses mode** — explain the camera behaviour in plain language and in detail (what's captured, for how long, that nothing leaves the device). Opt in or skip. If opted in: request OS permission, then run the calibration flow with a live preview and clear framing guidance, and report the resulting confidence.
4. **Preferences** — launch at login, theme, sound, overlay opacity — each with immediate live preview.
5. **Done** — summary of choices, keyboard shortcut cheat sheet, and a "Start protecting my eyes" button that closes setup, marks `setup.completed`, and shows the overlay with its coach-mark.

Setup runs when `setup.completed` is false. Re-runnable from Settings → "Run setup again".

---

## 10. IPC contract

Every channel is declared once in `src/shared/ipc/channels.ts` and typed in `contract.ts` as a map of channel → `{ request, response }` (for invoke) or `{ payload }` (for events). The preload bridge exposes a **typed, allow-listed** API — no generic `invoke(channel, ...args)` passthrough. Validate every incoming payload in the main process with Zod before acting on it. Renderer code touches IPC only through `src/renderer/src/lib/ipc.ts`, never `window.lookaway` directly.

Domains: `timer:*` (getState, start, pause, resume, breakNow, skipBreak, postpone, `timer:state` event), `settings:*` (get, getAll, set, reset, `settings:changed` event), `glasses:*` (getStatus, runCheckNow, startCalibration, submitCalibrationSample, finishCalibration, listDevices, snooze, `glasses:result` event), `stats:*` (getSummary, getDaily, export, clear), `window:*` (setOverlayBounds, setIgnoreMouseEvents, openMain, closeSelf, getDisplayInfo), `setup:*` (getState, complete, skip), `app:*` (getVersion, getPlatform, openExternal, quit).

---

## 11. Quality bar

- **Logging:** `electron-log` to a rotating file plus console in dev. Log levels respected. Never log image data, and never log full settings objects containing calibration data.
- **Errors:** a top-level handler for `uncaughtException` / `unhandledRejection` that logs and keeps the app alive where recovery is possible. React error boundaries around each renderer root.
- **Performance targets:** idle CPU < 1%, RSS < 200MB with all windows open, overlay animation at 60fps, cold start to overlay visible < 2s.
- **Tests:** unit coverage for `TimerService` (every transition, including sleep/wake and idle), settings schema + migrations, all pure vision math, and the drag-clamping logic. Integration tests for the IPC contract. Playwright e2e that launches the app, completes setup, verifies the overlay window exists with the right properties, triggers a break, and skips it. Plus `detachability.test.ts`.
- **Docs:** `README.md` covering what it is, screenshots section (with placeholders), install, dev setup, build commands, project structure, how each subsystem works, how to remove the setup flow, privacy statement, troubleshooting (camera permissions per OS, overlay not on top, shortcuts not registering), and a roadmap. `DECISIONS.md` recording every non-obvious architectural choice with a one-paragraph rationale. `CONTRIBUTING.md` with conventions.
- Every service class gets a TSDoc block explaining its responsibility and lifecycle.

---

## 12. Build phases — work through these in order

Commit at each checkpoint with a conventional-commit message and confirm the app still runs.

1. **Scaffold** — electron-vite + TS + Tailwind + ESLint/Prettier/husky. Empty main window renders. `npm run dev` works.
2. **Foundations** — shared types, Zod settings schema, `SettingsService`, IPC registry + preload bridge, logging, single-instance lock, window manager.
3. **Timer core** — `TimerService` state machine with full unit tests, before any timer UI exists.
4. **Overlay** — transparent always-on-top widget, custom drag with snapping and multi-monitor persistence, compact/expanded modes, opacity, context menu.
5. **Break screen** — multi-display break windows, breathing animation, countdown, skip/postpone, sounds, strict mode.
6. **Tray, shortcuts, idle, power** — `TrayService`, `ShortcutService`, `IdleService`, sleep/wake handling, fullscreen guard.
7. **Dashboard UI** — design-system primitives first, then Dashboard / Settings / Stats / About pages. Wire every setting end-to-end.
8. **Vision** — pure `src/vision/` module with fixtures and unit tests, then the hidden camera window, then `GlassesService` scheduling, then calibration, then the toast window.
9. **Setup module** — the wizard, isolated exactly as specified in §9, plus `detachability.test.ts`.
10. **Polish** — animation pass, empty/error states, accessibility audit, reduced-motion, performance profiling against the §11 targets.
11. **Packaging** — `electron-builder.yml` for NSIS `.exe` (+ portable), universal `.dmg` with camera entitlements and a note about unsigned-app first-run on macOS, and `AppImage`. Icons for all platforms. Verify the built `.exe` installs, launches, creates a Start Menu entry, honours launch-at-login, and uninstalls cleanly.
12. **Docs & final QA** — complete all docs, run the full test suite, run through the manual checklist in §13, and produce `RELEASE_NOTES.md` for v1.0.0.

---

## 13. Acceptance criteria — verify each before declaring done

- [ ] `npm install && npm run dev` launches the app on a clean machine.
- [ ] `npm run dist:win` produces a working `.exe` installer; installing and launching from the Start Menu works.
- [ ] `npm run dist:mac` produces a universal `.dmg`; `npm run dist:linux` produces an `AppImage`.
- [ ] Deleting `src/main/setup/setupModule.ts` leaves a project that type-checks, builds, and runs straight into the dashboard with defaults. `detachability.test.ts` proves it.
- [ ] The overlay floats above all windows at 50% opacity by default, is draggable anywhere including across monitors, snaps to edges, and restores its position after restart.
- [ ] After 20 minutes of work, the break screen appears on every display with a 20-second countdown and clear "look 20 feet away" guidance.
- [ ] Walking away for 5 minutes resets the work interval rather than firing a break on return.
- [ ] Sleeping and waking the machine does not produce a spurious break or a broken countdown.
- [ ] With glasses mode on, a check runs every ~5 minutes; the camera indicator is on for under a second; no notification appears when glasses are detected; a top-right toast appears when they aren't.
- [ ] No face in frame produces no notification.
- [ ] Denying camera permission never blocks or crashes the app.
- [ ] Every setting persists across restarts and takes effect without a restart.
- [ ] Idle CPU under 1%; overlay animation smooth.
- [ ] Full keyboard navigation; `prefers-reduced-motion` respected.
- [ ] Zero network requests at runtime (verify with a network monitor and the static-import assertion test).
- [ ] `npm run lint`, `npm run typecheck`, and `npm test` all pass clean.
- [ ] README is complete enough that a stranger can build and modify the app.

---

## 14. Autonomy and permissions

Work without stopping to ask for approval. Specifically:

- **Do not ask permission for bash commands.** You are cleared to run whatever the build needs: `npm install`, `npx`, package scripts, `git init`, `git add`, `git commit`, file creation and deletion within this project, running tests, running builds, spawning the dev server, inspecting output.
- **Pulling in resources is allowed.** Installing packages from npm, downloading the MediaPipe model and WASM artifacts, fetching fonts and icon assets for local bundling — all fine. Anything that brings code or assets *into* the project is permitted.
- **Nothing goes out.** Do not `git push`, do not create remotes, do not publish to npm, do not upload artifacts, do not send anything to any external service, and do not add any runtime code that makes network calls. Pull yes, push never.
- **Use current library versions.** Resolve to the latest stable release of each dependency at build time rather than pinning to versions from memory, which may be stale. If a newer major version has changed an API you were about to use, read the current docs and write against the new API rather than downgrading. Pin exact versions in `package.json` once resolved so the build is reproducible, and note any version-specific workarounds in `DECISIONS.md`.
- If a command fails, diagnose and retry rather than pausing to report. Only surface a blocker if you have genuinely exhausted the options.

---

## 15. Working style

Build in the phase order above. After each phase, run the test suite and briefly state what was completed and what's next. Prefer boring, obvious code over cleverness. Name things precisely. Handle every error path. When you find yourself writing the same shape three times, extract it. When a spec detail here conflicts with something you discover while building (an Electron API behaves differently than expected, say), do what actually works, and record it in `DECISIONS.md`.

Start with Phase 1 now.
 