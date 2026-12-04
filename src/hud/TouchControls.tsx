import { useEffect, useRef, type PointerEvent as RPointerEvent } from 'react'
import { claimedPointers, touchInput } from '../game/runtime'
import { useGameStore } from '../game/store'
import { Icon } from '../ui/common'
import { SteeringSlider, SteeringWheel, TiltSteering } from './TouchSteering'
import { GearLever } from './GearLever'

type Hold = 'left' | 'right' | 'gas' | 'brake' | 'down' | 'up' | 'horn'
/** a press shorter than this still counts for this long, so a quick tap always registers (ms) */
const MIN_PRESS = 140
/** controls that hold for a minimum time when tapped */
const PULSED = new Set<Hold>(['left', 'right', 'gas', 'brake'])
/** a finger can slide between the buttons of one group without lifting (left ↔ right, gas ↔ brake) */
const GROUP: Record<Hold, string> = { left: 'steer', right: 'steer', gas: 'pedal', brake: 'pedal', down: 'down', up: 'up', horn: 'horn' }
/** a touch that lands this close (rem) beside a pedal or steering button still presses it */
const NEAR_REM = 1.6
/** a finger that lands on one of these belongs to it, never to a nearby pedal */
const OTHER_CONTROL = 'button, input, select, a, [data-click], .gb-track, .steer-wheel, .steer-slider, .touch-gear, .cruise'
/** touches on these must not become a browser zoom or scroll, which would cancel every finger */
const GESTURE_FREE = '[data-hold], .gb-track, .steer-wheel, .steer-slider'

