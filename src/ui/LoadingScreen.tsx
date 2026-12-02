import { useEffect, useState } from 'react'
import { useGameStore } from '../game/store'
import { getStage } from '../game/stages'
import { Logo, MenuBackdrop } from './art'

const TIPS = [
  'LOW range multiplies torque by 2.72 and holds the gear on descents.',
  'Air down to 8–14 psi for rocks and mud: far more grip, a little more drag.',
  'Build the throttle slowly. Wheelspin digs holes, momentum clears them.',
  'Stuck? Pick a tree or boulder for the front or rear winch and reel in.',
  'On side slopes, steer downhill if you feel the truck start to slide or tip.',
  'Stop at the base-camp fuel station to refuel and repair.',
  'Auto throttle holds a crawl speed for you – you only have to steer.',
]

export function LoadingScreen({ leaving = false }: { leaving?: boolean }) {
  const progress = useGameStore((s) => s.loadingProgress)
  const label = useGameStore((s) => s.loadingLabel)
  const stage = getStage(useGameStore((s) => s.stageId))
  const [tip, setTip] = useState(() => Math.floor(Math.random() * TIPS.length))

  useEffect(() => {
    const id = setInterval(() => setTip((t) => (t + 1) % TIPS.length), 4000)
    return () => clearInterval(id)
  }, [])

  const pct = Math.round(progress * 100)
  return (
    <div className={`screen loading ${leaving ? 'leaving' : ''}`}>
      <MenuBackdrop />
      <div className="home-shade strong" />
      <div className="loading-top"><Logo small /></div>
      <div className="loading-main">
        <small>{stage.level !== undefined ? `LEVEL ${stage.level}` : 'FREE DRIVING'}</small>
        <h1>{stage.name}</h1>
        <p>{stage.mission?.brief ?? stage.description}</p>
      </div>
      <div className="loading-foot">
        <div className="loading-tip" key={tip}><b>TIP</b> {TIPS[tip]}</div>
        <div className="loading-row"><span>{label}</span><b>{pct}%</b></div>
        <div className="progress"><div className="progress-bar" style={{ width: `${pct}%` }} /></div>
      </div>
    </div>
  )
}
