import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Mesh, MeshBasicMaterial, NormalBlending, Points, ShaderMaterial, Vector3,
} from 'three'
import { vehicleRefs } from './vehicleRefs'
import { lighting, telemetry, weather } from '../game/runtime'
import { useGameStore } from '../game/store'
import { VEHICLE } from './vehicleConfig'
import { bodyDims, getTruck } from './trucks'

const DUST = new Color('#b59a78')
const MUD = new Color('#3a2a1c')
const ROCKDUST = new Color('#a8a29a')
const SPRAY = new Color('#aab4bd')
// exhaust: pale vapour at idle, darker under load (a diesel most of all)
const VAPOUR = new Color('#a9acb0')
const SOOT = new Color('#55575b')
const DIESEL = new Color('#2f3032')

/**
 * Dust, mud, spray and exhaust: one draw call of soft billboards recycled from
 * a ring buffer. How much and what colour depends on the surface under each
 * tyre, its slip, the speed and how wet it is.
 */
export function WheelParticles({ count }: { count: number }) {
  const sys = useMemo(() => {
    const pos = new Float32Array(count * 3)
    const vel = new Float32Array(count * 3)
    const col = new Float32Array(count * 3)
    const dat = new Float32Array(count * 4) // age, life, start size, growth
    const ext = new Float32Array(count * 2) // opacity, gravity
    for (let i = 0; i < count; i++) dat[i * 4] = 99
    const g = new BufferGeometry()
    const attr = (a: Float32Array, n: number) => {
      const b = new BufferAttribute(a, n)
      b.setUsage(DynamicDrawUsage)
      return b
    }
    g.setAttribute('position', attr(pos, 3))
    g.setAttribute('pcolor', attr(col, 3))
    g.setAttribute('pdata', attr(dat, 4))
    g.setAttribute('pext', attr(ext, 2))
    const m = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
      uniforms: { uScale: { value: 600 }, uLight: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec3 pcolor; attribute vec4 pdata; attribute vec2 pext;
        uniform float uScale;
        varying vec3 vCol; varying float vA; varying float vSeed;
        void main() {
          float t = clamp(pdata.x / pdata.y, 0.0, 1.0);
          vA = pext.x * (1.0 - t) * smoothstep(0.0, 0.1, t);
          vCol = pcolor; vSeed = fract(pdata.z * 57.3 + pdata.y * 13.7);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = pdata.x > pdata.y ? 0.0 : min(220.0, (pdata.z + pdata.w * t) * uScale / max(0.6, -mv.z));
          if (pdata.x > pdata.y) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uLight;
        varying vec3 vCol; varying float vA; varying float vSeed;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float a = atan(p.y, p.x) + vSeed * 6.28;
          float r = length(p) * (1.0 + 0.16 * sin(a * 3.0) + 0.09 * sin(a * 7.0 + vSeed * 9.0));
          float d = smoothstep(0.5, 0.06, r);
          if (d * vA < 0.004) discard;
          gl_FragColor = vec4(vCol * uLight * (0.86 + 0.28 * (0.5 - p.y)), d * vA);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
    const points = new Points(g, m)
    points.frustumCulled = false
    points.renderOrder = 3
    return { points, pos, vel, col, dat, ext, g, m, head: 0, acc: [0, 0, 0, 0], exh: 0, puff: 0, load: 0, c: new Color(), v: new Vector3(), f: new Vector3(), side: new Vector3() }
  }, [count])

  useEffect(() => () => {
    sys.g.dispose()
    sys.m.dispose()
  }, [sys])

  useFrame(({ size }, rawDt) => {
    if (useGameStore.getState().phase !== 'playing') return
    const dt = Math.min(rawDt, 0.05)
    const { pos, vel, col, dat, ext } = sys
    sys.m.uniforms.uScale.value = size.height * 0.9
    sys.m.uniforms.uLight.value = 0.16 + 0.9 * lighting.daylight
    for (let i = 0; i < count; i++) {
      const k = i * 4
      if (dat[k] > dat[k + 1]) continue
      dat[k] += dt
      const drag = Math.exp(-dt * (ext[i * 2 + 1] > 2 ? 0.4 : 2.2))
      for (let a = 0; a < 3; a++) vel[i * 3 + a] *= drag
      vel[i * 3 + 1] -= ext[i * 2 + 1] * dt
      for (let a = 0; a < 3; a++) pos[i * 3 + a] += vel[i * 3 + a] * dt
    }
    const emit = (x: number, y: number, z: number, vx: number, vy: number, vz: number, c: Color, life: number, s0: number, grow: number, alpha: number, grav: number) => {
      const i = sys.head
      sys.head = (sys.head + 1) % count
      pos.set([x, y, z], i * 3)
      vel.set([vx, vy, vz], i * 3)
      col.set([c.r, c.g, c.b], i * 3)
      dat.set([0, life, s0, grow], i * 4)
      ext.set([alpha, grav], i * 2)
    }
    const R = Math.random
    const ctl = vehicleRefs.controller
    const obj = vehicleRefs.object
    if (ctl && obj) {
      sys.f.set(0, 0, 1).transformDirection(obj.matrixWorld)
      sys.side.set(1, 0, 0).transformDirection(obj.matrixWorld)
      const budget = count / 90
      ctl.wheels.forEach((w, i) => {
        if (!w.grounded) return
        const surface = Math.abs(w.omega) * VEHICLE.wheelRadius
        const spin = Math.abs(w.spinExtra) * VEHICLE.wheelRadius
        const mud = w.surfaceMud
        const wet = weather.wetness
        // a little dust from walking pace on, more with speed, most with wheelspin
        const act = Math.min(1, surface / 11) * 0.6 + Math.min(1, spin / 4) * 0.8 + w.slip * 0.3
        if (act < 0.05) return
        sys.acc[i] += dt * Math.min(1.2, act) * 9 * budget
        const dir = Math.sign(w.omega) || 1
        while (sys.acc[i] > 1) {
          sys.acc[i] -= 1
          const p = w.contactPoint
          const back = (0.6 + R() * 1.4) * Math.min(5, 0.6 + spin * 0.5 + surface * 0.12) * -dir
          const vx = sys.f.x * back + (R() - 0.5) * 1.1
          const vz = sys.f.z * back + (R() - 0.5) * 1.1
          if (mud > 0.3 || (wet > 0.5 && R() < 0.35)) {
            // clods of mud / water thrown off the tread
            emit(p.x, p.y + 0.12, p.z, vx, 1.4 + R() * (1.2 + spin * 0.3), vz, mud > 0.3 ? MUD : SPRAY, 0.5 + R() * 0.4, 0.07 + R() * 0.08, mud > 0.3 ? 0.06 : 0.5, mud > 0.3 ? 0.9 : 0.22, 7)
          } else if (wet < 0.6) {
            // grass and wet rock barely dust
            if (R() > w.surfaceDirt + w.surfaceRock * 0.45 + w.surfaceGrass * 0.2) continue
            sys.c.copy(w.surfaceRock > 0.5 ? ROCKDUST : DUST)
            // it curls out from both shoulders of the tyre, a bit more on the outside
            const out = (w.cfg.left ? 1 : -1) * (R() < 0.7 ? 1 : -1) * (0.5 + R() * 0.4) * VEHICLE.wheelWidth
            const sx = sys.side.x * out
            const sz = sys.side.z * out
            emit(p.x + sx, p.y + 0.1, p.z + sz, vx * 0.5 + sx * 1.6, 0.3 + R() * 0.6, vz * 0.5 + sz * 1.6, sys.c, 0.8 + R() * 1.1, 0.28, 1.1 + act * 1.5, (0.15 + Math.min(0.11, act * 0.11)) * (1 - wet), -0.1)
          }
        }
      })
      // smoke from the silencer: thin at idle, a puff when the throttle opens, thicker under load
      const truck = getTruck(useGameStore.getState().truckId)
      const load = telemetry.engineLoad
      sys.puff = Math.max(0, sys.puff - dt * 1.6) + Math.max(0, load - sys.load) * 0.9
      sys.load = load
      const heavy = Math.min(1, load * 0.65 + Math.min(1, sys.puff))
      const rev = Math.min(1, telemetry.rpm / VEHICLE.engine.redlineRpm)
      sys.exh += !telemetry.engineOn ? 0 : dt * (3.5 + rev * 5 + heavy * 13) * Math.min(1.3, budget / 2)
      while (sys.exh > 1) {
        sys.exh -= 1
        sys.v.set(-0.6, 0.06, bodyDims(truck).rear - 0.28).applyMatrix4(obj.matrixWorld)
        const push = 0.7 + rev * 1.4 + heavy * 0.8
        sys.c.copy(VAPOUR).lerp(truck.engineSound === 'i6d' ? DIESEL : SOOT, Math.min(1, heavy * 1.15))
        emit(
          sys.v.x, sys.v.y, sys.v.z,
          -sys.f.x * push + (R() - 0.5) * 0.25, 0.22 + R() * 0.2, -sys.f.z * push + (R() - 0.5) * 0.25,
          sys.c, 0.9 + R() * 0.7 + heavy * 0.4, 0.1, 0.6 + heavy * 0.7, 0.13 + heavy * (truck.engineSound === 'i6d' ? 0.26 : 0.17), -0.35,
        )
      }
    }
    for (const n of ['position', 'pcolor', 'pdata', 'pext']) sys.g.getAttribute(n).needsUpdate = true
  })

  return <primitive object={sys.points} />
}

const SEG = 160

/** Tyre tracks pressed into soft ground: a fading ribbon behind each wheel. */
export function TyreTracks() {
  const sys = useMemo(() => {
    const quads = SEG * 4
    const pos = new Float32Array(quads * 4 * 3)
    const col = new Float32Array(quads * 4 * 4)
    const idx = new Uint32Array(quads * 6)
    for (let q = 0; q < quads; q++) {
      const v = q * 4
      idx.set([v, v + 2, v + 1, v + 1, v + 2, v + 3], q * 6)
    }
    const g = new BufferGeometry()
    const p = new BufferAttribute(pos, 3)
    p.setUsage(DynamicDrawUsage)
    const c = new BufferAttribute(col, 4)
    c.setUsage(DynamicDrawUsage)
    g.setAttribute('position', p)
    g.setAttribute('color', c)
    g.setIndex(new BufferAttribute(idx, 1))
    const m = new MeshBasicMaterial({ color: '#1a120b', vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, side: 2 })
    const mesh = new Mesh(g, m)
    mesh.frustumCulled = false
    mesh.renderOrder = 1
    const wheels = Array.from({ length: 4 }, () => ({ head: 0, has: false, x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, rx: 0, ry: 0, rz: 0, a: 0 }))
    return { mesh, pos, col, g, m, wheels, side: new Vector3() }
  }, [])

  useEffect(() => () => {
    sys.g.dispose()
    sys.m.dispose()
  }, [sys])

  useFrame(() => {
    const ctl = vehicleRefs.controller
    const obj = vehicleRefs.object
    if (!ctl || !obj || useGameStore.getState().phase !== 'playing') return
    let dirty = false
    ctl.wheels.forEach((w, i) => {
      const s = sys.wheels[i]
      // only soft ground takes a print
      const soft = w.grounded && w.surfaceRock < 0.4 && w.surfaceWood < 0.5
      if (!soft) {
        s.has = false
        return
      }
      const p = w.contactPoint
      const d = Math.hypot(p.x - s.x, p.z - s.z)
      if (s.has && d < 0.3) return
      sys.side.set(1, 0, 0).transformDirection(obj.matrixWorld).multiplyScalar(VEHICLE.wheelWidth * 0.46)
      const lift = 0.035
      const lx = p.x + sys.side.x, ly = p.y + sys.side.y + lift, lz = p.z + sys.side.z
      const rx = p.x - sys.side.x, ry = p.y - sys.side.y + lift, rz = p.z - sys.side.z
      const a = Math.min(0.5, 0.16 + w.slip * 0.25 + w.surfaceMud * 0.25 + weather.wetness * 0.08)
      if (s.has && d < 2) {
        const q = i * SEG + s.head
        sys.pos.set([s.lx, s.ly, s.lz, s.rx, s.ry, s.rz, lx, ly, lz, rx, ry, rz], q * 12)
        sys.col.set([1, 1, 1, s.a, 1, 1, 1, s.a, 1, 1, 1, a, 1, 1, 1, a], q * 16)
        s.head = (s.head + 1) % SEG
        // fade the oldest prints out
        for (let k = 0; k < 24; k++) {
          const o = i * SEG + ((s.head + k) % SEG)
          for (let v = 0; v < 4; v++) sys.col[o * 16 + v * 4 + 3] *= 0.9
        }
        dirty = true
      }
      Object.assign(s, { has: true, x: p.x, y: p.y, z: p.z, lx, ly, lz, rx, ry, rz, a })
    })
    if (dirty) {
      sys.g.getAttribute('position').needsUpdate = true
      sys.g.getAttribute('color').needsUpdate = true
    }
  })

  return <primitive object={sys.mesh} />
}
