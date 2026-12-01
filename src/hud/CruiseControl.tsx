import { useEffect, useRef, type PointerEvent as RPointerEvent } from 'react'
import { CRUISE_MAX, CRUISE_MIN, useGameStore } from '../game/store'
import { Icon } from '../ui/common'

/**
 * Auto throttle: the truck holds the speed set here by itself (gas on climbs,
 * brakes on descents) while the player steers and picks the line.
 */
export function CruiseControl({ touch }: { touch: boolean }) {
  const on = useGameStore((s) => s.cruise)
  const speed = useGameStore((s) => s.cruiseSpeed)
  const st = useGameStore.getState
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const stop = () => clearTimeout(timer.current)
  useEffect(() => stop, [])

  // tap = one step, hold = keep going
  const step = (d: number) => ({
    onPointerDown: (e: RPointerEvent) => {
      e.preventDefault()
      stop()
      const go = (wait: number) => {
        st().setCruiseSpeed(st().cruiseSpeed + d)
        timer.current = setTimeout(() => go(80), wait)
      }
      go(380)
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  })

  return (
    <div className={`cruise panel ${on ? 'on' : ''}`}>
      <button className="cruise-toggle" aria-pressed={on} onClick={() => st().toggleCruise()} title="Auto throttle (K)">
        AUTO<small>{on ? 'ON' : 'GAS'}</small>
      </button>
      <button className="cruise-step" aria-label="Lower set speed" {...step(-1)}><Icon name="minus" /></button>
      <div className="cruise-speed"><b>{speed}</b><small>km/h</small></div>
      <button className="cruise-step" aria-label="Raise set speed" {...step(1)}><Icon name="plus" /></button>
      {!touch && (
        <input
          type="range" min={CRUISE_MIN} max={CRUISE_MAX} value={speed} aria-label="Set speed"
          onChange={(e) => st().setCruiseSpeed(Number(e.target.value))}
          // keep the arrow keys for driving
          onPointerUp={(e) => e.currentTarget.blur()}
        />
      )}
    </div>
  )
}
