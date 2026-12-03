import { buildRoadCurves, sampleHeight, type Road, type TerrainData } from '../environment/terrainGenerator'
import { stageRuntime, telemetry, type Checkpoint, type WeatherType } from './runtime'

export type Difficulty = 'Easy' | 'Medium' | 'Hard' | 'Extreme'

/** A piece of route: follow a road between the samples nearest two points, or go straight through points. */
type RouteSegment =
  | { road: string; from: [number, number]; to: [number, number]; dir?: 1 | -1 }
  | { points: [number, number][] }

/** Mission goals. Finishing the level earns one star, each goal one more. */
export type MissionGoal =
  | { kind: 'time'; /** average speed needed (m/s) – the par time follows from the route length */ pace: number }
  | { kind: 'damage'; /** 0..1 */ max: number }
  | { kind: 'recover'; max: number }
  | { kind: 'winch'; max: number }
  | { kind: 'tilt'; /** degrees of sideways lean */ max: number }
  | { kind: 'speed'; /** km/h */ max: number }

export interface Mission {
  title: string
  brief: string
  goals: [MissionGoal, MissionGoal]
}

export interface StageDef {
  id: string
  name: string
  region: string
  description: string
  difficulty: Difficulty
  /** time of day at the start (hours) */
  startHour: number
  /** null = free roam */
  route: RouteSegment[] | null
  /** recommended tyre pressure (psi) */
  psi: number
  tags: string[]
  weather: WeatherType
  /** campaign position (1 = first); free modes have none */
  level?: number
  mission?: Mission
}

