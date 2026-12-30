import { useEffect } from 'react'
import { useGameStore } from './store'
import { winch } from './runtime'

/** Held driving keys, polled by the vehicle controller every physics step. */
export const driveInput = {
  forward: false,
  back: false,
  left: false,
  right: false,
  deflate: false,
  inflate: false,
  winchIn: false,
  winchOut: false,
  horn: false,
}

type DriveKey = keyof typeof driveInput

const DRIVE_KEYS: Record<string, DriveKey> = {
  KeyW: 'forward',
  ArrowUp: 'forward',
  KeyS: 'back',
  ArrowDown: 'back',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  KeyQ: 'deflate',
  KeyE: 'inflate',
  KeyV: 'winchIn',
  KeyB: 'winchOut',
  KeyJ: 'horn',
}

function releaseAll() {
  for (const k of Object.keys(driveInput) as DriveKey[]) driveInput[k] = false
}

/** Attaches global keyboard listeners for driving + one-shot actions. */
export function useKeyboardControls() {
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      const st = useGameStore.getState()
      const drive = DRIVE_KEYS[e.code]
      if (drive) {
        driveInput[drive] = true
        if (st.phase === 'playing') e.preventDefault()
        return
      }
      // set speed of the auto throttle (key repeat allowed)
      if (st.phase === 'playing' && (e.code === 'Equal' || e.code === 'NumpadAdd' || e.code === 'Minus' || e.code === 'NumpadSubtract')) {
        st.setCruiseSpeed(st.cruiseSpeed + (e.code === 'Equal' || e.code === 'NumpadAdd' ? 1 : -1))
        e.preventDefault()
        return
      }
      if (e.repeat) return
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (st.phase === 'playing' || st.phase === 'paused') st.togglePause()
        return
      }
      if (st.phase !== 'playing') return
      switch (e.code) {
        case 'KeyC': st.cycleCamera(); break
        case 'KeyR': st.recoverVehicle(); break
        case 'KeyL': st.toggleLowRange(); break
        case 'KeyF': st.toggle4WD(); break
        case 'KeyV': st.toggleMax(); break
        case 'KeyM': st.toggleMute(); break
        case 'KeyH': st.toggleHelp(); break
        case 'KeyN': st.toggleHeadlights(); break
        case 'KeyG': st.toggleWinch(); break
        case 'KeyY': st.setWinchEnd(winch.end === 'front' ? 'rear' : 'front'); break
        case 'BracketLeft': st.cycleWinch(-1); break
        case 'BracketRight': st.cycleWinch(1); break
        case 'Enter': st.hookWinch(); break
        case 'KeyT': st.toggleTransmission(); break
        case 'KeyX': st.shiftUp(); break
        case 'KeyZ': st.shiftDown(); break
        case 'KeyK': st.toggleCruise(); break
        case 'Space': st.toggleHandbrake(); break
        case 'KeyI': st.toggleEngine(); break
        case 'Tab': st.toggleMap(); break
        case 'Digit1': case 'Digit2': case 'Digit3': case 'Digit4': case 'Digit5': {
          const n = Number(e.code.slice(5))
          if (st.transmission === 'manual') st.setGear(n)
          else if (n <= 3) st.setSelector(n === 1 ? '1' : n === 2 ? '2' : 'D')
          break
        }
        case 'Digit0': if (st.transmission === 'manual') st.setGear(0); else st.setSelector('N'); break
        case 'Backquote': if (st.transmission === 'manual') st.setGear(-1); else st.setSelector('R'); break
        default: return
      }
      e.preventDefault()
    }
    const onUp = (e: KeyboardEvent) => {
      const drive = DRIVE_KEYS[e.code]
      if (drive) driveInput[drive] = false
    }
    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    window.addEventListener('blur', releaseAll)
    return () => {
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
      window.removeEventListener('blur', releaseAll)
    }
  }, [])
}
