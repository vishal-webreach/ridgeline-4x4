const KEYBOARD: [string, string][] = [
  ['I', 'Engine START / STOP (every stage starts with the engine off)'],
  ['W / ↑', 'Accelerate'],
  ['S / ↓', 'Brake · reverse when stopped'],
  ['A / D', 'Steer left / right'],
  ['Space', 'Handbrake on / off – putting it on switches the engine off'],
  ['Q / E', 'Air tyres down / pump up'],
  ['F', 'Toggle 4WD / 2WD'],
  ['L', 'Toggle LOW / HIGH range (below 8 km/h)'],
  ['V', 'MAX mode: full grip and power, climbs any hill'],
  ['N', 'Headlights'],
  ['G', 'Winch: choose an anchor · cancel · release'],
  ['Y', 'Winch: front / rear'],
  ['Click a marker', 'Winch: hook up with one click (or [ ] and Enter)'],
  ['V / B', 'Winch reel in / pay out'],
  ['T', 'Automatic ↔ manual gearbox'],
  ['1 – 5 · 0 · `', 'Manual gears · neutral · reverse (automatic: 1, 2, 3 = D, 0 = N, ` = R)'],
  ['X / Z', 'Gear up / down (or drag the lever)'],
  ['K', 'Auto throttle on / off'],
  ['+ / −', 'Auto throttle: set speed'],
  ['J', 'Horn'],
  ['C', 'Change camera (Driver inside the cab; Hill view, Low chase and Spotter help on steep trails)'],
  ['Tab', 'Mini map on / off'],
  ['Mouse drag / wheel', 'Orbit camera / zoom'],
  ['R', 'Recover vehicle'],
  ['M', 'Sound on / off'],
  ['Esc / P', 'Pause menu'],
]

const TOUCH: [string, string][] = [
  ['◀ ▶', 'Steer (left thumb)'],
  ['GAS / BRAKE', 'Pedals (right thumb) · hold BRAKE when stopped to reverse'],
  ['START', 'Start / stop the engine (every stage starts with it off)'],
  ['HB', 'Handbrake: tap on, tap off – putting it on switches the engine off'],
  ['Rotate', 'Play vertically or horizontally (also in Settings → Graphics)'],
  ['WINCH', 'Choose front or rear, tap a marker to hook up, then IN / OUT'],
  ['Steering', 'Buttons, wheel, slider or tilt – choose in Settings → Driving'],
  ['AUTO · − / +', 'Auto throttle: hold the set speed (you steer)'],
  ['HORN', 'Horn'],
  ['Map', 'Map button (top left) shows or hides the mini map'],
  ['Gear lever', 'AUTO: P R N D 2 1 · MANUAL: 1–5 and R · drag it or tap a gear'],
  ['PSI − / +', 'Air tyres down / pump up'],
  ['4WD · LOW', 'Drive mode and transfer case'],
  ['MAX', 'Climbing mode: full grip and power for any hill'],
  ['Drag on screen', 'Orbit camera · pinch to zoom'],
]

export function ControlsHelp({ touch = false }: { touch?: boolean }) {
  const rows = touch ? TOUCH : KEYBOARD
  return (
    <div className="controls">
      <dl>
        {rows.map(([k, d]) => (
          <div key={k} className="controls-row">
            <dt><kbd>{k}</kbd></dt>
            <dd>{d}</dd>
          </div>
        ))}
      </dl>
      <p className="controls-tip">
        Air down for mud and rocks (8–18 psi), pump up for the dirt roads. Use <b>LOW</b> range for steep climbs and
        rock crawling. Stuck? Pick a tree or boulder for the front or rear winch and reel in. Stop at the base-camp fuel station to refuel and repair.
      </p>
    </div>
  )
}
