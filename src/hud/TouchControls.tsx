import { useEffect, useRef, type PointerEvent as RPointerEvent } from 'react'
import { touchInput } from '../game/runtime'
import { useGameStore } from '../game/store'
import { Icon } from '../ui/common'
import { SteeringSlider, SteeringWheel, TiltSteering } from './TouchSteering'
import { GearLever } from './GearLever'

type Hold = 'left' | 'right' | 'gas' | 'brake' | 'down' | 'up' | 'horn'
/** a press shorter than this still counts for this long, so a quick tap always registers (ms) */
const MIN_PRESS = 140
/** controls that hold for a minimum time when tapped */
const PULSED = new Set<Hold>(['left', 'right', 'gas', 'brake'])

/**
 * On-screen controls for phones and tablets. One handler on the whole layer
 * tracks every finger on its own (steer with the left thumb while holding the
 * pedal with the right): a finger keeps its button even if it drifts off the
 * edge, sliding onto another hold button switches to it (left ↔ right, gas ↔
 * brake), and a very quick tap still registers. Two-finger browser gestures
 * (zoom) are blocked, as they would cancel the touches. Values feed the same
 * input path as the keyboard.
 */
export function TouchControls() {
  const fourWD = useGameStore((s) => s.fourWD)
  const lowRange = useGameStore((s) => s.lowRange)
  const manual = useGameStore((s) => s.transmission === 'manual')
  const steerMode = useGameStore((s) => s.steerMode)
  const handbrake = useGameStore((s) => s.handbrake)
  const layer = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = layer.current
    if (!el) return
    /** finger id → the hold button it is pressing */
    const fingers = new Map<number, { key: Hold; btn: HTMLElement; t: number }>()
    /** quick taps still being held for their minimum time */
    const pulses = new Map<Hold, number>()
    const timers = new Set<ReturnType<typeof setTimeout>>()

    const isHeld = (k: Hold) => (pulses.get(k) ?? 0) > 0 || [...fingers.values()].some((f) => f.key === k)
    const sync = () => {
      // wheel, slider and tilt write the steering themselves
      const g = useGameStore.getState()
      if (g.steerMode === 'buttons') touchInput.steer = ((isHeld('left') ? 1 : 0) - (isHeld('right') ? 1 : 0)) * Math.min(1, g.steerSens)
      touchInput.throttle = isHeld('gas') ? 1 : 0
      touchInput.brake = isHeld('brake') ? 1 : 0
      touchInput.deflate = isHeld('down')
      touchInput.inflate = isHeld('up')
      touchInput.horn = isHeld('horn')
    }
    const paint = (btn: HTMLElement) => {
      const key = btn.dataset.hold as Hold
      btn.classList.toggle('pressed', isHeld(key) && [...fingers.values()].some((f) => f.btn === btn) || (pulses.get(key) ?? 0) > 0)
    }
    const holdButton = (node: EventTarget | Element | null) => (node instanceof Element ? node.closest<HTMLElement>('[data-hold]') : null)

    const press = (id: number, btn: HTMLElement) => {
      fingers.set(id, { key: btn.dataset.hold as Hold, btn, t: performance.now() })
      navigator.vibrate?.(8)
      sync()
      paint(btn)
    }
    const lift = (id: number) => {
      const f = fingers.get(id)
      if (!f) return
      fingers.delete(id)
      const short = performance.now() - f.t
      if (PULSED.has(f.key) && short < MIN_PRESS) {
        pulses.set(f.key, (pulses.get(f.key) ?? 0) + 1)
        const timer = setTimeout(() => {
          timers.delete(timer)
          pulses.set(f.key, (pulses.get(f.key) ?? 1) - 1)
          sync()
          paint(f.btn)
        }, MIN_PRESS - short)
        timers.add(timer)
      }
      sync()
      paint(f.btn)
    }

    const onDown = (e: PointerEvent) => {
      const btn = holdButton(e.target)
      if (!btn || !el.contains(btn)) return
      e.preventDefault()
      try {
        // every later event of this finger comes here, wherever it moves
        btn.setPointerCapture(e.pointerId)
      } catch {
        // not supported: the finger is still tracked by its id
      }
      press(e.pointerId, btn)
    }
    const onMove = (e: PointerEvent) => {
      const f = fingers.get(e.pointerId)
      if (!f) return
      // sliding onto another hold button switches to it; off the buttons it keeps the one it has
      const over = holdButton(document.elementFromPoint(e.clientX, e.clientY))
      if (!over || over === f.btn || !el.contains(over)) return
      const old = f.btn
      fingers.set(e.pointerId, { key: over.dataset.hold as Hold, btn: over, t: f.t })
      sync()
      paint(old)
      paint(over)
    }
    const onUp = (e: PointerEvent) => lift(e.pointerId)
    // the browser must not turn two thumbs into a zoom or scroll, which would cancel both touches
    const onTouch = (e: TouchEvent) => {
      if (e.target instanceof Element && e.target.closest('[data-hold], .gb-track, .steer-wheel, .steer-slider')) e.preventDefault()
    }
    const noGesture = (e: Event) => e.preventDefault()
    const noMenu = (e: Event) => e.preventDefault()

    el.addEventListener('pointerdown', onDown)
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('pointercancel', onUp)
    el.addEventListener('lostpointercapture', onUp)
    el.addEventListener('touchstart', onTouch, { passive: false })
    el.addEventListener('touchmove', onTouch, { passive: false })
    el.addEventListener('contextmenu', noMenu)
    document.addEventListener('gesturestart', noGesture)
    return () => {
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointercancel', onUp)
      el.removeEventListener('lostpointercapture', onUp)
      el.removeEventListener('touchstart', onTouch)
      el.removeEventListener('touchmove', onTouch)
      el.removeEventListener('contextmenu', noMenu)
      document.removeEventListener('gesturestart', noGesture)
      for (const t of timers) clearTimeout(t)
      // never leave a pedal stuck down when the controls disappear (pause, results)
      Object.assign(touchInput, { steer: 0, throttle: 0, brake: 0, inflate: false, deflate: false, winchIn: false, winchOut: false, horn: false })
    }
  }, [])

  const tap = (fn: () => void) => ({
    'data-click': '',
    onPointerDown: (e: RPointerEvent) => {
      e.preventDefault()
      navigator.vibrate?.(8)
      fn()
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  })
  const st = useGameStore.getState

  return (
    <div className="touch-ui" ref={layer}>
      <div className="touch-steer">
        {steerMode === 'buttons' && (
          <>
            <button className="tbtn steer" aria-label="Steer left" data-hold="left"><Icon name="left" /></button>
            <button className="tbtn steer" aria-label="Steer right" data-hold="right"><Icon name="right" /></button>
          </>
        )}
        {steerMode === 'wheel' && <SteeringWheel />}
        {steerMode === 'slider' && <SteeringSlider />}
        {steerMode === 'tilt' && <TiltSteering />}
      </div>

      {/* right-hand stack above the pedals: gear console, winch + horn, drive modes + tyres */}
      <div className="touch-stack">
        <div className="panel drive touch-gear"><GearLever wide /></div>
        <div className="touch-row">
          <button className="tbtn small winch" {...tap(() => st().toggleWinch())}><Icon name="hook" /> WINCH</button>
          <button className="tbtn small" aria-label="Horn" data-hold="horn"><Icon name="horn" /></button>
        </div>
        <div className="touch-row">
          <button className={`tbtn small ${fourWD ? 'on' : ''}`} {...tap(() => st().toggle4WD())}>{fourWD ? '4WD' : '2WD'}</button>
          <button className={`tbtn small ${lowRange ? 'on warn' : ''}`} {...tap(() => st().toggleLowRange())}>{lowRange ? 'LOW' : 'HIGH'}</button>
          <button className="tbtn small" aria-label="Deflate tyres" data-hold="down">PSI <Icon name="minus" /></button>
          <button className="tbtn small" aria-label="Inflate tyres" data-hold="up">PSI <Icon name="plus" /></button>
        </div>
      </div>

      {manual && (
        <div className="touch-shift">
          <button className="tbtn small" aria-label="Shift up" {...tap(() => st().shiftUp())}>GEAR <Icon name="plus" /></button>
          <button className="tbtn small" aria-label="Shift down" {...tap(() => st().shiftDown())}>GEAR <Icon name="minus" /></button>
        </div>
      )}

      <div className="touch-pedals">
        <button className={`tbtn hb ${handbrake ? 'on' : ''}`} aria-pressed={handbrake} {...tap(() => st().toggleHandbrake())}>HB<small>{handbrake ? 'ON' : 'OFF'}</small></button>
        <button className="tbtn pedal brake" data-hold="brake"><i /><span>BRAKE</span></button>
        <button className="tbtn pedal gas" data-hold="gas"><i /><span>GAS</span></button>
      </div>
    </div>
  )
}
