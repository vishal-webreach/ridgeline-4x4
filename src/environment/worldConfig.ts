/**
 * Static layout of the off-road park: map size, roads and the special
 * driving challenges. All coordinates are world metres (X/Z plane, Y up).
 */

export const WORLD = {
  seed: 1337,
  size: 640, // metres, square
  segments: 320, // 2 m terrain resolution
  half: 320,
  boundary: 296, // invisible walls keep the truck on the map
}

export type RoadKind = 'dirt' | 'rocky'

export interface RoadDef {
  id: string
  kind: RoadKind
  closed: boolean
  halfWidth: number
  shoulder: number
  /** moving-average window (in road samples, ~3 m each) used to smooth the road profile */
  smoothWindow: number
  /** maximum rise/run allowed along the road */
  maxGrade: number
  /** 0..1 – bumps, ledges and washouts carved into the trail surface */
  roughness: number
  /** loose stones per 10 m of trail */
  rocks: number
  control: [number, number][]
}

/** Roads are carved into the terrain in this order. */
export const ROADS: RoadDef[] = [
  {
    id: 'loop',
    kind: 'dirt',
    closed: true,
    halfWidth: 3.8,
    shoulder: 5,
    smoothWindow: 4,
    maxGrade: 0.28,
    roughness: 0.45,
    rocks: 0.45,
    control: [
      [-170, -140], [-60, -185], [60, -175], [170, -150], [205, -40], [190, 80],
      [130, 175], [0, 190], [-130, 170], [-200, 70], [-205, -50],
    ],
  },
  {
    id: 'valley',
    kind: 'dirt',
    closed: false,
    halfWidth: 3.0,
    shoulder: 4,
    smoothWindow: 2,
    maxGrade: 0.48,
    roughness: 1.05,
    rocks: 1.3,
    control: [[0, -176], [-20, -112], [8, -30], [-30, 40], [40, 120], [12, 186]],
  },
  {
    id: 'summit',
    kind: 'dirt',
    closed: false,
    halfWidth: 2.9,
    shoulder: 4,
    smoothWindow: 2,
    maxGrade: 0.56,
    roughness: 0.9,
    rocks: 1.4,
    control: [[128, 172], [140, 184], [185, 200], [215, 216], [186, 238], [228, 252]],
  },
  {
    id: 'rocky',
    kind: 'rocky',
    closed: false,
    halfWidth: 2.6,
    shoulder: 3.5,
    smoothWindow: 2,
    maxGrade: 0.6,
    roughness: 0.75,
    rocks: 0,
    control: [[-198, 70], [-150, 78], [-100, 60], [-72, 15], [-35, -35], [15, -58], [65, -80]],
  },
  {
    // narrow, rough track through the woods: roots, rocks, logs and mud
    id: 'forest',
    kind: 'dirt',
    closed: false,
    halfWidth: 2.3,
    shoulder: 2.5,
    smoothWindow: 1,
    maxGrade: 0.62,
    roughness: 1.3,
    rocks: 1.7,
    control: [
      [-204, -48], [-178, -20], [-160, 10], [-130, 0], [-125, -30], [-150, -55], [-140, -90], [-110, -100],
      [-92, -70], [-80, -35], [-58, -20], [-50, -50], [-62, -78], [-42, -95], [-21, -110],
    ],
  },
]

/** Hand-placed driving challenges. */
export const FEATURES = {
  /** Steep grassy hill (≈30–33° on the climb line) – beyond 2WD traction, needs 4WD to summit. */
  hill: { x: 115, z: -72, height: 22, sigma: 26 },
  /** Boulder field the rocky trail runs through. */
  rockGarden: { x: -100, z: 60, radius: 38 },
  /** Alternating bumps that twist the chassis (axle articulation test). */
  whoops: { x: -15, z: -105, radius: 34 },
  /** Gully the valley trail dips through. */
  gully: { ax: 0, az: 85, bx: 110, bz: 150, depth: 4.2, width: 6.8 },
  /** Where the spawn point is chosen on the main loop. */
  spawnNear: { x: -112, z: -166 },
  /** Mud bogs (sticky, low grip – air the tyres down). */
  mudZones: [
    { x: -6, z: -70, r: 15 },
    { x: -8, z: 62, r: 12 },
    { x: -150, z: 77, r: 10 },
    { x: 150, z: -155, r: 9 },
    { x: -137, z: -42, r: 11 },
    { x: -55, z: -64, r: 9 },
  ],
}

/**
 * Hand-placed difficulty along each trail, as fractions of its length.
 *  ledge   – rows of rock slabs forming steps
 *  rubble  – broken rock field
 *  twist   – alternating left / right holes that lift wheels (cross-axle)
 *  camber  – the whole trail leans toward one side
 *  ditch   – trenches cut straight across
 *  moguls  – tall, closely spaced humps
 *  bog     – deep mud hole
 */
