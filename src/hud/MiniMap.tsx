import { useEffect, useRef } from 'react'
import { getWorld, hasWorld } from '../environment/worldState'
import type { WorldData } from '../environment/worldGen'
import { stageRuntime, telemetry } from '../game/runtime'
import { useGameStore } from '../game/store'

/** metres from the centre to the edge of the mini map */
const RANGE = 140
/** resolution of the painted map (pixels across the whole park) */
const PX = 384
const TAU = Math.PI * 2

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)
const cache = new WeakMap<WorldData, HTMLCanvasElement>()

// ground colours: grass, dirt, rock, mud
const SURF: [number, number, number][] = [[84, 112, 62], [150, 124, 90], [140, 137, 130], [78, 60, 44]]

/**
 * The park as a shaded relief map with the trails drawn on, painted once per
 * world (so the mini map only has to copy and turn it each time it draws).
 */
function mapImage(world: WorldData): HTMLCanvasElement {
  const hit = cache.get(world)
  if (hit) return hit
  const t = world.terrain
  const H = t.heights
  let lo = Infinity
  let hi = -Infinity
  for (const h of H) {
    if (h < lo) lo = h
    if (h > hi) hi = h
  }
  const vertex = (x: number, z: number) =>
    clamp(Math.round((z + t.half) / t.cell), 0, t.segments) * t.row + clamp(Math.round((x + t.half) / t.cell), 0, t.segments)
  const step = t.size / PX
  const c = document.createElement('canvas')
  c.width = c.height = PX
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(PX, PX)
  for (let j = 0; j < PX; j++) {
    const z = -t.half + (j + 0.5) * step
    for (let i = 0; i < PX; i++) {
      const x = -t.half + (i + 0.5) * step
      const v = vertex(x, z)
      // light from the north-west
      const gx = (H[vertex(x + step, z)] - H[vertex(x - step, z)]) / (2 * step)
      const gz = (H[vertex(x, z + step)] - H[vertex(x, z - step)]) / (2 * step)
      const shade = clamp(1 + (gx + gz) * 0.85, 0.45, 1.35)
      const snow = clamp(((H[v] - lo) / Math.max(1, hi - lo) - 0.72) / 0.2, 0, 1)
      const o = (j * PX + i) * 4
      for (let k = 0; k < 3; k++) {
        let col = 0
        for (let s = 0; s < 4; s++) col += SURF[s][k] * t.splat[v * 4 + s]
        img.data[o + k] = clamp((col + (232 - col) * snow) * shade, 0, 255)
      }
      img.data[o + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  // trails
  const k = PX / t.size
  ctx.lineJoin = ctx.lineCap = 'round'
  for (const pass of [0, 1]) {
    ctx.strokeStyle = pass ? '#ead6a8' : 'rgba(30, 22, 12, 0.7)'
    ctx.lineWidth = pass ? 1.6 : 3.2
    for (const r of world.roads) {
      ctx.beginPath()
      for (let i = 0; i < r.n; i++) {
        const mx = (r.pts[i * 2] + t.half) * k
        const my = (r.pts[i * 2 + 1] + t.half) * k
        if (i) ctx.lineTo(mx, my)
        else ctx.moveTo(mx, my)
      }
      ctx.stroke()
    }
  }
  cache.set(world, c)
  return c
}

/**
 * Small round mini map that turns with the truck (forward is always up): the
 * trails, the part of the route still to drive, the checkpoints, and an arrow
 * on the rim when the next one is off the map. Light on performance: the map
 * is painted once, it draws about 15 times a second, and not at all while the
 * truck stands still or the game is paused.
 */
export function MiniMap({ touch }: { touch: boolean }) {
  const show = useGameStore((s) => s.showMap)
  const stageKey = useGameStore((s) => s.stageKey)
  const canvas = useRef<HTMLCanvasElement>(null)

  // phones and tablets: the corners hold the gauges and controls, so the map goes in the free
  // space under the tyre / tilt gauges on the left, sized to what is left above the auto
  // throttle and steering (and hidden if there is no room). Re-checked once a second and on
  // resize, as the layout changes with rotation, steering mode and gearbox.
  useEffect(() => {
    const c = canvas.current
    if (!c) return
    if (!show || !touch) {
      c.removeAttribute('style')
      return
    }
    const place = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 10
      const gauges = document.querySelector('.hud-bl')?.getBoundingClientRect()
      const top = (gauges ? gauges.bottom : 4 * rem) + 0.5 * rem
      const left = gauges ? gauges.left : 0.8 * rem
      const max = 8.5 * rem
      // the first control below it in the same column
      let limit = window.innerHeight - 0.5 * rem
      for (const el of document.querySelectorAll('.hud .cruise, .touch-steer, .touch-shift, .touch-stack, .touch-pedals')) {
        const b = el.getBoundingClientRect()
        if (b.width === 0 || b.left >= left + max || b.right <= left) continue
        if (b.top > top - 1 && b.top < limit) limit = b.top
      }
      const size = Math.min(max, limit - 0.5 * rem - top)
      if (size < 4.5 * rem) {
        c.style.display = 'none'
        return
      }
      Object.assign(c.style, { display: '', top: `${top}px`, left: `${left}px`, width: `${size}px`, height: `${size}px` })
    }
    place()
    const id = setInterval(place, 1000)
    window.addEventListener('resize', place)
    return () => {
      clearInterval(id)
      window.removeEventListener('resize', place)
    }
  }, [show, touch])

  useEffect(() => {
    const c = canvas.current
    if (!show || !c || !hasWorld()) return
    const ctx = c.getContext('2d')!
    const world = getWorld()
    const t = world.terrain
    const img = mapImage(world)
    let raf = 0
    let last = 0
    let drawn = ''
    // its size, kept up to date without asking the page layout every frame
    let cssW = c.clientWidth
    const ro = new ResizeObserver(() => {
      cssW = c.clientWidth
    })
    ro.observe(c)
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw)
      if (now - last < 66) return
      last = now
      if (useGameStore.getState().phase !== 'playing') return
      const S = stageRuntime
      // nothing moved since the last picture: keep it
      const key = `${telemetry.x.toFixed(1)},${telemetry.z.toFixed(1)},${telemetry.heading.toFixed(2)},${S.next},${S.progressIndex},${cssW}`
      if (key === drawn) return
      drawn = key

      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const W = Math.round(cssW * dpr)
      if (W <= 0) return
      if (c.width !== W) c.width = c.height = W
      const R = W / 2
      const k = R / RANGE
      const tx = telemetry.x
      const tz = telemetry.z
      const h = telemetry.heading
      // turn the world so the truck's heading points up
      const turn = -Math.PI / 2 - Math.atan2(Math.cos(h), Math.sin(h))

      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, W, W)
      ctx.save()
      ctx.beginPath()
      ctx.arc(R, R, R - 1, 0, TAU)
      ctx.clip()
      ctx.translate(R, R)
      ctx.rotate(turn)
      ctx.scale(k, k)
      ctx.translate(-tx, -tz)
      ctx.drawImage(img, -t.half, -t.half, t.size, t.size)

      // route still to drive
      ctx.lineJoin = ctx.lineCap = 'round'
      if (S.active && S.pts.length > 2) {
        ctx.beginPath()
        const n = S.pts.length / 2
        for (let i = S.progressIndex; i < n; i++) {
          if (i === S.progressIndex) ctx.moveTo(S.pts[i * 2], S.pts[i * 2 + 1])
          else ctx.lineTo(S.pts[i * 2], S.pts[i * 2 + 1])
        }
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)'
        ctx.lineWidth = 7 / k
        ctx.stroke()
        ctx.strokeStyle = '#ffb347'
        ctx.lineWidth = 3.6 / k
        ctx.stroke()
        S.checkpoints.forEach((cp, i) => {
          if (i < S.next) return
          const r = i === S.next ? 6 : 3.5
          ctx.beginPath()
          ctx.arc(cp.x, cp.z, r / k, 0, TAU)
          ctx.fillStyle = i === S.next ? '#ffb347' : i === S.checkpoints.length - 1 ? '#ffffff' : '#d9dcd6'
          ctx.fill()
          ctx.lineWidth = 2 / k
          ctx.strokeStyle = '#111'
          ctx.stroke()
        })
      }
      ctx.restore()

      // the next checkpoint off the map: an arrow on the rim pointing to it
      const cp = S.active ? S.checkpoints[S.next] : undefined
      if (cp) {
        const dx = cp.x - tx
        const dz = cp.z - tz
        if (Math.hypot(dx, dz) > RANGE * 0.92) {
          const a = Math.atan2(dz, dx) + turn
          ctx.save()
          ctx.translate(R + Math.cos(a) * (R - 9 * dpr), R + Math.sin(a) * (R - 9 * dpr))
          ctx.rotate(a)
          ctx.beginPath()
          ctx.moveTo(7 * dpr, 0)
          ctx.lineTo(-5 * dpr, -6 * dpr)
          ctx.lineTo(-5 * dpr, 6 * dpr)
          ctx.closePath()
          ctx.fillStyle = '#ffb347'
          ctx.fill()
          ctx.restore()
        }
      }
      // north (world -Z)
      const na = -Math.PI / 2 + turn
      ctx.font = `900 ${Math.round(W * 0.085)}px system-ui, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = '#ff6a48'
      ctx.fillText('N', R + Math.cos(na) * (R - W * 0.08), R + Math.sin(na) * (R - W * 0.08))
      // the truck, always pointing up
      ctx.save()
      ctx.translate(R, R)
      ctx.beginPath()
      ctx.moveTo(0, -W * 0.06)
      ctx.lineTo(W * 0.04, W * 0.045)
      ctx.lineTo(0, W * 0.025)
      ctx.lineTo(-W * 0.04, W * 0.045)
      ctx.closePath()
      ctx.fillStyle = '#fff'
      ctx.fill()
      ctx.lineWidth = 2
      ctx.strokeStyle = '#111'
      ctx.stroke()
      ctx.restore()
    }
    raf = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [show, stageKey])

  if (!show) return null
  return <canvas ref={canvas} className="minimap" aria-hidden />
}
