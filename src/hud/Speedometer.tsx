import { useEffect, useRef } from 'react'
import { lighting, telemetry } from '../game/runtime'
import { useGameStore } from '../game/store'
import { VEHICLE } from '../vehicle/vehicleConfig'

const C = 130
const START = 135
const SWEEP = 270
const MAX_KMH = 120
const MAX_RPM = 5000

const rad = (deg: number) => (deg * Math.PI) / 180
const at = (r: number, deg: number): [number, number] => [C + Math.cos(rad(deg)) * r, C + Math.sin(rad(deg)) * r]
const f = (v: number) => v.toFixed(2)

/** SVG arc from a to b degrees (clockwise) at radius r. */
function arc(r: number, a: number, b: number) {
  const [x0, y0] = at(r, a)
  const [x1, y1] = at(r, b)
  return `M${f(x0)} ${f(y0)} A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${f(x1)} ${f(y1)}`
}

const speedAngle = (kmh: number) => START + (Math.min(MAX_KMH, kmh) / MAX_KMH) * SWEEP
const rpmAngle = (rpm: number) => START + (Math.min(MAX_RPM, rpm) / MAX_RPM) * SWEEP

const TICKS = Array.from({ length: MAX_KMH / 5 + 1 }, (_, i) => i * 5)
const RPM_MARKS = [0, 1, 2, 3, 4, 5]

type Lamp = 'fwd' | 'low' | 'tcs' | 'light' | 'brake' | 'hand'
const LAMPS: { id: Lamp; label: string; x: number; y: number }[] = [
  { id: 'fwd', label: '4WD', x: 107, y: 104 },
  { id: 'low', label: 'LOW', x: 153, y: 104 },
  { id: 'tcs', label: 'TCS', x: 130, y: 92 },
  { id: 'hand', label: 'HAND', x: 130, y: 107 },
  { id: 'light', label: 'LIGHT', x: 97, y: 150 },
  { id: 'brake', label: 'BRAKE', x: 163, y: 150 },
]

/**
 * Round instrument: speed dial with needle, rpm ring with redline, gear, fuel
 * and damage arcs, trip meter and warning lamps. Static artwork is React; live
 * values are written straight to the SVG each frame.
 */
