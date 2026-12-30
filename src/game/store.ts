import { create } from 'zustand'
import { generateWorld } from '../environment/worldGen'
import { getWorld, hasWorld, setCurrentWorld } from '../environment/worldState'
import { lighting, sessionRules, stageRuntime, telemetry, vehicleCommands, winch, type WeatherType } from './runtime'
import { ENGINE_CATCH, engineAudio } from '../audio/EngineAudio'
import { resolveTier, isTouchDevice, type QualitySetting, type QualityTier } from './quality'
import {
  ROAM_STARTS, STAGES, buildRoute, currentLevel, getStage, goalLabel, goalMet, isUnlocked, loadBestTimes, loadProgress, makeCheckpoints,
  missionState, roamStartPlacement, saveBestTime, saveStars, unlockRules,
} from './stages'
import { setWeather } from './weather'
import { applyScreenMode, isPortrait, type ScreenMode } from '../ui/screen'
import { vehicleRefs } from '../vehicle/vehicleRefs'
import { applyTruck, getTruck, type TruckId } from '../vehicle/trucks'
import { SELECTORS, type Selector, type ShiftResult } from '../vehicle/Drivetrain'
import { VEHICLE } from '../vehicle/vehicleConfig'

export type Phase = 'menu' | 'select' | 'loading' | 'playing' | 'paused' | 'results'
export type CameraMode =
  | 'chase' | 'far' | 'trail' | 'low' | 'spotter' | 'driver' | 'hood' | 'roof' | 'bumper' | 'wheel' | 'rear' | 'side' | 'top' | 'orbit' | 'cinematic'
export const CAMERA_MODES: CameraMode[] = [
  'chase', 'far', 'trail', 'low', 'spotter', 'driver', 'hood', 'roof', 'bumper', 'wheel', 'rear', 'side', 'top', 'orbit', 'cinematic',
]
export const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: 'Chase cam',
  far: 'Chase far',
  trail: 'Hill view',
  low: 'Low chase',
  spotter: 'Spotter (front)',
  driver: 'Driver (inside)',
  hood: 'Hood cam',
  roof: 'Roof cam',
  bumper: 'Bumper cam',
  wheel: 'Wheel cam',
  rear: 'Rear view',
  side: 'Side cam',
  top: 'Top down',
  orbit: 'Free orbit',
  cinematic: 'Cinematic',
}
export type TouchSetting = 'auto' | 'on' | 'off'
export type Transmission = 'auto' | 'manual'
/** how phones and tablets steer */
export type SteerMode = 'buttons' | 'wheel' | 'slider' | 'tilt'
/** 0 = follow the display refresh rate (V-Sync) */
export const FPS_CAPS = [0, 30, 45, 60, 90, 120] as const
export type FpsCap = (typeof FPS_CAPS)[number]

export interface CustomRoam {
  start: string
  hour: number
  /** game hours per real second */
  timeScale: number
  weather: WeatherType
  infiniteFuel: boolean
  damage: boolean
}
export const TIME_FLOWS: { label: string; scale: number }[] = [
  { label: 'Frozen', scale: 0 },
  { label: 'Normal', scale: 1 / 60 },
  { label: 'Fast ×10', scale: 1 / 6 },
]

/** Time of day for levels and free roam: the level's own start time or a fixed choice. */
export type TimePreset = 'level' | 'morning' | 'noon' | 'evening' | 'night'
export const TIME_PRESETS: { id: Exclude<TimePreset, 'level'>; label: string; hour: number }[] = [
  { id: 'morning', label: 'Morning', hour: 7.5 },
  { id: 'noon', label: 'Noon', hour: 12.5 },
  { id: 'evening', label: 'Sunset', hour: 17.75 },
  { id: 'night', label: 'Night', hour: 23 },
]
export interface LevelTime {
  preset: TimePreset
  /** game hours per real second; 0 = the clock stands still */
  timeScale: number
}
/** The hour a (non-custom) stage starts at with the chosen time setting. */
export const stageHour = (startHour: number, t: LevelTime) => TIME_PRESETS.find((p) => p.id === t.preset)?.hour ?? startHour

