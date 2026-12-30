/**
 * Static layout of the off-road park: map size, roads and the special
 * driving challenges. All coordinates are world metres (X/Z plane, Y up).
 */

export const WORLD = {
  seed: 1337,
  size: 800, // metres, square
  segments: 400, // 2 m terrain resolution (must stay a multiple of the 40-cell render tile)
  half: 400,
  boundary: 376, // invisible walls keep the truck on the map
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
  /** sideways wandering so a trail never runs straight: amplitude and wavelength (m) */
  meander?: { amp: number; wave: number }
  control: [number, number][]
}

/** Control points winding up a round mountain: from radius r0 to r1 over `turns` (negative = the other way). */
function spiral(cx: number, cz: number, r0: number, r1: number, startDeg: number, turns: number, n: number): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i <= n; i++) {
    const u = i / n
    const a = (startDeg * Math.PI) / 180 + turns * Math.PI * 2 * u
    const r = r0 + (r1 - r0) * u
    out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r])
  }
  return out
}

/**
 * Roads are carved into the terrain in this order. Only the short camp track
 * is an ordinary road; everything else climbs, winds or crawls.
 */
export const ROADS: RoadDef[] = [
  {
    // access track past base camp, linking the trail heads
    id: 'camp',
    kind: 'dirt',
    closed: false,
    halfWidth: 3.1,
    shoulder: 4,
    smoothWindow: 2,
    maxGrade: 0.34,
    roughness: 0.75,
    rocks: 0.7,
    meander: { amp: 6, wave: 60 },
    control: [[-204, -48], [-198, -95], [-168, -135], [-112, -166], [-60, -184], [0, -176]],
  },
  {
    // over Razorback hill in the middle of the valley
    id: 'valley',
    kind: 'dirt',
    closed: false,
    halfWidth: 2.9,
    shoulder: 4,
    smoothWindow: 1,
    maxGrade: 0.48,
    roughness: 1.05,
    rocks: 1.0,
    meander: { amp: 9, wave: 62 },
    control: [[0, -176], [-24, -116], [10, -40], [-12, 0], [-34, 45], [40, 120], [12, 186]],
  },
  {
    id: 'rocky',
    kind: 'rocky',
    closed: false,
    halfWidth: 2.6,
    shoulder: 3.5,
    smoothWindow: 1,
    maxGrade: 0.52,
    roughness: 0.8,
    rocks: 0,
    meander: { amp: 7, wave: 56 },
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
    maxGrade: 0.54,
    roughness: 1.3,
    rocks: 1.4,
    control: [
      [-204, -48], [-178, -20], [-160, 10], [-130, 0], [-125, -30], [-150, -55], [-140, -90], [-110, -100],
      [-92, -70], [-80, -35], [-58, -20], [-50, -50], [-62, -78], [-42, -95], [-21, -110],
    ],
  },
  {
    // winds up Eagle Peak from the top of the rocky trail
    id: 'eagle',
    kind: 'rocky',
    closed: false,
    halfWidth: 2.7,
    shoulder: 3,
    smoothWindow: 1,
    maxGrade: 0.47,
    roughness: 0.7,
    rocks: 0,
    meander: { amp: 1.6, wave: 34 },
    control: [[65, -80], [53, -52], [41, -22], ...spiral(80, 40, 56.6, 7, 212, -1, 16)],
  },
  {
    // the long way up Thunder Mountain
    id: 'thunder',
    kind: 'dirt',
    closed: false,
    halfWidth: 2.7,
    shoulder: 3,
    smoothWindow: 1,
    maxGrade: 0.46,
    roughness: 0.9,
    rocks: 1.0,
    meander: { amp: 1.6, wave: 36 },
    control: [[-198, 70], [-197, 92], [-188, 110], ...spiral(-120, 140, 58, 7, 198, -1.1, 18)],
  },
  {
    // switchbacks into the north-east mountains
    id: 'summit',
    kind: 'dirt',
    closed: false,
    halfWidth: 2.8,
    shoulder: 4,
    smoothWindow: 1,
    maxGrade: 0.5,
    roughness: 0.9,
    rocks: 1.1,
    meander: { amp: 4, wave: 52 },
    control: [[12, 186], [58, 198], [98, 176], [140, 184], [178, 214], [214, 236], [190, 268], [236, 284], [212, 314], [262, 326]],
  },
  {
    // winds up Iron Mountain, right above base camp
    id: 'skyline',
    kind: 'rocky',
    closed: false,
    halfWidth: 2.6,
    shoulder: 3,
    smoothWindow: 1,
    maxGrade: 0.5,
    roughness: 0.75,
    rocks: 0,
    meander: { amp: 1.8, wave: 36 },
    control: [[-160, -140], [-163, -155], ...spiral(-240, -190, 75, 7, 17, -1.2, 18)],
  },
  {
    // short rough link between the forest and the rocky trail
    id: 'west',
    kind: 'rocky',
    closed: false,
    halfWidth: 2.6,
    shoulder: 3,
    smoothWindow: 1,
    maxGrade: 0.5,
    roughness: 1,
    rocks: 0,
    control: [[-204, -48], [-222, -20], [-210, 18], [-226, 48], [-198, 70]],
  },
  {
    // Cedar Ridge: the long climb in the south-east
    id: 'cedar',
    kind: 'dirt',
    closed: false,
    halfWidth: 2.7,
    shoulder: 3,
    smoothWindow: 1,
    maxGrade: 0.46,
    roughness: 0.95,
    rocks: 1.1,
    meander: { amp: 2, wave: 38 },
    control: [[0, -176], [46, -198], [96, -186], ...spiral(200, -150, 78, 7, 219.8, 1.25, 20)],
  },
  {
    // Widow's Peak: the tallest mountain, reached from the ridge track
    id: 'widow',
    kind: 'rocky',
    closed: false,
    halfWidth: 2.6,
    shoulder: 3,
    smoothWindow: 1,
    maxGrade: 0.48,
    roughness: 0.85,
    rocks: 0,
    meander: { amp: 1.6, wave: 36 },
    control: [[140, 184], [152, 174], ...spiral(230, 120, 76, 7, 148, 1.2, 18)],
  },
  {
    // Old Baldy, behind Thunder Mountain
    id: 'baldy',
    kind: 'dirt',
    closed: false,
    halfWidth: 2.7,
    shoulder: 3,
    smoothWindow: 1,
    maxGrade: 0.47,
    roughness: 1,
    rocks: 1.2,
    meander: { amp: 1.8, wave: 38 },
    control: [[-188, 110], [-200, 130], ...spiral(-205, 225, 75, 7, 262, -1.2, 18)],
  },
  // ---- hairpin roads up the mountain walls around the park -------------------
  {
    id: 'wolf',
    kind: 'dirt',
    closed: false,
    halfWidth: 2.8,
    shoulder: 3.5,
    smoothWindow: 1,
    maxGrade: 0.46,
    roughness: 0.95,
    rocks: 0.9,
    meander: { amp: 1.4, wave: 34 },
    control: [
      [0, -176], [6, -204], [34, -228], [66, -234], [86, -247], [66, -261], [10, -262], [-34, -264], [-52, -276], [-34, -290],
      [16, -290], [64, -290], [84, -303], [62, -317], [8, -318], [-38, -320], [-54, -332], [-36, -346], [10, -346], [40, -352],
    ],
  },
  {
    id: 'falcon',
    kind: 'rocky',
    closed: false,
    halfWidth: 2.8,
    shoulder: 3.5,
    smoothWindow: 1,
    maxGrade: 0.46,
    roughness: 0.8,
    rocks: 0,
    meander: { amp: 1.4, wave: 34 },
    control: [
      [12, 186], [-2, 212], [-30, 229], [-72, 232], [-92, 246], [-72, 260], [-24, 260], [22, 262], [40, 275], [22, 289],
      [-26, 288], [-74, 290], [-94, 303], [-74, 317], [-26, 316], [20, 318], [38, 331], [20, 345], [-24, 345], [-56, 350],
    ],
  },
  {
    id: 'granite',
    kind: 'rocky',
    closed: false,
    halfWidth: 2.8,
    shoulder: 3.5,
    smoothWindow: 1,
    maxGrade: 0.46,
    roughness: 0.85,
    rocks: 0,
    meander: { amp: 1.4, wave: 34 },
    control: [
      [-222, -20], [-250, -22], [-280, -30], [-286, 0], [-286, 40], [-300, 56], [-314, 40], [-314, -10], [-314, -60], [-328, -76],
      [-342, -60], [-342, 0], [-343, 60], [-352, 84],
    ],
  },
  {
    id: 'copper',
    kind: 'dirt',
    closed: false,
    halfWidth: 2.8,
    shoulder: 3.5,
    smoothWindow: 1,
    maxGrade: 0.46,
    roughness: 0.95,
    rocks: 0.9,
    meander: { amp: 1.4, wave: 34 },
    control: [
      [65, -80], [82, -48], [118, -28], [160, -34], [204, -30], [248, -44], [276, -30], [288, 0], [288, 24], [302, 38],
      [316, 24], [316, -24], [318, -74], [331, -90], [344, -74], [344, -24], [343, 26], [352, 52],
    ],
  },
  {
    // Ridgeline Traverse: from the top of Wolf Pass along the southern and eastern walls to the
    // Copper Wall hairpin, zigzagging up and down the wall face the whole way: no flat, no straight
    id: 'ridgeline',
    kind: 'rocky',
    closed: false,
    halfWidth: 2.7,
    shoulder: 3.2,
    smoothWindow: 1,
    maxGrade: 0.48,
    roughness: 0.95,
    rocks: 0.8,
    meander: { amp: 1.4, wave: 32 },
    control: [
      [40, -352], [80, -356], [118, -348], [136, -326], [140, -300], [160, -292], [180, -310], [196, -340], [222, -354],
      [250, -346], [262, -318], [280, -300], [304, -306], [320, -330], [344, -338], [352, -310], [334, -282], [310, -262],
      [304, -236], [322, -214], [348, -200], [352, -170], [334, -146], [314, -128], [318, -104], [331, -90],
    ],
  },
]

