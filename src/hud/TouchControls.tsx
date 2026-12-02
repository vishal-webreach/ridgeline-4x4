import { useEffect, useRef, type PointerEvent as RPointerEvent } from 'react'
import { touchInput } from '../game/runtime'
import { useGameStore } from '../game/store'
import { Icon } from '../ui/common'
import { SteeringSlider, SteeringWheel, TiltSteering } from './TouchSteering'
import { GearLever } from './GearLever'

type Hold = 'left' | 'right' | 'gas' | 'brake' | 'down' | 'up' | 'horn'

/**
 * On-screen controls for phones and tablets. Every button tracks its own
 * pointer (multi-touch: steer with the left thumb while holding the pedal
 * with the right). Values feed the same input path as the keyboard.
 */
export function TouchControls() {
  const fourWD = useGameStore((s) => s.fourWD)
  const lowRange = useGameStore((s) => s.lowRange)
  const manual = useGameStore((s) => s.transmission === 'manual')
  const steerMode = useGameStore((s) => s.steerMode)
  const handbrake = useGameStore((s) => s.handbrake)
  const held = useRef(new Set<Hold>())
  // never leave a pedal stuck down when the controls disappear (pause, results)
  useEffect(() => () => {
    held.current.clear()
    Object.assign(touchInput, { steer: 0, throttle: 0, brake: 0, inflate: false, deflate: false, winchIn: false, winchOut: false, horn: false })
  }, [])

  const sync = () => {
    const h = held.current
    // wheel, slider and tilt write the steering themselves
    const g = useGameStore.getState()
    if (g.steerMode === 'buttons') touchInput.steer = ((h.has('left') ? 1 : 0) - (h.has('right') ? 1 : 0)) * Math.min(1, g.steerSens)
    touchInput.throttle = h.has('gas') ? 1 : 0
    touchInput.brake = h.has('brake') ? 1 : 0
    touchInput.deflate = h.has('down')
    touchInput.inflate = h.has('up')
    touchInput.horn = h.has('horn')
  }

  const hold = (k: Hold) => ({
    onPointerDown: (e: RPointerEvent) => {
      e.preventDefault()
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      held.current.add(k)
      ;(e.currentTarget as HTMLElement).classList.add('pressed')
      navigator.vibrate?.(8)
      sync()
    },
    onPointerUp: (e: RPointerEvent) => release(e, k),
    onPointerCancel: (e: RPointerEvent) => release(e, k),
    onLostPointerCapture: (e: RPointerEvent) => release(e, k),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  })
  const release = (e: RPointerEvent, k: Hold) => {
    held.current.delete(k)
    ;(e.currentTarget as HTMLElement).classList.remove('pressed')
    sync()
  }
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
    <div className="touch-ui">
      <div className="touch-steer">
        {steerMode === 'buttons' && (
          <>
            <button className="tbtn steer" aria-label="Steer left" {...hold('left')}><Icon name="left" /></button>
            <button className="tbtn steer" aria-label="Steer right" {...hold('right')}><Icon name="right" /></button>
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
          <button className="tbtn small" aria-label="Horn" {...hold('horn')}><Icon name="horn" /></button>
        </div>
        <div className="touch-row">
          <button className={`tbtn small ${fourWD ? 'on' : ''}`} {...tap(() => st().toggle4WD())}>{fourWD ? '4WD' : '2WD'}</button>
          <button className={`tbtn small ${lowRange ? 'on warn' : ''}`} {...tap(() => st().toggleLowRange())}>{lowRange ? 'LOW' : 'HIGH'}</button>
          <button className="tbtn small" aria-label="Deflate tyres" {...hold('down')}>PSI <Icon name="minus" /></button>
          <button className="tbtn small" aria-label="Inflate tyres" {...hold('up')}>PSI <Icon name="plus" /></button>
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
        <button className="tbtn pedal brake" {...hold('brake')}><i /><span>BRAKE</span></button>
        <button className="tbtn pedal gas" {...hold('gas')}><i /><span>GAS</span></button>
      </div>
    </div>
  )
}
