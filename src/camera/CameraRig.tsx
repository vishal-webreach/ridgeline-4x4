import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useRapier } from '@react-three/rapier'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { useGameStore, type CameraMode } from '../game/store'
import { bodyDims, useTruckSpec, type TruckSpec } from '../vehicle/trucks'
import { driverSeat } from '../vehicle/truckGeometry'
import { vehicleRefs } from '../vehicle/vehicleRefs'
import { getWorld } from '../environment/worldState'
import { sampleHeight } from '../environment/terrainGenerator'
import { claimedPointers, telemetry } from '../game/runtime'
import { FoliageIndex } from './FoliageIndex'

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)
const damp = (a: number, b: number, lambda: number, dt: number) => a + (b - a) * (1 - Math.exp(-lambda * dt))
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const dampAngle = (a: number, b: number, lambda: number, dt: number) => a + wrapAngle(b - a) * (1 - Math.exp(-lambda * dt))

const CHASE = { pitch: 0.3, distance: 9.5, minDist: 4, maxDist: 26, height: 1.4 }

/**
 * Third-person views: extra yaw, base pitch, distance factor, how much the view
 * follows the slope (on a climb the camera drops behind and looks up the hill,
 * on a descent it rises to see down the road), how far ahead of the truck
 * it looks (metres), and how calmly it follows the truck's height (1/s: lower =
 * calmer; suspension bounce and rock hops are filtered out, hills are followed).
 */
const FOLLOW: Partial<Record<CameraMode, { yaw: number; pitch: number; dist: number; slope: number; ahead: number; settle: number; turn: number }>> = {
  chase: { yaw: 0, pitch: CHASE.pitch, dist: 1, slope: 0.45, ahead: 1.5, settle: 2.6, turn: 3.2 },
  // steady cam: like a camera on a gimbal – calm height, level horizon, slow swing through turns
  steady: { yaw: 0, pitch: 0.27, dist: 1.15, slope: 0.25, ahead: 4, settle: 1.1, turn: 1.9 },
  far: { yaw: 0, pitch: 0.34, dist: 1.75, slope: 0.45, ahead: 2, settle: 2.2, turn: 3.2 },
  // hill view: high behind, looking well ahead along the trail, strongly slope-aware
  trail: { yaw: 0, pitch: 0.5, dist: 1.4, slope: 0.95, ahead: 8, settle: 2.2, turn: 3.2 },
  // low behind the rear bumper: sees the crest and the sky line on climbs
  low: { yaw: 0, pitch: 0.05, dist: 0.72, slope: 0.6, ahead: 3, settle: 3.2, turn: 3.2 },
  // in front of the truck looking back at it, like a spotter guiding over rocks
  spotter: { yaw: Math.PI, pitch: 0.22, dist: 0.95, slope: 0, ahead: 0, settle: 2.6, turn: 3.2 },
  side: { yaw: Math.PI / 2, pitch: 0.16, dist: 0.9, slope: 0, ahead: 0, settle: 2.6, turn: 3.2 },
  top: { yaw: 0, pitch: 1.32, dist: 1.8, slope: 0, ahead: 0, settle: 2, turn: 3.2 },
  orbit: { yaw: 0, pitch: CHASE.pitch, dist: 1, slope: 0, ahead: 0, settle: 2.6, turn: 3.2 },
}
/** the smoothed follow height never trails the truck by more than this (m) */
const MAX_HEIGHT_LAG = 1.6
/** the trail's slope is measured this far ahead of and behind the truck (m) */
const SLOPE_BASE = 4
/** cameras bolted to the truck: how quickly the steadied horizon follows the truck's tilt (1/s), and how much of the shake it takes out */
const MOUNT_SETTLE = 4
const MOUNT_STEADY = 0.6