export type TrailFeatureType = 'ledge' | 'rubble' | 'twist' | 'camber' | 'ditch' | 'moguls' | 'bog'
export interface TrailFeature {
  from: number
  to: number
  type: TrailFeatureType
}
export const TRAIL_FEATURES: Record<string, TrailFeature[]> = {
  loop: [
    { from: 0.06, to: 0.085, type: 'moguls' },
    { from: 0.15, to: 0.18, type: 'twist' },
    { from: 0.24, to: 0.25, type: 'ditch' },
    { from: 0.31, to: 0.335, type: 'rubble' },
    { from: 0.4, to: 0.43, type: 'camber' },
    { from: 0.5, to: 0.525, type: 'moguls' },
    { from: 0.62, to: 0.645, type: 'twist' },
    { from: 0.71, to: 0.73, type: 'bog' },
    { from: 0.82, to: 0.85, type: 'camber' },
  ],
  valley: [
    { from: 0.08, to: 0.14, type: 'twist' },
    { from: 0.17, to: 0.24, type: 'rubble' },
    { from: 0.29, to: 0.34, type: 'ditch' },
    { from: 0.37, to: 0.42, type: 'bog' },
    { from: 0.48, to: 0.56, type: 'ledge' },
    { from: 0.62, to: 0.71, type: 'rubble' },
    { from: 0.74, to: 0.8, type: 'camber' },
    // 0.8 – 0.87 is the gully
    { from: 0.88, to: 0.93, type: 'ledge' },
    { from: 0.945, to: 0.98, type: 'twist' },
  ],
  summit: [
    { from: 0.12, to: 0.2, type: 'twist' },
    { from: 0.24, to: 0.36, type: 'ledge' },
    { from: 0.39, to: 0.46, type: 'camber' },
    { from: 0.49, to: 0.61, type: 'rubble' },
    { from: 0.64, to: 0.69, type: 'ditch' },
    { from: 0.73, to: 0.85, type: 'ledge' },
  ],
  forest: [
    { from: 0.04, to: 0.09, type: 'twist' },
    { from: 0.11, to: 0.17, type: 'ledge' },
    { from: 0.2, to: 0.24, type: 'bog' },
    { from: 0.26, to: 0.3, type: 'ditch' },
    { from: 0.32, to: 0.4, type: 'rubble' },
    { from: 0.43, to: 0.49, type: 'moguls' },
    { from: 0.52, to: 0.58, type: 'ledge' },
    { from: 0.61, to: 0.66, type: 'camber' },
    { from: 0.68, to: 0.71, type: 'bog' },
    { from: 0.73, to: 0.8, type: 'rubble' },
    { from: 0.83, to: 0.9, type: 'twist' },
  ],
  rocky: [
    { from: 0.06, to: 0.19, type: 'rubble' },
    { from: 0.22, to: 0.3, type: 'ledge' },
    { from: 0.33, to: 0.39, type: 'twist' },
    { from: 0.42, to: 0.47, type: 'ditch' },
    { from: 0.5, to: 0.62, type: 'rubble' },
    { from: 0.65, to: 0.72, type: 'ledge' },
    { from: 0.75, to: 0.81, type: 'camber' },
    { from: 0.84, to: 0.94, type: 'rubble' },
  ],
}

/** Height added to the trail surface by a feature. `along` / `lat` in metres, `u` = 0..1 through the feature. */
export function trailFeatureHeight(type: TrailFeatureType, along: number, lat: number, u: number): number {
  const ends = Math.min(1, u * 6, (1 - u) * 6)
  if (ends <= 0) return 0
  const side = Math.max(-1, Math.min(1, lat / 1.8))
  switch (type) {
    case 'twist': return ends * (0.52 * Math.sin((along * Math.PI * 2) / 8.5) * side - 0.1)
    case 'camber': return ends * 0.3 * Math.max(-4.5, Math.min(4.5, lat))
    case 'ditch': return -ends * 0.85 * Math.pow(0.5 + 0.5 * Math.sin((along * Math.PI * 2) / 12), 3)
    case 'moguls': return ends * 0.46 * Math.sin((along * Math.PI * 2) / 7.5)
    case 'bog': return -ends * (0.55 + 0.2 * Math.sin(along * 0.9) * side)
    default: return 0
  }
}

export enum Surface {
  Grass = 0,
  Dirt = 1,
  Rock = 2,
  Mud = 3,
  Wood = 4,
}

/**
 * Tyre/surface model. `mu` is grip at road pressure, `airDown` the extra grip
 * gained when the tyres are fully aired down, `rolling` the rolling-resistance
 * coefficient (it grows as pressure drops).
 */
export const SURFACES = [
  { name: 'grass', mu: 0.7, airDown: 0.2, rolling: 0.03 },
  { name: 'dirt', mu: 0.8, airDown: 0.14, rolling: 0.022 },
  { name: 'rock', mu: 0.9, airDown: 0.22, rolling: 0.016 },
  { name: 'mud', mu: 0.4, airDown: 0.32, rolling: 0.115 },
  { name: 'wood', mu: 0.62, airDown: 0.14, rolling: 0.018 },
]