export const STAGES: StageDef[] = [
  {
    id: 'basecamp', level: 1, name: 'First Climb', region: 'Camp track · Razorback hill',
    description: 'Out past base camp, then straight over Razorback hill and through the gully on the far side.',
    difficulty: 'Medium', startHour: 10, psi: 20, weather: 'clear', tags: ['Hills', 'Ditches'],
    route: [{ road: 'camp', from: [-204, -48], to: [0, -176] }, { road: 'valley', from: [0, -176], to: [12, 186] }],
    mission: { title: 'First delivery', brief: 'Bring the supplies over Razorback to the north gate. Learn LOW range and tyre pressure on the way.', goals: [{ kind: 'time', pace: 1.8 }, { kind: 'damage', max: 0.5 }] },
  },
  {
    id: 'valley', level: 2, name: 'Cedar Ridge', region: 'Razorback · long mountain climb',
    description: 'Back over Razorback in the rain, then the long spiral up Cedar Ridge.',
    difficulty: 'Hard', startHour: 7.2, psi: 16, weather: 'rain', tags: ['Mountain', 'Mud', 'Rain'],
    route: [{ road: 'valley', from: [12, 186], to: [0, -176] }, { road: 'cedar', from: [0, -176], to: [204.5, -155.4] }],
    mission: { title: 'Fire lookout', brief: 'The lookout on Cedar Ridge is out of water. Get up there before noon.', goals: [{ kind: 'time', pace: 1.6 }, { kind: 'damage', max: 0.6 }] },
  },
  {
    id: 'thunder', level: 3, name: 'Thunder Mountain', region: 'Hilltop · rocky trail · mountain climb',
    description: 'Down from the hilltop, along the whole rocky trail and up a free-standing mountain that leans steeper as you climb.',
    difficulty: 'Hard', startHour: 14, psi: 14, weather: 'clear', tags: ['Mountain', 'Rocks', 'Steep'],
    route: [{ points: [[112, -72], [96, -73], [80, -76], [65, -80]] }, { road: 'rocky', from: [65, -80], to: [-198, 70] }, { road: 'thunder', from: [-198, 70], to: [-126.7, 142.2] }],
    mission: { title: 'Plant the flag', brief: 'Carry the flag from the hilltop to the summit of Thunder Mountain.', goals: [{ kind: 'recover', max: 1 }, { kind: 'time', pace: 1.5 }] },
  },
  {
    id: 'forest', level: 4, name: 'Forest Crawl', region: 'Roots · logs · mud · Razorback',
    description: 'The full forest track, logs and mud holes and all, then over Razorback to the north gate.',
    difficulty: 'Hard', startHour: 15.5, psi: 12, weather: 'rain', tags: ['Logs', 'Mud', 'Rain'],
    route: [{ road: 'forest', from: [-204, -48], to: [-21, -110] }, { road: 'valley', from: [-24, -116], to: [12, 186] }],
    mission: { title: 'Find the hikers', brief: 'Two hikers are stranded beyond the forest. Pick them up and get them to the north gate, gently.', goals: [{ kind: 'damage', max: 0.65 }, { kind: 'time', pace: 1.4 }] },
  },
  {
    id: 'boulder', level: 5, name: 'Boulder Run', region: 'Mountain descent · rock garden · hill climb',
    description: 'Crawl down from Thunder Mountain, through the rock garden and finish on top of the steep hill.',
    difficulty: 'Extreme', startHour: 5.6, psi: 12, weather: 'fog', tags: ['Descent', 'Rocks', 'Dawn fog'],
    route: [{ road: 'thunder', from: [-126.7, 142.2], to: [-198, 70] }, { road: 'rocky', from: [-198, 70], to: [65, -80] }, { points: [[65, -80], [80, -76], [96, -73], [112, -72]] }],
    mission: { title: 'Glass cargo', brief: 'Fragile survey equipment on board. Every hit counts: slow is smooth, smooth is fast.', goals: [{ kind: 'damage', max: 0.45 }, { kind: 'recover', max: 2 }] },
  },
  {
    id: 'eagle', level: 6, name: 'Eagle Peak', region: 'West link · rocky trail · spiral ledge road',
    description: 'Across the rocks, then a ledge road wound right around Eagle Peak with rock steps to the top.',
    difficulty: 'Extreme', startHour: 9, psi: 12, weather: 'clear', tags: ['Mountain', 'Ledges'],
    route: [{ road: 'west', from: [-204, -48], to: [-198, 70] }, { road: 'rocky', from: [-198, 70], to: [65, -80] }, { road: 'eagle', from: [65, -80], to: [74.1, 36.3] }],
    mission: { title: 'Radio mast', brief: 'Carry the new radio mast to the summit of Eagle Peak.', goals: [{ kind: 'time', pace: 1.3 }, { kind: 'damage', max: 0.6 }] },
  },
  {
    id: 'ridge', level: 7, name: 'Ridge Summit', region: 'Razorback · switchbacks · cliff cuttings',
    description: 'Over Razorback and up the long switchbacks to the ridge-top flag as the sun goes down.',
    difficulty: 'Extreme', startHour: 16.8, psi: 14, weather: 'clear', tags: ['Steep', 'Dusk'],
    route: [{ road: 'valley', from: [0, -176], to: [12, 186] }, { road: 'summit', from: [12, 186], to: [262, 326] }],
    mission: { title: 'Beat the sunset', brief: 'Reach the ridge flag while there is still light.', goals: [{ kind: 'time', pace: 1.6 }, { kind: 'recover', max: 2 }] },
  },
  {
    id: 'nightcrawl', level: 8, name: 'Night Descent', region: 'Eagle Peak to the forest, in the dark',
    description: 'All the way down Eagle Peak and back along the rocky trail, by headlight, in fog.',
    difficulty: 'Extreme', startHour: 21.5, psi: 12, weather: 'fog', tags: ['Night', 'Descent', 'Rocks'],
    route: [{ road: 'eagle', from: [74.1, 36.3], to: [65, -80] }, { road: 'rocky', from: [65, -80], to: [-198, 70] }, { road: 'west', from: [-198, 70], to: [-204, -48] }],
    mission: { title: 'Lights out', brief: 'Bring the truck down off the peak and home with nothing but headlights.', goals: [{ kind: 'damage', max: 0.6 }, { kind: 'time', pace: 1.3 }] },
  },
  {
    id: 'baldy', level: 9, name: 'Old Baldy', region: 'Rocky trail · north-west mountain',
    description: 'The rocky trail in reverse, past Thunder Mountain and up the mud and rock of Old Baldy.',
    difficulty: 'Extreme', startHour: 11, psi: 12, weather: 'rain', tags: ['Mountain', 'Mud'],
    route: [{ road: 'rocky', from: [65, -80], to: [-198, 70] }, { road: 'thunder', from: [-198, 70], to: [-188, 110] }, { road: 'baldy', from: [-188, 110], to: [-211.9, 223.8] }],
    mission: { title: 'Weather station', brief: 'Repair the station on Old Baldy. The rain is only getting worse.', goals: [{ kind: 'recover', max: 2 }, { kind: 'time', pace: 1.3 }] },
  },
  {
    id: 'skyline', level: 10, name: 'Iron Mountain', region: 'Razorback · camp · mountain climb',
    description: 'Down from Razorback, past camp and up the narrow shelf that circles Iron Mountain.',
    difficulty: 'Extreme', startHour: 6.2, psi: 10, weather: 'clear', tags: ['Mountain', 'Steep', 'Dawn'],
    route: [{ road: 'valley', from: [-12, 0], to: [0, -176] }, { road: 'camp', from: [0, -176], to: [-160, -140] }, { road: 'skyline', from: [-160, -140], to: [-236, -195.7] }],
    mission: { title: 'Top of the world', brief: 'Be on top of Iron Mountain for the sunrise.', goals: [{ kind: 'recover', max: 1 }, { kind: 'damage', max: 0.6 }] },
  },
  {
    id: 'cedardown', level: 11, name: 'Long Way Down', region: 'Cedar Ridge descent · Razorback',
    description: 'From the top of Cedar Ridge all the way down, then up and over Razorback once more.',
    difficulty: 'Extreme', startHour: 18.2, psi: 12, weather: 'fog', tags: ['Descent', 'Hills', 'Dusk'],
    route: [{ road: 'cedar', from: [204.5, -155.4], to: [0, -176] }, { road: 'valley', from: [0, -176], to: [12, 186] }],
    mission: { title: 'No brakes to spare', brief: 'Use LOW range and engine braking. The truck has to arrive in one piece.', goals: [{ kind: 'damage', max: 0.55 }, { kind: 'recover', max: 1 }] },
  },
  {
    id: 'storm', level: 12, name: 'Midnight Storm', region: 'Forest · west link · Old Baldy at night',
    description: 'The forest track backwards at midnight in a thunderstorm, then up Old Baldy. Tyres down, winch ready.',
    difficulty: 'Extreme', startHour: 23.5, psi: 10, weather: 'storm', tags: ['Night', 'Storm', 'Mountain'],
    route: [{ road: 'forest', from: [-21, -110], to: [-204, -48] }, { road: 'west', from: [-204, -48], to: [-198, 70] }, { road: 'thunder', from: [-198, 70], to: [-188, 110] }, { road: 'baldy', from: [-188, 110], to: [-211.9, 223.8] }],
    mission: { title: 'Storm rescue', brief: 'A truck is stuck near the top of Old Baldy. Get through, however you can.', goals: [{ kind: 'recover', max: 2 }, { kind: 'winch', max: 4 }] },
  },
  {
    id: 'widow', level: 13, name: "Widow's Peak", region: 'Razorback · ridge track · tallest mountain',
    description: 'Over Razorback, along the ridge track and up the tallest mountain in the park.',
    difficulty: 'Extreme', startHour: 8, psi: 10, weather: 'clear', tags: ['Mountain', 'Long', 'Ledges'],
    route: [{ road: 'valley', from: [0, -176], to: [12, 186] }, { road: 'summit', from: [12, 186], to: [140, 184] }, { road: 'widow', from: [140, 184], to: [224.6, 115.5] }],
    mission: { title: 'The tall one', brief: "Nobody has driven Widow's Peak without a recovery. Be the first.", goals: [{ kind: 'recover', max: 0 }, { kind: 'time', pace: 1.3 }] },
  },
  {
    id: 'traverse', level: 14, name: 'Grand Traverse', region: 'Forest · Razorback · Ridge Summit',
    description: 'Everything in one drive: the whole forest, over Razorback, through the gully and up every switchback.',
    difficulty: 'Extreme', startHour: 12, psi: 12, weather: 'rain', tags: ['Longest', 'Hills', 'Mountain'],
    route: [{ road: 'forest', from: [-204, -48], to: [-21, -110] }, { road: 'valley', from: [-24, -116], to: [12, 186] }, { road: 'summit', from: [12, 186], to: [262, 326] }],
    mission: { title: 'The full crossing', brief: 'Prove you own the valley. One truck, one run, bottom to top.', goals: [{ kind: 'time', pace: 1.4 }, { kind: 'damage', max: 0.75 }] },
  },
  {
    id: 'wolf', level: 15, name: 'Wolf Pass', region: 'Camp track · southern wall',
    description: 'The whole camp track, then five tiers of hairpins cut into the southern wall.',
    difficulty: 'Extreme', startHour: 9.5, psi: 14, weather: 'clear', tags: ['Hairpins', 'Climb'],
    route: [{ road: 'camp', from: [-204, -48], to: [0, -176] }, { road: 'wolf', from: [0, -176], to: [40, -352] }],
    mission: { title: 'Egg delivery', brief: 'The warden on the pass ordered eggs. Do not let the truck lean, and do not rush.', goals: [{ kind: 'tilt', max: 32 }, { kind: 'damage', max: 0.5 }] },
  },
  {
    id: 'falcon', level: 16, name: 'Falcon Pass', region: 'Razorback · northern wall',
    description: 'Over Razorback and through the gully, then straight into the rock hairpins of the northern wall.',
    difficulty: 'Extreme', startHour: 13, psi: 12, weather: 'clear', tags: ['Hairpins', 'Rocks', 'Climb'],
    route: [{ road: 'valley', from: [0, -176], to: [12, 186] }, { road: 'falcon', from: [12, 186], to: [-56, 350] }],
    mission: { title: 'Nest watch', brief: 'Carry the camera gear to the falcon nests above the pass.', goals: [{ kind: 'recover', max: 1 }, { kind: 'time', pace: 1.2 }] },
  },
  {
    id: 'granite', level: 17, name: 'Granite Wall', region: 'Rocky trail · western wall',
    description: 'The full rocky trail against the grain, the west link, and bare granite shelves to the top.',
    difficulty: 'Extreme', startHour: 15, psi: 10, weather: 'fog', tags: ['Rocks', 'Shelves', 'Fog'],
    route: [{ road: 'rocky', from: [65, -80], to: [-198, 70] }, { road: 'west', from: [-198, 70], to: [-222, -20] }, { road: 'granite', from: [-222, -20], to: [-352, 84] }],
    mission: { title: 'Blind shelves', brief: 'Fog on the wall. Keep it slow and keep it on the shelf.', goals: [{ kind: 'speed', max: 30 }, { kind: 'damage', max: 0.6 }] },
  },
  {
    id: 'copper', level: 18, name: 'Copper Wall', region: 'West link · rocky trail · eastern wall',
    description: 'From one side of the park to the other, then up the red shelves of the eastern wall.',
    difficulty: 'Extreme', startHour: 7, psi: 12, weather: 'rain', tags: ['Long', 'Rain', 'Climb'],
    route: [{ road: 'west', from: [-204, -48], to: [-198, 70] }, { road: 'rocky', from: [-198, 70], to: [65, -80] }, { road: 'copper', from: [65, -80], to: [352, 52] }],
    mission: { title: 'Mine pump', brief: 'The old copper mine is flooding. Bring the spare pump before it is too late.', goals: [{ kind: 'time', pace: 1.3 }, { kind: 'winch', max: 2 }] },
  },
  {
    id: 'twomountains', level: 19, name: 'Two Mountains', region: 'Wolf Pass descent · Iron Mountain climb',
    description: 'Down every hairpin of Wolf Pass in the dark, past camp, and up the shelf of Iron Mountain for sunrise.',
    difficulty: 'Extreme', startHour: 4.4, psi: 12, weather: 'clear', tags: ['Night', 'Descent', 'Mountain'],
    route: [{ road: 'wolf', from: [40, -352], to: [0, -176] }, { road: 'camp', from: [0, -176], to: [-160, -140] }, { road: 'skyline', from: [-160, -140], to: [-236, -195.7] }],
    mission: { title: 'Night shift', brief: 'Two summits before breakfast.', goals: [{ kind: 'recover', max: 1 }, { kind: 'time', pace: 1.2 }] },
  },
  {
    id: 'peaktopeak', level: 20, name: 'Peak to Peak', region: 'Eagle Peak · rocky trail · Thunder Mountain',
    description: 'Summit of Eagle Peak to summit of Thunder Mountain, across everything in between.',
    difficulty: 'Extreme', startHour: 10, psi: 12, weather: 'clear', tags: ['Descent', 'Rocks', 'Mountain'],
    route: [{ road: 'eagle', from: [74.1, 36.3], to: [65, -80] }, { road: 'rocky', from: [65, -80], to: [-198, 70] }, { road: 'thunder', from: [-198, 70], to: [-126.7, 142.2] }],
    mission: { title: 'Signal relay', brief: 'Move the relay from one summit to the other without winching once.', goals: [{ kind: 'winch', max: 0 }, { kind: 'damage', max: 0.6 }] },
  },
  {
    id: 'stormcrossing', level: 21, name: 'Storm Crossing', region: 'Falcon Pass · Razorback · Cedar Ridge',
    description: 'Wall to mountain in a thunderstorm: down Falcon Pass, over Razorback and up Cedar Ridge.',
    difficulty: 'Extreme', startHour: 17.5, psi: 10, weather: 'storm', tags: ['Storm', 'Long', 'Mountain'],
    route: [{ road: 'falcon', from: [-56, 350], to: [12, 186] }, { road: 'valley', from: [12, 186], to: [0, -176] }, { road: 'cedar', from: [0, -176], to: [204.5, -155.4] }],
    mission: { title: 'Power is out', brief: 'The lookout on Cedar Ridge has lost power. Bring the generator through the storm.', goals: [{ kind: 'recover', max: 2 }, { kind: 'tilt', max: 38 }] },
  },
  {
    id: 'widowwolf', level: 22, name: "Widow's Run", region: "Widow's Peak · ridge track · Razorback · Wolf Pass",
    description: 'From the tallest summit in the park to the top of the southern wall.',
    difficulty: 'Extreme', startHour: 11, psi: 12, weather: 'clear', tags: ['Very long', 'Descent', 'Climb'],
    route: [{ road: 'widow', from: [224.6, 115.5], to: [140, 184] }, { road: 'summit', from: [140, 184], to: [12, 186] }, { road: 'valley', from: [12, 186], to: [0, -176] }, { road: 'wolf', from: [0, -176], to: [40, -352] }],
    mission: { title: 'North to south', brief: 'A full crossing of the park, high point to high point.', goals: [{ kind: 'time', pace: 1.3 }, { kind: 'damage', max: 0.7 }] },
  },
  {
    id: 'eastwest', level: 23, name: 'Wall to Wall', region: 'Copper Wall · rocky trail · Granite Wall',
    description: 'Down the eastern wall, across the whole rocky trail and up the western wall.',
    difficulty: 'Extreme', startHour: 14, psi: 10, weather: 'rain', tags: ['Very long', 'Rocks', 'Rain'],
    route: [{ road: 'copper', from: [352, 52], to: [65, -80] }, { road: 'rocky', from: [65, -80], to: [-198, 70] }, { road: 'west', from: [-198, 70], to: [-222, -20] }, { road: 'granite', from: [-222, -20], to: [-352, 84] }],
    mission: { title: 'Survey line', brief: 'Carry the survey chain from wall to wall. Every bump costs accuracy.', goals: [{ kind: 'speed', max: 35 }, { kind: 'recover', max: 2 }] },
  },
  {
    id: 'longhaul', level: 24, name: 'The Long Haul', region: 'Iron Mountain · camp · forest · Razorback · Falcon Pass',
    description: 'The longest drive in the park: off Iron Mountain, through the whole forest, over Razorback and up Falcon Pass.',
    difficulty: 'Extreme', startHour: 6, psi: 12, weather: 'fog', tags: ['Longest', 'Everything'],
    route: [{ road: 'skyline', from: [-236, -195.7], to: [-160, -140] }, { road: 'camp', from: [-160, -140], to: [-204, -48] }, { road: 'forest', from: [-204, -48], to: [-21, -110] }, { road: 'valley', from: [-24, -116], to: [12, 186] }, { road: 'falcon', from: [12, 186], to: [-56, 350] }],
    mission: { title: 'Expedition', brief: 'One truck, one tank, every kind of ground there is.', goals: [{ kind: 'time', pace: 1.2 }, { kind: 'damage', max: 0.8 }] },
  },
  {
    id: 'ridgerunner', level: 25, name: 'Ridge Runner', region: 'Wolf Pass · Ridgeline Traverse · Copper Wall',
    description: 'Mountains only, start to finish: up every hairpin of Wolf Pass, along the whole Ridgeline Traverse over the southern and eastern walls, and up the last switchbacks of Copper Wall. Not one flat, straight stretch.',
    difficulty: 'Extreme', startHour: 9, psi: 12, weather: 'clear', tags: ['Mountain only', 'Longest', 'Hairpins'],
    route: [{ road: 'wolf', from: [0, -176], to: [40, -352] }, { road: 'ridgeline', from: [40, -352], to: [331, -90] }, { road: 'copper', from: [331, -90], to: [352, 52] }],
    mission: { title: 'Ridge patrol', brief: 'Check every mile of the high ridge road for rock falls. It never stops climbing or dropping.', goals: [{ kind: 'recover', max: 2 }, { kind: 'time', pace: 1.1 }] },
  },
  {
    id: 'free',
    name: 'Free Roam',
    region: 'Whole valley',
    description: 'No clock, no checkpoints. Explore every trail, climb every peak, chase the sunset.',
    difficulty: 'Easy',
    startHour: 8,
    route: null,
    psi: 26,
    tags: ['Explore', 'Day/night'],
    weather: 'clear',
  },
  {
    id: 'custom',
    name: 'Custom Roam',
    region: 'Your rules',
    description: 'Free driving with your own setup: start point, time of day, clock speed, weather, fuel and damage.',
    difficulty: 'Easy',
    startHour: 12,
    route: null,
    psi: 26,
    tags: ['Custom'],
    weather: 'clear',
  },
]