/** Auto throttle: range of the set speed (km/h). */
export const CRUISE_MIN = 2
export const CRUISE_MAX = 55

/** Transfer case may only be shifted between HIGH and LOW below this speed. */
export const LOW_RANGE_MAX_SHIFT_KMH = 8

/** off → starting (cranking, no power yet) → on */
export type EngineState = 'off' | 'starting' | 'on'
let engineTimer: ReturnType<typeof setTimeout> | undefined
const engineHint = () => (isTouchDevice() ? 'Tap START to start the engine' : 'Press I (or START) to start the engine')

export interface Toast {
  id: number
  text: string
  tone: 'info' | 'warn' | 'good'
}

export interface StageResult {
  stageId: string
  time: number
  best: number
  newBest: boolean
  damage: number
  /** 1 for finishing + 1 per mission goal */
  stars: number
  goals: { label: string; done: boolean }[]
  /** name of the level this run opened, if any */
  unlocked: string | null
}

interface GameState {
  phase: Phase
  qualitySetting: QualitySetting
  tier: QualityTier
  /** tier the currently generated world was built for */
  worldTier: QualityTier | null
  touchSetting: TouchSetting
  worldReady: boolean
  loadingProgress: number
  loadingLabel: string
  cameraMode: CameraMode
  fourWD: boolean
  lowRange: boolean
  /** MAX mode: extra grip, power and weight on the tyres – climbs any hill */
  maxMode: boolean
  handbrake: boolean
  /** ignition: every stage starts with the engine off */
  engine: EngineState
  /** every level open, whatever has been finished */
  unlockAll: boolean
  muted: boolean
  showHelp: boolean
  toast: Toast | null
  stageId: string
  truckId: TruckId
  result: StageResult | null
  bestTimes: Record<string, number>
  /** best stars per finished level */
  progress: Record<string, number>
  transmission: Transmission
  steerMode: SteerMode
  steerSens: number
  screenMode: ScreenMode
  /** auto throttle holds cruiseSpeed (km/h) */
  cruise: boolean
  cruiseSpeed: number
  fpsCap: FpsCap
  showFps: boolean
  /** mini map in the driving view */
  showMap: boolean
  custom: CustomRoam
  /** time of day chosen for levels and free roam */
  levelTime: LevelTime
  /** bumps whenever a stage (re)starts – remounts the checkpoint gates */
  stageKey: number
  /** touch screens: a circle under every finger, to see which touches reach the game */
  showTouches: boolean

  setQuality: (q: QualitySetting) => void
  setTouchSetting: (t: TouchSetting) => void
  setStage: (id: string) => void
  setFpsCap: (fps: FpsCap) => void
  setShowFps: (on: boolean) => void
  toggleMap: () => void
  setCustom: (patch: Partial<CustomRoam>) => void
  setLevelTime: (patch: Partial<LevelTime>) => void
  toggleTransmission: () => void
  toggleCruise: () => void
  setCruiseSpeed: (kmh: number) => void
  shiftUp: () => void
  shiftDown: () => void
  /** manual lever position: -1 = R, 0 = N, 1..5 */
  setGear: (gear: number) => void
  /** automatic selector: P R N D 2 1 */
  setSelector: (sel: Selector) => void
  setTransmission: (t: Transmission) => void
  toggleHandbrake: () => void
  /** START: cranks the engine, which runs once it catches */
  startEngine: () => void
  /** STOP: the engine cuts out (with its sound unless `quiet`) */
  stopEngine: (quiet?: boolean) => void
  toggleEngine: () => void
  setUnlockAll: (on: boolean) => void
  /** start / cancel choosing an anchor, or release the cable */
  toggleWinch: () => void
  setWinchEnd: (end: 'front' | 'rear') => void
  cycleWinch: (d: 1 | -1) => void
  hookWinch: () => void
  setTruck: (id: TruckId) => void
  openSelect: () => void
  startStage: () => Promise<void>
  sceneReady: () => void
  finishStage: (time: number) => void
  retryStage: () => void
  nextStage: () => void
  pause: () => void
  resume: () => void
  togglePause: () => void
  toMainMenu: () => void
  cycleCamera: () => void
  setCamera: (mode: CameraMode) => void
  setSteerMode: (m: SteerMode) => void
  setSteerSens: (v: number) => void
  setShowTouches: (on: boolean) => void
  setScreenMode: (m: ScreenMode) => void
  /** flip between upright and sideways */
  rotateScreen: () => void
  toggle4WD: () => void
  toggleLowRange: () => void
  toggleMax: () => void
  toggleMute: () => void
  toggleHelp: () => void
  toggleHeadlights: () => void
  showToast: (text: string, tone?: Toast['tone']) => void
  recoverVehicle: () => void
  restartVehicle: () => void
}

