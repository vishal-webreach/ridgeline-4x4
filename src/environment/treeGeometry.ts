import { BufferGeometry, Color, Float32BufferAttribute, IcosahedronGeometry, Vector3 } from 'three'
import { mulberry32, type Rand } from './noise'

/**
 * Trees built branch by branch. Geometry is written as raw triangles with
 * hand-set normals (outward + up) so foliage shades as one soft volume, and
 * vertex colours carry the inner-shadow → bright-tip gradient.
 * Every species has a near and a far (distance LOD) version.
 */
export type TreeSpecies = 0 | 1 | 2 // conifer, broadleaf, dead snag
export const TREE_SPECIES: TreeSpecies[] = [0, 1, 2]

class Builder {
  pos: number[] = []
  nor: number[] = []
  col: number[] = []

  vert(p: Vector3, n: Vector3, c: Color, k = 1) {
    this.pos.push(p.x, p.y, p.z)
    this.nor.push(n.x, n.y, n.z)
    this.col.push(c.r * k, c.g * k, c.b * k)
  }

  tri(a: Vector3, b: Vector3, c: Vector3, n: [Vector3, Vector3, Vector3], col: [Color, Color, Color]) {
    this.vert(a, n[0], col[0])
    this.vert(b, n[1], col[1])
    this.vert(c, n[2], col[2])
  }

  /** Tapered cylinder between two points. */
  limb(a: Vector3, b: Vector3, ra: number, rb: number, sides: number, c: Color, rand: Rand) {
    const dir = b.clone().sub(a).normalize()
    const u = new Vector3(Math.abs(dir.y) > 0.9 ? 1 : 0, Math.abs(dir.y) > 0.9 ? 0 : 1, 0).cross(dir).normalize()
    const v = dir.clone().cross(u)
    const ring = (o: Vector3, r: number, i: number) => {
      const t = (i / sides) * Math.PI * 2
      const n = u.clone().multiplyScalar(Math.cos(t)).addScaledVector(v, Math.sin(t))
      return { p: o.clone().addScaledVector(n, r), n }
    }
    for (let i = 0; i < sides; i++) {
      const k = 0.8 + rand() * 0.4
      const cc = c.clone().multiplyScalar(k)
      const a0 = ring(a, ra, i)
      const a1 = ring(a, ra, i + 1)
      const b0 = ring(b, rb, i)
      const b1 = ring(b, rb, i + 1)
      this.tri(a0.p, b0.p, a1.p, [a0.n, b0.n, a1.n], [cc, cc, cc])
      if (rb > 0.004) this.tri(a1.p, b0.p, b1.p, [a1.n, b0.n, b1.n], [cc, cc, cc])
    }
  }

  build() {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new Float32BufferAttribute(this.nor, 3))
    g.setAttribute('color', new Float32BufferAttribute(this.col, 3))
    g.computeBoundingSphere()
    return g
  }
}

const V = (x: number, y: number, z: number) => new Vector3(x, y, z)

