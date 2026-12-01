import { useGameStore } from '../game/store'
import { formatTime, getStage } from '../game/stages'
import { Stars } from './art'
import { Icon } from './common'

export function ResultsScreen() {
  const result = useGameStore((s) => s.result)
  const s = useGameStore.getState
  if (!result) return null
  const stage = getStage(result.stageId)
  return (
    <div className="screen pause-screen">
      <div className="pause-card results">
        <p className="results-kicker">LEVEL {stage.level} COMPLETE</p>
        <h2>{stage.name}</h2>
        <div className="results-stars"><Stars value={result.stars} /></div>
        <div className="results-time">{formatTime(result.time)}</div>
        {result.newBest ? <div className="badge good">New best time!</div> : <div className="badge">Best {formatTime(result.best)}</div>}
        <ul className="results-goals">
          <li className="ok"><Icon name="check" /> Reached the finish</li>
          {result.goals.map((g) => (
            <li key={g.label} className={g.done ? 'ok' : 'lost'}><Icon name={g.done ? 'check' : 'close'} /> {g.label}</li>
          ))}
          <li><Icon name="wrench" /> Damage <b>{Math.round(result.damage * 100)}%</b></li>
        </ul>
        {result.unlocked && <div className="unlocked"><Icon name="unlock" /> Unlocked: <b>{result.unlocked}</b></div>}
        <div className="menu-buttons row">
          <button className="btn" onClick={() => s().retryStage()}><Icon name="recover" /> Retry</button>
          <button className="btn primary" onClick={() => s().nextStage()}>Next level <Icon name="right" /></button>
        </div>
        <div className="menu-buttons row">
          <button className="btn ghost" onClick={() => s().openSelect()}><Icon name="map" /> Levels</button>
          <button className="btn ghost" onClick={() => s().toMainMenu()}><Icon name="home" /> Home</button>
        </div>
      </div>
    </div>
  )
}
