import { useState } from 'react'
import { FPS_CAPS, useGameStore, type FpsCap, type SteerMode, type TouchSetting, type Transmission } from '../game/store'
import { detectTier, QUALITY_LABELS, type QualitySetting } from '../game/quality'
import { LEVELS, currentLevel } from '../game/stages'
import { SOUND_KEYS, SOUND_SWITCHES, useAudioSettings, type VolumeKey } from '../audio/audioSettings'
import { useTruckSpec } from '../vehicle/trucks'
import { ControlsHelp } from './ControlsHelp'
import { SuspensionPanel } from './SuspensionPanel'
import { Garage } from './Garage'
import { Logo, MenuBackdrop } from './art'
import { fullscreenSupported, toggleFullscreen, useTouchMode, Icon, RotateButton, type IconName } from './common'
import type { ScreenMode } from './screen'

export function Segmented<T extends string>({ value, options, labels, onChange }: { value: T; options: T[]; labels: Record<T, string>; onChange: (v: T) => void }) {
  return (
    <div className="segmented">
      {options.map((o) => (
        <button key={o} className={o === value ? 'on' : ''} onClick={() => onChange(o)}>
          {labels[o]}
        </button>
      ))}
    </div>
  )
}

function VolumeSlider({ label, id }: { label: string; id: VolumeKey }) {
  const value = useAudioSettings((s) => s[id])
  const set = useAudioSettings((s) => s.set)
  return (
    <label className="setting volume">
      <span>{label}</span>
      <input type="range" min={0} max={100} value={Math.round(value * 100)} onChange={(e) => set(id, Number(e.target.value) / 100)} />
      <b>{Math.round(value * 100)}%</b>
    </label>
  )
}

/** One switch per kind of sound. */
function SoundSwitches() {
  const on = useAudioSettings((s) => s.on)
  const toggle = useAudioSettings((s) => s.toggle)
  const setAll = useAudioSettings((s) => s.setAll)
  return (
    <>
      <div className="setting">
        <span>Sounds</span>
        <div className="sound-all">
          <button className="btn small" onClick={() => setAll(true)}><Icon name="sound" /> All on</button>
          <button className="btn small" onClick={() => setAll(false)}><Icon name="mute" /> All off</button>
        </div>
      </div>
      <div className="switches">
        {SOUND_KEYS.map((k) => (
          <button key={k} role="switch" aria-checked={on[k]} className={`switch ${on[k] ? 'on' : ''}`} onClick={() => toggle(k)}>
            <span>{SOUND_SWITCHES[k]}</span><i />
          </button>
        ))}
      </div>
    </>
  )
}

type Tab = 'graphics' | 'sound' | 'driving' | 'suspension'
const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'graphics', label: 'Graphics', icon: 'sun' },
  { id: 'sound', label: 'Sound', icon: 'sound' },
  { id: 'driving', label: 'Driving', icon: 'wheel' },
  { id: 'suspension', label: 'Suspension', icon: 'spring' },
]

