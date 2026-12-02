import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { TIME_FLOWS, TIME_PRESETS, stageHour, useGameStore, type TimePreset } from '../game/store'
import {
  CHAPTERS, LEVELS, ROAM_STARTS, STAGES, formatTime, goalLabel, isUnlocked, stageLengthKm, stageOutline, type Difficulty, type StageDef,
} from '../game/stages'
import { WEATHER_LABELS } from '../game/weather'
import type { WeatherType } from '../game/runtime'
import { TRUCKS, getTruck, useTruckSpec } from '../vehicle/trucks'
import { Segmented } from './MainMenu'
import { Garage } from './Garage'
import { CustomizePanel } from './CustomizePanel'
import { Logo, MenuBackdrop, Stars } from './art'
import { enterFullscreen, Icon, RotateButton, useTouchMode } from './common'

const DIFF_CLASS: Record<Difficulty, string> = { Easy: 'easy', Medium: 'medium', Hard: 'hard', Extreme: 'extreme' }

function hourText(h: number) {
  const hh = Math.floor(h)
  return `${String(hh).padStart(2, '0')}:${String(Math.round((h - hh) * 60)).padStart(2, '0')}`
}

function StatBar({ label, value }: { label: string; value: number }) {
  return (
    <div className="stat">
      <span>{label}</span>
      <div className="stat-track"><div style={{ width: `${value * 100}%` }} /></div>
    </div>
  )
}

