import { create } from 'zustand'

export interface SuspensionSetup {
  /** spring rate multiplier */
  stiffness: number
  /** shock absorber multiplier: higher = less bounce */
  damping: number
  /** anti-roll bar multiplier: higher = less lean, less wheel travel */
  antiRoll: number
  /** lift (cm) */
  height: number
}
export type SuspensionKey = keyof SuspensionSetup

export const SUSPENSION_RANGE: Record<SuspensionKey, { min: number; max: number; step: number; label: string; unit: string }> = {
  stiffness: { min: 0.6, max: 1.6, step: 0.05, label: 'Spring stiffness', unit: '%' },
  damping: { min: 0.6, max: 1.8, step: 0.05, label: 'Shock damping (less bounce)', unit: '%' },
  antiRoll: { min: 0, max: 2, step: 0.1, label: 'Anti-roll bars', unit: '%' },
  height: { min: -8, max: 12, step: 1, label: 'Ride height', unit: 'cm' },
}

export const SUSPENSION_PRESETS: Record<'comfort' | 'balanced' | 'crawl' | 'firm', { label: string; setup: SuspensionSetup }> = {
  comfort: { label: 'Comfort', setup: { stiffness: 0.8, damping: 1.1, antiRoll: 0.8, height: 0 } },
  balanced: { label: 'Balanced', setup: { stiffness: 1, damping: 1.2, antiRoll: 1, height: 0 } },
  crawl: { label: 'Rock crawl', setup: { stiffness: 0.75, damping: 1.3, antiRoll: 0.2, height: 6 } },
  firm: { label: 'Firm', setup: { stiffness: 1.3, damping: 1.5, antiRoll: 1.5, height: -3 } },
}

const KEY = 'ridgeline.suspension'
const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SuspensionSetup>
  } catch {
    return {}
  }
})()

interface SuspensionState extends SuspensionSetup {
  apply: (setup: Partial<SuspensionSetup>) => void
}

export const useSuspension = create<SuspensionState>()((set, get) => ({
  ...SUSPENSION_PRESETS.balanced.setup,
  ...saved,
  apply: (setup) => {
    set(setup)
    try {
      const { stiffness, damping, antiRoll, height } = get()
      localStorage.setItem(KEY, JSON.stringify({ stiffness, damping, antiRoll, height }))
    } catch {
      // ignore
    }
  },
}))
