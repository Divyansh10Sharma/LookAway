/**
 * Puts the MediaPipe face-landmark model and its WASM runtime into
 * `resources/models/`, so the app can run them with no network at all.
 *
 *     node scripts/fetch-model.mjs
 *
 * This is a *build-time* script. The app itself never reaches the network —
 * `tests/unit/network-purity.test.ts` fails the suite if any runtime source
 * file so much as imports an HTTP client. Downloading the artefacts here and
 * committing them is what makes that possible (SPEC.md §3, §14).
 *
 * The WASM comes from the installed `@mediapipe/tasks-vision` package rather
 * than from the network, so it can never drift from the JavaScript that loads
 * it. Only the `.task` model is fetched, because Google does not ship it on
 * npm.
 */

import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUTPUT_DIR = join(ROOT, 'resources', 'models')
const WASM_SOURCE = join(ROOT, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm')

/**
 * The float16 FaceLandmarker bundle. Pinned to a specific version path rather
 * than `latest` so a rebuild years from now produces the same model.
 */
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'
const MODEL_FILE = 'face_landmarker.task'

/**
 * The ES-module build of the WASM runtime.
 *
 * MediaPipe ships two: `vision_wasm_internal.*` is a classic script that
 * publishes its factory by declaring a top-level `var`, and
 * `vision_wasm_module_internal.*` is an ES module that assigns the same factory
 * to `globalThis` explicitly. The inference worker is a module worker, where
 * only the second can work — see the comment in `inference.worker.ts`.
 */
const WASM_FILES = ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm']

async function exists(path) {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

async function downloadModel() {
  const target = join(OUTPUT_DIR, MODEL_FILE)

  if (await exists(target)) {
    const existing = await readFile(target)
    console.log(`  ${MODEL_FILE} already present (${(existing.length / 1e6).toFixed(1)} MB)`)
    return
  }

  console.log(`  downloading ${MODEL_URL}`)
  const response = await fetch(MODEL_URL)
  if (!response.ok) {
    throw new Error(`Model download failed: ${response.status} ${response.statusText}`)
  }

  const bytes = Buffer.from(await response.arrayBuffer())
  await writeFile(target, bytes)

  const digest = createHash('sha256').update(bytes).digest('hex')
  console.log(`  ${MODEL_FILE} (${(bytes.length / 1e6).toFixed(1)} MB)`)
  console.log(`  sha256 ${digest}`)
}

async function copyWasm() {
  if (!(await exists(WASM_SOURCE))) {
    throw new Error(
      `@mediapipe/tasks-vision is not installed — run npm install before this script.`,
    )
  }

  for (const file of WASM_FILES) {
    await copyFile(join(WASM_SOURCE, file), join(OUTPUT_DIR, file))
    console.log(`  ${file}`)
  }
}

await mkdir(OUTPUT_DIR, { recursive: true })
console.log('Collecting the vision runtime:')
await copyWasm()
await downloadModel()
console.log(`Done. Everything is in resources/models/ and is loaded from disk at runtime.`)
