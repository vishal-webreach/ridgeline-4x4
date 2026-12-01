import { SUSPENSION_PRESETS, SUSPENSION_RANGE, useSuspension, type SuspensionKey, type SuspensionSetup } from '../vehicle/suspensionSettings'

const KEYS = Object.keys(SUSPENSION_RANGE) as SuspensionKey[]
const PRESETS = Object.keys(SUSPENSION_PRESETS) as (keyof typeof SUSPENSION_PRESETS)[]

/** Suspension setup: presets and sliders. Takes effect immediately, also while driving. */
export function SuspensionPanel() {
  const s = useSuspension()
  return (
    <div className="settings">
      <div className="segmented">
        {PRESETS.map((p) => {
          const { label, setup } = SUSPENSION_PRESETS[p]
          const on = KEYS.every((k) => Math.abs(s[k] - setup[k]) < 1e-3)
          return <button key={p} className={on ? 'on' : ''} onClick={() => s.apply(setup)}>{label}</button>
        })}
      </div>
      {KEYS.map((k) => {
        const r = SUSPENSION_RANGE[k]
        return (
          <label key={k} className="setting volume">
            <span>{r.label}</span>
            <input type="range" min={r.min} max={r.max} step={r.step} value={s[k]} onChange={(e) => s.apply({ [k]: Number(e.target.value) } as Partial<SuspensionSetup>)} />
            <b>{r.unit === '%' ? `${Math.round(s[k] * 100)}%` : `${s[k] > 0 ? '+' : ''}${s[k]} cm`}</b>
          </label>
        )
      })}
      <p className="setting-note">Too much bounce? Raise the shock damping. Softer springs and weaker anti-roll bars keep more wheels on the ground.</p>
    </div>
  )
}
