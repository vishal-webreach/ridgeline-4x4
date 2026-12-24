import { VEHICLE, BASE_FINAL_DRIVE, BASE_TORQUE_CURVE, type TyreKind } from './vehicleConfig'
import { ENGINES, GEARING, TYRES, useCustom, type TruckCustom } from './customization'

import type { EngineKind } from '../audio/synth'
import { useSuspension } from './suspensionSettings'

export type TruckId = 'ridgeback' | 'nomad' | 'bandit'

export interface TruckSpec {
  id: TruckId
  name: string
  tagline: string
  body: 'pickup' | 'wagon'
  doors: 2 | 4
  paint: string
  trim: string
  /** wheel-centre Z of the front / rear axle (body frame, +Z forward) */
  frontAxle: number
  rearAxle: number
  track: number
  bodyWidth: number
  wheelRadius: number
  wheelWidth: number
  mass: number
  inertia: { x: number; y: number; z: number }
  com: { x: number; y: number; z: number }
  torqueScale: number
  engineSound: EngineKind
  springStiffness: number
  restLength: number
  antiRoll: { front: number; rear: number }
  accessories: { roofRack: boolean; bullBar: boolean; snorkel: boolean; rollBar: boolean; spare: 'bed' | 'rear' | 'none' }
  /** 0..1 bars for the selection screen */
  stats: { power: number; weight: number; articulation: number; agility: number }
  // --- customisable, factory values below ---
  look: TruckLook
  tyre: TyreKind
  /** final-drive multiplier */
  gearing: number
}

/** Colours that are not part of the body geometry. */
export interface TruckLook {
  rim: string
  accent: string
  spring: string
  light: string
  tint: number
}
const STOCK_LOOK: TruckLook = { rim: '#2b2d30', accent: '#b08a4a', spring: '#b3261e', light: '#fff1d6', tint: 1 }

const BASE: Omit<TruckSpec, 'look' | 'tyre' | 'gearing'>[] = [
  {
    id: 'ridgeback',
    name: 'Ridgeback',
    tagline: 'Long-bed pickup · balanced all-rounder',
    body: 'pickup',
    doors: 4,
    paint: '#8a2614',
    trim: '#1b1c1e',
    frontAxle: 1.55,
    rearAxle: -1.45,
    track: 1.84,
    bodyWidth: 1.94,
    wheelRadius: 0.45,
    wheelWidth: 0.32,
    mass: 1950,
    inertia: { x: 3300, y: 3700, z: 1050 },
    com: { x: 0, y: -0.05, z: 0.12 },
    torqueScale: 1,
    engineSound: 'v8',
    springStiffness: 22000,
    restLength: 0.65,
    antiRoll: { front: 9000, rear: 6000 },
    accessories: { roofRack: true, bullBar: true, snorkel: true, rollBar: true, spare: 'bed' },
    stats: { power: 0.7, weight: 0.6, articulation: 0.65, agility: 0.55 },
  },
  {
    id: 'nomad',
    name: 'Nomad',
    tagline: 'Expedition wagon · heavy, torquey, stable',
    body: 'wagon',
    doors: 4,
    paint: '#c9ccc8',
    trim: '#22252a',
    frontAxle: 1.45,
    rearAxle: -1.4,
    track: 1.86,
    bodyWidth: 1.96,
    wheelRadius: 0.46,
    wheelWidth: 0.33,
    mass: 2300,
    inertia: { x: 3900, y: 4300, z: 1250 },
    com: { x: 0, y: -0.02, z: 0.08 },
    torqueScale: 1.15,
    engineSound: 'i6d',
    springStiffness: 25000,
    restLength: 0.63,
    antiRoll: { front: 10000, rear: 7000 },
    accessories: { roofRack: true, bullBar: true, snorkel: true, rollBar: false, spare: 'rear' },
    stats: { power: 0.85, weight: 0.85, articulation: 0.55, agility: 0.4 },
  },
  {
    id: 'bandit',
    name: 'Bandit',
    tagline: 'Short-wheelbase 2-door · light and nimble crawler',
    body: 'wagon',
    doors: 2,
    paint: '#6e7a3c',
    trim: '#1b1c1e',
    frontAxle: 1.22,
    rearAxle: -1.15,
    track: 1.76,
    bodyWidth: 1.86,
    wheelRadius: 0.44,
    wheelWidth: 0.31,
    mass: 1650,
    inertia: { x: 2300, y: 2600, z: 900 },
    com: { x: 0, y: -0.06, z: 0.05 },
    torqueScale: 0.88,
    engineSound: 'i4',
    springStiffness: 18500,
    restLength: 0.7,
    antiRoll: { front: 6500, rear: 4500 },
    accessories: { roofRack: true, bullBar: true, snorkel: false, rollBar: false, spare: 'rear' },
    stats: { power: 0.55, weight: 0.35, articulation: 0.9, agility: 0.85 },
  },
]

