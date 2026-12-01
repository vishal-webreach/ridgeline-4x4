import { useState, type ReactNode } from 'react'
import { ENGINES, GEARING, LIGHTS, PAINTS, RIMS, SPRINGS, TRIMS, TYRES, useCustom, type GearingKind, type TruckCustom } from '../vehicle/customization'
import { customOf, type TruckId, type TruckSpec } from '../vehicle/trucks'
import type { TyreKind } from '../vehicle/vehicleConfig'
import { SuspensionPanel } from './SuspensionPanel'
import { Segmented } from './MainMenu'
import { Icon, type IconName } from './common'

type Tab = 'truck' | 'paint' | 'wheels' | 'parts' | 'engine' | 'suspension'
const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'truck', label: 'Truck', icon: 'drive' },
  { id: 'paint', label: 'Paint', icon: 'sun' },
  { id: 'wheels', label: 'Wheels', icon: 'wheel' },
  { id: 'parts', label: 'Parts', icon: 'wrench' },
  { id: 'engine', label: 'Engine', icon: 'gear' },
  { id: 'suspension', label: 'Springs', icon: 'spring' },
]

type Patch = (p: Partial<TruckCustom>) => void

/** Preset colours plus a free colour picker. */
function Swatches({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <div className="swatch-row">
      <span>{label}</span>
      <div className="swatches">
        {options.map((c) => (
          <button key={c} aria-label={`${label} ${c}`} className={c.toLowerCase() === value.toLowerCase() ? 'on' : ''} style={{ background: c }} onClick={() => onChange(c)} />
        ))}
        <label className="swatch-any" title="Any colour">
          <Icon name="plus" />
          <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
        </label>
      </div>
    </div>
  )
}

function Slide({ label, min, max, value, unit, onChange }: { label: string; min: number; max: number; value: number; unit: string; onChange: (v: number) => void }) {
  return (
    <label className="setting volume">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <b>{value > 0 ? '+' : ''}{value} {unit}</b>
    </label>
  )
}

function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button role="switch" aria-checked={on} className={`switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)}>
      <span>{label}</span><i />
    </button>
  )
}

/** Workshop: looks, tyres, parts, engine and suspension of the chosen truck. */
export function CustomizePanel({ truckId, spec, overview }: { truckId: TruckId; spec: TruckSpec; overview: ReactNode }) {
  const [tab, setTab] = useState<Tab>('truck')
  const apply = useCustom((s) => s.apply)
  const reset = useCustom((s) => s.reset)
  useCustom((s) => s.trucks[truckId])
  const c = customOf(truckId)
  const set: Patch = (p) => apply(truckId, p)

  return (
    <div className="workshop">
      <div className="tabs wrap" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
            <Icon name={t.icon} /> {t.label}
          </button>
        ))}
      </div>

      {tab === 'truck' && overview}

      {tab === 'paint' && (
        <div className="settings">
          <Swatches label="Body paint" value={c.paint} options={PAINTS} onChange={(paint) => set({ paint })} />
          <Swatches label="Roof & flares" value={c.trim} options={TRIMS} onChange={(trim) => set({ trim })} />
          <Swatches label="Headlights" value={c.light} options={LIGHTS} onChange={(light) => set({ light })} />
          <div className="setting">
            <span>Window tint</span>
            <Segmented<string> value={String(c.tint)} options={['0', '1', '2']} labels={{ 0: 'Light', 1: 'Stock', 2: 'Dark' }} onChange={(v) => set({ tint: Number(v) })} />
          </div>
        </div>
      )}

      {tab === 'wheels' && (
        <div className="settings">
          <div className="setting">
            <span>Tyres</span>
            <Segmented<TyreKind> value={c.tyre} options={['all', 'mud', 'rock']} labels={{ all: TYRES.all.label, mud: TYRES.mud.label, rock: TYRES.rock.label }} onChange={(tyre) => set({ tyre })} />
          </div>
          <p className="setting-note">{TYRES[c.tyre].note}</p>
          <Slide label="Tyre size" min={-2} max={5} unit="cm" value={c.tyreSize} onChange={(tyreSize) => set({ tyreSize })} />
          <Slide label="Track width" min={0} max={14} unit="cm" value={c.stance} onChange={(stance) => set({ stance })} />
          <p className="setting-note">Bigger tyres clear more but pull less. A wider track is harder to tip over.</p>
          <Swatches label="Rims" value={c.rim} options={RIMS} onChange={(rim) => set({ rim })} />
          <Swatches label="Beadlock ring" value={c.accent} options={RIMS} onChange={(accent) => set({ accent })} />
        </div>
      )}

      {tab === 'parts' && (
        <div className="settings">
          <div className="switches">
            <Switch label="Roof rack & light bar" on={c.roofRack} onChange={(roofRack) => set({ roofRack })} />
            <Switch label="Bull bar & spotlights" on={c.bullBar} onChange={(bullBar) => set({ bullBar })} />
            <Switch label="Snorkel" on={c.snorkel} onChange={(snorkel) => set({ snorkel })} />
            {spec.body === 'pickup' && <Switch label="Roll bar" on={c.rollBar} onChange={(rollBar) => set({ rollBar })} />}
            <Switch label="Spare wheel" on={c.spare} onChange={(spare) => set({ spare })} />
          </div>
          <Swatches label="Spring colour" value={c.spring} options={SPRINGS} onChange={(spring) => set({ spring })} />
        </div>
      )}

      {tab === 'engine' && (
        <div className="settings">
          <div className="setting">
            <span>Engine tune</span>
            <Segmented<string> value={String(c.engine)} options={ENGINES.map((_, i) => String(i))} labels={Object.fromEntries(ENGINES.map((e, i) => [String(i), e.label]))} onChange={(v) => set({ engine: Number(v) })} />
          </div>
          <div className="setting">
            <span>Axle gearing</span>
            <Segmented<GearingKind> value={c.gearing} options={['speed', 'stock', 'crawl']} labels={{ speed: GEARING.speed.label, stock: GEARING.stock.label, crawl: GEARING.crawl.label }} onChange={(gearing) => set({ gearing })} />
          </div>
          <p className="setting-note">Short gearing climbs and crawls better; tall gearing is faster on open track.</p>
        </div>
      )}

      {tab === 'suspension' && <SuspensionPanel />}

      {tab !== 'suspension' && tab !== 'truck' && (
        <button className="btn small workshop-reset" onClick={() => reset(truckId)}><Icon name="recover" /> Back to factory</button>
      )}
    </div>
  )
}
