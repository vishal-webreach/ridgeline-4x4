/**
 * All tuning values for the pickup. Units are SI (kg, m, s, N, N·m).
 * Vehicle local frame: +Z forward, +Y up, +X left.
 */

export interface WheelConfig {
  id: 'FL' | 'FR' | 'RL' | 'RR'
  /** lateral position of the wheel centre (+X = left) */
  x: number
  /** longitudinal position (+Z = front) */
  z: number
  front: boolean
  left: boolean
}

export type TyreKind = 'all' | 'mud' | 'rock'

export const BASE_TORQUE_CURVE: [number, number][] = [
  [0, 120], [800, 165], [1500, 240], [2400, 290], [3400, 280], [4200, 240], [4800, 170],
]

export const BASE_FINAL_DRIVE = 4.3

/**
 * MAX mode (the MAX button): a climbing mode that gets up any hill or mountain.
 *  - grip: tyre grip × this at crawling / climbing speeds, easing to gripFast between
 *    fastFromKmh and fastToKmh, so fast corners don't roll the truck over
 *  - press: extra weight on the tyres (× the truck's weight, pressing it onto the slope):
 *    more bite, and it keeps the nose down so the truck can't tip over backwards
 *  - torque / power: pulling force and power limit × this
 * The top speed is not changed. 4WD is always on in MAX mode.
 */
export const MAX_MODE = { grip: 2.0, gripFast: 1.2, fastFromKmh: 18, fastToKmh: 40, press: 0.35, torque: 2, power: 2 }