// ---- missions ----------------------------------------------------------------

/** Time to beat (s) for a pace goal on a route of this length. */
export const parTime = (goal: { pace: number }, totalMetres: number) => Math.ceil(totalMetres / goal.pace / 5) * 5

export interface MissionState {
  elapsed: number
  total: number
  damage: number
  recoveries: number
  winchUses: number
  maxTilt: number
  topSpeed: number
}

/** The run so far. */
export const missionState = (): MissionState => ({
  elapsed: stageRuntime.elapsed, total: stageRuntime.total, damage: telemetry.damage, recoveries: stageRuntime.recoveries,
  winchUses: stageRuntime.winchUses, maxTilt: stageRuntime.maxTilt, topSpeed: stageRuntime.topSpeed,
})

/** Whether the goal is (still) met. */
export function goalMet(g: MissionGoal, s: MissionState): boolean {
  switch (g.kind) {
    case 'time': return s.elapsed <= parTime(g, s.total)
    case 'damage': return s.damage <= g.max + 1e-6
    case 'recover': return s.recoveries <= g.max
    case 'winch': return s.winchUses <= g.max
    case 'tilt': return s.maxTilt <= g.max
    case 'speed': return s.topSpeed <= g.max
  }
}

export function goalLabel(g: MissionGoal, total: number): string {
  switch (g.kind) {
    case 'time': return `Finish within ${formatTime(parTime(g, total)).replace(/\.0$/, '')}`
    case 'damage': return `Damage under ${Math.round(g.max * 100)}%`
    case 'recover': return g.max === 0 ? 'No recoveries' : `At most ${g.max} recover${g.max === 1 ? 'y' : 'ies'}`
    case 'winch': return g.max === 0 ? 'No winch' : `Winch at most ${g.max}×`
    case 'tilt': return `Never lean past ${g.max}°`
    case 'speed': return `Never faster than ${g.max} km/h`
  }
}

