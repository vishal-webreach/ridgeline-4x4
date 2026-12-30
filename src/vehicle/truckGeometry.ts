import {
  BoxGeometry, BufferGeometry, Curve, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, LatheGeometry,
  Matrix4, PlaneGeometry, Quaternion, Shape, ShapeGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3, Euler,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { bodyDims, type TruckSpec } from './trucks'
import type { TyreKind } from './vehicleConfig'

/**
 * Procedural, parametric truck bodies (pickup / wagon, any wheelbase).
 * Side profiles (Z/Y) are extruded across the width for a real silhouette –
 * wheel arches, hood, raked windshield – and every static part is merged per
 * material so a whole truck renders in about a dozen draw calls.
 * A Blender-made GLB can replace the visuals without touching the physics.
 */

export type MatKey =
  | 'paint' | 'trim' | 'plastic' | 'steel' | 'chrome' | 'frame' | 'glass' | 'headlight' | 'amber'
  | 'taillight' | 'reverse' | 'lightbar' | 'bedLiner' | 'tire' | 'rim' | 'rimAccent' | 'case' | 'boards' | 'red' | 'lens' | 'plate' | 'strap' | 'canvas'

type P2 = [number, number]
type V3 = [number, number, number]

const KEEP = new Set(['position', 'normal', 'uv'])
const UP = new Vector3(0, 1, 0)

class PartBuilder {
  private parts = new Map<MatKey, BufferGeometry[]>()
  private m = new Matrix4()
  private q = new Quaternion()

  add(mat: MatKey, geo: BufferGeometry, matrix?: Matrix4) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone()
    if (matrix) g.applyMatrix4(matrix)
    for (const name of Object.keys(g.attributes)) if (!KEEP.has(name)) g.deleteAttribute(name)
    if (!g.attributes.normal) g.computeVertexNormals()
    if (!g.attributes.uv) g.setAttribute('uv', new Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2))
    g.clearGroups()
    g = g as BufferGeometry
    const list = this.parts.get(mat)
    if (list) list.push(g)
    else this.parts.set(mat, [g])
  }

  box(mat: MatKey, size: V3, pos: V3, rot?: V3) {
    this.q.setFromEuler(new Euler(...(rot ?? [0, 0, 0])))
    this.m.compose(new Vector3(...pos), this.q, new Vector3(1, 1, 1))
    this.add(mat, new BoxGeometry(...size), this.m)
  }

  /** Cylinder between two points. */
  tube(mat: MatKey, a: V3, b: V3, r: number, seg = 8) {
    const va = new Vector3(...a)
    const vb = new Vector3(...b)
    const dir = vb.clone().sub(va)
    const len = dir.length()
    this.q.setFromUnitVectors(UP, dir.normalize())
    this.m.compose(va.add(vb).multiplyScalar(0.5), this.q, new Vector3(1, 1, 1))
    this.add(mat, new CylinderGeometry(r, r, len, seg, 1), this.m)
  }

  /** Disc / short cylinder facing +Z (lights). */
  disc(mat: MatKey, r: number, depth: number, pos: V3, seg = 14) {
    this.q.setFromEuler(new Euler(Math.PI / 2, 0, 0))
    this.m.compose(new Vector3(...pos), this.q, new Vector3(1, 1, 1))
    this.add(mat, new CylinderGeometry(r, r, depth, seg), this.m)
  }

  build() {
    const out: { mat: MatKey; geometry: BufferGeometry }[] = []
    for (const [mat, list] of this.parts) {
      const geometry = mergeGeometries(list)!
      geometry.computeBoundingSphere()
      out.push({ mat, geometry })
    }
    return out
  }
}

/** Extrudes a side profile (u = Z, v = Y) symmetrically across X. */
function sideExtrude(points: P2[], totalWidth: number, bevel: number): BufferGeometry {
  const shape = new Shape(points.map(([u, v]) => new Vector2(u, v)))
  const depth = totalWidth - bevel * 2
  const geo = new ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 6, steps: 1,
  })
  geo.rotateY(-Math.PI / 2) // shape X -> body Z, extrusion -> body X
  geo.translate(depth / 2, 0, 0)
  geo.computeVertexNormals()
  return geo
}

function pushArch(out: P2[], zc: number, yc: number, radius: number, yLine: number, steps = 10) {
  const dz = Math.sqrt(radius * radius - (yLine - yc) ** 2)
  const a0 = Math.atan2(yLine - yc, -dz)
  const a1 = Math.atan2(yLine - yc, dz)
  for (let i = 0; i <= steps; i++) {
    const a = a0 + (a1 - a0) * (i / steps)
    out.push([zc + Math.cos(a) * radius, yc + Math.sin(a) * radius])
  }
}

/** A flat pane whose +Z face points along `normal`. */
function pane(b: PartBuilder, w: number, h: number, center: Vector3, normal: Vector3) {
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), normal.clone().normalize())
  b.add('glass', new PlaneGeometry(w, h), new Matrix4().compose(center, q, new Vector3(1, 1, 1)))
}