/** Options for Custom Roam: where, when, weather and rules. */
function CustomRoamPanel() {
  const c = useGameStore((s) => s.custom)
  const set = useGameStore((s) => s.setCustom)
  return (
    <div className="custom-panel">
      <label className="custom-row">
        <span>Start at</span>
        <select value={c.start} onChange={(e) => set({ start: e.target.value })}>
          {ROAM_STARTS.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </label>
      <div className="custom-row">
        <span>Time of day <b>{hourText(c.hour)}</b></span>
        <Segmented<string>
          value={TIME_PRESETS.find((p) => p.hour === c.hour)?.id ?? ''}
          options={TIME_PRESETS.map((p) => p.id)}
          labels={Object.fromEntries(TIME_PRESETS.map((p) => [p.id, p.label]))}
          onChange={(id) => set({ hour: TIME_PRESETS.find((p) => p.id === id)!.hour, timeScale: 0 })}
        />
      </div>
      <label className="custom-row">
        <span>Exact time</span>
        <input type="range" min={0} max={23.75} step={0.25} value={c.hour} onChange={(e) => set({ hour: Number(e.target.value) })} />
      </label>
      <div className="custom-row">
        <span>Clock</span>
        <Segmented<string> value={String(c.timeScale)} options={TIME_FLOWS.map((t) => String(t.scale))} labels={Object.fromEntries(TIME_FLOWS.map((t) => [String(t.scale), t.label]))} onChange={(v) => set({ timeScale: Number(v) })} />
      </div>
      <div className="custom-row">
        <span>Weather</span>
        <Segmented<WeatherType> value={c.weather} options={['clear', 'fog', 'rain', 'storm']} labels={WEATHER_LABELS} onChange={(weather) => set({ weather })} />
      </div>
      <div className="custom-row">
        <span>Fuel</span>
        <Segmented<'inf' | 'real'> value={c.infiniteFuel ? 'inf' : 'real'} options={['inf', 'real']} labels={{ inf: 'Unlimited', real: 'Realistic' }} onChange={(v) => set({ infiniteFuel: v === 'inf' })} />
      </div>
      <div className="custom-row">
        <span>Damage</span>
        <Segmented<'on' | 'off'> value={c.damage ? 'on' : 'off'} options={['on', 'off']} labels={{ on: 'On', off: 'Off' }} onChange={(v) => set({ damage: v === 'on' })} />
      </div>
    </div>
  )
}

/** Levels and free roam: keep the level's own time or always play at a chosen time (e.g. only at night). */
function LevelTimePanel({ startHour }: { startHour: number }) {
  const t = useGameStore((s) => s.levelTime)
  const set = useGameStore((s) => s.setLevelTime)
  const labels = { level: `Level (${hourText(startHour)})`, ...Object.fromEntries(TIME_PRESETS.map((p) => [p.id, p.label])) } as Record<TimePreset, string>
  return (
    <div className="custom-panel">
      <div className="custom-row">
        <span>Time of day <b>{hourText(stageHour(startHour, t))}</b></span>
        <Segmented<TimePreset> value={t.preset} options={['level', ...TIME_PRESETS.map((p) => p.id)]} labels={labels} onChange={(preset) => set({ preset, timeScale: preset === 'level' ? 1 / 60 : 0 })} />
      </div>
      <div className="custom-row">
        <span>Clock</span>
        <Segmented<string> value={String(t.timeScale)} options={TIME_FLOWS.map((f) => String(f.scale))} labels={Object.fromEntries(TIME_FLOWS.map((f) => [String(f.scale), f.label]))} onChange={(v) => set({ timeScale: Number(v) })} />
      </div>
    </div>
  )
}

/** Plan view of the route with start and finish. */
function RouteMap({ stage, w, h }: { stage: StageDef; w: number; h: number }) {
  const o = useMemo(() => stageOutline(stage, w, h, Math.min(w, h) * 0.12), [stage, w, h])
  return (
    <svg className="route-map" viewBox={`0 0 ${w} ${h}`} aria-hidden>
      {/* contour lines */}
      {[0.9, 0.7, 0.5, 0.3].map((k) => (
        <ellipse key={k} cx={w * 0.56} cy={h * 0.48} rx={w * 0.52 * k} ry={h * 0.5 * k} className="contour" transform={`rotate(${-14 + k * 20} ${w / 2} ${h / 2})`} />
      ))}
      {o ? (
        <>
          <path d={o.path} className="route-shadow" />
          <path d={o.path} className="route-line" />
          <circle cx={o.start[0]} cy={o.start[1]} r={h * 0.04} className="route-start" />
          <circle cx={o.end[0]} cy={o.end[1]} r={h * 0.05} className="route-end" />
        </>
      ) : (
        <text x={w / 2} y={h / 2} className="route-free">FREE</text>
      )}
    </svg>
  )
}

/** Step 1: pick a level or a free mode. Step 2: pick a truck. Then drive. */
export function SelectScreen() {
  const stageId = useGameStore((s) => s.stageId)
  const truckId = useGameStore((s) => s.truckId)
  const setStage = useGameStore((s) => s.setStage)
  const setTruck = useGameStore((s) => s.setTruck)
  const startStage = useGameStore((s) => s.startStage)
  const toMainMenu = useGameStore((s) => s.toMainMenu)
  const bestTimes = useGameStore((s) => s.bestTimes)
  const progress = useGameStore((s) => s.progress)
  const toast = useGameStore((s) => s.toast)
  const levelTime = useGameStore((s) => s.levelTime)
  const touch = useTouchMode()
  const [step, setStep] = useState<1 | 2>(1)
  const lengths = useMemo(() => Object.fromEntries(STAGES.map((s) => [s.id, stageLengthKm(s)])), [])
  const list = useRef<HTMLDivElement>(null)
  const stage = STAGES.find((s) => s.id === stageId) ?? STAGES[0]
  const truck = useTruckSpec(truckId)
  useGameStore((s) => s.unlockAll)
  const open = isUnlocked(stage, progress)
  const metres = (lengths[stage.id] ?? 0) * 1000
  const stars = LEVELS.reduce((n, l) => n + (progress[l.id] ?? 0), 0)

  // bring the selected level into view when the screen opens
  useEffect(() => {
    list.current?.querySelector('.level-card.on')?.scrollIntoView({ block: 'nearest' })
  }, [step])

  const go = () => {
    if (touch) void enterFullscreen()
    void startStage()
  }

  const card = (s: StageDef) => {
    const unlocked = isUnlocked(s, progress)
    return (
      <button key={s.id} className={`level-card ${s.id === stageId ? 'on' : ''} ${unlocked ? '' : 'locked'}`} onClick={() => setStage(s.id)}>
        <span className="level-no">{unlocked ? (s.level ?? <Icon name="map" />) : <Icon name="lock" />}</span>
        <span className="level-text">
          <b>{s.name}</b>
          <small>{s.region}</small>
        </span>
        {s.level !== undefined && <Stars value={progress[s.id] ?? 0} />}
      </button>
    )
  }

  return (
    <div className="screen select">
      <MenuBackdrop />
      <div className="home-shade strong" />
      <header className="select-top">
        <Logo small />
        <div className="crumbs">
          <button className={step === 1 ? 'on' : ''} onClick={() => setStep(1)}><i>1</i> Level</button>
          <button className={step === 2 ? 'on' : ''} onClick={() => open && setStep(2)}><i>2</i> Truck</button>
        </div>
        <div className="home-stats">
          <span className="stat-chip"><Icon name="star" filled /> {stars} / {LEVELS.length * 3}</span>
          <RotateButton />
          <button className="icon-btn" onClick={toMainMenu} title="Main menu"><Icon name="home" /></button>
        </div>
      </header>

      {step === 1 ? (
        <div className="select-body">
          <div className="level-list" ref={list}>
            {CHAPTERS.map((ch) => (
              <Fragment key={ch.title}>
                <h4>{ch.title}</h4>
                {LEVELS.filter((l) => l.level! >= ch.from && l.level! <= ch.to).map(card)}
              </Fragment>
            ))}
            <h4>Free driving</h4>
            {STAGES.filter((s) => s.level === undefined).map(card)}
          </div>
          <section className="level-detail">
            <RouteMap stage={stage} w={420} h={190} />
            <div className="level-head">
              <div>
                <small>{stage.level !== undefined ? `LEVEL ${stage.level}` : 'FREE DRIVING'}</small>
                <h2>{stage.name}</h2>
              </div>
              {stage.level !== undefined && <span className={`diff ${DIFF_CLASS[stage.difficulty]}`}>{stage.difficulty}</span>}
            </div>
            <div className="fact-row">
              {lengths[stage.id] !== null && <span><Icon name="flag" /> {lengths[stage.id]!.toFixed(2)} km</span>}
              {stage.id !== 'custom' && <span><Icon name="timer" /> {hourText(stageHour(stage.startHour, levelTime))}</span>}
              {stage.id !== 'custom' && <span><Icon name="sun" /> {WEATHER_LABELS[stage.weather]}</span>}
              <span><Icon name="wheel" /> {stage.psi} psi</span>
              {bestTimes[stage.id] !== undefined && <span className="best"><Icon name="star" filled /> {formatTime(bestTimes[stage.id])}</span>}
            </div>
            <p className="level-desc">{stage.description}</p>
            {stage.mission && (
              <div className="mission-box">
                <h3>{stage.mission.title}</h3>
                <p>{stage.mission.brief}</p>
                <ul>
                  <li><Icon name="star" filled /> Reach the finish</li>
                  {stage.mission.goals.map((g, i) => <li key={i}><Icon name="star" filled /> {goalLabel(g, metres)}</li>)}
                </ul>
              </div>
            )}
            {stage.id === 'custom' ? <CustomRoamPanel /> : <LevelTimePanel startHour={stage.startHour} />}
          </section>
        </div>
      ) : (
        <div className="select-body trucks">
          <div className="garage-stage">
            <Garage spec={truck} />
          </div>
          <section className="truck-side">
            <div className="truck-tabs">
              {TRUCKS.map((t) => (
                <button key={t.id} className={t.id === truckId ? 'on' : ''} onClick={() => setTruck(t.id)}>
                  <span className="paint" style={{ background: getTruck(t.id).paint }} />
                  {t.name}
                </button>
              ))}
            </div>
            <CustomizePanel
              truckId={truckId}
              spec={truck}
              overview={
                <div className="truck-info">
                  <h2>{truck.name}</h2>
                  <p>{truck.tagline}</p>
                  <StatBar label="Power" value={truck.stats.power} />
                  <StatBar label="Weight" value={truck.stats.weight} />
                  <StatBar label="Articulation" value={truck.stats.articulation} />
                  <StatBar label="Agility" value={truck.stats.agility} />
                  <div className="fact-row">
                    <span>{truck.mass} kg</span>
                    <span>{truck.doors} doors</span>
                    <span>{{ v8: 'Petrol V8', i6d: 'Turbo-diesel six', i4: 'Petrol four' }[truck.engineSound]}</span>
                  </div>
                </div>
              }
            />
          </section>
        </div>
      )}

      <footer className="select-foot">
        <button className="btn ghost" onClick={() => (step === 1 ? toMainMenu() : setStep(1))}><Icon name="left" /> Back</button>
        {step === 1 ? (
          <button className="btn primary big" disabled={!open} onClick={() => setStep(2)}>
            {open ? <>Choose truck <Icon name="right" /></> : <><Icon name="lock" /> Finish level {stage.level! - 1} first</>}
          </button>
        ) : (
          <button className="btn primary big" onClick={go}><Icon name="play" filled /> Drive {stage.name}</button>
        )}
      </footer>
      {toast && <div className={`hud-toast ${toast.tone}`}>{toast.text}</div>}
    </div>
  )
}
