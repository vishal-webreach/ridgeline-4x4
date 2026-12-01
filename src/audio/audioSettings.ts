import { create } from 'zustand'

const KEY = 'ridgeline.audio'
const DEFAULTS = { master: 0.8, engine: 0.9, world: 0.9 }
export type VolumeKey = keyof typeof DEFAULTS

const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<typeof DEFAULTS>
  } catch {
    return {}
  }
})()

interface AudioSettings {
  master: number
  engine: number
  world: number
  set: (key: VolumeKey, value: number) => void
}

/** Volume sliders (0..1). */
export const useAudioSettings = create<AudioSettings>()((set, get) => ({
  ...DEFAULTS,
  ...saved,
  set: (key, value) => {
    set({ [key]: value } as Partial<AudioSettings>)
    try {
      const { master, engine, world } = get()
      localStorage.setItem(KEY, JSON.stringify({ master, engine, world }))
    } catch {
      // ignore
    }
  },
}))