/** The trucks as they leave the factory. */
export const TRUCKS: TruckSpec[] = BASE.map((b) => ({ ...b, look: STOCK_LOOK, tyre: 'all', gearing: 1 }))

const stockTruck = (id: TruckId) => TRUCKS.find((t) => t.id === id) ?? TRUCKS[0]

/** Current value of every option on a truck. */
export function customOf(id: TruckId): TruckCustom {
  const t = stockTruck(id)
  return {
    paint: t.paint, trim: t.trim, ...t.look, tyre: t.tyre, tyreSize: 0, stance: 0, engine: 0, gearing: 'stock',
    roofRack: t.accessories.roofRack, bullBar: t.accessories.bullBar, snorkel: t.accessories.snorkel,
    rollBar: t.accessories.rollBar, spare: t.accessories.spare !== 'none',
    ...useCustom.getState().trucks[t.id],
  }
}

const specCache = new Map<TruckId, { key: Partial<TruckCustom>; spec: TruckSpec }>()

/** A truck with the player's options fitted. Same object until an option changes. */
export function getTruck(id: TruckId): TruckSpec {
  const t = stockTruck(id)
  const key = useCustom.getState().trucks[t.id]
  if (!key) return t
  const hit = specCache.get(t.id)
  if (hit?.key === key) return hit.spec
  const c = customOf(t.id)
  const engine = ENGINES[c.engine] ?? ENGINES[0]
  const spec: TruckSpec = {
    ...t,
    paint: c.paint,
    trim: c.trim,
    wheelRadius: t.wheelRadius + c.tyreSize / 100,
    wheelWidth: t.wheelWidth + Math.max(0, c.tyreSize) / 250,
    track: t.track + c.stance / 100,
    torqueScale: t.torqueScale * engine.torque,
    tyre: c.tyre,
    gearing: GEARING[c.gearing]?.ratio ?? 1,
    accessories: {
      roofRack: c.roofRack, bullBar: c.bullBar, snorkel: c.snorkel, rollBar: c.rollBar,
      spare: !c.spare ? 'none' : t.accessories.spare,
    },
    look: { rim: c.rim, accent: c.accent, spring: c.spring, light: c.light, tint: c.tint },
    stats: { ...t.stats, power: Math.min(1, t.stats.power * engine.torque), agility: Math.min(1, t.stats.agility * (c.gearing === 'crawl' ? 1.08 : 1)) },
  }
  specCache.set(t.id, { key, spec })
  return spec
}

/** getTruck for components: re-renders when an option changes. */
export function useTruckSpec(id: TruckId): TruckSpec {
  useCustom((s) => s.trucks[id])
  return getTruck(id)
}

