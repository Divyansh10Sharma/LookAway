/**
 * Draws the LookAway eye mark and writes it out as PNGs.
 *
 * Generated rather than downloaded, for the same reason as the sounds: the
 * repository stays self-contained and there is no licence question about the
 * artwork (SPEC.md §14). Re-run with:
 *
 *     node scripts/generate-icons.mjs
 *
 * Outputs:
 *   resources/tray/tray.png            16px, coloured — Windows and Linux trays
 *   resources/tray/tray@2x.png         32px, coloured
 *   resources/tray/trayTemplate.png    16px, black + alpha — macOS inverts these
 *   resources/tray/trayTemplate@2x.png 32px, black + alpha
 *   build/icon.png                     1024px — the source electron-builder
 *                                      converts for macOS and Linux
 *   build/icon.ico                     multi-resolution Windows icon
 */

import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

// ---------------------------------------------------------------- PNG output

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(typeAndData), 0)
  return Buffer.concat([length, typeAndData, crc])
}

/** Encodes an RGBA buffer as a PNG. */
function encodePng(size, rgba) {
  const stride = size * 4
  const raw = Buffer.alloc((stride + 1) * size)
  for (let y = 0; y < size; y += 1) {
    raw[y * (stride + 1)] = 0 // filter type: none
    Buffer.from(rgba.buffer, y * stride, stride).copy(raw, y * (stride + 1) + 1)
  }

  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // colour type: RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/**
 * Packs several PNGs into a Windows `.ico`.
 *
 * Written here rather than left to electron-builder's converter so the icon in
 * the installer, the taskbar and the uninstall list is one this repository
 * produced, at sizes chosen for where Windows actually uses them: 16 and 32 for
 * the taskbar and title bar, 48 for the desktop, 256 for the large view in
 * Explorer and the installer.
 *
 * Every entry is PNG-encoded, which Windows has accepted at all sizes since
 * Vista and which keeps the alpha channel intact.
 */
function encodeIco(images) {
  const count = images.length
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0) // reserved
  header.writeUInt16LE(1, 2) // type: icon
  header.writeUInt16LE(count, 4)

  const directory = Buffer.alloc(16 * count)
  let offset = 6 + 16 * count

  images.forEach(({ size, png }, index) => {
    const entry = index * 16
    // 256 is stored as 0: the field is one byte and 256 does not fit.
    directory[entry] = size >= 256 ? 0 : size
    directory[entry + 1] = size >= 256 ? 0 : size
    directory[entry + 2] = 0 // palette entries
    directory[entry + 3] = 0 // reserved
    directory.writeUInt16LE(1, entry + 4) // colour planes
    directory.writeUInt16LE(32, entry + 6) // bits per pixel
    directory.writeUInt32LE(png.length, entry + 8)
    directory.writeUInt32LE(offset, entry + 12)
    offset += png.length
  })

  return Buffer.concat([header, directory, ...images.map(({ png }) => png)])
}

// ------------------------------------------------------------- the eye shape

/**
 * The mark is a vesica — the lens formed where two circles overlap — with a
 * filled pupil. Chosen because it survives being 16 pixels wide, which most
 * eye glyphs do not.
 *
 * Half-width 1.0 and half-height 0.55 give R = 1.184 and centre offset 0.634.
 */
const LENS_RADIUS = 1.184
const LENS_OFFSET = 0.634
const OUTLINE_HALF_THICKNESS = 0.085
const PUPIL_RADIUS = 0.3

/** Signed distance to the lens outline: negative inside, positive outside. */
function lensDistance(x, y) {
  const upper = Math.hypot(x, y + LENS_OFFSET) - LENS_RADIUS
  const lower = Math.hypot(x, y - LENS_OFFSET) - LENS_RADIUS
  return Math.max(upper, lower)
}

/** Ink coverage at a point, before antialiasing: 1 inside the mark, 0 outside. */
function coverageAt(x, y) {
  const onOutline = Math.abs(lensDistance(x, y)) <= OUTLINE_HALF_THICKNESS
  const inPupil = Math.hypot(x, y) <= PUPIL_RADIUS
  return onOutline || inPupil ? 1 : 0
}

/**
 * Renders the mark at `size` pixels in `[r, g, b]`, supersampling 4×4 per pixel
 * for the antialiasing that keeps a 16px icon legible.
 */
function renderIcon(size, [r, g, b]) {
  const rgba = new Uint8Array(size * size * 4)
  const samples = 4
  // Leave a margin so the mark does not touch the edge of its box.
  const scale = 1.16

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let hits = 0
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const nx = (((px + (sx + 0.5) / samples) / size) * 2 - 1) * scale
          const ny = (((py + (sy + 0.5) / samples) / size) * 2 - 1) * scale
          hits += coverageAt(nx, ny)
        }
      }

      const alpha = Math.round((hits / (samples * samples)) * 255)
      const offset = (py * size + px) * 4
      rgba[offset] = r
      rgba[offset + 1] = g
      rgba[offset + 2] = b
      rgba[offset + 3] = alpha
    }
  }

  return rgba
}

// -------------------------------------------------------------------- output

const ACCENT = [96, 165, 250] // zinc-friendly blue, legible on light and dark trays
const BLACK = [0, 0, 0]

function write(path, size, colour) {
  const full = join(ROOT, path)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, encodePng(size, renderIcon(size, colour)))
  console.log(`  ${path} (${size}px)`)
}

console.log('Rendering the LookAway mark:')
write('resources/tray/tray.png', 16, ACCENT)
write('resources/tray/tray@2x.png', 32, ACCENT)
write('resources/tray/trayTemplate.png', 16, BLACK)
write('resources/tray/trayTemplate@2x.png', 32, BLACK)

// macOS wants 1024 for the largest slice of its .icns; electron-builder
// downsamples from this one source for both macOS and Linux.
write('build/icon.png', 1024, ACCENT)

const icoSizes = [16, 32, 48, 64, 128, 256]
const ico = encodeIco(
  icoSizes.map((size) => ({ size, png: encodePng(size, renderIcon(size, ACCENT)) })),
)
mkdirSync(join(ROOT, 'build'), { recursive: true })
writeFileSync(join(ROOT, 'build', 'icon.ico'), ico)
console.log(`  build/icon.ico (${icoSizes.join(', ')}px — ${(ico.length / 1024).toFixed(1)} kB)`)

console.log('Done.')