export function Speedometer() {
  const root = useRef<SVGSVGElement>(null)

  useEffect(() => {
    const el = root.current
    if (!el) return
    const q = <T extends Element>(s: string) => el.querySelector<T>(s)
    const needle = q<SVGGElement>('[data-needle]')
    const rpmArc = q<SVGPathElement>('[data-rpm]')
    const speed = q<SVGTextElement>('[data-speed]')
    const gear = q<SVGTextElement>('[data-gear]')
    const gearBox = q<SVGGElement>('[data-gearbox]')
    const fuel = q<SVGPathElement>('[data-fuel]')
    const dmg = q<SVGPathElement>('[data-dmg]')
    const trip = q<SVGTextElement>('[data-trip]')
    const rate = q<SVGTextElement>('[data-rate]')
    const lamps = Object.fromEntries(LAMPS.map(({ id }) => [id, q<SVGTextElement>(`[data-lamp="${id}"]`)])) as Record<string, SVGTextElement | null>
    const cache: Record<string, string> = {}
    const set = (key: string, node: Element | null, attr: string, v: string) => {
      if (!node || cache[key] === v) return
      cache[key] = v
      if (attr === 'text') node.textContent = v
      else node.setAttribute(attr, v)
    }
    let shown = 0
    let shownRpm = 800
    let last = performance.now()
    let raf = 0
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      const T = telemetry
      const st = useGameStore.getState()
      const v = Math.abs(T.speedKmh)
      // needles have a little inertia, like real gauges
      shown += (v - shown) * (1 - Math.exp(-dt * 9))
      shownRpm += (T.rpm - shownRpm) * (1 - Math.exp(-dt * 14))
      set('n', needle, 'transform', `rotate(${f(speedAngle(shown))} ${C} ${C})`)
      const rp = (Math.min(MAX_RPM, Math.max(0, shownRpm)) / MAX_RPM) * 100
      set('r', rpmArc, 'stroke-dasharray', `${f(rp)} 200`)
      set('rc', rpmArc, 'class', shownRpm > VEHICLE.engine.redlineRpm - 100 ? 'sp-rpm hot' : shownRpm > 3400 ? 'sp-rpm warm' : 'sp-rpm')
      set('s', speed, 'text', String(Math.round(v)))
      set('g', gear, 'text', T.shifting && st.transmission === 'manual' ? '–' : T.gearLabel)
      set('gb', gearBox, 'class', T.shifting ? 'sp-gear shifting' : T.gear === -1 ? 'sp-gear rev' : 'sp-gear')
      const fuelPct = (T.fuelLiters / T.fuelCapacity) * 100
      set('f', fuel, 'stroke-dasharray', `${f(fuelPct)} 200`)
      set('fc', fuel, 'class', fuelPct < 15 ? 'sp-fuel low' : 'sp-fuel')
      set('d', dmg, 'stroke-dasharray', `${f(T.damage * 100)} 200`)
      set('t', trip, 'text', `${T.odometer.toFixed(1)} km`)
      set('fr', rate, 'text', `${T.fuelRate.toFixed(1)} L/h`)
      const lamp = (id: Lamp, on: boolean, cls = 'on') => set(`l${id}`, lamps[id], 'class', on ? `sp-lamp ${cls}` : 'sp-lamp')
      lamp('fwd', st.fourWD, 'good')
      lamp('low', st.lowRange, 'amber')
      lamp('tcs', T.tcsActive, 'amber')
      lamp('light', lighting.headlightsOn, 'blue')
      lamp('brake', T.brake > 0.2, 'red')
      lamp('hand', st.handbrake, 'red')
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])

  return (
    <svg ref={root} className="speedo" viewBox="0 0 260 260" role="img" aria-label="Speedometer">
      <defs>
        <radialGradient id="spFace" cx="50%" cy="42%" r="62%">
          <stop offset="0" stopColor="#2b3136" />
          <stop offset="0.62" stopColor="#14181b" />
          <stop offset="1" stopColor="#090b0d" />
        </radialGradient>
        <linearGradient id="spBezel" x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor="#f3f5f6" />
          <stop offset="0.28" stopColor="#80878d" />
          <stop offset="0.55" stopColor="#2c3135" />
          <stop offset="0.8" stopColor="#9aa1a7" />
          <stop offset="1" stopColor="#3b4146" />
        </linearGradient>
        <linearGradient id="spNeedle" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#8c1408" />
          <stop offset="1" stopColor="#ff5a2a" />
        </linearGradient>
        <radialGradient id="spHub" cx="40%" cy="35%" r="70%">
          <stop offset="0" stopColor="#6d747a" />
          <stop offset="1" stopColor="#15181a" />
        </radialGradient>
        <linearGradient id="spGlass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.16" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* body */}
      <circle cx={C} cy={C} r="127" fill="#05070888" />
      <circle cx={C} cy={C} r="124" fill="url(#spBezel)" />
      <circle cx={C} cy={C} r="118" fill="#0b0d0f" />
      <circle cx={C} cy={C} r="116" fill="url(#spFace)" />

      {/* rpm ring */}
      <path d={arc(106, START, START + SWEEP)} className="sp-ring" />
      <path d={arc(106, rpmAngle(VEHICLE.engine.redlineRpm - 100), START + SWEEP)} className="sp-redline" />
      <path data-rpm d={arc(106, START, START + SWEEP)} pathLength={100} strokeDasharray="0 200" className="sp-rpm" />
      {RPM_MARKS.map((k) => {
        const [x, y] = at(95, rpmAngle(k * 1000))
        return <text key={k} x={x} y={y} className={`sp-rpmnum ${k >= 5 ? 'hot' : ''}`}>{k}</text>
      })}

      {/* speed scale */}
      {TICKS.map((k) => {
        const major = k % 20 === 0
        const mid = k % 10 === 0
        const a = speedAngle(k)
        const [x0, y0] = at(87, a)
        const [x1, y1] = at(major ? 76 : mid ? 79.5 : 82.5, a)
        return <line key={k} x1={x0} y1={y0} x2={x1} y2={y1} className={major ? 'sp-tick major' : 'sp-tick'} />
      })}
      {TICKS.filter((k) => k % 20 === 0).map((k) => {
        const [x, y] = at(65, speedAngle(k))
        return <text key={k} x={x} y={y} className="sp-num">{k}</text>
      })}

      {/* fuel (left) and damage (right) in the gap at the bottom */}
      <path d={arc(106, 92, 131)} className="sp-ring" />
      <path data-fuel d={arc(106, 92, 131)} pathLength={100} strokeDasharray="100 200" className="sp-fuel" />
      <path d={arc(106, 49, 88)} className="sp-ring" />
      <path data-dmg d={arc(106, 49, 88)} pathLength={100} strokeDasharray="0 200" className="sp-dmg" />
      <text x={at(93, 112)[0]} y={at(93, 112)[1]} className="sp-tiny">FUEL</text>
      <text x={at(93, 68)[0]} y={at(93, 68)[1]} className="sp-tiny">DMG</text>

      {/* lamps */}
      {LAMPS.map((l) => (
        <text key={l.id} data-lamp={l.id} x={l.x} y={l.y} className="sp-lamp">{l.label}</text>
      ))}

      {/* needle */}
      <g data-needle transform={`rotate(${START} ${C} ${C})`}>
        <path d={`M${C - 20} ${C - 3.4} L${C + 70} ${C - 1.1} L${C + 78} ${C} L${C + 70} ${C + 1.1} L${C - 20} ${C + 3.4} Z`} fill="url(#spNeedle)" />
      </g>
      <circle cx={C} cy={C} r="12" fill="url(#spHub)" stroke="#000" strokeWidth="1" />
      <circle cx={C} cy={C} r="4" fill="#1c2023" />

      {/* read-outs */}
      <text data-speed x={C} y="172" className="sp-speed">0</text>
      <text x={C} y="185" className="sp-unit">km/h</text>
      <g data-gearbox className="sp-gear">
        <rect x={C - 20} y="192" width="40" height="22" rx="6" />
        <text data-gear x={C} y="204">D1</text>
      </g>
      <text data-trip x="88" y="199" className="sp-small">0.0 km</text>
      <text data-rate x="172" y="199" className="sp-small">0.0 L/h</text>

      {/* glass */}
      <path d={`M${C - 100} ${C - 34} A106 106 0 0 1 ${C + 100} ${C - 34} Q${C} ${C - 78} ${C - 100} ${C - 34} Z`} fill="url(#spGlass)" />
    </svg>
  )
}
