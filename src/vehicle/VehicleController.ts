import { Quaternion, Vector3 } from 'three'
import type * as RAPIER from '@dimforge/rapier3d-compat'
import { MAX_MODE, VEHICLE } from './vehicleConfig'
import { Drivetrain } from './Drivetrain'
import { castSuspension, suspensionForce } from './Suspension'
import {
  createContact, freeRollingForce, isLocking, lateralForce, prepareContact, slideAmount, spinAirborneWheel,
} from './WheelPhysics'
import { createWheelState, resetWheelState, type WheelState } from './wheelState'
import { driveInput } from '../game/input'
import { audioEvents, sessionRules, telemetry, touchInput, vehicleCommands, winch } from '../game/runtime'
import { findAnchors } from './winchAnchors'
import { useGameStore } from '../game/store'
import { getWorld } from '../environment/worldState'
import { sampleHeight } from '../environment/terrainGenerator'
import { GRAVITY } from '../physics/constants'
import type { RapierModule } from '../physics/rapierTypes'

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const approach = (v: number, target: number, step: number) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step))

const ST = VEHICLE.steering
const BR = VEHICLE.brakes

/**
 * Four-wheel raycast vehicle running inside Rapier's fixed timestep.
 * Every step: read driver input → steer → suspension rays → spring/damper
 * forces → drivetrain torque → tyre friction → impulses on the chassis.
 */
export class VehicleController {
  readonly wheels: WheelState[] = VEHICLE.wheels.map(createWheelState)
  private readonly rearWheels = this.wheels.filter((w) => !w.cfg.front)
  private readonly contacts = this.wheels.map(createContact)
  /** shared extra spin of the driven wheels (rad/s) – non-zero while they spin faster than the ground */
  private groupSpin = 0
  readonly drivetrain = new Drivetrain()

  steer = 0
  throttle = 0
  brake = 0
  handbrake = false
  private tcs = 1
  private holding = true
  private flippedTime = 0
  private outOfFuelNotified = false
  private engineHint = 0
  private ray: RAPIER.Ray
  private filterFlags: number

  // scratch vectors (no allocations in the hot loop)
  private pos = new Vector3()
  private quat = new Quaternion()
  private up = new Vector3()
  private down = new Vector3()
  private fwd = new Vector3()
  private left = new Vector3()
  private vel = new Vector3()
  private anchor = new Vector3()
  private wheelFwd = new Vector3()
  private cv = new Vector3()
  private impulse = new Vector3()
  private point = new Vector3()
  private gravity = new Vector3(...GRAVITY)
  private prevVel = new Vector3()
  private hook = new Vector3()
  private winchScan = 0
  private contactScan = 0
  private hasPrevVel = false
  /** integral term of the auto throttle */
  private cruiseI = 0
  /** standing still on the brakes: position and heading are held exactly (static friction) */
  parked = false
  private parkTime = 0
  private parkAt = new Vector3()
  private parkFwd = new Vector3()
  private com = new Vector3()
  private hbDrag = 0
  private slope = 0
  /** foot-off-the-gas descent control and the over-speed brakes are acting */
  private descentBrake = 0
  /** how steeply the truck points down the way it is going (sine), smoothed over bumps */
  private downhillSmooth = 0
  /** tyre grip multiplier of MAX mode this step (1 = off) */
  private gripBoost = 1
  /** speed (km/h) that keeps the truck on its wheels over the crest ahead */
  private crestLimit = 300
  /** how sharply the ground ahead falls away (change of grade), 0 = no crest */
  private crestDrop = 0
  private stuckTime = 0
  private push = 0
  private gearHint = 0