export interface TruckVisual {
  parts: { mat: MatKey; geometry: BufferGeometry }[]
  headlights: V3[]
  /** lamp centres for glow sprites */
  tails: V3[]
  reverses: V3[]
  stopLamp: V3
  lightBar: V3 | null
  rear: number
}

const cache = new Map<string, TruckVisual>()

export function buildTruck(spec: TruckSpec): TruckVisual {
  const key = `${spec.id}:${spec.wheelRadius}:${spec.track}:${spec.tyre}:${JSON.stringify(spec.accessories)}`
  const hit = cache.get(key)
  if (hit) return hit
  const b = new PartBuilder()
  const d = bodyDims(spec)
  const { front, rear } = d
  const zW = d.windshieldBase
  const pickup = spec.body === 'pickup'
  const fz = spec.frontAxle
  const rz = spec.rearAxle
  const W = spec.bodyWidth
  const hw = W / 2
  const archR = spec.wheelRadius + 0.15
  const archYc = 0.52 - archR
  const bottom = 0.1

  // ---- lower body ------------------------------------------------------------
  const lower: P2[] = [[rear, bottom]]
  pushArch(lower, rz, archYc, archR, bottom)
  pushArch(lower, fz, archYc, archR, bottom)
  lower.push([front - 0.06, bottom], [front, 0.32], [front - 0.02, 0.7], [front - 0.14, 0.86], [zW + 0.09, 0.94])
  if (pickup) lower.push([d.cabBack - 0.02, 0.96], [d.cabBack - 0.02, 0.6], [rear, 0.6])
  else lower.push([rear + 0.06, 0.96], [rear, 0.9])
  b.add('paint', sideExtrude(lower, W, 0.04))

  // ---- cab / greenhouse -----------------------------------------------------------
  const cabBase = d.cabBack
  const roofBack = pickup ? cabBase + 0.1 : rear + 0.16
  const cabW = W - 0.22
  b.add('paint', sideExtrude([[cabBase, 0.94], [zW, 0.94], [zW - 0.54, 1.58], [roofBack, 1.62]], cabW, 0.05))
  b.box('trim', [cabW - 0.08, 0.025, zW - 0.6 - roofBack], [0, 1.675, (zW - 0.6 + roofBack) / 2])

  // windshield & rear glass
  const wsN = new Vector3(0, 0.645, 0.765)
  pane(b, cabW - 0.16, 0.7, new Vector3(0, 1.26, zW - 0.27).addScaledVector(wsN, 0.062), wsN)
  const rdz = roofBack - cabBase
  const rLen = Math.hypot(rdz, 0.68)
  const rbN = new Vector3(0, rdz / rLen, -0.68 / rLen)
  pane(b, cabW - 0.3, 0.42, new Vector3(0, 1.33, cabBase + rdz * 0.57).addScaledVector(rbN, 0.062), rbN)

  // side windows between the pillars
  const wsZ = (y: number) => zW - (0.54 * (y - 0.94)) / 0.64 - 0.07
  const rbZ = (y: number) => cabBase + (rdz * (y - 0.94)) / 0.68 + 0.12
  const win = (zA: number, zB: number) =>
    new ShapeGeometry(new Shape([
      new Vector2(Math.max(zA, rbZ(1.02)), 1.02), new Vector2(Math.min(zB, wsZ(1.02)), 1.02),
      new Vector2(Math.min(zB, wsZ(1.5)), 1.5), new Vector2(Math.max(zA, rbZ(1.52)), 1.52),
    ]))
  const bPillar = spec.doors === 2 ? zW - 1.15 : zW - 0.96
  const windows: BufferGeometry[] = []
  if (pickup) windows.push(win(cabBase, bPillar - 0.04), win(bPillar + 0.06, zW + 1))
  else if (spec.doors === 4) {
    const cPillar = bPillar - 1.0
    windows.push(win(cabBase, cPillar - 0.05), win(cPillar + 0.05, bPillar - 0.04), win(bPillar + 0.06, zW + 1))
  } else windows.push(win(cabBase, bPillar - 0.05), win(bPillar + 0.06, zW + 1))
  for (const w of windows) {
    w.rotateY(-Math.PI / 2)
    for (const s of [1, -1]) {
      const g = w.clone()
      g.translate(s * (cabW / 2 + 0.006), 0, 0)
      b.add('glass', g)
    }
  }

  // fender flares
  const arcStart = Math.asin((bottom - archYc) / (archR + 0.02))
  const flare = new TorusGeometry(archR + 0.02, 0.07, 5, 16, Math.PI - arcStart * 2)
  flare.rotateZ(arcStart)
  flare.rotateY(Math.PI / 2)
  flare.scale(1.7, 1, 1)
  for (const z of [fz, rz]) for (const s of [1, -1]) b.add('trim', flare, new Matrix4().makeTranslation(s * (hw + 0.005), archYc, z))

  // ---- front end ------------------------------------------------------------------
  b.box('plastic', [1.12, 0.34, 0.06], [0, 0.56, front + 0.03])
  for (const y of [0.46, 0.56, 0.66]) b.box('chrome', [1.02, 0.025, 0.02], [0, y, front + 0.065])
  const headlights: V3[] = []
  for (const s of [1, -1]) {
    b.box('plastic', [0.36, 0.2, 0.04], [s * 0.76, 0.62, front + 0.025])
    b.box('headlight', [0.3, 0.14, 0.04], [s * 0.76, 0.62, front + 0.05])
    b.box('amber', [0.14, 0.06, 0.04], [s * 0.76, 0.48, front + 0.04])
    b.box('red', [0.06, 0.1, 0.1], [s * 0.6, 0.22, front + 0.33])
    headlights.push([s * 0.76, 0.62, front + 0.08])
  }
  b.box('steel', [W + 0.12, 0.26, 0.3], [0, 0.22, front + 0.14])
  b.box('paint', [0.92, 0.04, 0.8], [0, 0.945, (zW + front) / 2 + 0.25], [0.055, 0, 0])
  b.box('steel', [1.1, 0.04, 1.0], [0, -0.03, fz + 0.3])
  if (spec.accessories.bullBar) {
    const z0 = front + 0.26
    for (const s of [1, -1]) {
      b.tube('steel', [s * 0.34, 0.34, z0], [s * 0.34, 0.98, z0 - 0.1], 0.04)
      b.tube('steel', [s * 0.34, 0.75, z0 - 0.05], [s * 0.86, 0.62, z0 - 0.18], 0.035)
      // round spotlights on the bar
      b.disc('steel', 0.12, 0.1, [s * 0.18, 1.04, z0 - 0.11])
      b.disc('headlight', 0.095, 0.02, [s * 0.18, 1.04, z0 - 0.05])
    }
    b.tube('steel', [0.36, 0.98, z0 - 0.1], [-0.36, 0.98, z0 - 0.1], 0.04)
  }

  // ---- rear end ---------------------------------------------------------------------
  b.box('steel', [W + 0.08, 0.22, 0.24], [0, 0.24, rear - 0.12])
  // silencer and tail pipe
  b.tube('steel', [-0.6, 0.06, rear + 0.75], [-0.6, 0.06, rear + 0.25], 0.085, 10)
  b.tube('chrome', [-0.6, 0.06, rear + 0.25], [-0.6, 0.06, rear - 0.24], 0.045)
  // big wrap-around lamp clusters: amber over red over white
  const tails: V3[] = []
  const reverses: V3[] = []
  const tx = hw - 0.11
  const ty = pickup ? 0.79 : 0.74
  for (const s of [1, -1]) {
    b.box('plastic', [0.25, 0.56, 0.06], [s * tx, ty, rear - 0.015])
    b.box('amber', [0.19, 0.1, 0.06], [s * tx, ty + 0.19, rear - 0.035])
    b.box('taillight', [0.2, 0.24, 0.07], [s * tx, ty + 0.005, rear - 0.04])
    b.box('taillight', [0.05, 0.24, 0.16], [s * (hw + 0.012), ty + 0.005, rear + 0.05])
    b.box('reverse', [0.19, 0.1, 0.06], [s * tx, ty - 0.185, rear - 0.035])
    // LED strip in the bumper + reflector
    b.box('taillight', [0.34, 0.055, 0.03], [s * 0.64, 0.3, rear - 0.25])
    b.box('reverse', [0.12, 0.055, 0.03], [s * 0.38, 0.3, rear - 0.25])
    tails.push([s * tx, ty + 0.01, rear - 0.12])
    reverses.push([s * tx, ty - 0.185, rear - 0.12])
    // recovery points and mud flaps
    b.box('red', [0.07, 0.11, 0.1], [s * 0.52, 0.16, rear - 0.27])
    b.box('plastic', [0.3, 0.34, 0.025], [s * (spec.track / 2), -0.02, rz - spec.wheelRadius - 0.2], [0.12, 0, 0])
    b.box('plastic', [0.3, 0.26, 0.025], [s * (spec.track / 2), 0.02, fz - spec.wheelRadius - 0.2], [0.12, 0, 0])
  }
  const stopLamp: V3 = pickup ? [0, 1.56, d.cabBack - 0.02] : [0, 1.6, rear + 0.1]
  b.box('taillight', [0.62, 0.06, 0.05], stopLamp)
  b.box('plate', [0.42, 0.13, 0.02], [pickup ? 0 : 0.55, pickup ? 0.3 : 0.3, rear - 0.255])

  // ---- pickup bed / wagon tailgate -------------------------------------------------------
  if (pickup) {
    const bedFront = d.cabBack - 0.02
    const bedLen = bedFront - rear
    const bedMid = (bedFront + rear) / 2
    b.box('bedLiner', [W - 0.14, 0.04, bedLen - 0.06], [0, 0.66, bedMid])
    for (const s of [1, -1]) {
      b.box('paint', [0.07, 0.38, bedLen + 0.02], [s * (hw - 0.035), 0.79, bedMid])
      b.box('plastic', [0.1, 0.03, bedLen + 0.04], [s * (hw - 0.035), 0.995, bedMid])
    }
    b.box('paint', [W, 0.38, 0.07], [0, 0.79, bedFront - 0.035])
    b.box('paint', [W, 0.38, 0.07], [0, 0.79, rear + 0.035])
    if (spec.accessories.rollBar) {
      const zr = bedFront - 0.24
      for (const s of [1, -1]) {
        b.tube('steel', [s * 0.8, 0.98, zr], [s * 0.8, 1.55, zr], 0.04)
        b.tube('steel', [s * 0.8, 1.55, zr], [s * 0.62, 0.98, zr - 0.55], 0.03)
      }
      b.tube('steel', [0.8, 1.55, zr], [-0.8, 1.55, zr], 0.04)
    }
  } else {
    b.box('plastic', [0.004, 0.7, 0.012], [hw - 0.6, 0.6, rear - 0.004])
  }

  // ---- spare wheel -----------------------------------------------------------------------
  const wheel = createWheelGeometries(spec.wheelRadius, spec.wheelWidth, spec.tyre)
  const spare = new Matrix4()
  if (spec.accessories.spare === 'none') {
    // no spare fitted
  } else if (spec.accessories.spare === 'bed' && pickup) {
    spare.compose(new Vector3(0, 0.86, (d.cabBack + rear) / 2 - 0.1), new Quaternion().setFromEuler(new Euler(0, 0, Math.PI / 2)), new Vector3(0.92, 0.92, 0.92))
  } else {
    spare.compose(new Vector3(0, 0.66, rear - 0.2), new Quaternion().setFromEuler(new Euler(0, Math.PI / 2, 0)), new Vector3(0.95, 0.95, 0.95))
    b.box('steel', [0.5, 0.08, 0.1], [0, 0.66, rear - 0.05])
  }
  if (spec.accessories.spare !== 'none') {
    b.add('tire', wheel.tire, spare)
    b.add('rim', wheel.rim, spare)
    b.add('rimAccent', wheel.accent, spare)
  }

  // ---- chassis -----------------------------------------------------------------------------
  const frameLen = d.length - 0.35
  for (const s of [1, -1]) b.box('frame', [0.1, 0.18, frameLen], [s * 0.45, 0.02, d.mid])
  b.box('frame', [0.8, 0.12, 0.1], [0, 0.02, fz - 0.55])
  b.box('frame', [0.8, 0.12, 0.1], [0, 0.02, rz + 0.45])
  b.box('frame', [0.4, 0.3, 0.5], [0, -0.02, (fz + rz) / 2 + 0.3])

  // ---- sides: rock sliders, seams, handles, mirrors, antenna ---------------------------------------
  const sliderBack = pickup ? d.cabBack + 0.02 : rz + 0.62
  for (const s of [1, -1]) {
    b.tube('steel', [s * (hw + 0.02), 0.12, sliderBack], [s * (hw + 0.02), 0.12, fz - 0.62], 0.05)
    for (const z of [zW - 0.03, bPillar]) b.box('plastic', [0.004, 0.8, 0.012], [s * (hw + 0.002), 0.55, z])
    b.box('steel', [0.02, 0.04, 0.16], [s * (hw + 0.01), 0.8, bPillar + 0.12])
    b.box('plastic', [0.12, 0.03, 0.03], [s * (cabW / 2 + 0.07), 1.06, zW - 0.14])
    b.box('plastic', [0.05, 0.17, 0.24], [s * (cabW / 2 + 0.14), 1.1, zW - 0.18])
  }
  b.tube('plastic', [hw - 0.08, 0.92, fz + 0.25], [hw - 0.08, 2.15, fz + 0.15], 0.008, 4)

  // ---- snorkel -------------------------------------------------------------------------------
  if (spec.accessories.snorkel) {
    b.tube('plastic', [-(hw + 0.03), 0.55, zW + 0.06], [-(hw + 0.03), 1.66, zW + 0.06], 0.055)
    b.box('plastic', [0.13, 0.13, 0.2], [-(hw + 0.03), 1.71, zW + 0.11])
  }

  // ---- roof rack, light bar, cargo ---------------------------------------------------------------------
  if (spec.accessories.roofRack) {
    const rf = zW - 0.62
    const rb = pickup ? roofBack + 0.05 : rear + 0.25
    const len = rf - rb
    const mid = (rf + rb) / 2
    const rx = cabW / 2 - 0.08
    const y = 1.74
    for (const s of [1, -1]) {
      b.box('frame', [0.05, 0.05, len], [s * rx, y, mid])
      for (const z of [rb + 0.15, rf - 0.15]) b.box('frame', [0.05, 0.08, 0.05], [s * rx, y - 0.06, z])
    }
    for (let i = 0; i <= Math.round(len / 0.45); i++) b.box('frame', [rx * 2, 0.03, 0.04], [0, y - 0.005, rb + (i * len) / Math.round(len / 0.45)])
    b.box('steel', [rx * 2 - 0.1, 0.08, 0.1], [0, y + 0.06, rf - 0.02])
    b.box('lightbar', [rx * 2 - 0.2, 0.05, 0.02], [0, y + 0.06, rf + 0.035])
    // cargo: case(s), jerry can, recovery boards
    const caseLen = Math.min(1.0, len * 0.42)
    b.box('case', [0.85, 0.32, caseLen], [0.32 - 0.12, y + 0.18, rb + caseLen / 2 + 0.1])
    if (len > 2) b.box('case', [0.6, 0.26, 0.55], [0.12, y + 0.15, rb + caseLen + 0.45])
    b.box('red', [0.18, 0.32, 0.36], [-rx + 0.18, y + 0.18, rb + 0.3])
    for (const s of [0, 1]) {
      const bx = -rx + 0.25 + s * 0.36
      const bz = Math.min(rf - 0.7, mid + 0.25)
      b.box('boards', [0.32, 0.04, 1.15], [bx, y + 0.045 + s * 0.045, bz])
      for (let k = 0; k < 5; k++) b.box('boards', [0.26, 0.03, 0.05], [bx, y + 0.075 + s * 0.045, bz - 0.45 + k * 0.22])
    }
  }

  // ---- fine detail --------------------------------------------------------------------
  // headlamp bezels + daytime strips, number plate, winch drum with hawse and hook
  for (const s of [1, -1]) {
    b.box('chrome', [0.34, 0.02, 0.05], [s * 0.76, 0.7, front + 0.052])
    b.box('chrome', [0.34, 0.02, 0.05], [s * 0.76, 0.54, front + 0.052])
    b.disc('lens', 0.055, 0.02, [s * 0.69, 0.62, front + 0.075], 12)
    b.disc('lens', 0.055, 0.02, [s * 0.83, 0.62, front + 0.075], 12)
    b.box('lightbar', [0.2, 0.035, 0.02], [s * 0.8, 0.33, front + 0.295])
    // bumper wings, jacking bosses, side steps
    b.box('steel', [0.2, 0.2, 0.34], [s * (hw + 0.02), 0.24, front + 0.02], [0, s * 0.35, 0])
    b.box('steel', [0.14, 0.04, 0.5], [s * (hw + 0.07), 0.14, (fz + rz) / 2 + 0.1])
    // fender bolts
    for (const z of [fz, rz]) for (let i = 0; i < 5; i++) {
      const a = 0.5 + i * 0.54
      b.disc('steel', 0.018, 0.02, [s * (hw + 0.1), archYc + Math.sin(a) * (archR + 0.02), z + Math.cos(a) * (archR + 0.02)], 6)
    }
    // door mouldings, window trim, grab handle, fuel flap
    b.box('plastic', [0.018, 0.07, bPillar - (pickup ? d.cabBack : rear) + 0.9], [s * (hw + 0.006), 0.42, (zW + (pickup ? d.cabBack : rear + 0.5)) / 2])
    b.box('trim', [0.012, 0.035, zW - cabBase - 0.1], [s * (cabW / 2 + 0.008), 0.985, (zW + cabBase) / 2])
    // indicators on the mirrors
    b.box('amber', [0.02, 0.035, 0.12], [s * (cabW / 2 + 0.165), 1.15, zW - 0.18])
    // side marker light near the front corner (glows brighter with the headlights)
    b.box('plastic', [0.02, 0.07, 0.16], [s * (hw + 0.008), 0.7, front - 0.17])
    b.box('amber', [0.02, 0.05, 0.13], [s * (hw + 0.016), 0.7, front - 0.17])
    b.box('glass', [0.06, 0.13, 0.012], [s * (cabW / 2 + 0.14), 1.1, zW - 0.302])
    // wipers
    b.tube('plastic', [s * 0.1, 0.985, zW + 0.03], [s * 0.55, 1.16, zW - 0.08], 0.011, 4)
  }
  b.box('plate', [0.46, 0.14, 0.02], [0, 0.22, front + 0.3])
  b.tube('steel', [0.2, 0.4, front + 0.14], [-0.2, 0.4, front + 0.14], 0.075, 10)
  b.tube('strap', [0.14, 0.4, front + 0.14], [-0.14, 0.4, front + 0.14], 0.085, 10)
  b.box('chrome', [0.3, 0.07, 0.04], [0, 0.36, front + 0.3])
  b.box('red', [0.06, 0.06, 0.1], [0, 0.35, front + 0.36])
  // hood: louvres and latches
  for (const s of [1, -1]) for (let i = 0; i < 4; i++) b.box('plastic', [0.2, 0.012, 0.03], [s * 0.28, 0.975, (zW + front) / 2 + 0.35 - i * 0.07], [0.055, 0, 0])
  b.tube('plastic', [-0.3, 1.64, roofBack + 0.35], [-0.3, 2.0, roofBack + 0.25], 0.007, 4)
  if (spec.accessories.roofRack) {
    const rf = zW - 0.62
    const rb = pickup ? roofBack + 0.05 : rear + 0.25
    const rx = cabW / 2 - 0.08
    // rolled awning along the side, straps over the cargo, side rails, hi-lift jack
    b.tube('canvas', [rx + 0.14, 1.79, rb + 0.05], [rx + 0.14, 1.79, rf - 0.05], 0.085, 10)
    for (let z = rb + 0.15; z < rf; z += 0.55) b.tube('strap', [rx + 0.14, 1.79, z], [rx + 0.14, 1.79, z + 0.035], 0.09, 10)
    for (const s of [1, -1]) b.tube('frame', [s * rx, 1.9, rb], [s * rx, 1.9, rf], 0.018, 6)
    for (const z of [rb, (rb + rf) / 2, rf]) for (const s of [1, -1]) b.tube('frame', [s * rx, 1.76, z], [s * rx, 1.9, z], 0.016, 5)
    const caseLen = Math.min(1.0, (rf - rb) * 0.42)
    for (const f of [0.25, 0.75]) b.box('strap', [0.87, 0.335, 0.035], [0.2, 1.922, rb + 0.1 + caseLen * f])
    b.box('steel', [0.86, 0.02, caseLen + 0.01], [0.2, 2.06, rb + 0.1 + caseLen / 2])
    for (const f of [0.2, 0.8]) b.box('chrome', [0.02, 0.07, 0.06], [0.2 + 0.43, 1.98, rb + 0.1 + caseLen * f])
    if (!pickup) {
      b.tube('red', [-rx - 0.06, 1.82, rb + 0.5], [-rx - 0.06, 1.82, rb + 1.5], 0.025, 6)
      b.box('red', [0.06, 0.16, 0.1], [-rx - 0.06, 1.82, rb + 0.6])
      // rear ladder
      for (const lx of [-0.72, -0.5]) b.tube('steel', [lx, 0.72, rear - 0.07], [lx, 1.72, rear + 0.1], 0.016, 5)
      for (let i = 0; i < 4; i++) b.tube('steel', [-0.72, 0.85 + i * 0.22, rear - 0.05 + i * 0.037], [-0.5, 0.85 + i * 0.22, rear - 0.05 + i * 0.037], 0.013, 5)
      // swing-out jerry can
      b.box('red', [0.2, 0.44, 0.2], [0.62, 0.92, rear - 0.16])
      b.box('steel', [0.22, 0.03, 0.22], [0.62, 0.92, rear - 0.16])
      b.box('plastic', [0.012, 0.8, 0.01], [0.35, 0.75, rear - 0.006])
    } else {
      // load in the bed: cooler, roll bag, box
      const bz = d.cabBack - 0.4
      b.box('plate', [0.55, 0.36, 0.4], [0.5, 0.86, bz])
      b.box('steel', [0.57, 0.05, 0.42], [0.5, 1.05, bz])
      b.box('case', [0.6, 0.3, 0.42], [-0.45, 0.84, bz])
      b.tube('canvas', [-0.8, 1.06, bz], [-0.1, 1.06, bz], 0.11, 10)
      for (const x of [-0.65, -0.25]) b.tube('strap', [x, 1.06, bz], [x + 0.04, 1.06, bz], 0.115, 10)
    }
  }

  const lightBar: V3 | null = spec.accessories.roofRack ? [0, 1.8, zW - 0.56] : null
  const visual: TruckVisual = { parts: b.build(), headlights, tails, reverses, stopLamp, lightBar, rear }
  cache.set(key, visual)
  return visual
}