const PROGRESS_KEY = 'ridgeline.progress2' // 2: longer levels in a new order

/** Best star count per level (missing = not finished). */
export function loadProgress(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? '{}') as Record<string, number>
  } catch {
    return {}
  }
}

export function saveStars(stageId: string, stars: number): Record<string, number> {
  const all = loadProgress()
  all[stageId] = Math.max(all[stageId] ?? 0, stars)
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(all))
  } catch {
    // storage unavailable – progress lasts for this session only
  }
  return all
}

/** Settings → Driving: play any level. */
export const unlockRules = { all: false }

export const CHAPTERS: { title: string; from: number; to: number }[] = [
  { title: 'Chapter 1 · First climbs', from: 1, to: 5 },
  { title: 'Chapter 2 · High country', from: 6, to: 10 },
  { title: 'Chapter 3 · Long nights', from: 11, to: 14 },
  { title: 'Chapter 4 · The walls', from: 15, to: 19 },
  { title: 'Chapter 5 · Expeditions', from: 20, to: 25 },
]

export const LEVELS = STAGES.filter((s) => s.level !== undefined)

/** Free modes are always open; a level opens when the one before it is finished. */
export function isUnlocked(stage: StageDef, progress: Record<string, number>): boolean {
  if (unlockRules.all || stage.level === undefined || stage.level === 1) return true
  const prev = LEVELS.find((s) => s.level === stage.level! - 1)
  return !prev || (progress[prev.id] ?? 0) > 0
}

