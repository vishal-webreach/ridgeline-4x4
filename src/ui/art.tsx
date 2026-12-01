import { useMemo } from 'react'

const rng = (seed: number) => {
  let a = seed
  return () => {
    a = (a * 16807) % 2147483647
    return a / 2147483647
  }
}

/** Jagged mountain line across a 1600-wide scene. */
function ridge(seed: number, base: number, amp: number, step: number) {
  const r = rng(seed)
  let d = `M0 900 L0 ${base}`
  let up = true
  for (let x = step * (0.4 + r() * 0.4); x < 1600; x += step * (0.5 + r() * 0.9)) {
    d += ` L${x.toFixed(0)} ${(base - (up ? amp * (0.45 + r() * 0.55) : amp * (r() * 0.35))).toFixed(0)}`
    up = !up
  }
  return `${d} L1600 ${base} L1600 900 Z`
}

/** Dusk mountain panorama behind the menus: layered ridges, sun, haze, pines. Drifts slowly. */
export function MenuBackdrop() {
  const art = useMemo(() => {
    const r = rng(911)
    return {
      far: ridge(17, 560, 260, 150),
      mid: ridge(61, 640, 210, 120),
      near: ridge(137, 730, 150, 170),
      ground: ridge(263, 800, 60, 220),
      pines: Array.from({ length: 64 }, (_, i) => {
        const x = (i / 64) * 1640 - 20 + r() * 18
        const h = 46 + r() * 74
        return { x, h, y: 826 + r() * 34 }
      }),
      stars: Array.from({ length: 60 }, () => ({ x: r() * 1600, y: r() * 330, s: 0.5 + r() * 1.3 })),
    }
  }, [])
  return (
    <svg className="backdrop" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <linearGradient id="bgSky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#101a2b" />
          <stop offset="0.38" stopColor="#33405a" />
          <stop offset="0.62" stopColor="#b5704a" />
          <stop offset="0.8" stopColor="#f0b469" />
        </linearGradient>
        <radialGradient id="bgSun" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#fff1c9" />
          <stop offset="0.18" stopColor="#ffdc92" />
          <stop offset="0.2" stopColor="#ffb65a" stopOpacity="0.5" />
          <stop offset="1" stopColor="#ff9a4a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="bgFar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#6d6079" /><stop offset="1" stopColor="#b77f62" /></linearGradient>
        <linearGradient id="bgMid" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3d3a4c" /><stop offset="1" stopColor="#6b4f4a" /></linearGradient>
        <linearGradient id="bgNear" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#222630" /><stop offset="1" stopColor="#191c20" /></linearGradient>
        <linearGradient id="bgHaze" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f3b878" stopOpacity="0" /><stop offset="1" stopColor="#f3b878" stopOpacity="0.4" /></linearGradient>
      </defs>
      <rect width="1600" height="900" fill="url(#bgSky)" />
      {art.stars.map((s, i) => <circle key={i} cx={s.x} cy={s.y} r={s.s} fill="#fff" opacity={0.55 * (1 - s.y / 380)} />)}
      <circle cx="1130" cy="560" r="420" fill="url(#bgSun)" />
      <g className="drift slow"><path d={art.far} fill="url(#bgFar)" /></g>
      <rect y="420" width="1600" height="260" fill="url(#bgHaze)" />
      <g className="drift mid"><path d={art.mid} fill="url(#bgMid)" /></g>
      <rect y="560" width="1600" height="200" fill="url(#bgHaze)" opacity="0.6" />
      <g className="drift fast"><path d={art.near} fill="url(#bgNear)" /></g>
      <path d={art.ground} fill="#0f1214" />
      {art.pines.map((p, i) => (
        <path key={i} d={`M${p.x} ${p.y} l${p.h * 0.1} ${-p.h * 0.34} h${-p.h * 0.05} l${p.h * 0.09} ${-p.h * 0.3} h${-p.h * 0.04} l${p.h * 0.08} ${-p.h * 0.36} l${p.h * 0.08} ${p.h * 0.36} h${-p.h * 0.04} l${p.h * 0.09} ${p.h * 0.3} h${-p.h * 0.05} l${p.h * 0.1} ${p.h * 0.34} Z`} fill="#090b0d" />
      ))}
      <rect y="850" width="1600" height="50" fill="#090b0d" />
    </svg>
  )
}

/** Game logo. */
export function Logo({ small = false }: { small?: boolean }) {
  return (
    <div className={`logo ${small ? 'small' : ''}`}>
      <svg viewBox="0 0 96 96" aria-hidden>
        <defs>
          <linearGradient id="lgA" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffd78a" /><stop offset="0.55" stopColor="#f0a63a" /><stop offset="1" stopColor="#b4601b" /></linearGradient>
        </defs>
        <path d="M48 4 L88 26 V70 L48 92 L8 70 V26 Z" fill="url(#lgA)" />
        <path d="M48 9.5 L83 28.8 V67.2 L48 86.5 L13 67.2 V28.8 Z" fill="none" stroke="#241505" strokeWidth="2.4" opacity="0.55" />
        <path d="M17 66 L37 34 L46 47 L56 27 L79 66 Z" fill="#1c1409" />
        <path d="M37 34 L32 42 L37 40 L41 43 L43.5 43 Z M56 27 L50 39 L55.5 36.5 L60 40 L63.5 39.5 Z" fill="#ffe7bd" />
      </svg>
      <div>
        <b>RIDGELINE</b>
        <span>4×4 MOUNTAIN TRAILS</span>
      </div>
    </div>
  )
}

/** Row of 0–3 stars. */
export function Stars({ value, of = 3 }: { value: number; of?: number }) {
  return (
    <span className="stars" aria-label={`${value} of ${of} stars`}>
      {Array.from({ length: of }, (_, i) => (
        <svg key={i} viewBox="0 0 24 24" className={i < value ? 'on' : ''} aria-hidden>
          <path d="M12 2.5l2.9 6.2 6.8.8-5 4.6 1.3 6.7L12 17.4l-6 3.4 1.3-6.7-5-4.6 6.8-.8z" />
        </svg>
      ))}
    </span>
  )
}