function conifer(near: boolean, rich: boolean) {
  const b = new Builder()
  const rand = mulberry32(near ? 12 : 13)
  const bark = new Color('#59423a')
  const inner = new Color('#17271d')
  const mid = new Color('#33503a')
  const tip = new Color('#6a8557')
  const height = 9.6
  b.limb(V(0, -0.4, 0), V(0, height * 0.55, 0), 0.27, 0.15, near ? 8 : 5, bark, rand)
  b.limb(V(0, height * 0.55, 0), V(0, height, 0), 0.15, 0.02, near ? 6 : 4, bark, rand)
  if (near) {
    const tiers = rich ? 16 : 11
    for (let t = 0; t < tiers; t++) {
      const f = t / (tiers - 1)
      const y = 1.5 + f * (height - 1.75)
      const reach = 2.25 * Math.pow(1 - f, 0.82) + 0.22
      const n = Math.round((rich ? 6 : 5) + (rich ? 5 : 3.5) * (1 - f))
      const twist = rand() * Math.PI * 2
      for (let i = 0; i < n; i++) {
        const ang = twist + (i / n) * Math.PI * 2 + (rand() - 0.5) * 0.5
        const len = reach * (0.72 + rand() * 0.5)
        const droop = len * (0.22 + rand() * 0.22) * (1 - f * 0.6)
        const out = V(Math.cos(ang), 0, Math.sin(ang))
        const side = V(-out.z, 0, out.x)
        const w = len * ((rich ? 0.22 : 0.29) + rand() * 0.09)
        const y0 = y + (rand() - 0.5) * 0.22
        const root = out.clone().multiplyScalar(0.06).setY(y0 + 0.1)
        const ridge = out.clone().multiplyScalar(len * 0.5).setY(y0 + 0.07 - droop * 0.32)
        const end = out.clone().multiplyScalar(len).setY(y0 - droop)
        const at = (along: number, across: number, drop: number) =>
          out.clone().multiplyScalar(len * along).addScaledVector(side, w * across).setY(y0 - droop * along - drop)
        const nUp = V(0, 0.75, 0).addScaledVector(out, 0.65).normalize()
        const nOut = V(0, 0.35, 0).addScaledVector(out, 0.94).normalize()
        const jitter = 0.82 + rand() * 0.36
        const ci = inner.clone().multiplyScalar(jitter)
        const cm = mid.clone().multiplyScalar(jitter)
        const ct = tip.clone().multiplyScalar(jitter)
        // two jagged wings either side of the drooping ridge
        for (const s of [1, -1]) {
          const p1 = at(0.3, s * 0.72, 0.1)
          const p2 = at(0.46, s * 0.42, 0.04)
          const p3 = at(0.68, s * 0.78, 0.12)
          this_tri(b, root, p1, ridge, nUp, ci, cm, cm)
          this_tri(b, ridge, p2, p3, nOut, cm, cm, ct)
          this_tri(b, ridge, p3, end, nOut, cm, ct, ct)
        }
      }
    }
    // leader
    b.limb(V(0, height - 0.5, 0), V(0, height + 0.5, 0), 0.1, 0.003, 4, tip, rand)
  } else {
    const tiers = 6
    const sides = 7
    for (let t = 0; t < tiers; t++) {
      const f = t / (tiers - 1)
      const y = 1.4 + f * (height - 2.4)
      const reach = 2.2 * Math.pow(1 - f, 0.8) + 0.35
      const h = 2.3 - f * 0.9
      const top = V(0, y + h, 0)
      for (let i = 0; i < sides; i++) {
        const a0 = ((i + t * 0.4) / sides) * Math.PI * 2
        const a1 = ((i + 1 + t * 0.4) / sides) * Math.PI * 2
        const am = (a0 + a1) / 2
        const r0 = reach * (0.8 + rand() * 0.35)
        const P = (a: number, r: number, yy: number) => V(Math.cos(a) * r, yy, Math.sin(a) * r)
        const n = V(Math.cos(am), 0.6, Math.sin(am)).normalize()
        const j = 0.8 + rand() * 0.4
        this_tri(b, top, P(a1, reach * 0.62, y + 0.1), P(am, r0, y - 0.25), n, mid.clone().multiplyScalar(j), mid.clone().multiplyScalar(j * 0.8), tip.clone().multiplyScalar(j * 0.85))
        this_tri(b, top, P(am, r0, y - 0.25), P(a0, reach * 0.62, y + 0.1), n, mid.clone().multiplyScalar(j), tip.clone().multiplyScalar(j * 0.85), mid.clone().multiplyScalar(j * 0.8))
      }
    }
  }
  return b.build()
}

function this_tri(b: Builder, p0: Vector3, p1: Vector3, p2: Vector3, n: Vector3, c0: Color, c1: Color, c2: Color) {
  b.tri(p0, p1, p2, [n, n, n], [c0, c1, c2])
}