  constructor(rapier: RapierModule) {
    this.ray = new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 })
    this.filterFlags = rapier.QueryFilterFlags.EXCLUDE_SENSORS
  }

  step(world: RAPIER.World, body: RAPIER.RigidBody, dt: number) {
    const R = VEHICLE.wheelRadius
    const store = useGameStore.getState()
    const playing = store.phase === 'playing'
    const { lowRange, maxMode } = store
    const fourWD = store.fourWD || maxMode

    if (vehicleCommands.placeAt) {
      const p = vehicleCommands.placeAt
      vehicleCommands.placeAt = null
      vehicleCommands.recover = false
      if (p.refuel) {
        this.drivetrain.reset(true)
        telemetry.odometer = 0
        telemetry.damage = 0
      }
      this.placeOnGround(world, body, p.x, p.z, p.yaw)
    } else if (vehicleCommands.restart) {
      vehicleCommands.restart = false
      vehicleCommands.recover = false
      this.restart(body)
    } else if (vehicleCommands.recover) {
      vehicleCommands.recover = false
      this.recover(world, body)
    }

    // ---- chassis state -------------------------------------------------------
    const t = body.translation()
    const r = body.rotation()
    this.pos.set(t.x, t.y, t.z)
    this.quat.set(r.x, r.y, r.z, r.w)
    this.up.set(0, 1, 0).applyQuaternion(this.quat)
    this.down.copy(this.up).negate()
    this.fwd.set(0, 0, 1).applyQuaternion(this.quat)
    this.left.set(1, 0, 0).applyQuaternion(this.quat)
    const lv = body.linvel()
    this.vel.set(lv.x, lv.y, lv.z)
    const speed = this.vel.dot(this.fwd)
    const mass = body.mass()

    if (this.pos.y < -80) this.recover(world, body)
    this.updateImpacts(world, body, dt)
    if (!sessionRules.damage) telemetry.damage = 0

    this.updateDriver(dt, playing, speed)
    this.updateSteering(dt, speed)
    this.updateTirePressure(dt, playing)

    // ---- suspension ----------------------------------------------------------
    for (const w of this.wheels) {
      this.anchor.copy(w.anchorLocal).applyQuaternion(this.quat).add(this.pos)
      this.steeredForward(w.steerAngle, this.wheelFwd)
      castSuspension(world, this.ray, body, this.filterFlags, w, this.anchor, this.down, this.wheelFwd, dt)
      w.force = suspensionForce(w, dt)
      if (w.grounded) {
        const hit = (w.prevLength - w.length) / dt
        if (hit > audioEvents.bump) {
          audioEvents.bump = hit
          audioEvents.bumpSide = w.cfg.left ? -1 : 1
        }
      }
    }
    this.applyAntiRoll(0, 1, VEHICLE.antiRoll.front)
    this.applyAntiRoll(2, 3, VEHICLE.antiRoll.rear)

    // MAX mode: press the truck onto the ground it stands on (along its own down axis, so
    // nothing pulls it back down the slope): more weight on the tyres, nose kept down
    let onGround = 0
    for (const w of this.wheels) if (w.grounded) onGround++
    if (maxMode && onGround >= 2) {
      this.impulse.copy(this.down).multiplyScalar(mass * -this.gravity.y * MAX_MODE.press * (onGround / 4) * dt)
      body.applyImpulse(this.impulse, true)
    }
    // over a crest faster than gravity alone keeps the wheels down: the truck is pressed onto
    // the top (the extra pull a curve of that shape needs at this speed), so it follows the
    // ground at full speed instead of taking off
    const CR = VEHICLE.descent.crest
    if (playing && onGround >= 2 && this.crestDrop > CR.minDrop) {
      const g = -this.gravity.y
      const extra = Math.min(g * CR.maxPress, (speed * speed * this.crestDrop) / CR.radius - g)
      if (extra > 0) {
        this.impulse.copy(this.down).multiplyScalar(mass * extra * dt)
        body.applyImpulse(this.impulse, true)
      }
    }
    // anti-float: off a crest at speed the truck is pulled back to the ground harder
    const AF = VEHICLE.descent.antiFloat
    if (playing && onGround <= 1 && Math.abs(speed) > AF.minSpeed) {
      this.impulse.set(0, this.gravity.y * AF.extraG * mass * dt, 0)
      body.applyImpulse(this.impulse, true)
    }
    const kmh = Math.abs(speed) * 3.6
    const maxGrip = (this.gripBoost = maxMode
      ? MAX_MODE.grip + (MAX_MODE.gripFast - MAX_MODE.grip) * clamp((kmh - MAX_MODE.fastFromKmh) / (MAX_MODE.fastToKmh - MAX_MODE.fastFromKmh), 0, 1)
      : 1)

    this.updatePark(body, dt, mass)

    // ---- drivetrain ------------------------------------------------------------
    const driven = fourWD ? this.wheels : this.rearWheels
    let omegaSum = 0
    for (const w of driven) omegaSum += w.omega
    const power = 1 - telemetry.damage * VEHICLE.damage.powerLoss
    const engineTorque = this.drivetrain.update(dt, this.throttle * this.tcs * power, omegaSum / driven.length, speed / R, lowRange) * (maxMode ? MAX_MODE.torque : 1)
    const wheelTorque = this.limitLaunch(dt, engineTorque, speed, mass, lowRange, maxMode ? MAX_MODE.power : 1)
    const ratio = this.drivetrain.ratio(this.drivetrain.gear, lowRange)
    // locked differentials: all driven wheels turn together, so tyres + engine
    // (reflected through the gearing) spin up as one rotating body
    const groupInertia =
      VEHICLE.wheelInertia * driven.length + VEHICLE.engine.inertia * ratio * ratio * VEHICLE.transmission.efficiency

    // ---- tyres, phase 1: contact data --------------------------------------------
    let grounded = 0
    for (let i = 0; i < this.wheels.length; i++) {
      const w = this.wheels[i]
      w.driveTorque = 0
      if (!w.grounded) continue
      grounded++
      const v = body.velocityAtPoint(w.contactPoint)
      this.cv.set(v.x, v.y, v.z)
      this.steeredForward(w.steerAngle, this.wheelFwd)
      const c = this.contacts[i]
      const baseBrake = w.cfg.front ? BR.front : BR.rear
      let brakeForce = this.brake * baseBrake
      // descent / over-speed brakes: ABS-limited just below the tyre's grip so the wheel keeps turning
      if (this.descentBrake > 0.01) brakeForce = Math.max(brakeForce, Math.min(this.descentBrake * baseBrake, w.surfaceMu * VEHICLE.tire.grip * w.force * 0.85))
      prepareContact(w, this.cv, this.wheelFwd, { dt, mass, brakeForce, handbrake: this.handbrake, gravity: this.gravity }, c)
      if (maxGrip !== 1) {
        c.maxF *= maxGrip
        c.kinetic *= maxGrip
      }
      w.locked = isLocking(c, this.handbrake) && (!driven.includes(w) || this.throttle < 0.05 || (this.handbrake && c.rear))
    }

    // ---- tyres, phase 2: share drive torque through the locked differentials -----
    let sumMax = 0
    let sumKinetic = 0
    let sumResist = 0
    let sumBrake = 0
    let gripping = 0
    for (let i = 0; i < this.wheels.length; i++) {
      const w = this.wheels[i]
      const c = this.contacts[i]
      if (!w.grounded) continue
      if (!driven.includes(w) || w.locked) {
        freeRollingForce(c, w.locked)
        continue
      }
      sumMax += c.maxF
      sumKinetic += c.kinetic
      sumResist += c.resist
      sumBrake += c.brakeCap
      gripping++
    }
    if (gripping > 0 && sumMax > 1) {
      const totalDrive = wheelTorque / R
      if (Math.abs(this.groupSpin) > 0.05) {
        // wheelspin: every driven tyre pushes with sliding friction in the spin direction;
        // the spin itself follows the torque balance on the driveline
        const s = Math.sign(this.groupSpin)
        for (let i = 0; i < this.wheels.length; i++) {
          const w = this.wheels[i]
          if (w.grounded && !w.locked && driven.includes(w)) this.contacts[i].long = s * this.contacts[i].kinetic
        }
        const net = wheelTorque - s * (sumKinetic + sumBrake) * R
        const next = this.groupSpin + (net / groupInertia) * dt
        this.groupSpin = Math.sign(next) === s ? next : 0 // spin decayed: tyres grip again
      } else {
        const want = totalDrive + sumResist
        const fits = Math.abs(want) <= sumMax
        for (let i = 0; i < this.wheels.length; i++) {
          const w = this.wheels[i]
          if (!w.grounded || w.locked || !driven.includes(w)) continue
          const c = this.contacts[i]
          // a locked diff feeds torque to the tyres that have grip
          c.long = fits ? want * (c.maxF / sumMax) : Math.sign(want) * c.maxF
        }
        if (!fits && Math.abs(totalDrive) > Math.abs(sumResist)) {
          // more drive than the tyres can hold: the driveline starts to spin up
          this.groupSpin = Math.sign(totalDrive) * (((Math.abs(want) - sumMax) * R) / groupInertia) * dt
        }
      }
      this.groupSpin = clamp(this.groupSpin, -90, 90)
    } else {
      this.groupSpin = 0
    }
    const slipRatio = (Math.abs(this.groupSpin) * R) / Math.max(Math.abs(speed), 1.5)

    // ---- tyres, phase 3: lateral grip, impulses, wheel speeds --------------------
    let slip = 0
    let groundedOmega = 0
    for (let i = 0; i < this.wheels.length; i++) {
      const w = this.wheels[i]
      const c = this.contacts[i]
      const isDriven = driven.includes(w)
      if (!w.grounded) {
        w.driveTorque = gripping === 0 && isDriven ? wheelTorque / driven.length : 0
        spinAirborneWheel(w, dt, this.brake > 0.1 || (this.handbrake && !w.cfg.front), groupInertia / driven.length)
        continue
      }
      this.anchor.copy(w.anchorLocal).applyQuaternion(this.quat).add(this.pos)
      // suspension force along the chassis up axis, through the mount
      this.impulse.copy(this.up).multiplyScalar(w.force * dt)
      body.applyImpulseAtPoint(this.impulse, this.anchor, true)

      if (this.parked) {
        // updatePark already holds the truck: no tyre forces, so nothing can creep
        w.spinExtra = w.driveTorque = w.omega = w.slip = 0
        continue
      }
      const alpha = lateralForce(c, dt, this.handbrake)
      // tyre forces act between contact patch and hub (limits unrealistic roll-over torque)
      this.point.copy(w.contactPoint).lerp(this.anchor.addScaledVector(this.down, w.length), 0.6)
      this.impulse.copy(c.forward).multiplyScalar(c.long * dt).addScaledVector(c.side, c.lat * dt)
      body.applyImpulseAtPoint(this.impulse, this.point, true)

      w.spinExtra = isDriven && !w.locked ? this.groupSpin : 0
      w.driveTorque = isDriven && !w.locked ? c.long * R : 0
      w.omega = w.locked ? 0 : c.vLong / R + w.spinExtra
      if (isDriven && !w.locked) groundedOmega = w.omega
      w.slip = slideAmount(c, alpha, w.spinExtra, w.locked)
      slip = Math.max(slip, w.slip)
    }
    // airborne driven wheels turn with the grounded ones (locked differentials)
    if (this.parked) this.groupSpin = 0
    if (gripping > 0) for (const w of driven) if (!w.grounded) w.omega = groundedOmega
    for (const w of this.wheels) w.spinAngle = (w.spinAngle + w.omega * dt) % (Math.PI * 2)

    // ---- traction control ---------------------------------------------------
    // integral controller: trims the throttle until wheelspin settles near the
    // target slip ratio (peak tyre grip), then gives throttle back
    const TC = VEHICLE.tractionControl
    if (TC.enabled && this.throttle > 0.05 && gripping > 0) {
      // LOW range and mud need wheelspin to clear the tread, so traction control backs right off
      const loose = lowRange ? 5 : 1 + 4 * telemetry.surface.mud
      const err = slipRatio - TC.slipThreshold * loose
      const rate = err > 0 ? -Math.min(err, 1.5) * TC.dropRate : TC.recoverRate
      this.tcs = clamp(this.tcs + rate * dt, TC.minThrottle, 1)
    } else {
      this.tcs = approach(this.tcs, 1, dt * 3)
    }

    this.updateWinch(body, dt, playing)

    // ---- aerodynamic drag ------------------------------------------------------
    const A = VEHICLE.aero
    const vMag = this.vel.length()
    if (vMag > 0.1) {
      const drag = 0.5 * A.airDensity * A.dragArea * vMag * vMag
      this.impulse.copy(this.vel).multiplyScalar((-drag / vMag) * dt)
      body.applyImpulse(this.impulse, true)
    }

    this.updateFuelAndTelemetry(dt, speed, grounded, slip)
  }

  // -------------------------------------------------------------------------

  /**
   * Keeps the truck's acceleration to that of a heavy 4x4. The allowed drive
   * force is slope + rolling drag + mass × launch rate, so climbing and pulling
   * power stay untouched; held against a rock it keeps building until it climbs.
   */
  private limitLaunch(dt: number, torque: number, speed: number, mass: number, lowRange: boolean, boost = 1) {
    const gear = this.drivetrain.gear
    const dir = gear === -1 ? -1 : 1
    const L = VEHICLE.launch
    this.slope += (this.fwd.y - this.slope) * Math.min(1, dt * 6)
    const stuck = this.throttle > 0.4 && gear !== 0 && !this.handbrake && Math.abs(speed) < 0.7
    this.stuckTime = stuck ? this.stuckTime + dt : 0
    this.push = this.stuckTime > 1.2 ? Math.min(1, this.push + dt * 0.4) : Math.max(0, this.push - dt * 2.5)
    const drive = torque * dir
    if (drive <= 0 || gear === 0) return torque
    let drag = 0
    for (const w of this.wheels) if (w.grounded) drag += w.surfaceRolling * w.force
    const A = VEHICLE.aero
    drag += 0.5 * A.airDensity * A.dragArea * speed * speed
    // uphill the truck gathers speed slowly (it still gets the force to hold its own on the slope)
    const climb = Math.max(0, this.slope * dir)
    const rate = (gear === -1 ? L.reverse : L.perGear[gear]) * L.scale * (lowRange ? L.lowRange : 1) * clamp(1 - climb * L.climbCut, L.climbMin, 1)
    let force = mass * (rate * this.throttle + L.stuckPush * this.push) + mass * -this.gravity.y * this.slope * dir + drag
    // power limit: pulling force ≤ power ÷ speed (full force when crawling)
    const power = L.powerKW * 1000 * L.scale * boost
    force = Math.min(force, power / Math.max(Math.abs(speed), L.powerMinSpeed))
    return Math.min(drive, Math.max(mass * 0.15, force) * VEHICLE.wheelRadius) * dir
  }

  private steeredForward(angle: number, out: Vector3) {
    return out.copy(this.fwd).multiplyScalar(Math.cos(angle)).addScaledVector(this.left, Math.sin(angle))
  }

  /**
   * Static friction of a braked truck. Once it has come to rest, the tyres hold
   * it at that spot and heading: gravity along the chassis plane is cancelled
   * exactly and any drift is pulled back, while the springs stay free to move
   * (they only push along the chassis up axis). Lets go as soon as the driver
   * drives off, the winch pulls, something shoves the truck, or the slope is
   * steeper than the tyres can hold.
   */
  private updatePark(body: RAPIER.RigidBody, dt: number, mass: number) {
    const footbrake = this.brake > 0.8 || this.drivetrain.inPark
    const want = (footbrake || this.handbrake) && (this.throttle < 0.08 || this.drivetrain.gear === 0) && winch.tension < 1
    let down = 0
    let hold = 0
    for (const w of this.wheels) {
      if (!w.grounded) continue
      down++
      if (footbrake || !w.cfg.front) hold += w.surfaceMu * VEHICLE.tire.grip * this.gripBoost * w.force
    }
    const pull = mass * -this.gravity.y * Math.hypot(this.fwd.y, this.left.y)
    const spin = body.angvel()
    if (!want || down < 3 || pull > hold * 0.95) {
      this.parked = false
      this.parkTime = 0
      return
    }
    const c = body.worldCom()
    this.com.set(c.x, c.y, c.z)
    if (!this.parked) {
      const still = this.vel.length() < 0.25 && Math.hypot(spin.x, spin.y, spin.z) < 0.3
      this.parkTime = still ? this.parkTime + dt : 0
      if (this.parkTime < 0.2) return
      this.parked = true
      this.parkAt.copy(this.com)
      this.parkFwd.copy(this.fwd)
    }
    this.impulse.subVectors(this.com, this.parkAt)
    const dF = this.impulse.dot(this.fwd)
    const dL = this.impulse.dot(this.left)
    const yaw = this.impulse.crossVectors(this.parkFwd, this.fwd).dot(this.up)
    if (Math.abs(dF) > 0.2 || Math.abs(dL) > 0.2 || Math.abs(yaw) > 0.15) {
      this.parked = false // shoved away
      this.parkTime = 0
      return
    }
    const k = 3
    const vF = -dF * k - this.gravity.dot(this.fwd) * dt
    const vL = -dL * k - this.gravity.dot(this.left) * dt
    const vU = this.vel.dot(this.up)
    this.vel.copy(this.fwd).multiplyScalar(vF).addScaledVector(this.left, vL).addScaledVector(this.up, vU)
    body.setLinvel({ x: this.vel.x, y: this.vel.y, z: this.vel.z }, true)
    const turn = -yaw * k - (spin.x * this.up.x + spin.y * this.up.y + spin.z * this.up.z)
    body.setAngvel({ x: spin.x + this.up.x * turn, y: spin.y + this.up.y * turn, z: spin.z + this.up.z * turn }, true)
  }

  /**
   * Reads the ground ahead along the truck's heading. Where it falls away (the trail tops
   * out and drops), the speed that still keeps the wheels on the ground over that top is
   * the crest limit; it drops at once and recovers slowly, so bumps don't pulse the brakes.
   */
  private updateCrest(dt: number) {
    const C = VEHICLE.descent.crest
    const flat = Math.hypot(this.fwd.x, this.fwd.z)
    let want = Infinity
    this.crestDrop = 0
    if (flat > 0.3) {
      const t = getWorld().terrain
      const ux = this.fwd.x / flat
      const uz = this.fwd.z / flat
      const h0 = sampleHeight(t, this.pos.x, this.pos.z)
      const h1 = sampleHeight(t, this.pos.x + ux * C.near, this.pos.z + uz * C.near)
      const h2 = sampleHeight(t, this.pos.x + ux * C.far, this.pos.z + uz * C.far)
      const now = this.fwd.y / flat
      const near = (h1 - h0) / C.near
      const far = (h2 - h1) / (C.far - C.near)
      const drop = Math.max(now, near) - far
      this.crestDrop = drop
      if (drop > C.minDrop) want = Math.max(C.minKmh, 3.6 * Math.sqrt((-this.gravity.y * C.radius) / drop) * C.margin)
    }
    want = Math.min(want, 300)
    this.crestLimit = want < this.crestLimit ? want : this.crestLimit + (want - this.crestLimit) * Math.min(1, dt * 0.8)
  }

  private updateDriver(dt: number, playing: boolean, speed: number) {
    // keyboard (digital) and touch pedals (analog) are merged
    const fwdAmt = playing ? Math.max(driveInput.forward ? 1 : 0, touchInput.throttle) : 0
    const backAmt = playing ? Math.max(driveInput.back ? 1 : 0, touchInput.brake) : 0
    const fwdKey = fwdAmt > 0.05
    const backKey = backAmt > 0.05
    let wantThrottle = 0
    let wantBrake = 0
    const dtn = this.drivetrain
    dtn.setManual(useGameStore.getState().transmission === 'manual')
    if (dtn.manual) {
      // manual gearbox: W is the throttle in any gear (R drives backwards), S is the brake
      wantThrottle = fwdAmt
      wantBrake = backAmt
    } else if (dtn.gear !== -1) {
      if (fwdKey) wantThrottle = fwdAmt
      if (backKey) {
        if (speed > 0.8) wantBrake = backAmt
        else if (!fwdKey && !useGameStore.getState().cruise) dtn.selectDirection(true)
      }
    } else {
      if (backKey) wantThrottle = backAmt
      if (fwdKey) {
        if (speed < -0.8) wantBrake = fwdAmt
        else if (!backKey) dtn.selectDirection(false)
      }
    }
    // auto throttle: PI control of the speed along the selected gear direction.
    // The pedals always win: gas adds to it, the brake suspends it while held.
    const game = useGameStore.getState()
    let cruising = false
    if (game.cruise && playing && dtn.gear !== 0) {
      if (this.handbrake) this.cruiseI = 0
      else if (dtn.manual || dtn.gear === -1 ? wantBrake > 0.05 : backKey) {
        wantThrottle = 0
        wantBrake = Math.max(wantBrake, backAmt)
        this.cruiseI = 0
      } else {
        const err = game.cruiseSpeed / 3.6 - speed * (dtn.gear === -1 ? -1 : 1)
        // low speeds need a firmer hand: a rock step can stop the truck dead
        // (gentler in LOW, where the gearing multiplies every bit of throttle)
        cruising = !fwdKey
        const kp = (0.22 + 0.4 / (1 + game.cruiseSpeed / 10)) / (game.lowRange ? 2.2 : 1)
        const raw = err * kp + this.cruiseI
        if (raw < 1 || err < 0) this.cruiseI = clamp(this.cruiseI + err * dt * 0.16, 0, 0.9)
        wantThrottle = Math.max(wantThrottle, clamp(raw, 0, 1))
        if (err < -0.4 && !fwdKey) {
          wantThrottle = 0
          wantBrake = Math.max(wantBrake, clamp((-err - 0.4) * 0.45, 0, 0.8))
        }
      }
    } else this.cruiseI = 0
    // engine off: the gas pedal does nothing, so the brakes keep holding the truck
    if (game.engine !== 'on') {
      wantThrottle = 0
      this.cruiseI = 0
    }

    // downhill control: with the foot off the gas on a descent the brakes hold a steady
    // pace, and above the governed speed they catch the truck, gas or not. These brakes
    // are ABS-limited (see the contact phase), so they never lock a wheel into a slide.
    const DC = VEHICLE.descent
    const dirOfGear = dtn.gear === -1 ? -1 : 1
    const kmhAlong = speed * dirOfGear * 3.6
    // (smoothed, so the nose pitching over each bump does not make the brakes pulse)
    this.downhillSmooth += (-this.fwd.y * dirOfGear - this.downhillSmooth) * Math.min(1, dt * 3)
    const downhill = this.downhillSmooth
    dtn.descending = downhill > DC.minSlope
    // 0 on a gentle slope … 1 on a steep descent
    const steepness = clamp((downhill - DC.steepFrom) / (DC.steepFull - DC.steepFrom), 0, 1)
    let assist = 0
    if (playing && dtn.gear !== 0 && kmhAlong > 2) {
      if (!cruising && wantThrottle < 0.05 && wantBrake < 0.05 && downhill > DC.minSlope) {
        const coast = DC.coastKmh + (DC.coastSteepKmh - DC.coastKmh) * steepness
        const target = dtn.gear === -1 ? DC.coastReverseKmh : game.lowRange ? DC.coastLowKmh : coast
        const steep = clamp((downhill - DC.minSlope) / 0.08, 0.35, 1)
        assist = clamp((kmhAlong - target) / DC.band, 0, 1) * DC.maxBrake * steep
      }
      let limit = (dtn.gear === -1 ? DC.reverseMaxKmh : game.lowRange ? DC.lowMaxKmh : VEHICLE.transmission.topSpeedKmh) + DC.overspeed
      // steep descent, even with the gas held: the steeper, the lower the speed it may reach
      if (steepness > 0 && dtn.gear !== -1) {
        const top = game.lowRange ? DC.lowMaxKmh : VEHICLE.transmission.topSpeedKmh
        const floor = game.lowRange ? DC.steepLowKmh : DC.steepKmh
        limit = Math.min(limit, top + (floor - top) * steepness + DC.overspeed)
      }
      // a crest ahead, foot off the gas: the brakes ease the truck over the top. With the gas
      // held nothing is cut: the truck keeps its speed and is pressed onto the crest instead
      if (dtn.gear !== -1 && !fwdKey) limit = Math.min(limit, this.crestLimit + DC.overspeed)
      if (kmhAlong > limit) {
        wantThrottle *= clamp(1 - (kmhAlong - limit) / 3, 0, 1)
        assist = Math.max(assist, clamp((kmhAlong - limit) / 6, 0.2, 1))
      }
    }
    this.descentBrake += (assist - this.descentBrake) * Math.min(1, dt * 4)
    this.updateCrest(dt)

    // hill-hold: latches when (nearly) stopped with no throttle, releases on throttle
    if (wantThrottle > 0.05) this.holding = false
    else if (Math.abs(speed) < BR.holdSpeed) this.holding = true
    // reeling the winch in releases the hold, otherwise the brakes would fight the cable
    const reeling = winch.attached && playing && (driveInput.winchIn || touchInput.winchIn)
    if (reeling) this.holding = false
    if (this.holding || dtn.inPark) wantBrake = Math.max(wantBrake, 1)
    // anti-rollback (automatic only): no throttle and moving against the selected gear direction
    const gearDir = dtn.gear === -1 ? -1 : 1
    if (!dtn.manual && dtn.gear !== 0 && wantThrottle < 0.05 && !reeling && speed * gearDir < -BR.holdSpeed) wantBrake = Math.max(wantBrake, 1)

    // hill-start assist: the brakes let go only as fast as the engine takes up the load
    if (dtn.gear !== 0 && wantThrottle > 0.05 && !reeling && speed * gearDir < 0.1 && this.fwd.y * gearDir > 0.08)
      wantBrake = Math.max(wantBrake, clamp(1 - this.throttle * 2.4, 0, 1))

    // anti-rollback for both gearboxes (after the hill-start assist, so it wins over the gas):
    //  1. while a manual gear change has the engine disconnected (lever moving, clutch still
    //     biting), the brakes hold a truck that is stopping or stopped on an uphill
    //  2. rolling backwards against the selected gear (say, 1st picked again mid-roll): brake
    //     until it stops, then the hill-start assist lets go as the engine takes the load
    if (!reeling && (dtn.gear !== 0 || dtn.shifting)) {
      const dir = (dtn.shifting ? dtn.leverGear : dtn.gear) === -1 ? -1 : 1
      const declutched = dtn.manual && (dtn.shifting || dtn.clutch < 0.95)
      if (declutched && this.fwd.y * dir > 0.05 && speed * dir < 0.3) wantBrake = Math.max(wantBrake, 1)
      if (speed * dir < -0.6) wantBrake = Math.max(wantBrake, 1)
    }

    // the pedal sinks progressively (no instant full throttle), and comes up quickly
    const P = VEHICLE.pedal
    if (wantThrottle > 0.05 && this.throttle < P.bite) this.throttle = Math.min(P.bite, wantThrottle)
    this.throttle = approach(this.throttle, wantThrottle, dt * (wantThrottle > this.throttle ? (cruising ? 3 : P.rise) : P.fall))
    this.brake += (wantBrake - this.brake) * Math.min(1, dt * 12)
    this.handbrake = game.handbrake
    dtn.engineOn = game.engine === 'on'

    // the classic mistakes get a reminder instead of silence
    this.hbDrag = playing && this.handbrake && dtn.gear !== 0 && fwdAmt > 0.3 ? this.hbDrag + dt : 0
    if (this.hbDrag > 1.2) {
      this.hbDrag = -6
      game.showToast('The handbrake is on', 'warn')
    }
    this.engineHint = playing && game.engine === 'off' && fwdAmt > 0.3 ? this.engineHint + dt : 0
    if (this.engineHint > 0.8) {
      this.engineHint = -6
      game.showToast('The engine is off – press START', 'warn')
    }
    this.gearHint = playing && game.engine === 'on' && dtn.gear === 0 && fwdAmt > 0.3 && Math.abs(speed) < 1 ? this.gearHint + dt : 0
    if (this.gearHint > 1.2) {
      this.gearHint = -6
      game.showToast(dtn.inPark ? 'In P – select D to drive' : 'In neutral – select a gear', 'warn')
    }
  }

  private updateSteering(dt: number, speed: number) {
    const input = clamp((driveInput.left ? 1 : 0) - (driveInput.right ? 1 : 0) + touchInput.steer, -1, 1)
    const maxAngle = lerp(ST.maxAngle, ST.highSpeedAngle, clamp(Math.abs(speed) / ST.highSpeed, 0, 1))
    const target = useGameStore.getState().phase === 'playing' ? input * maxAngle : 0
    const returning = target === 0 || Math.sign(target) !== Math.sign(this.steer)
    this.steer = approach(this.steer, target, (returning ? ST.returnRate : ST.rate) * dt)
    this.steer = clamp(this.steer, -maxAngle, maxAngle)

    // Ackermann geometry: inner wheel turns tighter than the outer wheel
    const L = VEHICLE.wheelBase
    for (const w of this.wheels) {
      if (!w.cfg.front) {
        w.steerAngle = 0
        continue
      }
      if (Math.abs(this.steer) < 1e-4) {
        w.steerAngle = 0
        continue
      }
      const turnRadius = L / Math.tan(this.steer)
      w.steerAngle = Math.atan(L / (turnRadius - w.cfg.x))
    }
  }

  /**
   * Winch: a rope from the front or rear fairlead to the anchor. It only pulls when
   * taut (spring + damper, capped at the winch's rated force); reeling in
   * shortens it, paying out lengthens it. Too much distance releases the hook.
   */
  private updateWinch(body: RAPIER.RigidBody, dt: number, playing: boolean) {
    const W = VEHICLE.winch
    const fairlead = winch.end === 'front' ? W.point : W.rear
    this.hook.set(fairlead.x, fairlead.y, fairlead.z).applyQuaternion(this.quat).add(this.pos)
    winch.hook.x = this.hook.x
    winch.hook.y = this.hook.y
    winch.hook.z = this.hook.z
    if (!winch.attached) {
      winch.tension = 0
      if (winch.selecting && ++this.winchScan % 10 === 0) {
        const dir = winch.end === 'front' ? 1 : -1
        winch.targets = findAnchors(this.hook.x, this.hook.y, this.hook.z, this.fwd.x * dir, this.fwd.z * dir, W.maxLength)
        // keep the driver's choice as long as it stays in reach
        const sel = winch.selected
        if (sel) winch.selected = winch.targets.find((t) => t.x === sel.x && t.z === sel.z) ?? null
      }
      return
    }
    winch.selecting = false
    if (playing && (driveInput.winchIn || touchInput.winchIn)) winch.length = Math.max(1.5, winch.length - W.reelSpeed * dt)
    if (playing && (driveInput.winchOut || touchInput.winchOut)) winch.length = Math.min(W.maxLength, winch.length + W.payoutSpeed * dt)
    const a = winch.anchor
    this.impulse.set(a.x - this.hook.x, a.y - this.hook.y, a.z - this.hook.z)
    const dist = this.impulse.length()
    if (dist > W.maxLength + 6) {
      winch.attached = false
      winch.tension = 0
      useGameStore.getState().showToast('Winch cable released – too far from the anchor', 'warn')
      return
    }
    if (dist <= winch.length || dist < 1e-3) {
      winch.tension = 0 // slack rope
      return
    }
    this.impulse.divideScalar(dist)
    const v = body.velocityAtPoint(this.hook)
    const stretchRate = -(v.x * this.impulse.x + v.y * this.impulse.y + v.z * this.impulse.z)
    const force = clamp(W.stiffness * (dist - winch.length) + W.damping * stretchRate, 0, W.maxForce)
    winch.tension = force
    this.impulse.multiplyScalar(force * dt)
    body.applyImpulseAtPoint(this.impulse, this.hook, true)
  }

  /** Air down (Q) / pump up (E): deflating is quick, the compressor is slower. */
  private updateTirePressure(dt: number, playing: boolean) {
    if (!playing) return
    const P = VEHICLE.tirePressure
    if (driveInput.deflate || touchInput.deflate) telemetry.tirePressure = Math.max(P.min, telemetry.tirePressure - P.deflateRate * dt)
    if (driveInput.inflate || touchInput.inflate) telemetry.tirePressure = Math.min(P.max, telemetry.tirePressure + P.inflateRate * dt)
  }

  /**
   * Impact damage: compares the chassis velocity with the last step's
   * (minus gravity). Driving forces change it by well under 1 m/s per step,
   * so only real crashes and hard landings exceed the threshold.
   */
  private updateImpacts(world: RAPIER.World, body: RAPIER.RigidBody, dt: number) {
    const D = VEHICLE.damage
    if (this.hasPrevVel) {
      const dv = Math.hypot(this.vel.x - this.prevVel.x, this.vel.y - this.prevVel.y - this.gravity.y * dt, this.vel.z - this.prevVel.z)
      if (dv > audioEvents.crash) audioEvents.crash = dv
      if (sessionRules.damage && dv > D.impactDv) telemetry.damage = Math.min(1, telemetry.damage + Math.min(0.25, (dv - D.impactDv) * D.perDv))
    }
    this.prevVel.copy(this.vel)
    this.hasPrevVel = true
    // chassis dragging over something: scraping noise
    if (++this.contactScan % 6 === 0) {
      let touching = false
      for (let i = 0; i < body.numColliders() && !touching; i++) {
        const own = body.collider(i)
        world.contactPairsWith(own, (other) => {
          world.contactPair(own, other, (m) => {
            for (let k = 0; k < m.numContacts() && !touching; k++) touching = m.contactDist(k) < 0.005
          })
        })
      }
      if (touching) audioEvents.scrape = Math.max(audioEvents.scrape, this.vel.length())
    }
  }

  private applyAntiRoll(a: number, b: number, k: number) {
    const wa = this.wheels[a]
    const wb = this.wheels[b]
    if (!wa.grounded || !wb.grounded) return
    const f = (wa.compression - wb.compression) * k
    wa.force = Math.max(0, wa.force + f)
    wb.force = Math.max(0, wb.force - f)
  }

  private updateFuelAndTelemetry(dt: number, speed: number, grounded: number, slip: number) {
    const F = VEHICLE.fuel
    const world = getWorld()
    const fs = world.fuelStation
    const nearPump = Math.hypot(this.pos.x - fs.x, this.pos.z - fs.z) < F.stationRadius
    const refueling = nearPump && Math.abs(speed) < 1.5 && this.drivetrain.fuel < F.capacity
    if (refueling) this.drivetrain.fuel = Math.min(F.capacity, this.drivetrain.fuel + F.refuelRate * dt)
    if (sessionRules.infiniteFuel) this.drivetrain.fuel = F.capacity
    const repairing = nearPump && Math.abs(speed) < 1.5 && telemetry.damage > 0
    if (repairing) telemetry.damage = Math.max(0, telemetry.damage - VEHICLE.damage.repairRate * dt)

    const outOfFuel = this.drivetrain.fuel <= 0
    if (outOfFuel && !this.outOfFuelNotified) {
      this.outOfFuelNotified = true
      // the engine dies (with its cut-out sound) and has to be started again after refuelling
      useGameStore.getState().stopEngine()
      useGameStore.getState().showToast('Out of fuel – press Restart in the pause menu', 'warn')
    }
    if (!outOfFuel) this.outOfFuelNotified = false

    if (this.up.y < 0.3) this.flippedTime += dt
    else this.flippedTime = 0

    const T = telemetry
    T.speed = speed
    T.speedKmh = speed * 3.6
    T.rpm = this.drivetrain.rpm
    T.gear = this.drivetrain.gear
    T.gearLabel = this.drivetrain.gearLabel
    T.shifting = this.drivetrain.shifting
    T.maxMode = useGameStore.getState().maxMode
    T.throttle = this.throttle
    T.brake = Math.max(this.brake, this.descentBrake)
    T.steer = this.steer
    T.fuelLiters = this.drivetrain.fuel
    T.fuelCapacity = F.capacity
    T.slip = slip
    T.tcsActive = this.tcs < 0.93
    T.wheelsGrounded = grounded
    let fastest = 0
    const mix = T.surface
    mix.grass = mix.dirt = mix.rock = mix.mud = mix.wood = 0
    for (const w of this.wheels) {
      if (!w.grounded) continue
      fastest = Math.max(fastest, Math.abs(w.omega) * VEHICLE.wheelRadius)
      mix.grass += w.surfaceGrass / grounded
      mix.dirt += w.surfaceDirt / grounded
      mix.rock += w.surfaceRock / grounded
      mix.mud += w.surfaceMud / grounded
      mix.wood += w.surfaceWood / grounded
    }
    T.tyreSpeed = fastest
    T.wheelspin = Math.abs(this.groupSpin) * VEHICLE.wheelRadius
    T.pitch = (Math.asin(clamp(this.fwd.y, -1, 1)) * 180) / Math.PI
    T.roll = (Math.asin(clamp(this.left.y, -1, 1)) * 180) / Math.PI
    T.flipped = this.flippedTime > 1.5
    T.refueling = refueling
    T.repairing = repairing
    T.fuelRate = this.drivetrain.fuelRate
    for (let i = 0; i < 4; i++) T.wheelsDown[i] = this.wheels[i].grounded
    T.x = this.pos.x
    T.z = this.pos.z
    T.heading = Math.atan2(this.fwd.x, this.fwd.z)
    T.outOfFuel = outOfFuel
    T.engineOn = this.drivetrain.engineOn && !outOfFuel
    T.engineLoad = this.drivetrain.load
    T.odometer += (Math.abs(speed) * dt) / 1000
  }

  // ---- recovery --------------------------------------------------------------

  private place(body: RAPIER.RigidBody, x: number, y: number, z: number, yaw: number) {
    // lean with the slope, so all four wheels land together
    const t = getWorld().terrain
    const fx = Math.sin(yaw)
    const fz = Math.cos(yaw)
    const a = VEHICLE.wheelBase / 2
    const b = VEHICLE.trackWidth / 2
    const pitch = clamp((sampleHeight(t, x + fx * a, z + fz * a) - sampleHeight(t, x - fx * a, z - fz * a)) / (2 * a), -0.55, 0.55)
    const roll = clamp((sampleHeight(t, x + fz * b, z - fx * b) - sampleHeight(t, x - fz * b, z + fx * b)) / (2 * b), -0.45, 0.45)
    const n = new Vector3(-fx * pitch - fz * roll, 1, -fz * pitch + fx * roll).normalize()
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), n).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw))
    body.setTranslation({ x, y, z }, true)
    body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true)
    body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    for (const w of this.wheels) resetWheelState(w)
    this.descentBrake = 0
    this.downhillSmooth = 0
    this.steer = 0
    this.throttle = 0
    this.tcs = 1
    this.groupSpin = 0
    this.hasPrevVel = false
    this.holding = true
    this.parked = false
    this.parkTime = 0
    winch.attached = false
    winch.tension = 0
    this.flippedTime = 0
    this.slope = this.stuckTime = this.push = 0
    this.pos.set(x, y, z)
    this.quat.copy(q)
  }

  /** Drops the truck upright at (x, z), above whatever is there. */
  placeOnGround(world: RAPIER.World, body: RAPIER.RigidBody, x: number, z: number, yaw: number) {
    const terrain = getWorld().terrain
    let ground = sampleHeight(terrain, x, z)
    this.ray.origin = { x, y: ground + 40, z }
    this.ray.dir = { x: 0, y: -1, z: 0 }
    const hit = world.castRay(this.ray, 60, true, this.filterFlags, undefined, undefined, body)
    if (hit) ground = Math.max(ground, ground + 40 - hit.timeOfImpact)
    this.drivetrain.selectDirection(false)
    this.place(body, x, ground + 1.3, z, yaw)
  }

  /** Puts the truck back on its wheels where it is (lifted above any rock). */
  recover(world: RAPIER.World, body: RAPIER.RigidBody) {
    const t = body.translation()
    const r = body.rotation()
    const q = new Quaternion(r.x, r.y, r.z, r.w)
    const f = new Vector3(0, 0, 1).applyQuaternion(q)
    const yaw = Math.abs(f.y) > 0.95 ? 0 : Math.atan2(f.x, f.z)
    const terrain = getWorld().terrain
    let x = t.x
    let z = t.z
    const lim = terrain.half - 30
    x = clamp(x, -lim, lim)
    z = clamp(z, -lim, lim)
    let ground = sampleHeight(terrain, x, z)
    this.ray.origin = { x, y: ground + 40, z }
    this.ray.dir = { x: 0, y: -1, z: 0 }
    const hit = world.castRay(this.ray, 60, true, this.filterFlags, undefined, undefined, body)
    if (hit) ground = Math.max(ground, ground + 40 - hit.timeOfImpact)
    this.place(body, x, ground + 1.35, z, yaw)
  }

  /** Back to the spawn point with a full tank. */
  restart(body: RAPIER.RigidBody) {
    const s = getWorld().spawn
    this.drivetrain.reset(true)
    telemetry.odometer = 0
    this.place(body, s.x, s.y + 1.25, s.z, s.yaw)
  }
}
