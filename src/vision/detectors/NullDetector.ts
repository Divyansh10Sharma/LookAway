/**
 * The detector that knows nothing, and says so.
 *
 * Used when glasses mode is off, and when the model could not be loaded.
 * Returning `wearing: null` rather than `false` matters: "I could not tell" and
 * "you are not wearing them" lead to completely different behaviour, and only
 * one of them should ever produce a reminder.
 */

import type { GlassesResult } from '@shared/types/glasses'
import type { GlassesDetector } from '../GlassesDetector'

export class NullDetector implements GlassesDetector {
  async init(): Promise<void> {
    // Nothing to load.
  }

  async detect(): Promise<GlassesResult> {
    return {
      wearing: null,
      confidence: 0,
      faceFound: false,
      durationMs: 0,
      cameraOnMs: 0,
    }
  }

  dispose(): void {
    // Nothing to release.
  }
}