function leafBlob(b: Builder, center: Vector3, r: number, detail: number, rand: Rand, dark: Color, light: Color, crown: Vector3) {
  const ico = new IcosahedronGeometry(r, detail)
  const p = ico.getAttribute('position')
  const pts: Vector3[] = []
  const seen = new Map<string, number>()
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(2)},${p.getY(i).toFixed(2)},${p.getZ(i).toFixed(2)}`
    let k = seen.get(key)
    if (k === undefined) {
      k = 0.78 + rand() * 0.42
      seen.set(key, k)
    }
    pts.push(V(p.getX(i) * k, p.getY(i) * k * 0.82, p.getZ(i) * k).add(center))
  }
  for (let i = 0; i < pts.length; i += 3) {
    const face = pts[i].clone().add(pts[i + 1]).add(pts[i + 2]).divideScalar(3)
    const flat = pts[i + 1].clone().sub(pts[i]).cross(pts[i + 2].clone().sub(pts[i])).normalize()
    // half faceted, half rounded: crisp leaf clumps with a soft overall volume
    const n = face.clone().sub(crown).normalize().lerp(flat, 0.55).normalize()
    const h = Math.min(1, Math.max(0, (face.y - crown.y + 2.2) / 4.4))
    const c = dark.clone().lerp(light, h * 0.8 + rand() * 0.2)
    b.tri(pts[i], pts[i + 1], pts[i + 2], [n, n, n], [c, c, c])
  }
}

function broadleaf(near: boolean, rich: boolean) {
  const b = new Builder()
  const rand = mulberry32(77)
  const bark = new Color('#6b5241')
  const dark = new Color('#2b4227')
  const light = new Color('#83984f')
  const fork = V(0, 2.5, 0)
  b.limb(V(0, -0.4, 0), fork, 0.3, 0.2, near ? 8 : 5, bark, rand)
  const ends = [V(1.25, 4.4, 0.3), V(-1.15, 4.5, -0.5), V(0.1, 4.9, 1.1), V(0.2, 5.3, -0.9)]
  for (const e of near ? ends : ends.slice(0, 2)) b.limb(fork, e, 0.17, 0.06, near ? 6 : 4, bark, rand)
  const crown = V(0, 4.9, 0)
  const blobs: [number, number, number, number][] = near
    ? Array.from({ length: rich ? 17 : 10 }, (_, i): [number, number, number, number] => {
        // clumps spread over a rounded crown
        const a = i * 2.399
        const h = (i + 0.5) / (rich ? 17 : 10)
        const r = Math.sin(Math.acos(1 - h * 1.75)) * 1.75
        return [Math.cos(a) * r, 6.6 - h * 2.9, Math.sin(a) * r, (rich ? 0.78 : 1) + rand() * 0.42]
      })
    : [[0, 5.5, 0, 2.0], [1.3, 4.8, 0.4, 1.5], [-1.3, 4.8, -0.4, 1.55]]
  for (const [x, y, z, r] of blobs) leafBlob(b, V(x, y, z), r, near ? 1 : 0, rand, dark, light, crown)
  return b.build()
}

function snag(near: boolean) {
  const b = new Builder()
  const rand = mulberry32(31)
  const wood = new Color('#8a7a68')
  const top = V(0.25, 7.2, -0.15)
  b.limb(V(0, -0.4, 0), V(0.1, 3.6, 0.05), 0.26, 0.17, near ? 7 : 5, wood, rand)
  b.limb(V(0.1, 3.6, 0.05), top, 0.17, 0.03, near ? 6 : 4, wood, rand)
  const n = near ? 22 : 7
  for (let i = 0; i < n; i++) {
    const f = i / n
    const y = 1.7 + f * 5
    const a = i * 2.4 + rand()
    const len = (1.35 - f * 0.85) * (0.6 + rand() * 0.6)
    const start = V(0.1 * f, y, 0)
    const end = V(Math.cos(a) * len, y + (rand() - 0.35) * 0.5, Math.sin(a) * len)
    b.limb(start, end, 0.045, 0.012, 3, wood, rand)
    if (near && rand() < 0.65) {
      const m = start.clone().lerp(end, 0.55)
      b.limb(m, m.clone().add(V((rand() - 0.5) * 0.6, 0.25 + rand() * 0.25, (rand() - 0.5) * 0.6)), 0.02, 0.006, 3, wood, rand)
    }
  }
  return b.build()
}

const cache = new Map<string, BufferGeometry>()

/** `rich` = the fullest version, for high-end tiers. */
export function getTreeGeometry(species: TreeSpecies, near: boolean, rich = true) {
  const key = `${species}${near}${rich}`
  let g = cache.get(key)
  if (!g) {
    g = species === 0 ? conifer(near, rich) : species === 1 ? broadleaf(near, rich) : snag(near)
    cache.set(key, g)
  }
  return g
}

/** Fern / shrub: arching leaflet fronds. */
export function createFernGeometry() {
  const b = new Builder()
  const rand = mulberry32(8)
  const base = new Color('#24401f')
  const tip = new Color('#7da04a')
  const n = 11
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rand() * 0.4
    const len = 0.75 + rand() * 0.45
    const rise = 0.4 + rand() * 0.35
    const out = V(Math.cos(a), 0, Math.sin(a))
    const side = V(-out.z, 0, out.x)
    const P = (f: number, w: number) => out.clone().multiplyScalar(len * f).addScaledVector(side, w).setY(rise * Math.sin(f * 2.3) * 1.1)
    const nrm = V(0, 0.9, 0).addScaledVector(out, 0.4).normalize()
    const k = 0.8 + rand() * 0.4
    const c0 = base.clone().multiplyScalar(k)
    const c1 = tip.clone().multiplyScalar(k)
    for (const s of [1, -1]) {
      this_tri(b, P(0.02, 0), P(0.35, s * 0.15), P(0.45, 0), nrm, c0, c0, c0)
      this_tri(b, P(0.45, 0), P(0.6, s * 0.17), P(0.72, 0), nrm, c0, c1, c1)
      this_tri(b, P(0.72, 0), P(0.8, s * 0.1), P(1, 0), nrm, c1, c1, c1)
    }
  }
  return b.build()
}