let toastId = 0
let toastTimer: ReturnType<typeof setTimeout> | undefined

const SETTINGS_KEY = 'ridgeline.settings'
const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<{
      quality: QualitySetting; touch: TouchSetting; muted: boolean; truck: TruckId
      transmission: Transmission; fpsCap: FpsCap; showFps: boolean; showMap: boolean; custom: CustomRoam; levelTime: LevelTime; cruiseSpeed: number; steerMode: SteerMode; steerSens: number; unlockAll: boolean; screenMode: ScreenMode
      showTouches: boolean
    }>
  } catch {
    return {}
  }
})()
const persist = (s: GameState) => {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({
      quality: s.qualitySetting, touch: s.touchSetting, muted: s.muted, truck: s.truckId,
      transmission: s.transmission, fpsCap: s.fpsCap, showFps: s.showFps, showMap: s.showMap, custom: s.custom, levelTime: s.levelTime, cruiseSpeed: s.cruiseSpeed,
      steerMode: s.steerMode, steerSens: s.steerSens, unlockAll: s.unlockAll, screenMode: s.screenMode,
      showTouches: s.showTouches,
    }))
  } catch {
    // ignore
  }
}

unlockRules.all = saved.unlockAll ?? false

/** Tells the driver why the gearbox refused. */
const shiftRefused = (r: ShiftResult, label: string) =>
  r === 'overrev' ? `Too fast for gear ${label}` : r === 'moving' ? `Stop before selecting ${label}` : null

/** Puts the truck at the start of the selected stage and resets the stage clock. */
function prepareStage(stageId: string, custom: CustomRoam, levelTime: LevelTime) {
  const world = getWorld()
  const stage = getStage(stageId)
  const route = buildRoute(world.roads, stage)
  const isCustom = stage.id === 'custom'
  lighting.hours = isCustom ? custom.hour : stageHour(stage.startHour, levelTime)
  lighting.timeScale = isCustom ? custom.timeScale : levelTime.timeScale
  lighting.manualHeadlights = null
  setWeather(isCustom ? custom.weather : stage.weather, true)
  sessionRules.infiniteFuel = isCustom && custom.infiniteFuel
  sessionRules.damage = !isCustom || custom.damage
  winch.attached = false
  winch.selecting = false
  winch.selected = null
  winch.targets = []
  telemetry.damage = 0
  telemetry.tirePressure = VEHICLE.tirePressure.default
  Object.assign(stageRuntime, {
    active: !!route, running: !!route, finished: false, elapsed: 0, recoveries: 0, winchUses: 0, maxTilt: 0, topSpeed: 0, next: 0, progressIndex: 0,
    total: route?.total ?? 0, distanceToGo: route?.total ?? 0,
    pts: route?.pts ?? new Float32Array(0), cum: route?.cum ?? new Float32Array(0),
    checkpoints: route ? makeCheckpoints(route, world.terrain) : [],
  })
  if (route) {
    const k = Math.min(4, route.pts.length / 2 - 1)
    const yaw = Math.atan2(route.pts[k * 2] - route.pts[0], route.pts[k * 2 + 1] - route.pts[1])
    vehicleCommands.placeAt = { x: route.pts[0], z: route.pts[1], yaw, refuel: true }
  } else if (isCustom) {
    const start = ROAM_STARTS.find((r) => r.id === custom.start) ?? ROAM_STARTS[0]
    const p = roamStartPlacement(world.roads, start, world.spawn)
    vehicleCommands.placeAt = { ...p, refuel: true }
  } else {
    const s = world.spawn
    vehicleCommands.placeAt = { x: s.x, z: s.z, yaw: s.yaw, refuel: true }
  }
  vehicleCommands.recover = false
  vehicleCommands.restart = false
}

