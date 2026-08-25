# Contributing

## Getting set up

```bash
npm install
npm run dev
```

Node 20.19 or newer. `npm install` pulls everything else; the MediaPipe model and the WASM runtime
are committed, so no extra fetch step is needed for a normal checkout.

Before pushing anything:

```bash
npm run typecheck && npm run lint && npm test
```

`npm test` includes `detachability.test.ts`, which runs a real type-check and two real production
builds against a copy of the project. It takes around forty seconds. That is the point of it.

---

## The shape of the codebase

**`src/shared/` imports nothing from Electron and touches no DOM global.** It is the only code both
processes share, and that constraint is what keeps the settings schema, the IPC contract and the
geometry testable in plain Node. If you find yourself wanting `app` or `document` in there, the
thing you are writing belongs somewhere else.

**`src/vision/` is the same, plus one more rule:** it describes images structurally
(`{ width, height, data }`) rather than as `ImageData`, so the maths runs against a real camera
frame in the renderer and a synthetic fixture in Node without an adapter.

**Everything that needs Electron is a service in `src/main/services/`,** one class per concern,
each with a TSDoc block saying what it is responsible for and when it is created and destroyed.
Services take their dependencies as constructor arguments — including clocks, timers and window
factories — which is why almost all of them are testable without launching an app.

**`src/main/app/bootstrap.ts` is the composition root.** It is the only file that knows the whole
dependency graph. `index.ts` is a launcher and stays under about forty lines.

**The renderer never touches `window.lookaway` directly.** Everything goes through
`src/renderer/src/lib/ipc.ts`. The preload bridge is hand-written and allow-listed; there is
deliberately no generic `invoke(channel, ...)` passthrough.

---

## Adding an IPC channel

Four files, in this order:

1. `src/shared/ipc/channels.ts` — the name.
2. `src/shared/ipc/contract.ts` — the request and response types. Two type-level assertions there
   will fail if the channel and the contract drift apart.
3. `src/shared/ipc/api.ts` and `src/preload/index.ts` — the bridge method, written out by hand.
4. `src/main/ipc/handlers/<domain>.ts` — the handler, with a Zod schema for the request.

`IpcRegistry.assertComplete()` runs at startup and refuses to boot if a declared channel has no
handler, so forgetting step 4 fails immediately rather than three screens deep in a renderer.

Add a case to `tests/integration/ipc-contract.test.ts` covering both the happy path and at least
one malformed payload. Validation at that boundary is the app's only defence against a compromised
renderer.

---

## Adding a setting

1. `src/shared/schema/settings.ts` — the Zod field, and its default.
2. If the shape changed in a way an existing store would not satisfy, bump `CURRENT_SETTINGS_VERSION`
   and add a migration in `migrations.ts`. Migrations receive `unknown` and must not assume
   anything about what is on disk.
3. `src/renderer/src/main/pages/SettingsPage.tsx` — a `SettingRow` with a label, one line saying
   what it does, and a control. Numeric settings get a `Slider`, which comes with a number box.
4. Wire any main-process reaction in `bootstrap.ts`'s `onChange` handler.

Nothing in the UI should keep its own copy of a setting. Write through, and render from the
broadcast that comes back.

---

## Conventions

**Comments explain why, not what.** A comment that restates the code is worse than none. The ones
worth writing describe a constraint that is not visible locally: why a value is what it is, what
broke last time, which of two reasonable approaches was rejected and on what grounds.

**Prefer boring, obvious code.** Where cleverness was necessary, say so and say why.

**Name things precisely.** `cameraOnMs` and `grabMs` measure different things and the difference
matters; neither is `duration`.

**Handle every error path.** Expected failures — a camera in use, a shortcut already taken, an
unreadable settings file — are values and statuses, not exceptions. Exceptions are for bugs.

**Never log image data**, and never log a settings object whole; `redactSettings` exists for that.

Formatting and lint are enforced by a pre-commit hook (`husky` + `lint-staged`). Run
`npm run format` if you would rather not think about it.

---

## Tests

Where a test belongs:

| Kind          | Where                         | For                                                    |
| ------------- | ----------------------------- | ------------------------------------------------------ |
| Unit          | `tests/unit/`                 | Pure logic, and services with their dependencies faked |
| Integration   | `tests/integration/`          | The IPC boundary, with Electron stubbed                |
| Detachability | `tests/detachability.test.ts` | That the setup module can still be deleted             |
| End-to-end    | `tests/e2e/`                  | The real app, launched by Playwright                   |

Two habits worth keeping:

**Test what the code should do, not what it currently does.** Several real bugs in this project
were found because a test asserted the intended behaviour and the code disagreed — break screens
that stayed up after a postpone, a guard that could be applied but not released, a settings path
that resolved `__proto__` through the prototype chain.

**Prefer a real collaborator to a mock.** `BreakService` and `StatsService` are tested against a
real `TimerService` with an injected clock. A fake that emits events in an order the real machine
never produces proves nothing.

Claims about the UI are checked the same way. `tests/unit/contrast.test.ts` computes WCAG ratios
from the real theme tokens; `reduced-motion.test.ts` checks every stylesheet that animates carries
an exemption. Both found genuine failures the first time they ran, which a comment asserting the
same thing would not have.

---

## Commits

Conventional commits: `feat:`, `fix:`, `perf:`, `refactor:`, `test:`, `docs:`, `build:`, `chore:`.

Write the body for someone trying to understand the change a year from now. If the change was
prompted by something you measured, put the number in. If you tried something else first and it
did not work, that is usually the most useful sentence in the message.

---

## Architectural decisions

`DECISIONS.md` records every non-obvious choice with the reasoning behind it, in phase order. If
you make a decision someone could reasonably question — or reverse one recorded there — add an
entry. The format is a heading, the decision, and a paragraph on why the alternatives were worse.