/** Highest open level that is not finished yet (or the last one). */
export const currentLevel = (progress: Record<string, number>) =>
  LEVELS.find((s) => isUnlocked(s, progress) && !progress[s.id]) ?? LEVELS[LEVELS.length - 1]

/** Start points for Custom Roam. */
export interface RoamStart {
  id: string
  name: string
  /** either a road + fraction along it, or a point and a point to face */
  road?: string
  frac?: number
  at?: [number, number]
  face?: [number, number]
}

export const ROAM_STARTS: RoamStart[] = [
  { id: 'basecamp', name: 'Base Camp' },
  { id: 'forest', name: 'Forest Track', road: 'forest', frac: 0.02 },
  { id: 'mudbog', name: 'Valley Mud Bog', at: [-14, -96], face: [8, -30] },
  { id: 'rockgarden', name: 'Rock Garden', at: [-140, 62], face: [-100, 60] },
  { id: 'hill', name: 'Hill Climb', at: [62, -73], face: [115, -72] },
  { id: 'eagle', name: 'Eagle Peak trail', road: 'eagle', frac: 0.02 },
  { id: 'thunder', name: 'Thunder Mountain trail', road: 'thunder', frac: 0.02 },
  { id: 'skyline', name: 'Iron Mountain trail', road: 'skyline', frac: 0.03 },
  { id: 'cedar', name: 'Cedar Ridge trail', road: 'cedar', frac: 0.03 },
  { id: 'widow', name: "Widow's Peak trail", road: 'widow', frac: 0.03 },
  { id: 'baldy', name: 'Old Baldy trail', road: 'baldy', frac: 0.03 },
  { id: 'wolf', name: 'Wolf Pass trail', road: 'wolf', frac: 0.03 },
  { id: 'falcon', name: 'Falcon Pass trail', road: 'falcon', frac: 0.03 },
  { id: 'granite', name: 'Granite Wall trail', road: 'granite', frac: 0.03 },
  { id: 'copper', name: 'Copper Wall trail', road: 'copper', frac: 0.03 },
  { id: 'ridgeline', name: 'Ridgeline Traverse (west end)', road: 'ridgeline', frac: 0.02 },
  { id: 'ridgelineeast', name: 'Ridgeline Traverse (east end)', road: 'ridgeline', frac: 0.98 },
  { id: 'ridge', name: 'Ridge Summit', road: 'summit', frac: 0.96 },
  { id: 'eagletop', name: 'Top of Eagle Peak', road: 'eagle', frac: 0.97 },
  { id: 'widowtop', name: "Top of Widow's Peak", road: 'widow', frac: 0.97 },
  { id: 'wolftop', name: 'Top of Wolf Pass', road: 'wolf', frac: 0.97 },
  { id: 'falcontop', name: 'Top of Falcon Pass', road: 'falcon', frac: 0.97 },
  { id: 'granitetop', name: 'Top of Granite Wall', road: 'granite', frac: 0.97 },
  { id: 'coppertop', name: 'Top of Copper Wall', road: 'copper', frac: 0.97 },
]

