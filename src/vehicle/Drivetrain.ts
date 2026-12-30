import { VEHICLE } from './vehicleConfig'

const RAD_TO_RPM = 60 / (2 * Math.PI)
const RPM_TO_RAD = 1 / RAD_TO_RPM

const E = VEHICLE.engine
const T = VEHICLE.transmission
const F = VEHICLE.fuel

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

export function engineTorqueAt(rpm: number): number {
  const c = E.torqueCurve
  if (rpm <= c[0][0]) return c[0][1]
  for (let i = 1; i < c.length; i++) {
    if (rpm <= c[i][0]) {
      const t = (rpm - c[i - 1][0]) / (c[i][0] - c[i - 1][0])
      return lerp(c[i - 1][1], c[i][1], t)
    }
  }
  return c[c.length - 1][1]
}

/** Positions of the automatic selector. 2 and 1 hold the box in the low gears. */
export type Selector = 'P' | 'R' | 'N' | 'D' | '2' | '1'
export const SELECTORS: Selector[] = ['P', 'R', 'N', 'D', '2', '1']
/** Why a shift was refused: rolling the wrong way / too fast, or it would over-rev the engine. */
export type ShiftResult = 'ok' | 'moving' | 'overrev'

/**
 * Engine + torque converter + 5-speed automatic + 2-speed transfer case.
 * Produces the total drive torque at the wheels from throttle and wheel speed.
 */
export class Drivetrain {
  /** -1 = reverse, 0 = neutral, 1..5 forward */
  gear = 1
  /** manual gearbox: no automatic shifting, dry clutch instead of a torque converter */
  manual = false
  /** automatic selector position */
  selector: Selector = 'D'
  /** manual clutch: 0 = open, 1 = fully engaged */
  clutch = 1
  /** manual shift light: 1 = shift up, -1 = shift down */
  hint: -1 | 0 | 1 = 0
  private groundOmega = 0
  private low = false
  rpm = E.idleRpm
  /** ignition: set every step from the game's START / STOP state */
  engineOn = true
  /** rolling down a hill: the automatic holds its gear when coasting, for engine braking */
  descending = false
  fuel: number = F.capacity
  shifting = false
  engineTorque = 0
  load = 0
  /** current consumption, litres per hour */
  fuelRate = 0
  private shiftTimer = 0
  private pendingGear = 1
  private cooldown = 0

  reset(fullTank: boolean) {
    this.gear = 1
    this.pendingGear = 1
    this.selector = 'D'
    this.clutch = 1
    this.hint = 0
    this.rpm = E.idleRpm
    this.shiftTimer = 0
    this.cooldown = 0
    this.shifting = false
    this.engineTorque = 0
    if (fullTank) this.fuel = F.capacity
  }

  ratio(gear: number, lowRange: boolean): number {
    const g = gear === -1 ? T.reverse : T.ratios[gear]
    return g * T.finalDrive * (lowRange ? T.lowRange : 1)
  }

  get gearLabel(): string {
    if (this.manual) return this.gear === -1 ? 'R' : this.gear === 0 ? 'N' : String(this.gear)
    if (this.selector === 'D') return `D${Math.max(1, this.gear)}`
    return this.selector
  }

  /** Where the gear lever sits (the gear being shifted into counts). */
  get leverGear(): number {
    return this.shifting ? this.pendingGear : this.gear
  }

  get maxGear() {
    return T.ratios.length - 1
  }

  get inPark(): boolean {
    return !this.manual && this.selector === 'P'
  }

  /** Switch between the two gearboxes, keeping the direction that is engaged. */
  setManual(on: boolean) {
    if (on === this.manual) return
    this.manual = on
    this.clutch = 1
    this.hint = 0
    this.selector = this.gear === -1 ? 'R' : this.gear === 0 ? 'N' : 'D'
  }

  /** Automatic selector. Refuses anything that would wreck a real gearbox. */
  select(sel: Selector): ShiftResult {
    const v = this.groundOmega * VEHICLE.wheelRadius
    if (sel === 'P' && Math.abs(v) > 1) return 'moving'
    if (sel === 'R' && v > 2) return 'moving'
    if ((sel === 'D' || sel === '2' || sel === '1') && v < -7) return 'moving'
    this.selector = sel
    if (sel === 'P' || sel === 'N' || sel === 'R') {
      this.gear = this.pendingGear = sel === 'R' ? -1 : 0
      this.shifting = false
    } else if (this.gear <= 0) {
      this.gear = this.pendingGear = 1
      this.shifting = false
    }
    return 'ok'
  }

