# LookAway

A calm, privacy-first eye-care companion for long screen sessions.

> **Status:** under construction. This README is filled in properly in Phase 12; see
> [SPEC.md](SPEC.md) for the full build specification and [DECISIONS.md](DECISIONS.md) for the
> architectural record.

## Development

```bash
npm install
npm run dev
```

## Scripts

| Script              | What it does                                  |
| ------------------- | --------------------------------------------- |
| `npm run dev`       | Runs the app with hot reload                  |
| `npm run build`     | Builds main, preload and renderer into `out/` |
| `npm run typecheck` | Type-checks the Node and web projects         |
| `npm run lint`      | Lints every source file                       |
| `npm test`          | Runs the unit and integration suites          |
| `npm run test:e2e`  | Runs the Playwright end-to-end suite          |
| `npm run dist:win`  | Builds the Windows installer                  |

## Building installers

```bash
npm run dist:win     # NSIS installer + portable .exe
npm run dist:mac     # universal .dmg (arm64 + x64)
npm run dist:linux   # AppImage
```

Output lands in `release/`. The Windows installer is about 110MB, most of which is the bundled
MediaPipe runtime — that is the price of glasses mode working with no network access at all.

**Nothing is code-signed.** On first run:

- **Windows** shows a SmartScreen warning. Choose _More info_ → _Run anyway_.
- **macOS** refuses to open the app at all. Right-click it in Finder and choose _Open_, then
  _Open_ again in the dialog; or run `xattr -dr com.apple.quarantine /Applications/LookAway.app`.
  The camera permission prompt appears the first time a glasses check runs.
- **Linux** needs the AppImage marked executable: `chmod +x LookAway-*.AppImage`.

Signing needs certificates this project does not ship. Add them to
[electron-builder.yml](electron-builder.yml) and the warnings go away.

### Cross-building

`dist:win` works on any platform. `dist:mac` must run on macOS — the universal binary and the
`.icns` both need Apple's tooling. `dist:linux` produces `release/linux-unpacked/` anywhere, but
assembling the AppImage itself needs symlinks, so on Windows it requires Developer Mode or an
elevated shell; on Linux and macOS it just works.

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

The build handles it too: `electron.vite.config.ts` marks the module path as external when the file
is absent, because an unresolved _dynamic_ import is a hard Rollup error rather than a warning.

## License

MIT — see [LICENSE](LICENSE).