// ---------------------------------------------------------------------------------------------
// Wheels & suspension
// ---------------------------------------------------------------------------------------------

const wheelCache = new Map<string, { tire: BufferGeometry; rim: BufferGeometry; accent: BufferGeometry }>()

/** Tyre (lathe carcass + tread lugs), rim and beadlock ring. Wheel axis = X, outer face = +X. */
export function createWheelGeometries(R: number, width: number, tread: TyreKind = 'all') {
  const key = `${R}:${width}:${tread}`
  const hit = wheelCache.get(key)
  if (hit) return hit
  const W = width / 2
  const k = R / 0.45
  const profile = [
    [0.27 * k, -W * 0.85], [0.36 * k, -W], [0.42 * k, -W * 0.97], [R - 0.004, -W * 0.72], [R, -W * 0.3],
    [R, W * 0.3], [R - 0.004, W * 0.72], [0.42 * k, W * 0.97], [0.36 * k, W], [0.27 * k, W * 0.85],
  ].map(([r, y]) => new Vector2(r, y))
  const carcass = new LatheGeometry(profile, 32)
  carcass.rotateZ(-Math.PI / 2)
  const tireParts: BufferGeometry[] = [carcass]
  // mud tyres: few tall lugs; rock tyres: wide, low blocks
  const count = tread === 'mud' ? 18 : tread === 'rock' ? 22 : 24
  const lugH = tread === 'mud' ? 0.05 : 0.03
  const lugL = tread === 'mud' ? 0.085 : tread === 'rock' ? 0.115 : 0.09
  for (let i = 0; i < count; i++) {
    for (const side of [-1, 1]) {
      const lug = new BoxGeometry(0.13 * k, lugH, lugL * k)
      lug.translate(side * W * 0.45, R + 0.008, 0)
      lug.rotateX(((i + (side > 0 ? 0.5 : 0)) / count) * Math.PI * 2)
      tireParts.push(lug)
    }
    for (const side of [-1, 1]) {
      const blk = new BoxGeometry(0.05, 0.06, 0.07)
      blk.translate(side * (W - 0.01), R - 0.035, 0)
      blk.rotateX(((i + 0.25) / count) * Math.PI * 2)
      tireParts.push(blk)
    }
  }
  const tire = mergeGeometries(tireParts)!
  const rimR = 0.285 * k
  const barrel = new CylinderGeometry(rimR, rimR, width * 0.69, 24, 1, true)
  barrel.rotateZ(-Math.PI / 2)
  barrel.translate(-0.03, 0, 0)
  const face = new CylinderGeometry(rimR - 0.023, rimR - 0.023, 0.025, 24)
  face.rotateZ(-Math.PI / 2)
  face.translate(0.055, 0, 0)
  const hub = new CylinderGeometry(0.075, 0.09, 0.07, 12)
  hub.rotateZ(-Math.PI / 2)
  hub.translate(0.09, 0, 0)
  const rimParts: BufferGeometry[] = [barrel, face, hub]
  for (let i = 0; i < 6; i++) {
    const spoke = new BoxGeometry(0.03, 0.065, rimR * 0.7)
    spoke.translate(0.075, 0, rimR * 0.52)
    spoke.rotateX((i / 6) * Math.PI * 2)
    rimParts.push(spoke)
  }
  const rim = mergeGeometries(rimParts)!
  const ring = new TorusGeometry(rimR, 0.018, 5, 32)
  ring.rotateY(Math.PI / 2)
  ring.translate(0.085, 0, 0)
  const accentParts: BufferGeometry[] = [ring]
  for (let i = 0; i < 12; i++) {
    const bolt = new CylinderGeometry(0.01, 0.01, 0.02, 5)
    bolt.rotateZ(-Math.PI / 2)
    bolt.translate(0.1, rimR, 0)
    bolt.rotateX((i / 12) * Math.PI * 2)
    accentParts.push(bolt)
  }
  const accent = mergeGeometries(accentParts)!
  const out = { tire, rim, accent }
  wheelCache.set(key, out)
  return out
}