/** Cameras bolted to the truck: position, yaw (0 = forward), downward pitch, fov. */
function mountFor(mode: CameraMode, t: TruckSpec): { x: number; y: number; z: number; yaw: number; pitch: number; fov: number } | null {
  const d = bodyDims(t)
  switch (mode) {
    case 'hood': return { x: 0, y: 1.62, z: 0.98, yaw: 0, pitch: -0.07, fov: 72 }
    case 'roof': return { x: 0, y: 2.25, z: d.windshieldBase - 0.75, yaw: 0, pitch: 0.16, fov: 70 }
    case 'bumper': return { x: 0, y: 0.62, z: d.front + 0.42, yaw: 0, pitch: 0.04, fov: 78 }
    case 'wheel': return { x: t.track / 2 + 0.85, y: 0.5, z: t.frontAxle - 2.1, yaw: -0.2, pitch: 0.1, fov: 66 }
    case 'rear': return { x: 0, y: 1.0, z: d.rear - 0.45, yaw: Math.PI, pitch: 0.14, fov: 76 }
    // from the driver's seat: dashboard, steering wheel and the hood ahead
    case 'driver': {
      const s = driverSeat(t)
      return { x: s.x, y: s.eyeY, z: s.eyeZ, yaw: 0, pitch: 0.12, fov: 75 }
    }
    default: return null
  }
}
const Y_AXIS = new Vector3(0, 1, 0)
const X_AXIS = new Vector3(1, 0, 0)

/**
 * Third-person camera: smoothly follows the truck's heading, mouse drag
 * orbits, wheel zooms, and a physics ray from the truck to the camera pulls
 * it in front of terrain/trees/rocks. Also hood, free-orbit and cinematic modes.
 */
