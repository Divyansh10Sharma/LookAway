/**
 * The camera window's entry point.
 *
 * No React, no DOM: this window exists only to hold a `getUserMedia` call and
 * a worker. Anything rendered here would be work done for nobody to see.
 */

import { CameraController } from './CameraController'

const controller = new CameraController()
controller.start()

window.addEventListener('beforeunload', () => controller.dispose())
