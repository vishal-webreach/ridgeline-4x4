import { create } from 'zustand'
import type { TyreKind } from './vehicleConfig'

/** Everything the player can change on a truck. Missing keys mean factory stock. */
export interface TruckCustom {
  paint: string
  trim: string
  rim: string
  accent: string
  spring: string
  /** headlamp colour */
  light: string
  /** 0 clear … 2 dark */
  tint: number
  tyre: TyreKind
  /** extra tyre radius (cm) */
  tyreSize: number
  /** extra track width (cm) */
  stance: number
  engine: number
  gearing: GearingKind
  roofRack: boolean
  bullBar: boolean
  snorkel: boolean
  rollBar: boolean
  spare: boolean
}
export type GearingKind = 'speed' | 'stock' | 'crawl'

export const TYRES: Record<TyreKind, { label: string; note: string; bonus: [number, number, number, number, number] }> = {
  // friction added on grass, dirt, rock, mud, wood
  all: { label: 'All-terrain', note: 'Even grip everywhere.', bonus: [0, 0, 0, 0, 0] },
  mud: { label: 'Mud', note: 'Digs into mud and grass, less sure on rock.', bonus: [0.06, 0.03, -0.05, 0.13, 0] },
  rock: { label: 'Rock crawler', note: 'Soft and sticky on rock and logs, slick in mud.', bonus: [0, 0, 0.13, -0.06, 0.1] },
}
export const ENGINES = [
  { label: 'Stock', torque: 1 },
  { label: 'Stage 1 · +12%', torque: 1.12 },
  { label: 'Stage 2 · +25%', torque: 1.25 },
]
export const GEARING: Record<GearingKind, { label: string; ratio: number }> = {
  speed: { label: 'Tall (faster)', ratio: 0.88 },
  stock: { label: 'Stock', ratio: 1 },
  crawl: { label: 'Short (crawls)', ratio: 1.18 },
}
export const PAINTS = ['#8a2614', '#c9ccc8', '#6e7a3c', '#1d3f66', '#14161a', '#d9a21b', '#e8e4d8', '#4a5a5f', '#b5561c', '#2f5d46', '#5a2f6b', '#8e7c5a']
export const RIMS = ['#2b2d30', '#c9ccd1', '#b08a4a', '#8a2614', '#f2f2ee', '#1d3f66']
export const TRIMS = ['#1b1c1e', '#3a3f44', '#e8e4d8', '#8a2614', '#5b4a35']
export const SPRINGS = ['#b3261e', '#e0a91c', '#2667b8', '#3c9a5c', '#d6d8dc', '#1b1c1e']
export const LIGHTS = ['#fff1d6', '#f1f6ff', '#ffd27a', '#bfe0ff']

type Saved = Record<string, Partial<TruckCustom> | undefined>
const KEY = 'ridgeline.custom'
const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Saved
  } catch {
    return {}
  }
})()

interface CustomState {
  trucks: Saved
  apply: (truck: string, patch: Partial<TruckCustom>) => void
  reset: (truck: string) => void
}

export const useCustom = create<CustomState>()((set, get) => {
  const store = (trucks: Saved) => {
    set({ trucks })
    try {
      localStorage.setItem(KEY, JSON.stringify(trucks))
    } catch {
      // storage unavailable – the look lasts for this session only
    }
  }
  return {
    trucks: saved,
    apply: (truck, patch) => store({ ...get().trucks, [truck]: { ...get().trucks[truck], ...patch } }),
    reset: (truck) => store({ ...get().trucks, [truck]: undefined }),
  }
})