export const VEHICLE = {
  mass: 1950,
  /** body-frame centre of mass (lowered: engine, frame and axles sit low) */
  centerOfMass: { x: 0, y: -0.05, z: 0.12 },
  /** principal inertia: x = pitch, y = yaw, z = roll */
  inertia: { x: 3300, y: 3700, z: 1050 },

  wheelRadius: 0.45,
  wheelWidth: 0.32,
  wheelInertia: 3.2,
  wheels: [
    { id: 'FL', x: 0.92, z: 1.55, front: true, left: true },
    { id: 'FR', x: -0.92, z: 1.55, front: true, left: false },
    { id: 'RL', x: 0.92, z: -1.45, front: false, left: true },
    { id: 'RR', x: -0.92, z: -1.45, front: false, left: false },
  ] as WheelConfig[],
  wheelBase: 3.0,
  trackWidth: 1.84,

  suspension: {
    /** height of the suspension top mount in the body frame */
    anchorY: 0.05,
    /** fully extended length from mount to wheel centre */
    restLength: 0.65,
    stiffness: 22000,
    bumpDamping: 2700,
    reboundDamping: 3800,
    /** below this length the bump stop engages */
    bumpStopLength: 0.06,
    bumpStopStiffness: 150000,
    maxForce: 70000,
    /** longitudinal ray offsets (× wheel radius) approximating the round tyre */
    rayOffsets: [-0.7, -0.35, 0, 0.35, 0.7],
  },

  antiRoll: { front: 9000, rear: 6000 },

  steering: {
    maxAngle: 0.62,
    /** max angle at high speed */
    highSpeedAngle: 0.17,
    /** speed (m/s) at which the high-speed limit applies */
    highSpeed: 30,
    rate: 2.2,
    returnRate: 3.6,
  },

  tire: {
    /** grip multiplier on top of the surface friction coefficient */
    grip: 1.0,
    /** extra friction of the fitted tyre on grass, dirt, rock, mud, wood (set per truck) */
    bonus: [0, 0, 0, 0, 0],
    tread: 'all' as TyreKind,
    /** Pacejka-style lateral curve: F = mu·N·sin(C·atan(B·α)) */
    B: 9,
    C: 1.35,
    rollingResistance: 0.018,
    /** sliding/spinning friction as a fraction of peak grip */
    kineticFriction: 0.9,
    /** lateral grip that always remains while the tyre spins / locks */
    minLateralWhileSlipping: 0.42,
    /** lateral grip multiplier on the rear axle with the handbrake on */
    handbrakeLateral: 0.5,
  },

  brakes: {
    /** max brake force per wheel at the contact patch */
    front: 7500,
    rear: 5000,
    handbrake: 9000,
    /** below this speed (m/s) with no throttle the hill-hold latches the brakes */
    holdSpeed: 1.2,
  },

  engine: {
    idleRpm: 800,
    redlineRpm: 4500,
    limiterRpm: 4700,
    /** torque converter stall speed */
    stallRpm: 1900,
    /** extra torque multiplication at full converter slip */
    converterMultiplication: 0.55,
    /** [rpm, N·m] */
    torqueCurve: BASE_TORQUE_CURVE.map((p) => [...p]) as [number, number][],
    /** friction / compression braking torque at redline */
    engineBrakeTorque: 115,
    responsiveness: 5,
    /** how quickly torque builds when the throttle opens (1/s) – boost, intake and driveline wind-up */
    torqueRise: 3.2,
    /** crank + flywheel + converter inertia (kg·m²), reflected to the wheels through the gearing */
    inertia: 0.32,
  },

  transmission: {
    reverse: 6.2,
    /** short truck gearing: about 26, 47, 75 km/h at the limiter in 1st, 2nd, 3rd */
    ratios: [0, 7.0, 3.9, 2.45, 1.65, 1.2],
    finalDrive: BASE_FINAL_DRIVE,
    /** governed top speed */
    topSpeedKmh: 55,
    lowRange: 2.72,
    efficiency: 0.88,
    shiftTime: 0.55,
    /** manual: lever travel with the clutch open, then the time the clutch takes to bite */
    manualShiftTime: 0.4,
    clutchTime: 0.45,
    shiftCooldown: 1.2,
    /** upshift rpm at zero / full throttle */
    upshift: [1950, 3600],
    /** must stay well below the rpm right after an upshift (≈ 0.56 × upshift for 1→2) */
    downshift: [1000, 1550],
    /** electronic limiter in reverse (≈ 14 km/h) */
    reverseLimiterRpm: 2250,
    /** LOW range is a crawler range: the gearbox holds 1st–2nd (≈ 17 km/h max) */
    lowRangeMaxGear: 2,
  },

  /**
   * How briskly a heavy truck gathers speed (m/s² at full throttle, per gear).
   * Only the part of the drive force that would accelerate it harder than this
   * is held back: hills, mud and obstacles always get the force they need.
   */
  launch: {
    perGear: [0, 0.62, 0.52, 0.42, 0.34, 0.28],
    reverse: 0.5,
    lowRange: 0.75,
    /** engine tune of the fitted truck */
    scale: 1,
    /** extra force (m/s²) that builds up when the truck is stuck against something */
    stuckPush: 2.2,
    /**
     * On a climb the truck gathers speed more slowly: the launch rate is cut by this
     * much per unit of uphill slope (sine), down to `climbMin` of it.
     */
    climbCut: 2.4,
    climbMin: 0.25,
    /**
     * Engine power that reaches the tyres (kW, × the truck's engine tune). Pulling
     * force can never exceed power ÷ speed, so a truck crawls up a steep hill or over
     * rocks slowly instead of charging up at speed. Below `powerMinSpeed` (m/s) the
     * full force stays available, so it can still start off on any slope.
     */
    powerKW: 58,
    powerMinSpeed: 2.5,
  },

  /**
   * Downhill control. With the foot off the gas on a descent the brakes hold the
   * truck near a walking-to-trail pace, and the brakes always step in above the
   * governed speed, so a long hill can never run away with the truck.
   */
  descent: {
    /** nose-down slope (sine) where the assist starts: ≈ 3° */
    minSlope: 0.05,
    /** coasting speed it holds (km/h) in HIGH and LOW range, and in reverse */
    coastKmh: 20,
    coastLowKmh: 8,
    coastReverseKmh: 7,
    /** km/h over the target for full assist braking, and the strongest it brakes (0..1) */
    band: 10,
    maxBrake: 0.65,
    /** km/h over the governed top speed (or the range / reverse limit) before the brakes catch it */
    overspeed: 3,
    lowMaxKmh: 22,
    reverseMaxKmh: 16,
    /**
     * Steep descents, gas held or not: the speed is capped by how steep it is. From
     * `steepFrom` (sine, ≈ 3°) the cap falls from the top speed to `steepKmh` at
     * `steepFull` (≈ 16°) and steeper (`steepLowKmh` in LOW range). Coasting, the brakes
     * hold `coastSteepKmh` on the steepest parts instead of `coastKmh`.
     */
    steepFrom: 0.05,
    steepFull: 0.28,
    steepKmh: 20,
    steepLowKmh: 10,
    coastSteepKmh: 12,
    /**
     * Crest ahead: the ground is read `near` and `far` m ahead; where it falls away
     * (the trail tops out and drops) the speed is held to what stays on the ground over
     * a top that curves away over about `radius` m (× `margin`), never below `minKmh`.
     * `minDrop`: smaller changes of grade are ignored. Only off the gas: with the gas held
     * the speed is kept and the truck is pressed onto the top instead, by up to `maxPress`
     * × gravity, as much as it takes to keep the wheels on the ground.
     */
    crest: { near: 7, far: 16, radius: 11, margin: 0.85, minDrop: 0.12, minKmh: 14, maxPress: 1.2 },
    /**
     * Over a crest at speed (at most one wheel on the ground, faster than `minSpeed`
     * m/s) the truck is pulled down `extraG` × gravity harder, so it comes back down
     * quickly instead of sailing through the air.
     */
    antiFloat: { extraG: 0.5, minSpeed: 4 },
  },

  /** Accelerator pedal: how fast it can travel (1/s). A key press sinks the pedal progressively. */
  pedal: { rise: 0.4, fall: 3.5, bite: 0.08 },

  /** Traction control: integral throttle trim that holds wheelspin near slipThreshold. */
  tractionControl: { enabled: true, slipThreshold: 0.12, dropRate: 4, recoverRate: 1.6, minThrottle: 0.15 },

  aero: { airDensity: 1.2, dragArea: 1.45 },

  fuel: {
    capacity: 80,
    /** brake-specific fuel consumption, g/kWh (turbo-diesel) */
    bsfc: 230,
    density: 0.84,
    idleLitresPerHour: 1.2,
    /** gameplay acceleration so the gauge visibly moves */
    gameplayMultiplier: 4,
    refuelRate: 6,
    stationRadius: 7,
  },

  /** Tyre pressure (psi): airing down adds grip off-road but costs rolling resistance. */
  tirePressure: {
    min: 8,
    max: 36,
    default: 30,
    deflateRate: 7,
    inflateRate: 3,
  },

  /**
   * Body damage from violent impacts: a sudden change of chassis velocity
   * within one physics step (≈ g-force of a crash or a hard landing).
   */
  damage: {
    /** velocity change per step (m/s) that counts as an impact (≈ 7 g at 60 Hz) */
    impactDv: 1.8,
    /** damage per m/s of velocity change above the threshold */
    perDv: 0.03,
    /** engine power lost at 100 % damage */
    powerLoss: 0.45,
    repairRate: 0.08,
  },

  /** Front and rear winches (≈ 10 000 lb class). */
  winch: {
    /** fairlead position in the body frame (set per truck) */
    point: { x: 0, y: 0.32, z: 2.9 },
    rear: { x: 0, y: 0.32, z: -2.9 },
    maxForce: 45000,
    maxLength: 35,
    reelSpeed: 0.75,
    payoutSpeed: 1.5,
    stiffness: 60000,
    damping: 9000,
  },

  chassis: {
    friction: 0.6,
    restitution: 0.05,
    linearDamping: 0.02,
    angularDamping: 0.7,
  },
}

export type VehicleConfig = typeof VEHICLE
