import { useEffect, useRef, type PointerEvent as RPointerEvent } from 'react'
import { useGameStore } from '../game/store'
import { SELECTORS } from '../vehicle/Drivetrain'
import { vehicleRefs } from '../vehicle/vehicleRefs'

/** Manual H-gate: column (0..1) and row (0..1) of every position. */
const GATE: { gear: number; label: string; x: number; y: number }[] = [
  { gear: 1, label: '1', x: 0, y: 0 },
  { gear: 2, label: '2', x: 0, y: 1 },
  { gear: 3, label: '3', x: 0.5, y: 0 },
  { gear: 4, label: '4', x: 0.5, y: 1 },
  { gear: 5, label: '5', x: 1, y: 0 },
  { gear: -1, label: 'R', x: 1, y: 1 },
]
const spot = (gear: number) => GATE.find((g) => g.gear === gear) ?? { x: 0.5, y: 0.5 }
const pct = (v: number) => `${(v * 100).toFixed(1)}%`
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/**
 * Gearbox console: automatic selector (P R N D 2 1) or a manual H-gate
 * (1–5, R, neutral in the middle), the switch between the two, the HIGH / LOW
 * transfer case and the handbrake. Drag the knob or tap a gear. `wide` lays
 * the automatic selector flat, which is shorter and easier to hit with a thumb.
 */
export function GearLever({ wide = false }: { wide?: boolean }) {
  const manual = useGameStore((s) => s.transmission === 'manual')
  const lowRange = useGameStore((s) => s.lowRange)
  const handbrake = useGameStore((s) => s.handbrake)
  const engine = useGameStore((s) => s.engine)
  const track = useRef<HTMLDivElement>(null)
  const knob = useRef<HTMLDivElement>(null)
  const hint = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const pick = useRef(0)
  const st = useGameStore.getState

  const place = (x: number, y: number) => {
    const k = knob.current
    if (!k) return
    k.style.left = pct(x)
    k.style.top = pct(y)
  }

  // follow the real gear (automatic shifts, keyboard) while the knob is not being dragged
  useEffect(() => {
    let raf = 0
    let shown = ''
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const d = vehicleRefs.controller?.drivetrain
      if (!d) return
      if (hint.current) {
        const h = manual ? (d.hint > 0 ? '▲ SHIFT UP' : d.hint < 0 ? '▼ SHIFT DOWN' : '') : ''
        if (h !== shown) {
          hint.current.textContent = h
          hint.current.className = h ? 'gb-hint on' : 'gb-hint'
          shown = h
        }
      }
      if (dragging.current) return
      if (manual) {
        const p = spot(d.leverGear)
        place(p.x, p.y)
      } else {
        const u = Math.max(0, SELECTORS.indexOf(d.selector)) / (SELECTORS.length - 1)
        if (wide) place(u, 0.5)
        else place(0.5, u)
      }
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [manual, wide])

  const move = (e: RPointerEvent) => {
    const r = track.current!.getBoundingClientRect()
    const x = clamp01((e.clientX - r.left) / r.width)
    const y = clamp01((e.clientY - r.top) / r.height)
    if (!manual) {
      pick.current = Math.round((wide ? x : y) * (SELECTORS.length - 1))
      const u = pick.current / (SELECTORS.length - 1)
      if (wide) place(u, 0.5)
      else place(0.5, u)
      return
    }
    // the knob runs in the gate: free along the neutral rail, otherwise up or down a column
    const col = Math.round(x * 2) / 2
    if (Math.abs(y - 0.5) < 0.2) {
      pick.current = 0
      place(x, 0.5)
    } else {
      const row = y < 0.5 ? 0 : 1
      pick.current = GATE.find((g) => g.x === col && g.y === row)?.gear ?? 0
      place(col, y)
    }
  }
  const onDown = (e: RPointerEvent) => {
    e.preventDefault()
    track.current!.setPointerCapture(e.pointerId)
    dragging.current = true
    move(e)
  }
  const onMove = (e: RPointerEvent) => {
    if (dragging.current) move(e)
  }
  const onUp = () => {
    if (!dragging.current) return
    dragging.current = false
    if (manual) st().setGear(pick.current)
    else st().setSelector(SELECTORS[pick.current])
  }
  const onCancel = () => {
    dragging.current = false
  }
  const gate = { onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: onCancel }

  return (
    <div className={`gearbox ${wide ? 'wide' : ''} ${manual ? 'is-manual' : 'is-auto'}`}>
      <div className="gb-mode">
        <button data-click className={manual ? '' : 'on'} onClick={() => st().setTransmission('auto')} title="Automatic (T)">AUTO</button>
        <button data-click className={manual ? 'on' : ''} onClick={() => st().setTransmission('manual')} title="Manual (T)">MANUAL</button>
      </div>
      <div className="gb-body">
        {manual ? (
          <div className="gb-gate">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden><path d="M0 0V100M50 0V100M100 0V100M0 50H100" /></svg>
            <div ref={track} className="gb-track" {...gate}>
              {GATE.map((g) => <span key={g.gear} style={{ left: pct(g.x), top: pct(g.y) }}>{g.label}</span>)}
              <span className="gb-n" style={{ left: '25%', top: '50%' }}>N</span>
              <div ref={knob} className="gb-knob" />
            </div>
          </div>
        ) : (
          <div className="gb-gate auto">
            <div ref={track} className="gb-track" {...gate}>
              {SELECTORS.map((l, i) => <span key={l} style={wide ? { left: pct(i / (SELECTORS.length - 1)), top: '50%' } : { left: '50%', top: pct(i / (SELECTORS.length - 1)) }}>{l}</span>)}
              <div ref={knob} className="gb-knob" />
            </div>
          </div>
        )}
        <div className="gb-side">
          <button
            className={`engine-btn ${engine === 'on' ? 'on good' : engine === 'starting' ? 'on warn' : ''}`}
            aria-pressed={engine !== 'off'}
            onClick={() => st().toggleEngine()}
            title="Engine start / stop (I)"
          >
            {engine === 'off' ? 'START' : 'STOP'}<small>{engine === 'on' ? 'RUNNING' : engine === 'starting' ? 'CRANKING' : 'ENGINE'}</small>
          </button>
          <button className={lowRange ? 'on warn' : ''} onClick={() => st().toggleLowRange()} title="Transfer case (L)">{lowRange ? 'LOW' : 'HIGH'}</button>
          <button data-click className={handbrake ? 'on red' : ''} aria-pressed={handbrake} onClick={() => st().toggleHandbrake()} title="Handbrake (Space)">(P)<small>{handbrake ? 'ON' : 'OFF'}</small></button>
        </div>
      </div>
      <div ref={hint} className="gb-hint" />
    </div>
  )
}