/** Derived body dimensions shared by the model and the colliders. */
export function bodyDims(t: TruckSpec) {
  const front = t.frontAxle + 1.09
  const rear = t.rearAxle - (t.body === 'pickup' ? 1.17 : 0.98)
  const windshieldBase = t.frontAxle - 0.59
  const cabBack = t.body === 'pickup' ? windshieldBase - 1.72 : rear + 0.08
  return { front, rear, windshieldBase, cabBack, length: front - rear, mid: (front + rear) / 2 }
}

/** spring rate on top of each truck's stock spring (see applySuspension) */
const SPRING_RATE = 1.6

let activeTruck: TruckSpec | null = null

/** Springs, dampers and anti-roll bars of a truck with the player's setup on top. */
function applySuspension(t: TruckSpec) {
  const V = VEHICLE
  const u = useSuspension.getState()
  // Springs about 60 % firmer than the stock numbers (≈ 1.35 Hz instead of ≈ 1.05 Hz):
  // the soft, long-travel setup wallowed and floated over dips like a boat; this one
  // stays planted on the trail. The extended length is shortened by the smaller sag,
  // so the truck still sits at its stock ride height.
  const corner = (t.mass * 9.81) / 4
  const kStock = t.springStiffness
  const k = kStock * SPRING_RATE * u.stiffness
  V.suspension.stiffness = k
  V.suspension.restLength = Math.max(0.45, t.restLength - corner * (1 / kStock - 1 / (kStock * SPRING_RATE)) + u.height / 100)
  // a lifted truck carries its weight higher: a little firmer dampers and bars keep it
  // from rocking more than a stock one (+12 cm ≈ +18 % damping, +24 % bars)
  const lift = Math.max(0, u.height) / 100
  // damping follows the spring so every truck keeps a similar damping ratio
  // (Balanced: ≈ 0.55 in bump, ≈ 0.85 in rebound – one soft settle after a bump, no
  // bouncing, and the wheels still drop into dips fast enough to keep their grip)
  const critical = 2 * Math.sqrt(k * (t.mass / 4))
  const shocks = u.damping * (1 + lift * 1.5)
  V.suspension.bumpDamping = critical * 0.46 * shocks
  V.suspension.reboundDamping = critical * 0.7 * shocks
  const bars = u.antiRoll * (1 + lift * 2)
  V.antiRoll = { front: t.antiRoll.front * bars, rear: t.antiRoll.rear * bars }
}

// changing the setup acts on the truck being driven right away
useSuspension.subscribe(() => {
  if (activeTruck) applySuspension(activeTruck)
})

/** Copies a truck's values into the live VEHICLE config used by the simulation. */
export function applyTruck(t: TruckSpec) {
  const V = VEHICLE
  V.mass = t.mass
  V.inertia = { ...t.inertia }
  V.centerOfMass = { ...t.com }
  V.wheelRadius = t.wheelRadius
  V.wheelWidth = t.wheelWidth
  const hx = t.track / 2
  V.wheels = [
    { id: 'FL', x: hx, z: t.frontAxle, front: true, left: true },
    { id: 'FR', x: -hx, z: t.frontAxle, front: true, left: false },
    { id: 'RL', x: hx, z: t.rearAxle, front: false, left: true },
    { id: 'RR', x: -hx, z: t.rearAxle, front: false, left: false },
  ]
  V.wheelBase = t.frontAxle - t.rearAxle
  V.trackWidth = t.track
  V.tire.tread = t.tyre
  V.tire.bonus = [...TYRES[t.tyre].bonus]
  V.transmission.finalDrive = BASE_FINAL_DRIVE * t.gearing
  V.winch.point = { x: 0, y: 0.32, z: bodyDims(t).front + 0.3 }
  V.winch.rear = { x: 0, y: 0.32, z: bodyDims(t).rear - 0.3 }
  activeTruck = t
  applySuspension(t)
  V.launch.scale = Math.sqrt(t.torqueScale)
  V.engine.torqueCurve = BASE_TORQUE_CURVE.map(([rpm, nm]) => [rpm, nm * t.torqueScale] as [number, number])
}
