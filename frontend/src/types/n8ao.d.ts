declare module "n8ao" {
  import type { Pass } from "postprocessing"
  import type * as THREE from "three"

  export interface N8AOConfiguration {
    aoRadius: number
    distanceFalloff: number
    intensity: number
    aoSamples: number
    denoiseSamples: number
    denoiseRadius: number
    halfRes: boolean
    depthAwareUpsampling: boolean
    screenSpaceRadius: boolean
    renderMode: number
    color: THREE.Color
  }

  export class N8AOPostPass extends Pass {
    configuration: N8AOConfiguration
    constructor(
      scene: THREE.Scene,
      camera: THREE.Camera,
      width?: number,
      height?: number,
    )
  }
}