/** World position + heading of a roam start point. */
export function roamStartPlacement(roads: Road[], start: RoamStart, spawn: { x: number; z: number; yaw: number }) {
  if (start.road) {
    const r = roads.find((rd) => rd.def.id === start.road)
    if (r) {
      const i = Math.min(r.n - 2, Math.max(0, Math.floor((start.frac ?? 0) * (r.n - 1))))
      const x = r.pts[i * 2]
      const z = r.pts[i * 2 + 1]
      const a = Math.max(0, i - 1)
      const b = Math.min(r.n - 1, i + 1)
      let yaw = Math.atan2(r.pts[b * 2] - r.pts[a * 2], r.pts[b * 2 + 1] - r.pts[a * 2 + 1])
      if ((start.frac ?? 0) > 0.5) yaw += Math.PI // at the end of a road: face back down it
      return { x, z, yaw }
    }
  }
  if (start.at && start.face) {
    return { x: start.at[0], z: start.at[1], yaw: Math.atan2(start.face[0] - start.at[0], start.face[1] - start.at[1]) }
  }
  return spawn
}

export const getStage = (id: string) => STAGES.find((s) => s.id === id) ?? STAGES[0]

function nearestIndex(road: Road, x: number, z: number) {
  let best = 0
  let bestD = Infinity
  for (let i = 0; i < road.n; i++) {
    const d = (road.pts[i * 2] - x) ** 2 + (road.pts[i * 2 + 1] - z) ** 2
    if (d < bestD) {
      bestD = d
      best = i
    }
  }
  return best
}