  /** Manual lever: R (-1), N (0) or 1–5. */
  shiftManual(target: number): ShiftResult {
    const g = Math.max(-1, Math.min(this.maxGear, Math.round(target)))
    if (g === this.leverGear) return 'ok'
    const v = this.groundOmega * VEHICLE.wheelRadius
    if (g === -1 && v > 1.5) return 'moving'
    if (g > 0 && v < -7) return 'moving'
    if (g > 0 && Math.abs(this.groundOmega) * this.ratio(g, this.low) * RAD_TO_RPM > E.limiterRpm + 250) return 'overrev'
    this.clutch = 0
    if (g <= 0 || this.gear <= 0) {
      // into / out of reverse and neutral: no synchroniser to wait for
      this.gear = this.pendingGear = g
      this.shifting = false
      return 'ok'
    }
    this.beginShift(g)
    return 'ok'
  }

  /** Driver selects drive direction (only called when nearly stopped). */
  selectDirection(reverse: boolean) {
    if (this.inPark) return
    const g = reverse ? -1 : 1
    if (this.gear === g || (!reverse && this.gear > 0)) return
    this.gear = g
    this.pendingGear = g
    this.selector = reverse ? 'R' : 'D'
    this.shiftTimer = 0
    this.shifting = false
  }

  /**
   * @param wheelOmega average angular velocity of the driven wheels (rad/s, + = forward)
   * @param groundOmega wheel speed implied by the vehicle's ground speed – used for shift
   *   decisions so wheelspin doesn't make the gearbox hunt
   * @returns total torque at the driven wheels (N·m, + = forward)
   */
  update(dt: number, throttleIn: number, wheelOmega: number, groundOmega: number, lowRange: boolean): number {
    // a switched-off engine behaves like one out of fuel: no power, revs fall to zero
    const outOfFuel = this.fuel <= 0 || !this.engineOn
    this.groundOmega = groundOmega
    this.low = lowRange
    // the clutch bites gradually after every manual shift
    if (this.manual) {
      // the clutch bites faster in the crawling gears (1st, reverse) and in LOW range
      const bite = T.clutchTime * (this.gear === 1 || this.gear === -1 ? 0.55 : 1) * (lowRange ? 0.7 : 1)
      this.clutch = this.shifting ? 0 : Math.min(1, this.clutch + dt / bite)
    }
    // speed governor: fades the throttle out over the last 10 km/h
    const kmh = Math.abs(groundOmega) * VEHICLE.wheelRadius * 3.6
    const throttle = outOfFuel ? 0 : throttleIn * clamp((T.topSpeedKmh - kmh) / 10, 0, 1)
    const dir = this.gear === -1 ? -1 : 1
    const ratio = this.ratio(this.gear, lowRange)

    // engine speed implied by the wheels (turbine side of the torque converter)
    const turbineRpm = Math.max(0, wheelOmega * dir) * ratio * RAD_TO_RPM
    // the converter lets the engine run above the turbine speed, up to stall
    // (in neutral the engine revs freely)
    const freeRpm = E.idleRpm + throttle * ((this.gear === 0 ? E.redlineRpm : E.stallRpm) - E.idleRpm)
    // during a shift between forward gears the revs move across to the new gear (they fall
    // on an upshift, rise on a downshift) with the power off, as in a real gearbox – instead
    // of staying up in the old gear and sliding down only after the new one engages
    const across = this.shifting && this.gear >= 1 && this.pendingGear >= 1
    const engineRpm = across ? Math.max(0, wheelOmega) * this.ratio(this.pendingGear, lowRange) * RAD_TO_RPM : turbineRpm
    const revs = across ? E.idleRpm + throttle * 0.15 * (E.stallRpm - E.idleRpm) : freeRpm
    const targetRpm = outOfFuel ? Math.max(0, engineRpm) : Math.max(engineRpm, revs)
    this.rpm += (targetRpm - this.rpm) * (1 - Math.exp(-dt * E.responsiveness))
    this.rpm = clamp(this.rpm, outOfFuel ? 0 : E.idleRpm * 0.9, E.limiterRpm + 150)

    const converterSlip = this.rpm > 1 ? clamp(1 - turbineRpm / this.rpm, 0, 1) : 0
    // a slipping dry clutch multiplies far less than a torque converter
    const multiplication = 1 + E.converterMultiplication * (this.manual ? 0.35 : 1) * converterSlip

    let torque = engineTorqueAt(this.rpm) * throttle
    if (this.rpm >= E.limiterRpm) torque = 0
    if (this.gear === -1 && this.rpm >= T.reverseLimiterRpm) torque = 0
    if (this.manual) {
      torque *= this.clutch
      // too high a gear for the speed: the engine lugs instead of pulling
      if (this.gear >= 2) torque *= clamp(turbineRpm / (E.idleRpm + 150), this.gear === 2 ? 0.65 : 0.35, 1)
      this.hint = this.shifting || this.gear < 1 ? 0
        : this.rpm > 3300 && this.gear < this.maxGear ? 1
        : turbineRpm < 1050 && this.gear > 1 ? -1 : 0
    } else if (this.shifting) torque *= 0.15
    // torque builds up gradually and drops away quickly
    this.engineTorque += (torque - this.engineTorque) * (1 - Math.exp(-dt * (torque > this.engineTorque ? E.torqueRise : 14)))
    torque = this.engineTorque
    this.load = throttle

    let wheelTorque = torque * multiplication * ratio * T.efficiency * dir

    // engine braking when coasting in gear (wheels drive the engine)
    if (throttle < 0.05 && turbineRpm > E.idleRpm + 100) {
      const brake = E.engineBrakeTorque * (this.manual ? 1.3 * this.clutch : 1) * clamp(turbineRpm / E.redlineRpm, 0.2, 1.2)
      wheelTorque -= dir * brake * ratio * T.efficiency
    }

    // fuel: power × BSFC
    const powerKW = (Math.max(0, torque) * this.rpm * RPM_TO_RAD) / 1000
    const litresPerSecond = (powerKW * F.bsfc) / 3600 / 1000 / F.density + (outOfFuel ? 0 : F.idleLitresPerHour / 3600)
    this.fuel = Math.max(0, this.fuel - litresPerSecond * F.gameplayMultiplier * dt)
    this.fuelRate += (litresPerSecond * 3600 - this.fuelRate) * Math.min(1, dt * 3)

    this.autoShift(dt, throttle, groundOmega, lowRange)
    return wheelTorque
  }