/** Helix along Y, unit height, centred at the origin – scaled to the coilover length each frame. */
class Helix extends Curve<Vector3> {
  constructor(private radius: number, private turns: number) {
    super()
  }
  getPoint(t: number, target = new Vector3()) {
    const a = t * Math.PI * 2 * this.turns
    return target.set(Math.cos(a) * this.radius, t - 0.5, Math.sin(a) * this.radius)
  }
}

let suspensionGeo: { unitCylinder: BufferGeometry; spring: BufferGeometry; pumpkin: BufferGeometry } | null = null

export function createSuspensionGeometries() {
  if (suspensionGeo) return suspensionGeo
  const unitCylinder = new CylinderGeometry(1, 1, 1, 8, 1)
  const spring = new TubeGeometry(new Helix(0.075, 7), 120, 0.012, 4, false)
  const pumpkin = new CylinderGeometry(0.17, 0.17, 0.2, 14)
  pumpkin.rotateX(Math.PI / 2)
  suspensionGeo = { unitCylinder, spring, pumpkin }
  return suspensionGeo
}


// ---- cab interior (only built and drawn for the driver's view) ---------------------------------

/** Where the driver sits (left-hand drive), in the truck's body frame: eye and steering-wheel centre. */
export function driverSeat(spec: TruckSpec) {
  const zW = bodyDims(spec).windshieldBase
  const x = ((spec.bodyWidth - 0.22) / 2) * 0.46
  // the dashboard and the steering wheel sit low (their tops ~22° below the eye line), so
  // the whole hood and the trail just past it show over them, with plenty of windshield
  return { x, eyeY: 1.42, eyeZ: zW - 1.0, wheel: [x, 1.04, zW - 0.6] as V3, tilt: 0.44 }
}

