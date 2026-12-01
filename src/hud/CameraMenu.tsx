import { useState } from 'react'
import { CAMERA_LABELS, CAMERA_MODES, useGameStore } from '../game/store'
import { Icon } from '../ui/common'

/** Camera button with a list of every view. */
export function CameraMenu() {
  const mode = useGameStore((s) => s.cameraMode)
  const setCamera = useGameStore((s) => s.setCamera)
  const [open, setOpen] = useState(false)
  return (
    <div className="cam-menu">
      <button className={`icon-btn ${open ? 'on' : ''}`} onClick={() => setOpen(!open)} title={`${CAMERA_LABELS[mode]} (C)`} aria-expanded={open}>
        <Icon name="camera" />
      </button>
      {open && (
        <div className="cam-list panel">
          {CAMERA_MODES.map((m) => (
            <button
              key={m}
              className={m === mode ? 'on' : ''}
              onClick={() => {
                setCamera(m)
                setOpen(false)
              }}
            >
              {CAMERA_LABELS[m]}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
