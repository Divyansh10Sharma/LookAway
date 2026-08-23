/**
 * Plays the sounds the main process asks for.
 *
 * The main process has no audio output, so it nominates exactly one window to
 * play each sound and sends it here. Both files are bundled by Vite and served
 * from the app itself — nothing is fetched at runtime (SPEC.md §2).
 *
 * A rejected `play()` is expected rather than exceptional: browsers block audio
 * in a window that has never been interacted with, and a break screen that
 * appears on its own has not been. A missed chime is not worth an error.
 */

import { useEffect, useRef } from 'react'
import type { SoundName } from '@shared/types/sound'
import chimeUrl from '@resources/sounds/chime.wav'
import softDingUrl from '@resources/sounds/soft-ding.wav'
import { ipc } from '@renderer/lib/ipc'

const SOUND_URLS: Record<SoundName, string> = {
  chime: chimeUrl,
  'soft-ding': softDingUrl,
}

export function useSoundHost(): void {
  const cache = useRef(new Map<SoundName, HTMLAudioElement>())

  useEffect(() => {
    const elements = cache.current

    const unsubscribe = ipc.sound.onPlay(({ sound, volume }) => {
      let audio = elements.get(sound)
      if (!audio) {
        audio = new Audio(SOUND_URLS[sound])
        audio.preload = 'auto'
        elements.set(sound, audio)
      }

      audio.volume = Math.min(Math.max(volume, 0), 1)
      audio.currentTime = 0
      void audio.play().catch(() => {
        // Autoplay policy, or no output device. Neither is worth surfacing.
      })
    })

    return () => {
      unsubscribe()
      for (const audio of elements.values()) audio.pause()
      elements.clear()
    }
  }, [])
}
