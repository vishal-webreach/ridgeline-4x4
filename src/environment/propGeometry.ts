import { BufferGeometry, Color, Float32BufferAttribute, Vector3 } from 'three'
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js'
import { mulberry32 } from './noise'

/**
 * Rock shapes: 0-3 weathered boulders, 4-6 flat slabs, 7-9 angular chunks.
 * Each is the convex hull of a point set, and the collider is built from the
 * very same points - tyres touch exactly what you see.
 */
export const BOULDERS = [0, 1, 2, 3]
export const SLABS = [4, 5, 6]
export const CHUNKS = [7, 8, 9]
export const ROCK_VARIANTS = 10

const hullCache: Vector3[][] = []

function rockPoints(variant: number): Vector3[] {
  if (hullCache[variant]) return hullCache[variant]
  const rand = mulberry32(700 + variant * 31)
  const pts: Vector3[] = []
  if (variant < 4) {
    // boxy super-ellipsoid with chipped corners
    for (let i = 0; i < 46; i++) {
      const d = new Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1)
      const e = 3.2 + variant * 0.5
      const l = Math.pow(Math.abs(d.x) ** e + Math.abs(d.y) ** e + Math.abs(d.z) ** e, 1 / e) || 1
      d.divideScalar(l).multiplyScalar(0.86 + rand() * 0.16)
      d.y *= 0.86
      pts.push(d)
    }
  } else if (variant < 7) {
    // slab: flat top, broken edges
    const n = 11
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2 + rand() * 0.3
      const c = Math.cos(t)
      const sn = Math.sin(t)
      const r = (0.82 + rand() * 0.24) / Math.max(Math.abs(c), Math.abs(sn) * 1.2)
      pts.push(new Vector3(c * r * 0.86, 0.24 + rand() * 0.05, sn * r * 0.86))
      pts.push(new Vector3(c * r * 1.02, 0.02 + rand() * 0.1, sn * r * 1.02))
      pts.push(new Vector3(c * r * 0.95, -0.34, sn * r * 0.95))
    }
  } else {
    for (let i = 0; i < 13; i++) {
      const d = new Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1).normalize().multiplyScalar(0.72 + rand() * 0.42)
      pts.push(d)
    }
  }
  hullCache[variant] = pts
  return pts
}

const rockGeoCache = new Map<number, BufferGeometry>()

/** Faceted render geometry of a rock (unit size) with soft contact shading baked into vertex colours. */
export function getRockGeometry(variant: number): BufferGeometry {
  let geo = rockGeoCache.get(variant)
  if (!geo) {
    geo = new ConvexGeometry(rockPoints(variant))
    const p = geo.getAttribute('position')
    geo.setAttribute('uv', new Float32BufferAttribute(new Float32Array(p.count * 2), 2))
    geo.computeVertexNormals()
    rockGeoCache.set(variant, geo)
  }
  return geo
}

/** Points of the same rock, for convex-hull colliders. */
export function getRockHullPoints(variant: number): Float32Array {
  const pts = rockPoints(variant)
  const out = new Float32Array(pts.length * 3)
  pts.forEach((v, i) => out.set([v.x, v.y, v.z], i * 3))
  return out
}

/** Small loose stone (visual only). */
export function createPebbleGeometry() {
  const rand = mulberry32(64)
  const pts: Vector3[] = []
  for (let i = 0; i < 9; i++) pts.push(new Vector3(rand() * 2 - 1, (rand() * 2 - 1) * 0.62, rand() * 2 - 1).normalize().multiplyScalar(0.8 + rand() * 0.3))
  const g = new ConvexGeometry(pts)
  g.computeVertexNormals()
  const n = g.getAttribute('position').count
  g.setAttribute('color', new Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3))
  return g as BufferGeometry
}

/** Dead twig lying on the ground (visual only). */
export function createTwigGeometry() {
  const pos: number[] = []
  const add = (ax: number, az: number, bx: number, bz: number, w: number) => {
    const dx = bx - ax
    const dz = bz - az
    const l = Math.hypot(dx, dz) || 1
    const nx = (-dz / l) * w
    const nz = (dx / l) * w
    pos.push(ax - nx, 0, az - nz, (ax + bx) / 2, w * 2.2, (az + bz) / 2, ax + nx, 0, az + nz)
    pos.push(ax - nx, 0, az - nz, bx, w, bz, (ax + bx) / 2, w * 2.2, (az + bz) / 2)
    pos.push(ax + nx, 0, az + nz, (ax + bx) / 2, w * 2.2, (az + bz) / 2, bx, w, bz)
  }
  add(-0.6, 0, 0.6, 0.05, 0.028)
  add(0, 0.02, 0.35, 0.3, 0.018)
  add(-0.25, 0, -0.1, -0.28, 0.018)
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.computeVertexNormals()
  const n = pos.length / 3
  g.setAttribute('color', new Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3))
  return g
}

/** One grass tuft: several thin blades fanned around the origin, coloured base→tip. */
export function createGrassTuftGeometry() {
  const rand = mulberry32(31)
  const positions: number[] = []
  const colors: number[] = []
  const base = new Color('#33491f')
  const tip = new Color('#a9ad62')
  const blades = 9
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2 + rand() * 0.6
    const r = 0.05 + rand() * 0.12
    const bx = Math.cos(a) * r
    const bz = Math.sin(a) * r
    const h = 0.22 + rand() * 0.34
    const lean = 0.12 + rand() * 0.15
    const w = 0.035 + rand() * 0.02
    const px = -Math.sin(a) * w
    const pz = Math.cos(a) * w
    positions.push(bx - px, 0, bz - pz, bx + px, 0, bz + pz, bx + Math.cos(a) * lean, h, bz + Math.sin(a) * lean)
    const tipCol = tip.clone().offsetHSL((rand() - 0.5) * 0.04, 0, (rand() - 0.5) * 0.1)
    colors.push(base.r, base.g, base.b, base.r, base.g, base.b, tipCol.r, tipCol.g, tipCol.b)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(positions, 3))
  g.setAttribute('color', new Float32BufferAttribute(colors, 3))
  // normals point up so tufts shade like the ground they sit on
  const normals = new Float32Array(positions.length)
  for (let i = 0; i < normals.length; i += 3) normals[i + 1] = 1
  g.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  return g
}