export interface Route {
  pts: Float32Array
  cum: Float32Array
  total: number
}

/** Concatenates the stage's road segments into one polyline with cumulative distances. */
export function buildRoute(roads: Road[], stage: StageDef): Route | null {
  if (!stage.route) return null
  const out: number[] = []
  const push = (x: number, z: number) => {
    const n = out.length
    if (n >= 2 && Math.hypot(out[n - 2] - x, out[n - 1] - z) < 0.5) return
    out.push(x, z)
  }
  for (const seg of stage.route) {
    if ('points' in seg) {
      for (const [x, z] of seg.points) push(x, z)
      continue
    }
    const road = roads.find((r) => r.def.id === seg.road)
    if (!road) continue
    const i0 = nearestIndex(road, seg.from[0], seg.from[1])
    const i1 = nearestIndex(road, seg.to[0], seg.to[1])
    const dir = road.def.closed ? (seg.dir ?? 1) : i1 >= i0 ? 1 : -1
    let i = i0
    for (let guard = 0; guard <= road.n; guard++) {
      push(road.pts[i * 2], road.pts[i * 2 + 1])
      if (i === i1) break
      i = road.def.closed ? (i + dir + road.n) % road.n : i + dir
    }
  }
  const n = out.length / 2
  const pts = new Float32Array(out)
  const cum = new Float32Array(n)
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1])
  return { pts, cum, total: cum[n - 1] }
}