  private autoShift(dt: number, throttle: number, groundOmega: number, lowRange: boolean) {
    this.cooldown = Math.max(0, this.cooldown - dt)
    if (this.shifting) {
      this.shiftTimer -= dt
      if (this.shiftTimer <= 0) {
        this.gear = this.pendingGear
        this.shifting = false
        this.cooldown = T.shiftCooldown
      }
      return
    }
    if (this.manual || this.gear < 1 || this.cooldown > 0) return
    const rpmIn = (g: number) => Math.max(0, groundOmega) * this.ratio(g, lowRange) * RAD_TO_RPM
    const up = lerp(T.upshift[0], T.upshift[1], throttle)
    const down = lerp(T.downshift[0], T.downshift[1], throttle)
    const limit = this.selector === '1' ? 1 : this.selector === '2' ? 2 : this.maxGear
    const maxGear = Math.min(limit, lowRange ? T.lowRangeMaxGear : this.maxGear)
    if (this.gear > maxGear) {
      // come down to the selected gear, but never past what the engine can rev
      if (rpmIn(maxGear) < E.limiterRpm) this.beginShift(maxGear)
      else if (rpmIn(this.gear - 1) < E.limiterRpm) this.beginShift(this.gear - 1)
      return
    }
    // in LOW range hold the gear while coasting for engine-braked descents
    // (in HIGH range too when rolling down a hill)
    const holdForDescent = (lowRange || this.descending) && throttle < 0.1 && this.rpm < E.redlineRpm
    if (this.gear < maxGear && rpmIn(this.gear) > up && !holdForDescent) this.beginShift(this.gear + 1)
    else if (this.gear > 1 && rpmIn(this.gear) < down && rpmIn(this.gear - 1) < up * 0.85) this.beginShift(this.gear - 1)
  }

  private beginShift(gear: number) {
    this.pendingGear = gear
    this.shifting = true
    this.shiftTimer = this.manual ? T.manualShiftTime : T.shiftTime
  }
}