export interface TruckInterior {
  /** dashboard, gauges, console, door panels, pillars, roof lining, seats */
  parts: { mat: MatKey; geometry: BufferGeometry }[]
  /** the steering wheel around its own centre, facing +Z (turned toward the driver by the model) */
  wheel: { mat: MatKey; geometry: BufferGeometry }[]
}
const interiorCache = new Map<string, TruckInterior>()

/**
 * A simple cabin to see from the driver's seat. The body is solid and its
 * faces point outwards, so from inside only these parts are drawn: they give
 * the cab its dashboard, pillars and roof around the view of the hood.
 */
export function buildInterior(spec: TruckSpec): TruckInterior {
  const key = `${spec.id}:${spec.bodyWidth}:${spec.frontAxle}:${spec.rearAxle}:${spec.body}`
  const hit = interiorCache.get(key)
  if (hit) return hit
  const b = new PartBuilder()
  const d = bodyDims(spec)
  const zW = d.windshieldBase
  const cabW = spec.bodyWidth - 0.22
  const hw = cabW / 2
  const seat = driverSeat(spec)
  const dx = seat.x
  // the cabin ends a little behind the seats (at the back wall on a pickup)
  const back = Math.max(spec.body === 'pickup' ? d.cabBack + 0.08 : zW - 1.9, zW - 1.9)
  const len = zW - 0.1 - back
  const mid = (zW - 0.1 + back) / 2

  // floor mat over the top of the body
  b.box('plastic', [cabW - 0.1, 0.02, len], [0, 0.975, mid])
  // low dashboard with a padded top (just above the hood line, so it hides none of the hood)
  b.box('plastic', [cabW - 0.08, 0.12, 0.38], [0, 0.975, zW - 0.31])
  b.box('case', [cabW - 0.12, 0.03, 0.3], [0, 1.045, zW - 0.27])
  // instrument binnacle and two gauges facing the driver
  b.box('plastic', [0.44, 0.08, 0.16], [dx, 1.09, zW - 0.47])
  for (const o of [-0.1, 0.1]) {
    b.disc('plate', 0.05, 0.01, [dx + o, 1.09, zW - 0.552])
    b.box('red', [0.006, 0.038, 0.004], [dx + o, 1.1, zW - 0.559], [0, 0, 0.7])
  }
  // centre console and gear lever
  b.box('plastic', [0.26, 0.16, 0.75], [0, 1.03, zW - 0.95])
  b.tube('steel', [0, 1.11, zW - 0.85], [0, 1.25, zW - 0.9], 0.012)
  b.box('plastic', [0.05, 0.05, 0.05], [0, 1.27, zW - 0.9])
  // steering column
  b.tube('plastic', [dx, 0.95, zW - 0.42], [dx, 1.03, zW - 0.58], 0.035)
  for (const s of [1, -1]) {
    // door panel with an arm rest
    b.box('plastic', [0.08, 0.16, len], [s * (hw - 0.05), 0.98, mid])
    b.box('case', [0.1, 0.04, 0.4], [s * (hw - 0.1), 1.06, seat.eyeZ])
    // A-pillar along the windshield edge
    b.tube('plastic', [s * (hw - 0.07), 1.0, zW - 0.08], [s * (hw - 0.08), 1.56, zW - 0.56], 0.04)
    // sun visor
    b.box('canvas', [0.42, 0.02, 0.18], [s * 0.38, 1.552, zW - 0.7], [0.2, 0, 0])
    // seat back
    b.box('canvas', [0.5, 0.56, 0.12], [s * dx, 1.26, seat.eyeZ - 0.38], [-0.18, 0, 0])
  }
  // roof lining, the header above the windshield and the rear-view mirror
  b.box('canvas', [cabW - 0.1, 0.03, zW - 0.56 - back], [0, 1.575, (zW - 0.56 + back) / 2])
  // (thin and high, so the windshield opening reaches well above the driver's eye line)
  b.box('plastic', [cabW - 0.1, 0.03, 0.08], [0, 1.565, zW - 0.6])
  b.box('plastic', [0.24, 0.07, 0.025], [0, 1.5, zW - 0.62])

  // steering wheel: rim, three spokes and the hub (local +Y is the bottom spoke once turned to the driver)
  const w = new PartBuilder()
  w.add('plastic', new TorusGeometry(0.19, 0.02, 8, 28))
  w.box('plastic', [0.17, 0.035, 0.015], [0.095, 0, 0])
  w.box('plastic', [0.17, 0.035, 0.015], [-0.095, 0, 0])
  w.box('plastic', [0.035, 0.17, 0.015], [0, 0.095, 0])
  w.disc('case', 0.055, 0.04, [0, 0, 0])

  const out = { parts: b.build(), wheel: w.build() }
  interiorCache.set(key, out)
  return out
}