let menuRoads: Road[] | null = null

/** Route length for the menu, before the world (terrain) exists. */
export function stageLengthKm(stage: StageDef): number | null {
  menuRoads ??= buildRoadCurves()
  const r = buildRoute(menuRoads, stage)
  return r ? r.total / 1000 : null
}

/** Plan view of a route fitted into a w × h box, as an SVG path (for the menus). */
export function stageOutline(stage: StageDef, w: number, h: number, pad = 8): { path: string; start: [number, number]; end: [number, number] } | null {
  menuRoads ??= buildRoadCurves()
  const r = buildRoute(menuRoads, stage)
  if (!r) return null
  const n = r.pts.length / 2
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
  for (let i = 0; i < n; i++) {
    x0 = Math.min(x0, r.pts[i * 2]); x1 = Math.max(x1, r.pts[i * 2])
    z0 = Math.min(z0, r.pts[i * 2 + 1]); z1 = Math.max(z1, r.pts[i * 2 + 1])
  }
  const k = Math.min((w - pad * 2) / Math.max(1, x1 - x0), (h - pad * 2) / Math.max(1, z1 - z0))
  const ox = (w - (x1 - x0) * k) / 2
  const oz = (h - (z1 - z0) * k) / 2
  // world +X is left when looking along +Z: mirror X so the map reads north-up
  const at = (i: number): [number, number] => [+(w - (ox + (r.pts[i * 2] - x0) * k)).toFixed(1), +(h - (oz + (r.pts[i * 2 + 1] - z0) * k)).toFixed(1)]
  let path = ''
  for (let i = 0; i < n; i++) path += `${i ? 'L' : 'M'}${at(i).join(' ')}`
  return { path, start: at(0), end: at(n - 1) }
}

/** Checkpoint gates every ~140 m along the route, plus the finish line. */
export function makeCheckpoints(route: Route, terrain: TerrainData): Checkpoint[] {
  const out: Checkpoint[] = []
  const count = Math.max(2, Math.round(route.total / 140))
  const n = route.cum.length
  let j = 0
  for (let k = 1; k <= count; k++) {
    const at = (route.total * k) / count
    while (j < n - 2 && route.cum[j + 1] < at) j++
    const i = k === count ? n - 1 : j
    const x = route.pts[i * 2]
    const z = route.pts[i * 2 + 1]
    const a = Math.max(0, i - 1)
    const b = Math.min(n - 1, i + 1)
    const yaw = Math.atan2(route.pts[b * 2] - route.pts[a * 2], route.pts[b * 2 + 1] - route.pts[a * 2 + 1])
    out.push({ x, z, y: sampleHeight(terrain, x, z), yaw, at: route.cum[i] })
  }
  return out
}

export function formatTime(seconds: number) {
  const m = Math.floor(seconds / 60)
  const s = seconds - m * 60
  return `${m}:${s.toFixed(1).padStart(4, '0')}`
}

const BEST_KEY = 'ridgeline.best4' // 4: longer levels, older times no longer compare

export function loadBestTimes(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}') as Record<string, number>
  } catch {
    return {}
  }
}

export function saveBestTime(stageId: string, time: number) {
  const all = loadBestTimes()
  if (all[stageId] === undefined || time < all[stageId]) {
    all[stageId] = time
    try {
      localStorage.setItem(BEST_KEY, JSON.stringify(all))
    } catch {
      // storage unavailable (private mode) – ignore
    }
    return true
  }
  return false
}