/** Hand-placed driving challenges. */
export const FEATURES = {
  /**
   * Mountain country everywhere: ridges and hollows over the whole valley floor, so there
   * is no flat plain and every trail climbs and drops the whole way. height: crest height
   * (m) of the ridges, scale: their spacing (1 / m, ≈ 170 m apart), detail: smaller knolls
   * on top. Faded out on the free-standing mountains and the hill, which keep their shape,
   * and around base camp (calmRadius, fading back in by calmFade m), so the truck starts on
   * level ground.
   */
  relief: { height: 34, scale: 0.0058, detail: 9, detailScale: 0.011, calmRadius: 45, calmFade: 95 },
  /** Steep grassy hill (≈30–33° on the climb line) – beyond 2WD traction, needs 4WD to summit. */
  hill: { x: 115, z: -72, height: 28, sigma: 29 },
  /** Free-standing mountains that the climbing trails wind up. */
  mountains: [
    { x: -12, z: 0, height: 27, sigma: 30 }, // Razorback
    { x: 80, z: 40, height: 72, sigma: 46 }, // Eagle Peak
    { x: -120, z: 140, height: 62, sigma: 40 }, // Thunder Mountain
    { x: 200, z: -150, height: 64, sigma: 46 }, // Cedar Ridge
    { x: 230, z: 120, height: 80, sigma: 50 }, // Widow's Peak
    { x: -205, z: 225, height: 72, sigma: 46 }, // Old Baldy
    { x: -240, z: -190, height: 70, sigma: 46 }, // Iron Mountain
  ],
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
 *  hump    – steep hills, one after another (still within the trail's maxGrade)
 */
export type TrailFeatureType = 'ledge' | 'rubble' | 'twist' | 'camber' | 'ditch' | 'moguls' | 'bog' | 'hump'
export interface TrailFeature {
  from: number
  to: number
  type: TrailFeatureType
}
export const TRAIL_FEATURES: Record<string, TrailFeature[]> = {
  camp: [
    { from: 0.05, to: 0.2, type: 'hump' },
    { from: 0.22, to: 0.29, type: 'twist' },
    { from: 0.32, to: 0.37, type: 'ditch' },
    { from: 0.4, to: 0.45, type: 'moguls' },
    { from: 0.7, to: 0.77, type: 'rubble' },
    { from: 0.79, to: 0.95, type: 'hump' },
  ],
  valley: [
    { from: 0.03, to: 0.15, type: 'hump' },
    { from: 0.16, to: 0.21, type: 'rubble' },
    { from: 0.23, to: 0.28, type: 'twist' },
    { from: 0.3, to: 0.35, type: 'bog' },
    { from: 0.4, to: 0.47, type: 'ledge' },
    { from: 0.52, to: 0.58, type: 'camber' },
    { from: 0.62, to: 0.68, type: 'rubble' },
    // 0.8 – 0.87 is the gully
    { from: 0.89, to: 0.97, type: 'hump' },
  ],
  rocky: [
    { from: 0.04, to: 0.14, type: 'hump' },
    { from: 0.16, to: 0.22, type: 'rubble' },
    { from: 0.24, to: 0.31, type: 'ledge' },
    { from: 0.34, to: 0.4, type: 'twist' },
    { from: 0.42, to: 0.47, type: 'ditch' },
    { from: 0.5, to: 0.6, type: 'rubble' },
    { from: 0.64, to: 0.71, type: 'ledge' },
    { from: 0.74, to: 0.8, type: 'camber' },
    { from: 0.83, to: 0.96, type: 'hump' },
  ],
  forest: [
    { from: 0.03, to: 0.1, type: 'hump' },
    { from: 0.12, to: 0.17, type: 'ledge' },
    { from: 0.2, to: 0.24, type: 'bog' },
    { from: 0.26, to: 0.3, type: 'ditch' },
    { from: 0.33, to: 0.39, type: 'rubble' },
    { from: 0.42, to: 0.5, type: 'hump' },
    { from: 0.53, to: 0.58, type: 'ledge' },
    { from: 0.61, to: 0.66, type: 'camber' },
    { from: 0.68, to: 0.71, type: 'bog' },
    { from: 0.74, to: 0.79, type: 'rubble' },
    { from: 0.82, to: 0.94, type: 'hump' },
  ],
  eagle: [
    { from: 0.08, to: 0.2, type: 'hump' },
    { from: 0.24, to: 0.3, type: 'twist' },
    { from: 0.36, to: 0.43, type: 'ledge' },
    { from: 0.48, to: 0.54, type: 'camber' },
    { from: 0.6, to: 0.67, type: 'rubble' },
    { from: 0.74, to: 0.82, type: 'ledge' },
  ],
  thunder: [
    { from: 0.06, to: 0.16, type: 'hump' },
    { from: 0.2, to: 0.27, type: 'bog' },
    { from: 0.32, to: 0.39, type: 'twist' },
    { from: 0.45, to: 0.52, type: 'rubble' },
    { from: 0.58, to: 0.64, type: 'camber' },
    { from: 0.72, to: 0.8, type: 'ledge' },
  ],
  summit: [
    { from: 0.05, to: 0.2, type: 'hump' },
    { from: 0.24, to: 0.3, type: 'twist' },
    { from: 0.36, to: 0.44, type: 'ledge' },
    { from: 0.5, to: 0.55, type: 'camber' },
    { from: 0.6, to: 0.67, type: 'rubble' },
    { from: 0.76, to: 0.84, type: 'ledge' },
  ],
  west: [
    { from: 0.1, to: 0.35, type: 'hump' },
    { from: 0.4, to: 0.55, type: 'rubble' },
    { from: 0.6, to: 0.72, type: 'twist' },
    { from: 0.76, to: 0.9, type: 'ledge' },
  ],
  cedar: [
    { from: 0.06, to: 0.2, type: 'hump' },
    { from: 0.23, to: 0.28, type: 'twist' },
    { from: 0.32, to: 0.37, type: 'ledge' },
    { from: 0.41, to: 0.45, type: 'camber' },
    { from: 0.49, to: 0.53, type: 'rubble' },
    { from: 0.57, to: 0.67, type: 'hump' },
    { from: 0.7, to: 0.74, type: 'ledge' },
    { from: 0.78, to: 0.82, type: 'twist' },
  ],
  widow: [
    { from: 0.06, to: 0.2, type: 'hump' },
    { from: 0.23, to: 0.28, type: 'twist' },
    { from: 0.32, to: 0.37, type: 'ledge' },
    { from: 0.41, to: 0.45, type: 'camber' },
    { from: 0.49, to: 0.53, type: 'rubble' },
    { from: 0.57, to: 0.67, type: 'hump' },
    { from: 0.7, to: 0.74, type: 'ledge' },
    { from: 0.78, to: 0.82, type: 'twist' },
  ],
  baldy: [
    { from: 0.06, to: 0.2, type: 'hump' },
    { from: 0.23, to: 0.28, type: 'bog' },
    { from: 0.32, to: 0.37, type: 'ledge' },
    { from: 0.41, to: 0.45, type: 'camber' },
    { from: 0.49, to: 0.53, type: 'rubble' },
    { from: 0.57, to: 0.67, type: 'hump' },
    { from: 0.7, to: 0.74, type: 'ledge' },
    { from: 0.78, to: 0.82, type: 'twist' },
  ],
  skyline: [
    { from: 0.08, to: 0.15, type: 'twist' },
    { from: 0.22, to: 0.29, type: 'ledge' },
    { from: 0.36, to: 0.42, type: 'camber' },
    { from: 0.48, to: 0.55, type: 'rubble' },
    { from: 0.62, to: 0.69, type: 'ledge' },
    { from: 0.78, to: 0.84, type: 'twist' },
  ],
  wolf: [
    { from: 0.05, to: 0.14, type: 'hump' },
    { from: 0.19, to: 0.24, type: 'twist' },
    { from: 0.28, to: 0.33, type: 'ledge' },
    { from: 0.37, to: 0.41, type: 'bog' },
    { from: 0.46, to: 0.51, type: 'camber' },
    { from: 0.56, to: 0.6, type: 'ditch' },
    { from: 0.65, to: 0.7, type: 'rubble' },
    { from: 0.76, to: 0.81, type: 'twist' },
    { from: 0.86, to: 0.91, type: 'ledge' },
  ],
  falcon: [
    { from: 0.05, to: 0.13, type: 'hump' },
    { from: 0.18, to: 0.23, type: 'rubble' },
    { from: 0.28, to: 0.33, type: 'ledge' },
    { from: 0.38, to: 0.43, type: 'twist' },
    { from: 0.48, to: 0.53, type: 'camber' },
    { from: 0.58, to: 0.63, type: 'rubble' },
    { from: 0.68, to: 0.73, type: 'ledge' },
    { from: 0.8, to: 0.85, type: 'twist' },
  ],
  granite: [
    { from: 0.08, to: 0.14, type: 'twist' },
    { from: 0.22, to: 0.28, type: 'ledge' },
    { from: 0.36, to: 0.42, type: 'camber' },
    { from: 0.5, to: 0.56, type: 'rubble' },
    { from: 0.63, to: 0.69, type: 'ledge' },
    { from: 0.78, to: 0.84, type: 'twist' },
  ],
  // steep humps all along, with rock work in between
  ridgeline: [
    { from: 0.03, to: 0.1, type: 'hump' },
    { from: 0.12, to: 0.16, type: 'ledge' },
    { from: 0.18, to: 0.26, type: 'hump' },
    { from: 0.28, to: 0.32, type: 'twist' },
    { from: 0.34, to: 0.42, type: 'hump' },
    { from: 0.44, to: 0.48, type: 'camber' },
    { from: 0.5, to: 0.58, type: 'hump' },
    { from: 0.6, to: 0.64, type: 'rubble' },
    { from: 0.66, to: 0.74, type: 'hump' },
    { from: 0.76, to: 0.8, type: 'ledge' },
    { from: 0.82, to: 0.9, type: 'hump' },
    { from: 0.92, to: 0.96, type: 'twist' },
  ],
  copper: [
    { from: 0.06, to: 0.15, type: 'hump' },
    { from: 0.18, to: 0.22, type: 'bog' },
    { from: 0.26, to: 0.36, type: 'hump' },
    { from: 0.41, to: 0.46, type: 'twist' },
    { from: 0.53, to: 0.58, type: 'ledge' },
    { from: 0.64, to: 0.68, type: 'ditch' },
    { from: 0.74, to: 0.79, type: 'rubble' },
    { from: 0.87, to: 0.92, type: 'ledge' },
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
