import { useEffect, useRef, type PointerEvent as RPointerEvent } from 'react'
import { touchInput } from '../game/runtime'
import { useGameStore } from '../game/store'

const clamp1 = (v: number) => Math.max(-1, Math.min(1, v))
/** wheel rotation (degrees) for full lock */
const LOCK = 120

/** Draggable steering wheel: turn it with one finger; it springs back when released. */
export function SteeringWheel() {
  const sens = useGameStore((s) => s.steerSens)
  const wheel = useRef<HTMLDivElement>(null)
  const drag = useRef({ id: -1, last: 0, angle: 0 })

  useEffect(() => () => {
    touchInput.steer = 0
  }, [])

  const angleAt = (e: RPointerEvent) => {
    const r = wheel.current!.getBoundingClientRect()
    return (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI
  }
  const show = (animate: boolean) => {
    const el = wheel.current
    if (!el) return
    el.style.transition = animate ? 'transform 0.18s ease-out' : 'none'
    el.style.transform = `rotate(${drag.current.angle.toFixed(1)}deg)`
  }
  const onDown = (e: RPointerEvent) => {
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current.id = e.pointerId
    drag.current.last = angleAt(e)
  }
  const onMove = (e: RPointerEvent) => {
    const d = drag.current
    if (d.id !== e.pointerId) return
    const a = angleAt(e)
    let delta = a - d.last
    if (delta > 180) delta -= 360
    if (delta < -180) delta += 360
    d.last = a
    d.angle = Math.max(-LOCK, Math.min(LOCK, d.angle + delta))
    touchInput.steer = clamp1((-d.angle / LOCK) * sens) // + = left
    show(false)
  }
  const onUp = (e: RPointerEvent) => {
    const d = drag.current
    if (d.id !== e.pointerId) return
    d.id = -1
    d.angle = 0
    touchInput.steer = 0
    show(true)
  }

  return (
    <div className="steer-wheel" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onLostPointerCapture={onUp} onContextMenu={(e) => e.preventDefault()}>
      <div ref={wheel} className="steer-rim">
        <svg viewBox="0 0 120 120" aria-hidden>
          <circle cx="60" cy="60" r="51" className="rim" />
          <path d="M20 60 H46 M74 60 H100 M60 76 V102" className="spoke" />
          <circle cx="60" cy="60" r="17" className="hub" />
          <path d="M60 4 V16" className="mark" />
        </svg>
      </div>
    </div>
  )
}

/** Left–right slider steering. */
export function SteeringSlider() {
  const sens = useGameStore((s) => s.steerSens)
  const knob = useRef<HTMLDivElement>(null)

  useEffect(() => () => {
    touchInput.steer = 0
  }, [])

  const move = (e: RPointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect()
    const k = clamp1((e.clientX - (r.left + r.width / 2)) / (r.width * 0.42))
    touchInput.steer = clamp1(-k * sens)
    if (knob.current) knob.current.style.left = `${50 + k * 42}%`
  }
  const end = () => {
    touchInput.steer = 0
    if (knob.current) knob.current.style.left = '50%'
  }
  return (
    <div
      className="steer-slider"
      onPointerDown={(e) => {
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        move(e)
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && move(e)}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span>◀</span>
      <div ref={knob} className="steer-knob" />
      <span>▶</span>
    </div>
  )
}

/** Steering by tilting the phone / tablet like a wheel (no visible control). */
export function TiltSteering() {
  const sens = useGameStore((s) => s.steerSens)
  useEffect(() => {
    const on = (e: DeviceOrientationEvent) => {
      const angle = screen.orientation?.angle ?? 0
      const beta = e.beta ?? 0
      const gamma = e.gamma ?? 0
      const tilt = angle === 90 ? beta : angle === 270 ? -beta : angle === 180 ? -gamma : gamma
      // small dead zone, full lock at 26°
      const t = Math.abs(tilt) < 2 ? 0 : tilt - Math.sign(tilt) * 2
      touchInput.steer = clamp1((-t / 24) * sens)
    }
    window.addEventListener('deviceorientation', on)
    return () => {
      window.removeEventListener('deviceorientation', on)
      touchInput.steer = 0
    }
  }, [sens])
  return <div className="steer-tilt">TILT TO STEER</div>
}
