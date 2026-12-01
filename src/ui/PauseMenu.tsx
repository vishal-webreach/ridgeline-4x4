import { useEffect, useState } from 'react'
import { useGameStore } from '../game/store'
import { stageRuntime, telemetry } from '../game/runtime'
import { ControlsHelp } from './ControlsHelp'
import { SettingsPanel } from './MainMenu'
import { SuspensionPanel } from './SuspensionPanel'
import { perf } from '../game/perf'
import { formatTime, getStage, goalLabel, goalMet } from '../game/stages'
import { QUALITY_LABELS } from '../game/quality'
import { Icon, useTouchMode } from './common'

export function PauseMenu() {
  const s = useGameStore.getState
  const tier = useGameStore((st) => st.worldTier ?? st.tier)
  const stageId = useGameStore((st) => st.stageId)
  const touch = useTouchMode()
  const [panel, setPanel] = useState<'mission' | 'suspension' | 'controls' | 'settings'>('mission')
  const [stats, setStats] = useState({ fps: perf.fps, dpr: perf.dpr })
  useEffect(() => {
    const id = setInterval(() => setStats({ fps: perf.fps, dpr: perf.dpr }), 500)
    return () => clearInterval(id)
  }, [])
  const stage = getStage(stageId)
  const state = { elapsed: stageRuntime.elapsed, total: stageRuntime.total, damage: telemetry.damage, recoveries: stageRuntime.recoveries, winchUses: stageRuntime.winchUses }

  return (
    <div className="screen pause-screen">
      <div className="pause-card wide">
        <div className="pause-left">
          <small className="kicker">PAUSED</small>
          <h2>{stage.name}</h2>
          <div className="menu-buttons">
            <button className="btn primary" onClick={() => s().resume()}><Icon name="play" filled /> Resume</button>
            <button className="btn" onClick={() => s().restartVehicle()}><Icon name="recover" /> {stage.route ? 'Restart level' : 'Back to start'}</button>
            <button className="btn" onClick={() => s().recoverVehicle()}><Icon name="wrench" /> Recover vehicle</button>
            <button className="btn" onClick={() => s().openSelect()}><Icon name="map" /> Levels & trucks</button>
            <button className="btn danger" onClick={() => s().toMainMenu()}><Icon name="home" /> Home</button>
          </div>
          <p className="pause-note">{QUALITY_LABELS[tier]} graphics · {Math.round(stats.fps)} fps · resolution {Math.round(stats.dpr * 100)}%</p>
        </div>
        <div className="pause-right">
          <div className="tabs">
            <button className={panel === 'mission' ? 'on' : ''} onClick={() => setPanel('mission')}><Icon name="flag" /> {stage.mission ? 'Mission' : 'Drive'}</button>
            <button className={panel === 'suspension' ? 'on' : ''} onClick={() => setPanel('suspension')}><Icon name="spring" /> Suspension</button>
            <button className={panel === 'settings' ? 'on' : ''} onClick={() => setPanel('settings')}><Icon name="gear" /> Settings</button>
            <button className={panel === 'controls' ? 'on' : ''} onClick={() => setPanel('controls')}><Icon name="help" /> Controls</button>
          </div>
          {panel === 'mission' && (
            <div className="mission-box">
              <h3>{stage.mission?.title ?? stage.name}</h3>
              <p>{stage.mission?.brief ?? stage.description}</p>
              {stage.mission && (
                <ul>
                  <li><Icon name="star" filled /> Reach the finish</li>
                  {stage.mission.goals.map((g, i) => (
                    <li key={i} className={goalMet(g, state) ? 'ok' : 'lost'}><Icon name="star" filled={goalMet(g, state)} /> {goalLabel(g, state.total)}</li>
                  ))}
                </ul>
              )}
              {stageRuntime.active && <p className="mission-time"><Icon name="timer" /> {formatTime(state.elapsed)}</p>}
            </div>
          )}
          {panel === 'suspension' && <SuspensionPanel />}
          {panel === 'controls' && <ControlsHelp touch={touch} />}
          {panel === 'settings' && (
            <>
              <SettingsPanel />
              <p className="setting-note">A new graphics level applies the next time a level loads from the home screen.</p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
