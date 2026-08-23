/**
 * Generates the two notification sounds into `resources/sounds/`.
 *
 * They are synthesised here rather than downloaded so the repository stays
 * self-contained and the licence position is unambiguous: nothing in the app
 * came from a CDN or a stock library (SPEC.md §14). Re-run with:
 *
 *     node scripts/generate-sounds.mjs
 *
 * Both are deliberately quiet and short. This app interrupts people; the sound
 * that does it should be the least startling thing in the room.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SAMPLE_RATE = 44_100
const OUTPUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'resources', 'sounds')

/** Encodes mono float samples in [-1, 1] as a 16-bit PCM WAV file. */
function encodeWav(samples) {
  const dataBytes = samples.length * 2
  const buffer = Buffer.alloc(44 + dataBytes)

  buffer.write('RIFF', 0, 'ascii')
  buffer.writeUInt32LE(36 + dataBytes, 4)
  buffer.write('WAVE', 8, 'ascii')
  buffer.write('fmt ', 12, 'ascii')
  buffer.writeUInt32LE(16, 16) // PCM header size
  buffer.writeUInt16LE(1, 20) // format: PCM
  buffer.writeUInt16LE(1, 22) // channels: mono
  buffer.writeUInt32LE(SAMPLE_RATE, 24)
  buffer.writeUInt32LE(SAMPLE_RATE * 2, 28) // byte rate
  buffer.writeUInt16LE(2, 32) // block align
  buffer.writeUInt16LE(16, 34) // bits per sample
  buffer.write('data', 36, 'ascii')
  buffer.writeUInt32LE(dataBytes, 40)

  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]))
    buffer.writeInt16LE(Math.round(clamped * 32_767), 44 + i * 2)
  }

  return buffer
}

/**
 * One struck note: a sine fundamental with a quiet octave above it, under an
 * exponential decay. The soft attack is what keeps it from sounding like an
 * alert.
 */
function note({ frequency, startSeconds, durationSeconds, gain }) {
  return (samples) => {
    const start = Math.floor(startSeconds * SAMPLE_RATE)
    const length = Math.floor(durationSeconds * SAMPLE_RATE)
    const attack = Math.floor(0.012 * SAMPLE_RATE)

    for (let i = 0; i < length && start + i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE
      const decay = Math.exp(-3.2 * (i / length))
      const envelope = (i < attack ? i / attack : 1) * decay
      const fundamental = Math.sin(2 * Math.PI * frequency * t)
      const overtone = 0.28 * Math.sin(2 * Math.PI * frequency * 2 * t)
      samples[start + i] += gain * envelope * (fundamental + overtone)
    }
  }
}

function render(durationSeconds, voices) {
  const samples = new Float32Array(Math.ceil(durationSeconds * SAMPLE_RATE))
  for (const voice of voices) voice(samples)

  // A short fade-out guarantees the file never ends on a click.
  const fade = Math.floor(0.02 * SAMPLE_RATE)
  for (let i = 0; i < fade; i += 1) {
    samples[samples.length - 1 - i] *= i / fade
  }

  return samples
}

/** Break starting: a rising two-note figure, A5 then E6. */
const chime = render(1.5, [
  note({ frequency: 880, startSeconds: 0, durationSeconds: 1.2, gain: 0.3 }),
  note({ frequency: 1318.51, startSeconds: 0.16, durationSeconds: 1.25, gain: 0.24 }),
])

/** Break over, or a gentle nudge: one note, lower and shorter. */
const softDing = render(0.9, [
  note({ frequency: 659.25, startSeconds: 0, durationSeconds: 0.8, gain: 0.26 }),
])

mkdirSync(OUTPUT_DIR, { recursive: true })
writeFileSync(join(OUTPUT_DIR, 'chime.wav'), encodeWav(chime))
writeFileSync(join(OUTPUT_DIR, 'soft-ding.wav'), encodeWav(softDing))

console.log(`Wrote chime.wav and soft-ding.wav to ${OUTPUT_DIR}`)
