import { sampleSurfaceWeights } from '../environment/terrainGenerator'
import { getWorld } from '../environment/worldState'
import { SURFACES, Surface } from '../environment/worldConfig'
import { weather } from '../game/runtime'
import { VEHICLE } from '../vehicle/vehicleConfig'

/**
 * Maps Rapier collider handles to a surface type. The terrain collider is
 * special: its surface is a blend sampled from the splat map
 * (grass / dirt / rock / mud).
 */
const surfaces = new Map<number, Surface | 'terrain'>()

export function registerSurface(handle: number, value: Surface | 'terrain') {
  surfaces.set(handle, value)
}

export function unregisterSurface(handle: number) {
  surfaces.delete(handle)
}

export interface SurfaceSample {
  /** tyre friction coefficient */
  mu: number
  /** rolling resistance coefficient */
  rolling: number
  /** 0..1 mud share (audio / effects) */
  mud: number
  grass: number
  dirt: number
  rock: number
  wood: number
}

const weights = [0, 0, 0, 0]

/**
 * Grip and rolling resistance under a tyre.
 * @param pressure01 tyre pressure normalised 0 (fully aired down) … 1 (road pressure)
 */
export function surfaceAt(handle: number, x: number, z: number, pressure01: number, out: SurfaceSample): SurfaceSample {
  const v = surfaces.get(handle)
  const air = 1 - pressure01
  if (v === 'terrain') {
    sampleSurfaceWeights(getWorld().terrain, x, z, weights)
    let mu = 0
    let rolling = 0
    for (let i = 0; i < 4; i++) {
      const s = SURFACES[i]
      mu += weights[i] * (s.mu + s.airDown * air + VEHICLE.tire.bonus[i])
      rolling += weights[i] * s.rolling
    }
    // rain makes everything slippery – mud most of all
    out.mu = mu * (1 - weather.wetness * (0.12 + 0.14 * weights[3]))
    out.rolling = rolling * (1 + 0.9 * air) * (1 + weather.wetness * 0.25 * weights[3])
    out.grass = weights[0]
    out.dirt = weights[1]
    out.rock = weights[2]
    out.mud = weights[3]
    out.wood = 0
    return out
  }
  const id = v ?? Surface.Dirt
  const s = SURFACES[id]
  out.mu = (s.mu + s.airDown * air + (VEHICLE.tire.bonus[id] ?? 0)) * (1 - weather.wetness * 0.12)
  out.rolling = s.rolling * (1 + 0.9 * air)
  out.mud = 0
  out.grass = 0
  out.dirt = id === Surface.Dirt ? 1 : 0
  out.rock = id === Surface.Rock ? 1 : 0
  out.wood = id === Surface.Wood ? 1 : 0
  return out
}
