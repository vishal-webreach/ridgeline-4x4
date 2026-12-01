import { create } from 'zustand'

const KEY = 'ridgeline.audio'
const DEFAULTS = { master: 0.8, engine: 0.9, world: 0.9 }
export type VolumeKey = keyof typeof DEFAULTS

/** Sounds that can be switched off one by one. */
export const SOUND_SWITCHES = {
  engine: 'Engine',
  gearbox: 'Gearbox & turbo',
  tyres: 'Tyres & brakes',
  suspension: 'Suspension knocks',
  damage: 'Vehicle damage & crashes',
  winch: 'Winch & air pump',
  horn: 'Horn',
  nature: 'Nature (wind, birds, crickets)',
  weather: 'Rain & thunder',
  ui: 'Buttons & checkpoints',
} as const
export type SoundKey = keyof typeof SOUND_SWITCHES
export const SOUND_KEYS = Object.keys(SOUND_SWITCHES) as SoundKey[]
type Switches = Record<SoundKey, boolean>
const all = (v: boolean) => Object.fromEntries(SOUND_KEYS.map((k) => [k, v])) as Switches

const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<typeof DEFAULTS> & { on?: Partial<Switches> }
  } catch {
    return {}
  }
})()

interface AudioSettings {
  master: number
  engine: number
  world: number
  on: Switches
  set: (key: VolumeKey, value: number) => void
  toggle: (key: SoundKey) => void
  setAll: (on: boolean) => void
}

/** Volume sliders (0..1) and a switch per kind of sound. */
export const useAudioSettings = create<AudioSettings>()((set, get) => {
  const persist = () => {
    try {
      const { master, engine, world, on } = get()
      localStorage.setItem(KEY, JSON.stringify({ master, engine, world, on }))
    } catch {
      // ignore
    }
  }
  return {
    master: saved.master ?? DEFAULTS.master,
    engine: saved.engine ?? DEFAULTS.engine,
    world: saved.world ?? DEFAULTS.world,
    on: { ...all(true), ...saved.on },
    set: (key, value) => {
      set({ [key]: value } as Partial<AudioSettings>)
      persist()
    },
    toggle: (key) => {
      set({ on: { ...get().on, [key]: !get().on[key] } })
      persist()
    },
    setAll: (v) => {
      set({ on: all(v) })
      persist()
    },
  }
})