export function SettingsPanel() {
  const [tab, setTab] = useState<Tab>('graphics')
  const quality = useGameStore((s) => s.qualitySetting)
  const setQuality = useGameStore((s) => s.setQuality)
  const touch = useGameStore((s) => s.touchSetting)
  const setTouch = useGameStore((s) => s.setTouchSetting)
  const muted = useGameStore((s) => s.muted)
  const toggleMute = useGameStore((s) => s.toggleMute)
  const fpsCap = useGameStore((s) => s.fpsCap)
  const setFpsCap = useGameStore((s) => s.setFpsCap)
  const showFps = useGameStore((s) => s.showFps)
  const setShowFps = useGameStore((s) => s.setShowFps)
  const transmission = useGameStore((s) => s.transmission)
  const setTransmission = useGameStore((s) => s.setTransmission)
  const unlockAll = useGameStore((s) => s.unlockAll)
  const setUnlockAll = useGameStore((s) => s.setUnlockAll)
  const steerMode = useGameStore((s) => s.steerMode)
  const setSteerMode = useGameStore((s) => s.setSteerMode)
  const steerSens = useGameStore((s) => s.steerSens)
  const setSteerSens = useGameStore((s) => s.setSteerSens)
  const showTouches = useGameStore((s) => s.showTouches)
  const setShowTouches = useGameStore((s) => s.setShowTouches)
  const screenMode = useGameStore((s) => s.screenMode)
  const setScreenMode = useGameStore((s) => s.setScreenMode)
  const touchMode = useTouchMode()
  const fpsLabels = Object.fromEntries(FPS_CAPS.map((f) => [String(f), f === 0 ? 'V-Sync' : String(f)])) as Record<string, string>
  return (
    <div className="settings">
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
            <Icon name={t.icon} /> {t.label}
          </button>
        ))}
      </div>
      {tab === 'graphics' && (
        <>
          <div className="setting">
            <span>Quality</span>
            <Segmented<QualitySetting> value={quality} options={['auto', 'low', 'medium', 'high', 'ultra']} labels={QUALITY_LABELS} onChange={setQuality} />
          </div>
          <p className="setting-note">Auto picked <b>{QUALITY_LABELS[detectTier()]}</b> for this device. <b>Extreme</b> is for strong gaming GPUs.</p>
          {touchMode && (
            <>
              <div className="setting">
                <span>Screen rotation</span>
                <Segmented<ScreenMode> value={screenMode} options={['auto', 'portrait', 'landscape']} labels={{ auto: 'Auto', portrait: 'Vertical', landscape: 'Horizontal' }} onChange={setScreenMode} />
              </div>
              <p className="setting-note">Auto follows the way you hold the device.</p>
            </>
          )}
          <div className="setting">
            <span>FPS limit</span>
            <Segmented<string> value={String(fpsCap)} options={FPS_CAPS.map(String)} labels={fpsLabels} onChange={(v) => setFpsCap(Number(v) as FpsCap)} />
          </div>
          <div className="setting">
            <span>Show FPS</span>
            <Segmented<'on' | 'off'> value={showFps ? 'on' : 'off'} options={['on', 'off']} labels={{ on: 'On', off: 'Off' }} onChange={(v) => setShowFps(v === 'on')} />
          </div>
        </>
      )}
      {tab === 'sound' && (
        <>
          <div className="setting">
            <span>Sound</span>
            <Segmented<'on' | 'off'> value={muted ? 'off' : 'on'} options={['on', 'off']} labels={{ on: 'On', off: 'Off' }} onChange={(v) => (v === 'off') !== muted && toggleMute()} />
          </div>
          <VolumeSlider label="Master volume" id="master" />
          <VolumeSlider label="Engine" id="engine" />
          <VolumeSlider label="Tyres, effects & nature" id="world" />
          <SoundSwitches />
        </>
      )}
      {tab === 'suspension' && <SuspensionPanel />}
      {tab === 'driving' && (
        <>
          <div className="setting">
            <span>Gearbox</span>
            <Segmented<Transmission> value={transmission} options={['auto', 'manual']} labels={{ auto: 'Automatic', manual: 'Manual' }} onChange={setTransmission} />
          </div>
          <div className="setting">
            <span>Levels</span>
            <Segmented<'one' | 'all'> value={unlockAll ? 'all' : 'one'} options={['one', 'all']} labels={{ one: 'Unlock one by one', all: 'All open' }} onChange={(v) => setUnlockAll(v === 'all')} />
          </div>
          <div className="setting">
            <span>Touch controls</span>
            <Segmented<TouchSetting> value={touch} options={['auto', 'on', 'off']} labels={{ auto: 'Auto', on: 'On', off: 'Off' }} onChange={setTouch} />
          </div>
          <div className="setting">
            <span>Touch steering</span>
            <Segmented<SteerMode> value={steerMode} options={['buttons', 'wheel', 'slider', 'tilt']} labels={{ buttons: 'Buttons', wheel: 'Wheel', slider: 'Slider', tilt: 'Tilt' }} onChange={setSteerMode} />
          </div>
          <label className="setting volume">
            <span>Touch steering sensitivity</span>
            <input type="range" min={0.5} max={1.8} step={0.05} value={steerSens} onChange={(e) => setSteerSens(Number(e.target.value))} />
            <b>{Math.round(steerSens * 100)}%</b>
          </label>
          <div className="setting">
            <span>Show touch points</span>
            <Segmented<'on' | 'off'> value={showTouches ? 'on' : 'off'} options={['on', 'off']} labels={{ on: 'On', off: 'Off' }} onChange={(v) => setShowTouches(v === 'on')} />
          </div>
          <p className="setting-note">A circle under every finger while driving: green with a label = a button took it, white = the game saw it but no button did, none = the device never passed the touch to the game.</p>
        </>
      )}
    </div>
  )
}

