import { useEffect } from 'react'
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
  const touch = useTouchMode()
  useKeyboardControls()
  useEffect(() => keepScreenMode(() => useGameStore.getState().screenMode), [])

  const inGame = phase === 'playing' || phase === 'paused' || phase === 'results'
  return (
    <div className={`app ${touch ? 'is-touch' : ''}`}>
      <UiSounds />
      {worldReady && phase !== 'menu' && <GameCanvas />}
      {inGame && <HUD touch={touch} />}
      {inGame && touch && phase === 'playing' && <TouchControls />}
      {phase === 'menu' && <MainMenu />}
      {phase === 'select' && <SelectScreen />}
      {phase === 'loading' && <LoadingScreen />}
      {phase === 'paused' && <PauseMenu />}
      {phase === 'results' && <ResultsScreen />}
    </div>
  )
}
