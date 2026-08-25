# LookAway 1.0.0

The first release. A 20-20-20 timer and an optional glasses reminder, both of which run entirely
on your own machine.

---

## What you get

**A floating timer** that sits above your windows at 50% opacity and brightens when you point at
it. Drag it anywhere, across monitors; it snaps to edges, remembers where it was, and remembers
separately for each monitor arrangement — so docking and undocking each restore their own spot.
Double-click walks it round the corners. Right-click gets you everything.

**A break screen on every display**, with a four-second breathing circle to pace you and a
countdown you can read from across the room. Skipping is always possible and never hidden, but it
takes a deliberate press-and-hold or a second click, so a reflexive swat cannot dismiss it.

**It notices when you leave.** Step away for a few minutes and LookAway counts that as your break
and starts the interval over, rather than ambushing you the moment you sit back down. Sleep the
machine and wake it a day later and the countdown is exactly where it should be.

**Glasses mode**, off unless you turn it on. Every few minutes the camera opens for about a
second, checks whether you are wearing your glasses, and closes. If you are not, a small notice
appears in the corner — rate-limited, snoozable, and it gives up quietly if you ignore it three
times. If it cannot tell, it says nothing at all.

**A dashboard** with your current cycle, thirty days of local statistics, and every setting laid
out with a line explaining what it does. Light and dark themes that follow the system, five
accents, and full keyboard navigation.

---

## Privacy

There is no networking code in this application. A test scans every runtime source file and fails
the build if an HTTP client or a `fetch` call appears in one; the macOS build does not request the
network entitlement at all, so the sandbox would refuse a request even if a dependency attempted
one. Verified on a running build: no external connections.

Camera frames never leave the window that captured them. The camera is closed _before_ anything
looks at the pixels, the buffers are zeroed as soon as the check finishes, and the channel between
the camera window and the rest of the app carries only numbers — so it cannot transmit an image
even by mistake. Calibration stores a handful of thresholds, never the pictures they came from.

The face-detection model and its runtime are bundled with the app and loaded from disk, which is
what makes all of this true with no internet connection.

---

## Known limitations

Stated plainly rather than discovered later.

**Camera-on time is about two seconds on Windows, not the 600ms we aimed for.** Roughly 1600–2100ms
of that is the camera driver bringing the device up, which no application can shorten; LookAway's
own frame grabbing accounts for about 350ms. The only way to avoid paying it every check would be
to hold the camera open between checks, which is exactly what this feature must not do. On hardware
that opens quickly — most Macs, many USB cameras — the total is well under a second.

**Memory sits around 334MB with the dashboard closed**, against a 200MB goal: roughly 104MB for the
browser process, 96MB for the GPU process, 83MB for the overlay, 49MB for the network utility.
That is Chromium's per-process floor for one app with one transparent always-on-top window.
Closing the dashboard already frees 82MB, and there is nothing further to remove without removing
a window.

**The full-screen guard only works on macOS.** There, a full-screen app hides the menu bar, which
is a real signal. Windows and Linux offer no equivalent without native code, so the setting is
disabled on those platforms and says why rather than pretending to work.

**Glasses detection is a heuristic, and it is conservative.** It measures edges and reflections
around your eyes and nose bridge. Uncalibrated, it refuses to commit unless it is well clear of
its own decision boundary — a missed reminder is much better than a false one. Calibrating from
Settings takes a minute and makes it substantially more reliable.

**Nothing is code-signed.** Windows shows a SmartScreen warning; macOS refuses to open the app
until you right-click → Open. The README explains both.

**Only English.** The setting exists; there is one value in it.

---

## Installing

| Platform             | File                             | First run                                |
| -------------------- | -------------------------------- | ---------------------------------------- |
| Windows              | `LookAway-1.0.0-setup.exe`       | SmartScreen → _More info_ → _Run anyway_ |
| Windows (no install) | `LookAway-1.0.0-portable.exe`    | Same warning; no installation            |
| macOS                | `LookAway-1.0.0-universal.dmg`   | Right-click → _Open_ → _Open_            |
| Linux                | `LookAway-1.0.0-x86_64.AppImage` | `chmod +x` first                         |

The Windows installer is about 110MB, most of it the bundled vision runtime.

**Verified on Windows:** install, Start Menu and desktop shortcuts, launch, launch-at-login, and a
clean uninstall that leaves your settings alone unless you ask it not to. **The macOS `.dmg` and
Linux `AppImage` have not been built or run** — both configurations are written and reviewed, but
building them needs their own platforms.

---

## Keyboard shortcuts

|                        |                          |
| ---------------------- | ------------------------ |
| `Ctrl/Cmd + Shift + P` | Pause or resume          |
| `Ctrl/Cmd + Shift + B` | Take a break now         |
| `Ctrl/Cmd + Shift + S` | Skip the next break      |
| `Ctrl/Cmd + Shift + O` | Show or hide the overlay |

All four are rebindable. If another application has already claimed one, the Dashboard says so and
tells you which.

During a break: `Esc` skips, `Space` postpones. In strict mode, three presses of `Esc` always gets
you out, and the screen says so.

---

## For developers

`npm install && npm run dev`. See [CONTRIBUTING.md](CONTRIBUTING.md) for the layout and the
conventions, and [DECISIONS.md](DECISIONS.md) for why things are the way they are — including the
several places where measuring something changed the design.

The first-run wizard is deliberately detachable: deleting `src/main/setup/setupModule.ts` leaves an
app that still compiles, builds and runs. A test proves it on every run by actually doing it.

728 unit and integration tests, plus an end-to-end suite that drives the real application.