type Panel = 'none' | 'settings' | 'controls'

/** Home screen: the player's truck on a turntable in front of the mountains. */
export function MainMenu() {
  const openSelect = useGameStore((s) => s.openSelect)
  const toast = useGameStore((s) => s.toast)
  const progress = useGameStore((s) => s.progress)
  const truckId = useGameStore((s) => s.truckId)
  const setStage = useGameStore((s) => s.setStage)
  useGameStore((s) => s.unlockAll)
  const touch = useTouchMode()
  const [panel, setPanel] = useState<Panel>('none')
  const toggle = (p: Panel) => setPanel((cur) => (cur === p ? 'none' : p))

  const truck = useTruckSpec(truckId)
  const level = currentLevel(progress)
  const stars = LEVELS.reduce((n, l) => n + (progress[l.id] ?? 0), 0)
  const done = LEVELS.filter((l) => progress[l.id]).length

  return (
    <div className="screen home">
      <MenuBackdrop />
      <Garage spec={truck} />
      <div className="home-shade" />

      <header className="home-top">
        <Logo />
        <div className="home-stats">
          <span className="stat-chip"><Icon name="star" filled /> {stars} / {LEVELS.length * 3}</span>
          <span className="stat-chip"><Icon name="flag" /> {done} / {LEVELS.length}</span>
          <RotateButton />
          {fullscreenSupported() && (
            <button className="icon-btn" onClick={toggleFullscreen} title="Fullscreen"><Icon name="fullscreen" /></button>
          )}
        </div>
      </header>

      <nav className="home-nav">
        <button className="play-btn" onClick={() => { setStage(level.id); openSelect() }}>
          <span className="play-icon"><Icon name="play" filled /></span>
          <span className="play-text">
            <b>{done > 0 ? 'CONTINUE' : 'START'}</b>
            <small>Level {level.level} · {level.name}</small>
          </span>
        </button>
        <button className="nav-btn" onClick={openSelect}><Icon name="map" /> <span>Campaign & roam</span></button>
        <button className={`nav-btn ${panel === 'settings' ? 'on' : ''}`} onClick={() => toggle('settings')}><Icon name="gear" /> <span>Settings</span></button>
        <button className={`nav-btn ${panel === 'controls' ? 'on' : ''}`} onClick={() => toggle('controls')}><Icon name="help" /> <span>Controls</span></button>
      </nav>

      {panel !== 'none' && (
        <aside className="home-panel">
          <div className="home-panel-head">
            <h2>{panel === 'settings' ? 'Settings' : 'Controls'}</h2>
            <button className="icon-btn" onClick={() => setPanel('none')} aria-label="Close"><Icon name="close" /></button>
          </div>
          {panel === 'settings' ? <SettingsPanel /> : <ControlsHelp touch={touch} />}
        </aside>
      )}

      {toast && <div className={`hud-toast ${toast.tone}`}>{toast.text}</div>}
    </div>
  )
}
