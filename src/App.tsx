import { useEffect, useRef, useState } from 'react'
import { useGameStore } from './game/store'
import { useKeyboardControls } from './game/input'
import { GameCanvas } from './game/GameCanvas'
import { MainMenu } from './ui/MainMenu'
import { SelectScreen } from './ui/SelectScreen'
import { LoadingScreen } from './ui/LoadingScreen'
import { PauseMenu } from './ui/PauseMenu'
import { ResultsScreen } from './ui/ResultsScreen'
import { HUD } from './hud/HUD'
import { TouchControls } from './hud/TouchControls'
import { UiSounds } from './audio/AudioDriver'
import { useTouchMode } from './ui/common'
import { keepScreenMode } from './ui/screen'

export default function App() {
  const phase = useGameStore((s) => s.phase)
  const worldReady = useGameStore((s) => s.worldReady)
  const stageKey = useGameStore((s) => s.stageKey)
  const touch = useTouchMode()
  useKeyboardControls()
  useEffect(() => keepScreenMode(() => useGameStore.getState().screenMode), [])

  // keep the loading screen a moment longer while it fades out over the first frames of the stage
  const [leaving, setLeaving] = useState(false)
  const lastPhase = useRef(phase)
  const leaveTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => {
    const was = lastPhase.current
    lastPhase.current = phase
    if (was !== 'loading' || phase === 'loading') return
    setLeaving(true)
    clearTimeout(leaveTimer.current)
    leaveTimer.current = setTimeout(() => setLeaving(false), 650)
  }, [phase])

  // a stage that starts straight away (restart, next level, same world) fades in from dark,
  // hiding the jump of the truck and camera to the start line; not on un-pausing
  const [fadeKey, setFadeKey] = useState(0)
  const fadeTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => {
    if (stageKey === 0 || useGameStore.getState().phase !== 'playing') return
    setFadeKey(stageKey)
    clearTimeout(fadeTimer.current)
    fadeTimer.current = setTimeout(() => setFadeKey(0), 700)
  }, [stageKey])

  const inGame = phase === 'playing' || phase === 'paused' || phase === 'results'
  return (
    <div className={`app ${touch ? 'is-touch' : ''}`}>
      <UiSounds />
      {worldReady && phase !== 'menu' && <GameCanvas />}
      {inGame && <HUD touch={touch} />}
      {inGame && touch && phase === 'playing' && <TouchControls />}
      {phase === 'menu' && <MainMenu />}
      {phase === 'select' && <SelectScreen />}
      {(phase === 'loading' || leaving) && <LoadingScreen leaving={phase !== 'loading'} />}
      {fadeKey > 0 && <div key={fadeKey} className="stage-fade" />}
      {phase === 'paused' && <PauseMenu />}
      {phase === 'results' && <ResultsScreen />}
    </div>
  )
}