export function CameraRig() {
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const gl = useThree((s) => s.gl)
  const { world, rapier } = useRapier()
  const mode = useGameStore((s) => s.cameraMode)
  const truckId = useGameStore((s) => s.truckId)
  const spec = useTruckSpec(truckId)
  const mount = useMemo(() => mountFor(mode, spec), [mode, spec])
  const foliage = useMemo(() => new FoliageIndex(getWorld().trees), [])

  const st = useRef({
    heading: 0,
    userYaw: 0,
    userPitch: 0,
    orbitYaw: 0,
    distance: CHASE.distance,
    smoothDist: CHASE.distance,
    lastInput: -100,
    dragging: false,
    lastX: 0,
    lastY: 0,
    initialised: false,
    cinePos: new Vector3(),
    cineValid: false,
    cineBlocked: 0,
    /** the truck's smoothed nose-up angle (radians), for the slope-aware views */
    slope: 0,
    /** height the follow views track: smoothed ground under the truck + the truck's slowly followed height above it */
    followY: 0,
    ground: 0,
    ride: 0,
    followValid: false,
    /** steadied up direction for the cameras bolted to the truck */
    mountUp: new Vector3(0, 1, 0),
    mountUpValid: false,
  })
  const v = useMemo(
    () => ({
      target: new Vector3(),
      look: new Vector3(),
      /** where the follow cameras point: the truck, or a spot on the trail ahead of it */
      aim: new Vector3(),
      dir: new Vector3(),
      fwd: new Vector3(),
      desired: new Vector3(),
      quat: new Quaternion(),
      tmpQ: new Quaternion(),
      vel: new Vector3(),
      up: new Vector3(),
      steadyUp: new Vector3(),
      steadyQ: new Quaternion(),
      ray: new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }),
    }),
    [rapier],
  )

  // mouse orbit + zoom
  useEffect(() => {
    const el = gl.domElement
    const s = st.current
    // pointers on the canvas: one = orbit, two = pinch zoom
    const pointers = new Map<number, { x: number; y: number }>()
    let pinch = 0
    const onDown = (e: PointerEvent) => {
      // a finger the touch controls took (it landed just beside a pedal) is not a camera drag
      if (claimedPointers.has(e.pointerId)) return
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      el.setPointerCapture(e.pointerId)
      s.dragging = pointers.size === 1
      s.lastX = e.clientX
      s.lastY = e.clientY
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()]
        pinch = Math.hypot(a.x - b.x, a.y - b.y)
      }
    }
    const onMove = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId)
      if (!p) return
      p.x = e.clientX
      p.y = e.clientY
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()]
        const d = Math.hypot(a.x - b.x, a.y - b.y)
        if (pinch > 0 && d > 0) s.distance = clamp((s.distance * pinch) / d, CHASE.minDist, CHASE.maxDist)
        pinch = d
        s.lastInput = performance.now() / 1000
        return
      }
      if (!s.dragging) return
      const dx = e.clientX - s.lastX
      const dy = e.clientY - s.lastY
      s.lastX = e.clientX
      s.lastY = e.clientY
      const k = e.pointerType === 'touch' ? 0.009 : 0.006
      s.userYaw -= dx * k
      s.orbitYaw -= dx * k
      // vertical drags are gentler: a sideways swipe to look round never flips the view up overhead
      s.userPitch = clamp(s.userPitch + dy * k * 0.45, -0.4, 0.85)
      s.lastInput = performance.now() / 1000
    }
    const onUp = (e: PointerEvent) => {
      pointers.delete(e.pointerId)
      pinch = 0
      s.dragging = pointers.size === 1
      const rest = [...pointers.values()][0]
      if (rest) {
        s.lastX = rest.x
        s.lastY = rest.y
      }
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId)
    }
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      s.distance = clamp(s.distance * (e.deltaY > 0 ? 1.1 : 1 / 1.1), CHASE.minDist, CHASE.maxDist)
      s.lastInput = performance.now() / 1000
    }
    const onContext = (e: Event) => e.preventDefault()
    el.addEventListener('pointerdown', onDown)
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('pointercancel', onUp)
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('contextmenu', onContext)
    return () => {
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointercancel', onUp)
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('contextmenu', onContext)
    }
  }, [gl])

  // reset per-mode offsets when switching
  useEffect(() => {
    const s = st.current
    s.userYaw = 0
    s.userPitch = 0
    s.cineValid = false
    s.mountUpValid = false
    s.orbitYaw = s.heading + Math.PI
  }, [mode])

  useFrame((_, rawDt) => {
    const obj = vehicleRefs.object
    const body = vehicleRefs.body
    if (!obj) return
    const dt = Math.min(rawDt, 0.05)
    const s = st.current
    const terrain = getWorld().terrain

    obj.getWorldPosition(v.target)
    obj.getWorldQuaternion(v.quat)
    v.fwd.set(0, 0, 1).applyQuaternion(v.quat)
    const heading = Math.atan2(v.fwd.x, v.fwd.z)
    if (!s.initialised) {
      s.heading = heading
      s.orbitYaw = heading + Math.PI
      s.initialised = true
    }
    const view = FOLLOW[mode] ?? FOLLOW.chase!
    s.heading = dampAngle(s.heading, heading, view.turn, dt)
    const now = performance.now() / 1000

    // The follow views take their height and tilt from the GROUND around the truck,
    // not from the truck's body: springs bouncing, the nose pitching over a bump and
    // wheels hopping over rocks never move the camera; hills and valleys do.
    const hx = v.fwd.x
    const hz = v.fwd.z
    const hl = Math.hypot(hx, hz) || 1
    const fx = hx / hl
    const fz = hz / hl
    const tx = v.target.x
    const tz = v.target.z
    const ahead = sampleHeight(terrain, tx + fx * SLOPE_BASE, tz + fz * SLOPE_BASE)
    const behind = sampleHeight(terrain, tx - fx * SLOPE_BASE, tz - fz * SLOPE_BASE)
    const groundRaw =
      (sampleHeight(terrain, tx, tz) * 2 + ahead + behind +
        sampleHeight(terrain, tx - fz * 1.5, tz + fx * 1.5) + sampleHeight(terrain, tx + fz * 1.5, tz - fx * 1.5)) / 6
    const slopeRaw = Math.atan2(ahead - behind, SLOPE_BASE * 2)
    if (!s.followValid || Math.abs(v.target.y - s.followY) > 6) {
      s.ground = groundRaw
      s.ride = v.target.y - groundRaw
      s.slope = slopeRaw
      s.followValid = true
    }
    s.ground = damp(s.ground, groundRaw, view.settle * 2 + 1.5, dt)
    // the truck's height above the ground (rocks, logs, bridges) is followed only slowly
    s.ride = damp(s.ride, clamp(v.target.y - groundRaw, -1, 4), view.settle * 0.25, dt)
    s.slope = damp(s.slope, slopeRaw, view.settle * 0.8, dt)
    // never so far off that the truck leaves the picture (a jump, a cliff drop)
    s.followY = clamp(s.ground + s.ride, v.target.y - MAX_HEIGHT_LAG, v.target.y + MAX_HEIGHT_LAG)

    // cameras bolted to the truck: the view is steadied like a driver's head keeps the
    // horizon still – quick pitch and roll shakes are mostly taken out, steering stays exact
    v.up.set(0, 1, 0).applyQuaternion(v.quat)
    if (!s.mountUpValid) {
      s.mountUp.copy(v.up)
      s.mountUpValid = true
    }
    s.mountUp.lerp(v.up, 1 - Math.exp(-MOUNT_SETTLE * dt)).normalize()

    if (mount) {
      camera.position.set(mount.x, mount.y, mount.z).applyQuaternion(v.quat).add(v.target)
      // part-way from the truck's own up to the steadied one
      v.steadyUp.copy(v.up).lerp(s.mountUp, MOUNT_STEADY).normalize()
      v.steadyQ.setFromUnitVectors(v.up, v.steadyUp).multiply(v.quat)
      // camera looks down -Z; the truck faces +Z
      v.tmpQ.setFromAxisAngle(Y_AXIS, Math.PI + mount.yaw + s.userYaw)
      camera.quaternion.copy(v.steadyQ).multiply(v.tmpQ)
      v.tmpQ.setFromAxisAngle(X_AXIS, -mount.pitch - s.userPitch * 0.6)
      camera.quaternion.multiply(v.tmpQ)
      if (!s.dragging && now - s.lastInput > 1.5) {
        s.userYaw = damp(s.userYaw, 0, 3, dt)
        s.userPitch = damp(s.userPitch, 0, 3, dt)
      }
      camera.fov = damp(camera.fov, mount.fov, 4, dt)
      camera.near = 0.05
      camera.updateProjectionMatrix()
      return
    }
    camera.near = 0.1

    v.look.copy(v.target)
    v.look.y = s.followY + CHASE.height

    if (mode === 'cinematic') {
      if (body) {
        const lv = body.linvel()
        v.vel.set(lv.x, 0, lv.z)
      }
      const far = s.cinePos.distanceTo(v.target) > 48
      if (!s.cineValid || far || s.cineBlocked > 1.2) {
        const dir = v.vel.lengthSq() > 4 ? v.vel.clone().normalize() : v.fwd.clone().setY(0).normalize()
        const side = new Vector3(-dir.z, 0, dir.x).multiplyScalar(Math.random() < 0.5 ? -1 : 1)
        s.cinePos.copy(v.target).addScaledVector(dir, 28).addScaledVector(side, 9 + Math.random() * 8)
        s.cinePos.y = sampleHeight(terrain, s.cinePos.x, s.cinePos.z) + 1.6 + Math.random() * 3
        s.cineValid = true
        s.cineBlocked = 0
      }
      // occlusion check
      v.dir.subVectors(s.cinePos, v.look)
      const d = v.dir.length()
      v.dir.divideScalar(d)
      v.ray.origin = { x: v.look.x, y: v.look.y, z: v.look.z }
      v.ray.dir = { x: v.dir.x, y: v.dir.y, z: v.dir.z }
      const hit = world.castRay(v.ray, d, true, rapier.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, body ?? undefined)
      s.cineBlocked = hit ? s.cineBlocked + dt : 0
      camera.position.copy(s.cinePos)
      camera.lookAt(v.look)
      camera.fov = damp(camera.fov, clamp(20 + d * 0.9, 25, 60), 3, dt)
      camera.updateProjectionMatrix()
      return
    }

    // chase / orbit
    // the camera stays placed around the truck, but points a little ahead along the trail,
    // following the ground there (down a descent, up a climb)
    v.aim.copy(v.look)
    // 1 behind the truck, 0 beside it, -1 in front: swung round to look at the front, the
    // camera no longer aims at the trail ahead (that would point it down at the ground
    // between itself and the truck) and the slope tilt turns the right way round
    const behindness = mode === 'orbit' ? 0 : Math.cos(view.yaw + s.userYaw)
    const aheadNow = view.ahead * Math.max(0, behindness)
    if (aheadNow > 0.05) {
      v.fwd.y = 0
      v.fwd.normalize()
      const ax = v.target.x + v.fwd.x * aheadNow
      const az = v.target.z + v.fwd.z * aheadNow
      const groundAhead = sampleHeight(terrain, ax, az) + CHASE.height * 0.7
      v.aim.set(ax, v.look.y + (groundAhead - v.look.y) * 0.6, az)
    }
    if (mode !== 'orbit' && !s.dragging && now - s.lastInput > 1.6) {
      s.userYaw = damp(s.userYaw, 0, 1.8, dt)
      s.userPitch = damp(s.userPitch, 0, 1.2, dt)
    }
    const yaw = mode === 'orbit' ? s.orbitYaw : s.heading + Math.PI + view.yaw + s.userYaw
    const pitch = clamp(view.pitch - s.slope * view.slope * behindness + s.userPitch, -0.15, 1.3)
    v.dir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))

    // collision avoidance: pull the camera in front of anything between it and the truck
    const wanted = s.distance * view.dist
    let allowed = wanted
    v.ray.origin = { x: v.look.x, y: v.look.y, z: v.look.z }
    v.ray.dir = { x: v.dir.x, y: v.dir.y, z: v.dir.z }
    const hit = world.castRay(v.ray, wanted + 0.5, true, rapier.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, body ?? undefined)
    if (hit) allowed = Math.max(2.2, hit.timeOfImpact - 0.45)
    allowed = Math.min(allowed, Math.max(1.6, foliage.clip(v.look, v.dir, wanted) - 0.4))
    s.smoothDist = allowed < s.smoothDist ? damp(s.smoothDist, allowed, 25, dt) : damp(s.smoothDist, allowed, 2.5, dt)

    // tall (portrait) screens: pull back a little so the truck and the trail ahead fit
    const portrait = Math.max(0, 1 - camera.aspect)
    v.desired.copy(v.look).addScaledVector(v.dir, s.smoothDist * (1 + portrait * 0.45))
    // squeezed close by a tree or bank behind: rise over the truck instead of clipping into the cab
    if (s.smoothDist < 4.5) v.desired.y += (4.5 - s.smoothDist) * 0.9
    const ground = sampleHeight(terrain, v.desired.x, v.desired.z) + 0.6
    if (v.desired.y < ground) v.desired.y = ground
    camera.position.copy(v.desired)
    camera.lookAt(v.aim)
    const speedFov = 58 + clamp(Math.abs(telemetry.speedKmh) / 120, 0, 1) * 12 + Math.max(0, 1 - camera.aspect) * 26
    camera.fov = damp(camera.fov, speedFov, 3, dt)
    camera.updateProjectionMatrix()
  })

  return null
}