export const useGameStore = create<GameState>()((set, get) => ({
  phase: 'menu',
  qualitySetting: saved.quality ?? 'auto',
  tier: resolveTier(saved.quality ?? 'auto'),
  worldTier: null,
  touchSetting: saved.touch ?? 'auto',
  worldReady: false,
  loadingProgress: 0,
  loadingLabel: '',
  cameraMode: 'chase',
  fourWD: true,
  // every drive starts in LOW range
  lowRange: true,
  maxMode: false,
  handbrake: false,
  engine: 'off',
  unlockAll: saved.unlockAll ?? false,
  muted: saved.muted ?? false,
  showHelp: false,
  toast: null,
  stageId: currentLevel(loadProgress()).id,
  truckId: saved.truck ?? 'ridgeback',
  result: null,
  bestTimes: loadBestTimes(),
  progress: loadProgress(),
  stageKey: 0,
  showTouches: saved.showTouches ?? false,
  transmission: saved.transmission ?? 'auto',
  steerMode: saved.steerMode ?? 'buttons',
  steerSens: saved.steerSens ?? 1,
  screenMode: saved.screenMode ?? 'auto',
  cruise: false,
  cruiseSpeed: Math.min(CRUISE_MAX, Math.max(CRUISE_MIN, saved.cruiseSpeed ?? 12)),
  fpsCap: saved.fpsCap ?? 0,
  showFps: saved.showFps ?? false,
  showMap: saved.showMap ?? true,
  levelTime: saved.levelTime ?? { preset: 'level', timeScale: 1 / 60 },
  custom: saved.custom ?? { start: 'basecamp', hour: 12, timeScale: 1 / 60, weather: 'clear', infiniteFuel: true, damage: false },

  setQuality: (qualitySetting) => {
    set({ qualitySetting, tier: resolveTier(qualitySetting) })
    persist(get())
  },
  setTouchSetting: (touchSetting) => {
    set({ touchSetting })
    persist(get())
  },
  setStage: (stageId) => set({ stageId }),
  setFpsCap: (fpsCap) => {
    set({ fpsCap })
    persist(get())
  },
  setShowFps: (showFps) => {
    set({ showFps })
    persist(get())
  },
  toggleMap: () => {
    set({ showMap: !get().showMap })
    persist(get())
  },
  setCustom: (patch) => {
    set({ custom: { ...get().custom, ...patch } })
    persist(get())
  },
  setLevelTime: (patch) => {
    set({ levelTime: { ...get().levelTime, ...patch } })
    persist(get())
  },
  toggleTransmission: () => get().setTransmission(get().transmission === 'auto' ? 'manual' : 'auto'),
  setTransmission: (transmission) => {
    if (transmission === get().transmission) return
    set({ transmission })
    persist(get())
    get().showToast(transmission === 'manual' ? (isTouchDevice() ? 'Manual gearbox – move the lever' : 'Manual gearbox – keys 1–5, X / Z or the lever') : 'Automatic gearbox')
  },
  toggleHandbrake: () => {
    const handbrake = !get().handbrake
    set({ handbrake })
    // pulling the handbrake also switches the engine off
    const cut = handbrake && get().engine !== 'off'
    if (cut) get().stopEngine(false)
    get().showToast(handbrake ? (cut ? 'Handbrake on – engine off' : 'Handbrake on') : 'Handbrake released')
  },
  startEngine: () => {
    if (get().engine !== 'off' || get().phase !== 'playing') return
    if (telemetry.outOfFuel) {
      get().showToast('No fuel – the engine will not start', 'warn')
      return
    }
    set({ engine: 'starting' })
    engineAudio.engineStart()
    clearTimeout(engineTimer)
    engineTimer = setTimeout(() => {
      if (get().engine === 'starting') set({ engine: 'on' })
    }, ENGINE_CATCH * 1000)
  },
  stopEngine: (quiet = false) => {
    clearTimeout(engineTimer)
    if (get().engine === 'off') return
    set({ engine: 'off' })
    if (!quiet) engineAudio.engineStop()
  },
  toggleEngine: () => {
    if (get().engine === 'off') get().startEngine()
    else {
      get().stopEngine()
      get().showToast('Engine off')
    }
  },
  setUnlockAll: (unlockAll) => {
    unlockRules.all = unlockAll
    set({ unlockAll })
    persist(get())
  },
  toggleCruise: () => {
    const cruise = !get().cruise
    set({ cruise })
    get().showToast(cruise ? `Auto throttle on – holding ${get().cruiseSpeed} km/h` : 'Auto throttle off', cruise ? 'good' : 'info')
  },
  setCruiseSpeed: (kmh) => {
    const v = Math.min(CRUISE_MAX, Math.max(CRUISE_MIN, Math.round(kmh)))
    if (v === get().cruiseSpeed) return
    set({ cruiseSpeed: v })
    persist(get())
  },
  shiftUp: () => {
    const d = vehicleRefs.controller?.drivetrain
    if (!d) return
    if (get().transmission === 'manual') get().setGear(d.leverGear + 1)
    else get().setSelector(SELECTORS[Math.min(SELECTORS.length - 1, SELECTORS.indexOf(d.selector) + 1)])
  },
  shiftDown: () => {
    const d = vehicleRefs.controller?.drivetrain
    if (!d) return
    if (get().transmission === 'manual') get().setGear(d.leverGear - 1)
    else get().setSelector(SELECTORS[Math.max(0, SELECTORS.indexOf(d.selector) - 1)])
  },
  setGear: (gear) => {
    const d = vehicleRefs.controller?.drivetrain
    if (!d) return
    const before = d.leverGear
    const r = d.shiftManual(gear)
    if (r === 'ok' && d.leverGear !== before) engineAudio.gearLever()
    const why = shiftRefused(r, gear === -1 ? 'R' : String(gear))
    if (why) get().showToast(why, 'warn')
  },
  setSelector: (sel) => {
    const d = vehicleRefs.controller?.drivetrain
    if (!d || d.selector === sel) return
    const r = d.select(sel)
    if (r === 'ok') engineAudio.gearLever()
    const why = shiftRefused(r, sel)
    if (why) get().showToast(why, 'warn')
  },
  toggleWinch: () => {
    if (winch.attached) {
      winch.attached = false
      get().showToast('Winch released')
      return
    }
    winch.selecting = !winch.selecting
    winch.selected = null
    winch.targets = []
    if (winch.selecting) get().showToast(isTouchDevice() ? 'Tap a marker to hook the winch to it' : 'Click a marker to hook up (or [ ] and Enter)')
  },
  setWinchEnd: (end) => {
    if (winch.attached || winch.end === end) return
    winch.end = end
    winch.selected = null
    winch.targets = []
  },
  cycleWinch: (d) => {
    const list = winch.targets
    if (!winch.selecting || !list.length) return
    const sel = winch.selected
    const i = sel ? list.findIndex((t) => t.x === sel.x && t.z === sel.z) : d > 0 ? -1 : 0
    winch.selected = list[(i + d + list.length) % list.length]
  },
  hookWinch: () => {
    const a = winch.selected
    if (winch.attached || !a) return
    winch.anchor = { x: a.x, y: a.y, z: a.z, kind: a.kind }
    winch.length = a.dist
    winch.attached = true
    winch.selecting = false
    stageRuntime.winchUses++
    get().showToast(`${winch.end === 'front' ? 'Front' : 'Rear'} winch hooked to ${a.kind === 'tree' ? 'a tree' : 'a boulder'} · ${Math.round(a.dist)} m`, 'good')
  },
  setTruck: (truckId) => {
    set({ truckId })
    persist(get())
  },

  openSelect: () => {
    const p = get().phase
    if (p === 'menu' || p === 'paused' || p === 'results' || p === 'playing') {
      if (p === 'playing') engineAudio.suspend()
      set({ phase: 'select', showHelp: false })
    }
  },

  startStage: async () => {
    const st = get()
    if (st.phase !== 'select') return
    if (!isUnlocked(getStage(st.stageId), st.progress)) {
      get().showToast('Finish the previous level to unlock this one', 'warn')
      return
    }
    engineAudio.start(getTruck(st.truckId).engineSound) // must happen inside the tap / click gesture
    engineAudio.setMuted(st.muted)
    applyTruck(getTruck(st.truckId))
    get().stopEngine(true)
    set({ cameraMode: 'chase', fourWD: true, lowRange: true, maxMode: false, handbrake: false, cruise: false, showHelp: false, toast: null, result: null })

    // world already loaded for this quality tier: start immediately
    if (st.worldReady && st.worldTier === st.tier && hasWorld()) {
      prepareStage(st.stageId, st.custom, st.levelTime)
      set({ phase: 'playing', stageKey: get().stageKey + 1 })
      engineAudio.resume()
      get().showToast(engineHint())
      return
    }

    set({ phase: 'loading', loadingProgress: 0, loadingLabel: 'Preparing…', worldReady: false })
    try {
      const world = await generateWorld(st.tier, (p, label) => set({ loadingProgress: p, loadingLabel: label }))
      if (get().phase !== 'loading') return
      setCurrentWorld(world)
      prepareStage(get().stageId, get().custom, get().levelTime)
      set({ stageKey: get().stageKey + 1, worldReady: true, worldTier: st.tier, loadingProgress: 0.9, loadingLabel: 'Compiling shaders and starting physics…' })
    } catch (err) {
      console.error(err)
      set({ phase: 'select', loadingLabel: '' })
      get().showToast('World generation failed – see console', 'warn')
    }
  },

  sceneReady: () => {
    if (get().phase !== 'loading') return
    set({ phase: 'playing', loadingProgress: 1 })
    get().showToast(engineHint())
  },

  finishStage: (time) => {
    engineAudio.checkpoint(true)
    const { stageId } = get()
    const newBest = saveBestTime(stageId, time)
    const bestTimes = loadBestTimes()
    const stage = getStage(stageId)
    const state = { ...missionState(), elapsed: time }
    const goals = (stage.mission?.goals ?? []).map((g) => ({ label: goalLabel(g, stageRuntime.total), done: goalMet(g, state) }))
    const stars = 1 + goals.filter((g) => g.done).length
    const next = STAGES.find((s) => stage.level !== undefined && s.level === stage.level + 1)
    const wasOpen = next ? isUnlocked(next, get().progress) : true
    const progress = stage.level !== undefined ? saveStars(stageId, stars) : get().progress
    set({
      phase: 'results',
      bestTimes,
      progress,
      result: {
        stageId, time, best: bestTimes[stageId] ?? time, newBest, damage: telemetry.damage, stars, goals,
        unlocked: next && !wasOpen ? next.name : null,
      },
    })
  },

  retryStage: () => {
    get().stopEngine(true)
    prepareStage(get().stageId, get().custom, get().levelTime)
    set({ phase: 'playing', result: null, cruise: false, lowRange: true, maxMode: false, handbrake: false, fourWD: true, stageKey: get().stageKey + 1 })
    engineAudio.resume()
    get().showToast(engineHint())
  },

  nextStage: () => {
    const i = STAGES.findIndex((s) => s.id === get().stageId)
    const next = STAGES[i + 1]
    // after the last level (or if the next one is somehow locked) go to the level list
    if (!next || next.level === undefined || !isUnlocked(next, get().progress)) {
      get().openSelect()
      return
    }
    set({ stageId: next.id })
    get().retryStage()
  },

  pause: () => {
    if (get().phase !== 'playing') return
    set({ phase: 'paused' })
    engineAudio.suspend()
  },
  resume: () => {
    if (get().phase !== 'paused') return
    set({ phase: 'playing' })
    engineAudio.resume()
  },
  togglePause: () => (get().phase === 'paused' ? get().resume() : get().pause()),

  toMainMenu: () => {
    engineAudio.stop()
    get().stopEngine(true)
    set({ phase: 'menu', worldReady: false, showHelp: false, toast: null, result: null })
  },

  cycleCamera: () => {
    const i = CAMERA_MODES.indexOf(get().cameraMode)
    get().setCamera(CAMERA_MODES[(i + 1) % CAMERA_MODES.length])
  },
  setCamera: (cameraMode) => {
    set({ cameraMode })
    get().showToast(CAMERA_LABELS[cameraMode])
  },
  setShowTouches: (showTouches) => {
    set({ showTouches })
    persist(get())
  },
  setSteerMode: (steerMode) => {
    set({ steerMode })
    persist(get())
    // iOS only allows motion sensors after asking from a tap
    if (steerMode === 'tilt') {
      const D = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined
      void D?.requestPermission?.()
        .then((r) => {
          if (r !== 'granted') get().showToast('Motion access denied – tilt steering will not work', 'warn')
        })
        .catch(() => undefined)
    }
  },
  setSteerSens: (steerSens) => {
    set({ steerSens })
    persist(get())
  },

  setScreenMode: (screenMode) => {
    set({ screenMode })
    persist(get())
    void applyScreenMode(screenMode).then((ok) => {
      if (!ok && get().screenMode === screenMode)
        get().showToast(`Turn your device ${screenMode === 'portrait' ? 'upright' : 'sideways'} – this browser cannot do it`, 'warn')
    })
  },
  rotateScreen: () => get().setScreenMode(isPortrait() ? 'landscape' : 'portrait'),

  toggle4WD: () => {
    const { fourWD, lowRange, maxMode } = get()
    if (fourWD && lowRange) {
      get().showToast('Shift out of LOW range before selecting 2WD', 'warn')
      return
    }
    if (fourWD && maxMode) {
      get().showToast('Switch MAX mode off before selecting 2WD', 'warn')
      return
    }
    set({ fourWD: !fourWD })
    get().showToast(!fourWD ? '4WD engaged' : '2WD – rear wheel drive')
  },

  toggleLowRange: () => {
    if (Math.abs(telemetry.speedKmh) > LOW_RANGE_MAX_SHIFT_KMH) {
      get().showToast(`Slow below ${LOW_RANGE_MAX_SHIFT_KMH} km/h to shift the transfer case`, 'warn')
      return
    }
    const low = !get().lowRange
    set({ lowRange: low, fourWD: low ? true : get().fourWD })
    get().showToast(low ? 'LOW range engaged (4L)' : 'HIGH range')
  },

  toggleMax: () => {
    const on = !get().maxMode
    set({ maxMode: on, fourWD: on ? true : get().fourWD })
    get().showToast(on ? 'MAX mode on – full grip and power, climbs any hill' : 'MAX mode off', on ? 'good' : 'info')
  },

  toggleMute: () => {
    const muted = !get().muted
    engineAudio.setMuted(muted)
    set({ muted })
    persist(get())
    get().showToast(muted ? 'Sound off' : 'Sound on')
  },

  toggleHelp: () => set({ showHelp: !get().showHelp }),

  toggleHeadlights: () => {
    lighting.manualHeadlights = !lighting.headlightsOn
    get().showToast(lighting.manualHeadlights ? 'Headlights on' : 'Headlights off')
  },

  showToast: (text, tone = 'info') => {
    const id = ++toastId
    set({ toast: { id, text, tone } })
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null })
    }, 2200)
  },

  recoverVehicle: () => {
    vehicleCommands.recover = true
    if (stageRuntime.running) stageRuntime.recoveries++
    set({ cruise: false, handbrake: false })
    get().resume()
    get().showToast('Vehicle recovered')
  },

  restartVehicle: () => {
    set({ lowRange: true, maxMode: false, fourWD: true })
    get().retryStage()
    get().showToast(`${stageRuntime.active ? 'Stage restarted' : 'Back at base camp – tank refilled'} – start the engine`)
  },
}))