/**
 * On-screen controls for phones and tablets. Every finger is tracked on its own
 * (steer with the left thumb while holding the pedal with the right):
 *  - On touch screens the fingers come from touch events. Each event carries the
 *    list of all fingers still on the screen, and the held buttons are checked
 *    against it every time, so a lost "finger up" event can never leave a button
 *    stuck or drop a press.
 *  - A touch that lands just beside a pedal or steering button still presses it.
 *  - A finger keeps its button if it drifts off the edge; sliding onto the other
 *    button of its pair switches to it. A very quick tap still registers.
 *  - Mouse and pen use pointer events with the same rules.
 * Values feed the same input path as the keyboard.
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
    const hasTouchEvents = 'ontouchstart' in window
    /** finger ('t' + touch id, or 'p' + pointer id) → the hold button it is pressing */
    const fingers = new Map<string, { key: Hold; btn: HTMLElement; t: number }>()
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
      for (const btn of el.querySelectorAll<HTMLElement>('[data-hold]')) {
        const key = btn.dataset.hold as Hold
        btn.classList.toggle('pressed', (pulses.get(key) ?? 0) > 0 || [...fingers.values()].some((f) => f.btn === btn))
      }
    }
    const holdButton = (node: Element | null) => node?.closest<HTMLElement>('[data-hold]') ?? null

    /** The hold button a finger at (x, y) presses: the one under it, or a pedal / steering button just beside it. */
    const findHold = (x: number, y: number): HTMLElement | null => {
      const hit = document.elementFromPoint(x, y)
      const direct = holdButton(hit)
      if (direct) return el.contains(direct) ? direct : null
      if (hit?.closest(OTHER_CONTROL)) return null
      let best: HTMLElement | null = null
      let bestDist = NEAR_REM * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16)
      for (const btn of el.querySelectorAll<HTMLElement>('.tbtn.steer[data-hold], .tbtn.pedal[data-hold]')) {
        const r = btn.getBoundingClientRect()
        const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom))
        if (d <= bestDist) {
          bestDist = d
          best = btn
        }
      }
      return best
    }

    const press = (id: string, btn: HTMLElement) => {
      fingers.set(id, { key: btn.dataset.hold as Hold, btn, t: performance.now() })
      navigator.vibrate?.(8)
      sync()
    }
    const lift = (id: string) => {
      const f = fingers.get(id)
      if (!f) return
      fingers.delete(id)
      const short = performance.now() - f.t
      if (PULSED.has(f.key) && short < MIN_PRESS) {
        pulses.set(f.key, (pulses.get(f.key) ?? 0) + 1)
        const timer = setTimeout(() => {
          timers.delete(timer)
          pulses.set(f.key, Math.max(0, (pulses.get(f.key) ?? 1) - 1))
          sync()
        }, MIN_PRESS - short)
        timers.add(timer)
      }
      sync()
    }
    /** sliding onto the other button of its pair switches to it; anywhere else the finger keeps its button */
    const slide = (id: string, x: number, y: number) => {
      const f = fingers.get(id)
      if (!f) return
      const over = holdButton(document.elementFromPoint(x, y))
      if (!over || over === f.btn || !el.contains(over)) return
      const key = over.dataset.hold as Hold
      if (GROUP[key] !== GROUP[f.key]) return
      fingers.set(id, { key, btn: over, t: f.t })
      sync()
    }
    const releaseAll = () => {
      fingers.clear()
      pulses.clear()
      for (const t of timers) clearTimeout(t)
      timers.clear()
      claimedPointers.clear()
      sync()
    }

    // ---- touch screens: touch events, checked against the list of fingers on the screen
    const touchId = (t: Touch) => `t${t.identifier}`
    const onTouch = (e: TouchEvent) => {
      let ours = false
      if (e.type === 'touchstart') {
        for (const t of e.changedTouches) {
          const btn = findHold(t.clientX, t.clientY)
          if (btn) {
            press(touchId(t), btn)
            ours = true
          }
        }
      } else if (e.type === 'touchmove') {
        for (const t of e.changedTouches) {
          if (!fingers.has(touchId(t))) continue
          slide(touchId(t), t.clientX, t.clientY)
          ours = true
        }
      }
      // any finger not on the screen any more is lifted, even if its own end event never arrived
      const onScreen = new Set<string>()
      for (const t of e.touches) onScreen.add(touchId(t))
      for (const id of [...fingers.keys()]) if (id.startsWith('t') && !onScreen.has(id)) lift(id)
      if (e.type !== 'touchend' && e.cancelable && (ours || (e.target instanceof Element && e.target.closest(GESTURE_FREE)))) e.preventDefault()
    }

    // ---- pointers: mouse and pen; for touch only to keep the camera off a finger that is on a pedal
    const pointerId = (e: PointerEvent) => `p${e.pointerId}`
    const onPointerDown = (e: PointerEvent) => {
      const btn = findHold(e.clientX, e.clientY)
      if (!btn) return
      claimedPointers.add(e.pointerId)
      if (e.pointerType === 'touch' && hasTouchEvents) return
      e.preventDefault()
      try {
        // later events of this pointer come here, wherever it moves
        btn.setPointerCapture(e.pointerId)
      } catch {
        // not supported: it is still tracked by its id
      }
      press(pointerId(e), btn)
    }
    const onPointerMove = (e: PointerEvent) => slide(pointerId(e), e.clientX, e.clientY)
    const onPointerUp = (e: PointerEvent) => {
      claimedPointers.delete(e.pointerId)
      lift(pointerId(e))
    }

    const onHidden = () => {
      if (document.hidden) releaseAll()
    }
    const noGesture = (e: Event) => e.preventDefault()
    const noMenu = (e: Event) => e.preventDefault()
    const capture = { capture: true }
    const active = { passive: false }

    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const) document.addEventListener(type, onTouch, active)
    window.addEventListener('pointerdown', onPointerDown, capture)
    window.addEventListener('pointermove', onPointerMove, capture)
    window.addEventListener('pointerup', onPointerUp, capture)
    window.addEventListener('pointercancel', onPointerUp, capture)
    window.addEventListener('blur', releaseAll)
    document.addEventListener('visibilitychange', onHidden)
    el.addEventListener('contextmenu', noMenu)
    document.addEventListener('gesturestart', noGesture)
    return () => {
      for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const) document.removeEventListener(type, onTouch)
      window.removeEventListener('pointerdown', onPointerDown, capture)
      window.removeEventListener('pointermove', onPointerMove, capture)
      window.removeEventListener('pointerup', onPointerUp, capture)
      window.removeEventListener('pointercancel', onPointerUp, capture)
      window.removeEventListener('blur', releaseAll)
      document.removeEventListener('visibilitychange', onHidden)
      el.removeEventListener('contextmenu', noMenu)
      document.removeEventListener('gesturestart', noGesture)
      for (const t of timers) clearTimeout(t)
      claimedPointers.clear()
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
