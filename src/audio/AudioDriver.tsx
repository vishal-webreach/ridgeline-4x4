import { useEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { engineAudio } from './EngineAudio'
import { stageRuntime, weather } from '../game/runtime'
import { useGameStore } from '../game/store'

/** Feeds the latest telemetry and weather into the audio engine once per rendered frame. */
export function AudioDriver() {
  const lastFlash = useRef(0)
  const lastCp = useRef(0)
  useFrame((_, dt) => {
    const s = useGameStore.getState()
    engineAudio.update(Math.min(dt, 0.1), s.phase === 'playing', s.lowRange, s.cameraMode === 'hood' || s.cameraMode === 'roof' || s.cameraMode === 'driver')
    // thunder follows each lightning flash after a short delay
    if (weather.flash > 0.9 && lastFlash.current <= 0.9) engineAudio.thunder(0.4 + Math.random() * 1.6)
    lastFlash.current = weather.flash
    if (stageRuntime.next > lastCp.current) engineAudio.checkpoint(false)
    lastCp.current = stageRuntime.next
  })
  return null
}

/** Click feedback for every button in the menus and HUD (and the tap buttons of the touch controls). */
export function UiSounds() {
  useEffect(() => {
    // fetch the recorded sounds right away, so even the first menu clicks use them
    void engineAudio.loadRecordings()
    const on = (e: PointerEvent) => {
      const b = (e.target as Element | null)?.closest?.('button')
      // pedals, steering and the horn make their own noise; tap buttons there are marked data-click
      if (b && (!b.closest('.touch-ui') || b.hasAttribute('data-click'))) engineAudio.click()
    }
    window.addEventListener('pointerdown', on)
    return () => window.removeEventListener('pointerdown', on)
  }, [])
  return null
}
