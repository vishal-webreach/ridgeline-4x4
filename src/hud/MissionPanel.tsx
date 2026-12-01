import { useEffect, useState } from 'react'
import { stageRuntime, telemetry } from '../game/runtime'
import { useGameStore } from '../game/store'
import { getStage, goalLabel, goalMet, type MissionGoal } from '../game/stages'
import { Icon } from '../ui/common'

const INTRO_MS = 7000

/** Mission briefing at the start of a level, then (desktop) a live list of its goals. */
export function MissionPanel({ touch }: { touch: boolean }) {
  const stageId = useGameStore((s) => s.stageId)
  const stageKey = useGameStore((s) => s.stageKey)
  const phase = useGameStore((s) => s.phase)
  const stage = getStage(stageId)
  const [intro, setIntro] = useState(true)
  const [, refresh] = useState(0)

  useEffect(() => {
    setIntro(true)
    const id = setTimeout(() => setIntro(false), INTRO_MS)
    return () => clearTimeout(id)
  }, [stageKey])

  // goals change slowly: a few updates per second are plenty
  useEffect(() => {
    const id = setInterval(() => refresh((n) => n + 1), 400)
    return () => clearInterval(id)
  }, [])

  const m = stage.mission
  if (!m || !stageRuntime.active || phase !== 'playing') return null
  const total = stageRuntime.total
  const state = { elapsed: stageRuntime.elapsed, total, damage: telemetry.damage, recoveries: stageRuntime.recoveries, winchUses: stageRuntime.winchUses }
  const row = (g: MissionGoal, i: number) => {
    const ok = goalMet(g, state)
    return (
      <li key={i} className={ok ? 'ok' : 'lost'}>
        <Icon name="star" filled={ok} /> {goalLabel(g, total)}
      </li>
    )
  }

  if (intro)
    return (
      <div className="mission-intro">
        <small>LEVEL {stage.level}</small>
        <h3>{m.title}</h3>
        <p>{m.brief}</p>
        <ul>
          <li className="ok"><Icon name="star" filled /> Reach the finish</li>
          {m.goals.map(row)}
        </ul>
      </div>
    )
  if (touch) return null
  return (
    <div className="mission-panel panel">
      <small>LEVEL {stage.level} · {m.title}</small>
      <ul>{m.goals.map(row)}</ul>
    </div>
  )
}
