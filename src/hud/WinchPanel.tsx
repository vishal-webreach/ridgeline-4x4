import { useEffect, useState, type PointerEvent as RPointerEvent } from 'react'
import { touchInput, winch } from '../game/runtime'
import { useGameStore } from '../game/store'
import { Icon } from '../ui/common'

/**
 * Winch control. Choose the front or rear winch and tap a marker: one tap
 * hooks up. (Or step through the list with the arrows and press HOOK.) Then reel.
 */
export function WinchPanel({ touch }: { touch: boolean }) {
  const st = useGameStore.getState
  const [, refresh] = useState(0)
  // the winch lives in the physics step; a few refreshes a second are enough here
  useEffect(() => {
    const id = setInterval(() => refresh((n) => n + 1), 150)
    return () => {
      clearInterval(id)
      touchInput.winchIn = touchInput.winchOut = false
    }
  }, [])

  const hold = (key: 'winchIn' | 'winchOut') => ({
    onPointerDown: (e: RPointerEvent) => {
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      touchInput[key] = true
    },
    onPointerUp: () => { touchInput[key] = false },
    onPointerCancel: () => { touchInput[key] = false },
    onLostPointerCapture: () => { touchInput[key] = false },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  })

  if (winch.attached)
    return (
      <div className="winch-panel panel on">
        <div className="winch-info">
          <small>{winch.end === 'front' ? 'FRONT' : 'REAR'} WINCH</small>
          <b>{winch.length.toFixed(1)} m</b>
          <span>{(winch.tension / 1000).toFixed(0)} kN</span>
        </div>
        <button className="wbtn" {...hold('winchIn')}><Icon name="left" /> IN{!touch && <kbd>V</kbd>}</button>
        <button className="wbtn" {...hold('winchOut')}>OUT <Icon name="right" />{!touch && <kbd>B</kbd>}</button>
        <button className="wbtn warn" onClick={() => st().toggleWinch()}>RELEASE{!touch && <kbd>G</kbd>}</button>
      </div>
    )

  if (!winch.selecting) return null
  const sel = winch.selected
  return (
    <div className="winch-panel panel">
      <div className="winch-ends">
        {(['front', 'rear'] as const).map((e) => (
          <button key={e} className={winch.end === e ? 'on' : ''} onClick={() => st().setWinchEnd(e)}>{e === 'front' ? 'FRONT' : 'REAR'}</button>
        ))}
      </div>
      <button className="wbtn sq" aria-label="Previous anchor" onClick={() => st().cycleWinch(-1)}><Icon name="left" /></button>
      <div className="winch-info">
        <small>{winch.targets.length ? `${winch.targets.length} in reach` : 'NOTHING IN REACH'}</small>
        <b>{sel ? (sel.kind === 'tree' ? 'Tree' : 'Boulder') : touch ? 'Tap a marker' : 'Click a marker'}</b>
        <span>{sel ? `${sel.dist.toFixed(0)} m` : 'one tap hooks up'}</span>
      </div>
      <button className="wbtn sq" aria-label="Next anchor" onClick={() => st().cycleWinch(1)}><Icon name="right" /></button>
      <button className="wbtn go" disabled={!sel} onClick={() => st().hookWinch()}><Icon name="hook" /> HOOK{!touch && <kbd>Enter</kbd>}</button>
      <button className="wbtn sq" aria-label="Cancel" onClick={() => st().toggleWinch()}><Icon name="close" /></button>
    </div>
  )
}
