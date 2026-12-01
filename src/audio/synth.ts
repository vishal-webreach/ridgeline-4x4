/**
 * Offline sound synthesis. Every sound in the game is rendered once into a
 * sample buffer by the pure functions below (no audio files, nothing copied).
 * Loops are written circularly – a grain that runs past the end continues at
 * the start – so they repeat without a click.
 */
export const SR = 32000

export type EngineKind = 'v8' | 'i6d' | 'i4'
/** Engine speeds that get their own recording; play-back crossfades between neighbours. */
export const ENGINE_BANDS = [800, 1350, 2050, 2950, 4100]

const TAU = Math.PI * 2

export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---- helpers ---------------------------------------------------------------

function addCircular(out: Float32Array, grain: Float32Array, at: number, gain: number) {
  const n = out.length
  let j = ((Math.floor(at) % n) + n) % n
  for (let i = 0; i < grain.length; i++) {
    out[j] += grain[i] * gain
    if (++j === n) j = 0
  }
}

/** Removes DC and scales to a target RMS without letting peaks exceed `peak`. */
export function level(buf: Float32Array, rms: number, peak = 0.95) {
  let mean = 0
  for (const v of buf) mean += v
  mean /= buf.length
  let sq = 0
  let max = 1e-9
  for (let i = 0; i < buf.length; i++) {
    buf[i] -= mean
    sq += buf[i] * buf[i]
    max = Math.max(max, Math.abs(buf[i]))
  }
  const k = Math.min(rms / Math.max(1e-9, Math.sqrt(sq / buf.length)), peak / max)
  for (let i = 0; i < buf.length; i++) buf[i] *= k
  return buf
}

/** One-pole low-pass, run twice round the loop so the filter state is periodic. */
function lowpass(buf: Float32Array, hz: number, passes = 1) {
  const a = 1 - Math.exp((-TAU * hz) / SR)
  for (let p = 0; p < passes; p++) {
    let y = 0
    for (let r = 0; r < 2; r++) for (let i = 0; i < buf.length; i++) {
      y += a * (buf[i] - y)
      if (r === 1) buf[i] = y
      else if (i === buf.length - 1) break
    }
  }
  return buf
}

function highpass(buf: Float32Array, hz: number) {
  const low = lowpass(buf.slice(), hz)
  for (let i = 0; i < buf.length; i++) buf[i] -= low[i]
  return buf
}

function noise(n: number, rand: () => number) {
  const b = new Float32Array(n)
  for (let i = 0; i < n; i++) b[i] = rand() * 2 - 1
  return b
}

const secs = (s: number) => Math.round(s * SR)

/** Short noisy "tick" with a resonant pitch: pebbles, drops, knocks. */
function tick(hz: number, decay: number, noisy: number, rand: () => number) {
  const g = new Float32Array(secs(decay * 6))
  const ph = rand() * TAU
  let lp = 0
  for (let i = 0; i < g.length; i++) {
    const t = i / SR
    lp += 0.5 * (rand() * 2 - 1 - lp)
    g[i] = Math.exp(-t / decay) * Math.min(1, i / 6) * (Math.sin(TAU * hz * t + ph) * (1 - noisy) + lp * 1.6 * noisy)
  }
  return g
}

// ---- engine ----------------------------------------------------------------

interface EngineDef {
  cyl: number
  /** exhaust pipe resonances: [Hz, decay s, gain] */
  res: [number, number, number][]
  /** combustion noise and diesel clatter amounts */
  rasp: number
  knock: number
  /** which exhaust bank each firing goes to (uneven pulses = V8 burble) */
  bank: number[]
  bankDelay: number
  whine: number
  drive: number
}

const ENGINES: Record<EngineKind, EngineDef> = {
  v8: {
    cyl: 8, rasp: 0.5, knock: 0.1, bank: [0, 1, 1, 0, 1, 0, 0, 1], bankDelay: 0.0011, whine: 0.02, drive: 1.5,
    res: [[58, 0.03, 1], [96, 0.026, 0.9], [168, 0.02, 0.75], [262, 0.016, 0.55], [410, 0.011, 0.4], [690, 0.008, 0.28], [1150, 0.005, 0.18], [1900, 0.003, 0.1]],
  },
  i6d: {
    cyl: 6, rasp: 0.42, knock: 1, bank: [0, 0, 0, 0, 0, 0], bankDelay: 0, whine: 0.035, drive: 1.3,
    res: [[52, 0.03, 0.9], [104, 0.024, 0.9], [190, 0.018, 0.65], [320, 0.013, 0.5], [540, 0.009, 0.4], [880, 0.006, 0.3], [1500, 0.004, 0.22], [2400, 0.0025, 0.14]],
  },
  i4: {
    cyl: 4, rasp: 0.6, knock: 0.14, bank: [0, 0, 0, 0], bankDelay: 0, whine: 0.025, drive: 1.7,
    res: [[74, 0.026, 0.8], [132, 0.022, 1], [228, 0.018, 0.8], [372, 0.013, 0.6], [610, 0.009, 0.46], [980, 0.006, 0.3], [1650, 0.004, 0.2], [2600, 0.0025, 0.1]],
  },
}

/** Length (samples) and exact rpm of a loop holding a whole number of engine cycles. */
export function engineLoopInfo(rpm: number) {
  const cycles = Math.max(8, Math.round(1.3 / (120 / rpm)))
  const len = Math.round(cycles * (120 / rpm) * SR)
  return { cycles, len, rpm: (cycles * 120 * SR) / len }
}

/**
 * One engine recording: every cylinder firing adds a pressure pulse that rings
 * the exhaust, with combustion noise and (for diesels) injector knock. Each
 * cylinder is slightly different, as in a real engine.
 */
export function renderEngine(kind: EngineKind, bandRpm: number, onLoad: boolean): Float32Array {
  const E = ENGINES[kind]
  const { cycles, len } = engineLoopInfo(bandRpm)
  const rand = rng(kind.charCodeAt(0) * 977 + bandRpm + (onLoad ? 1 : 0))
  const out = new Float32Array(len)
  const load = onLoad ? 1 : 0.28
  const hi = bandRpm / 4100
  const tilt = onLoad ? 0.25 + 0.2 * hi : 0.62 - 0.12 * hi

  // the ring of one pulse must not outlive the next few firings, or at some
  // speeds it cancels the beat and the tone jumps between bands
  const gap = 120 / bandRpm / E.cyl
  // pulse shapes
  const irs: Float32Array[] = []
  for (let v = 0; v < 6; v++) {
    const g = new Float32Array(secs(0.13))
    const ph = E.res.map(() => (rand() - 0.5) * 0.5)
    const det = E.res.map(() => 1 + (rand() - 0.5) * 0.03)
    let lp = 0
    let hp = 0
    for (let i = 0; i < g.length; i++) {
      const t = i / SR
      let s = 0
      E.res.forEach(([hz, dec, gain], k) => {
        s += Math.sin(TAU * hz * det[k] * t + ph[k]) * Math.exp(-t / Math.min(dec * (onLoad ? 1.25 : 0.9), gap * 1.1)) * gain * Math.pow(1 - tilt, k * 0.55)
      })
      const w = rand() * 2 - 1
      lp += 0.32 * (w - lp)
      hp += 0.06 * (lp - hp)
      s += (lp - hp) * 2.4 * E.rasp * load * Math.exp(-t / 0.009)
      // injector / valvetrain knock
      const kn = E.knock * (onLoad ? 0.42 : 0.55) * (1 - 0.45 * hi)
      if (t < 0.02) s += kn * Math.exp(-t / 0.0016) * (Math.sin(TAU * 1480 * det[0] * t) + 0.7 * Math.sin(TAU * 2630 * det[1] * t) + 0.5 * w)
      g[i] = s * Math.min(1, i / 10)
    }
    irs.push(g)
  }

  const cylAmp = Array.from({ length: E.cyl }, () => 0.9 + rand() * 0.2)
  const cylOff = Array.from({ length: E.cyl }, () => (rand() - 0.5) * 0.03)
  for (let c = 0; c < cycles; c++) {
    for (let k = 0; k < E.cyl; k++) {
      const pos = ((c + (k + cylOff[k]) / E.cyl) / cycles) * len
      const bank = E.bank[k]
      const jitter = 1 + (rand() - 0.5) * (onLoad ? 0.1 : 0.2)
      addCircular(out, irs[(k + bank * 3) % irs.length], pos + bank * E.bankDelay * SR, cylAmp[k] * jitter * (bank ? 0.82 : 1))
    }
  }

  // the beat itself: harmonics locked to the firing order keep the pitch clear and the tone even
  level(out, 0.2, 9)
  const body = new Float32Array(len)
  const fireHz = 1 / gap
  for (const [order, amp] of [[0.5, E.cyl === 8 ? 0.5 : 0.22], [1, 1], [1.5, E.cyl === 8 ? 0.34 : 0.12], [2, 0.62], [3, 0.4], [4, 0.3], [5, 0.2], [6, 0.16], [8, 0.1]] as const) {
    const hz = fireHz * order
    if (hz > 2600) continue
    // loudness stays level from idle to redline: fade what the exhaust would not carry
    const shape = amp * (hz < 70 ? hz / 70 : 1) * Math.pow(Math.max(1, hz / 260), onLoad ? -0.35 : -0.6)
    const w = (TAU * order * E.cyl * cycles) / len
    const ph = rand() * TAU
    for (let i = 0; i < len; i++) body[i] += shape * Math.sin(w * i + ph)
  }
  mixInto(out, level(body, 0.2, 9), 0.95)

  // timing gear / alternator whine: whole number of periods in the loop
  const peak = Math.max(...Array.from({ length: 400 }, (_, i) => Math.abs(out[Math.floor((i / 400) * len)])), 0.5)
  const orders: [number, number][] = [[17, 1], [23, 0.5]]
  for (const [o, g] of orders) {
    const w = (TAU * o * cycles) / len
    for (let i = 0; i < len; i++) out[i] += Math.sin(w * i) * peak * E.whine * g * (0.4 + hi)
  }
  level(out, 0.3, 5)
  for (let i = 0; i < len; i++) out[i] = Math.tanh(out[i] * E.drive * (onLoad ? 1.25 : 0.9))
  return level(out, onLoad ? 0.22 : 0.17)
}

// ---- tyres and surfaces ------------------------------------------------------

function grainLoop(seconds: number, perSec: number, seed: number, make: (r: () => number) => Float32Array, amp: (r: () => number) => number) {
  const out = new Float32Array(secs(seconds))
  const rand = rng(seed)
  const pool = Array.from({ length: 40 }, () => make(rand))
  for (let i = 0; i < perSec * seconds; i++) addCircular(out, pool[Math.floor(rand() * pool.length)], rand() * out.length, amp(rand) * (rand() < 0.5 ? -1 : 1))
  return out
}

const mixInto = (a: Float32Array, b: Float32Array, k: number) => {
  for (let i = 0; i < a.length; i++) a[i] += b[i % b.length] * k
  return a
}

export function gravel() {
  const out = grainLoop(3, 420, 11, (r) => tick(700 + r() * 3600, 0.001 + r() * 0.004, 0.65, r), (r) => Math.pow(r(), 3))
  mixInto(out, level(lowpass(noise(out.length, rng(12)), 240, 2), 0.12), 0.55)
  return level(out, 0.16)
}
export function rockScrub() {
  const out = grainLoop(3, 60, 21, (r) => tick(150 + r() * 750, 0.004 + r() * 0.012, 0.35, r), (r) => Math.pow(r(), 2))
  mixInto(out, level(highpass(lowpass(noise(out.length, rng(22)), 900, 2), 160), 0.12), 0.6)
  return level(out, 0.16)
}
export function mud() {
  const out = grainLoop(3, 46, 31, (r) => {
    // a squelch: rising bubble tone inside a wet noise burst
    const g = new Float32Array(secs(0.05 + r() * 0.08))
    const f0 = 130 + r() * 200
    const f1 = f0 * (1.4 + r() * 1.4)
    let ph = 0
    let lp = 0
    for (let i = 0; i < g.length; i++) {
      const u = i / g.length
      ph += (TAU * (f0 + (f1 - f0) * u)) / SR
      lp += 0.16 * (r() * 2 - 1 - lp)
      g[i] = Math.sin(Math.PI * u) ** 2 * (Math.sin(ph) * 0.5 + lp * 1.6)
    }
    return g
  }, (r) => 0.3 + r() * 0.7)
  return level(lowpass(out, 1500), 0.16)
}
export function grass() {
  const out = highpass(lowpass(noise(secs(3), rng(41)), 4200), 700)
  const g = grainLoop(3, 50, 42, (r) => tick(1800 + r() * 2500, 0.006, 0.95, r), (r) => r() * r() * 0.8)
  return level(mixInto(out, g, 1), 0.14)
}
export function rumble() {
  return level(lowpass(noise(secs(4), rng(51)), 110, 2), 0.2)
}
export function skid() {
  const out = grainLoop(3, 900, 61, (r) => tick(500 + r() * 1400, 0.002 + r() * 0.003, 0.8, r), (r) => r() * r())
  return level(mixInto(out, level(highpass(lowpass(noise(out.length, rng(62)), 1800), 350), 0.1), 0.9), 0.16)
}
export function squeal() {
  const n = secs(2)
  const out = new Float32Array(n)
  const parts: [number, number][] = [[1120, 1], [2243, 0.4], [1675, 0.3], [3371, 0.14]]
  for (const [hz, a] of parts) {
    const cyc = Math.round((hz * n) / SR)
    for (let i = 0; i < n; i++) out[i] += a * Math.sin((TAU * cyc * i) / n + 1.4 * Math.sin((TAU * 9 * i) / n)) * (0.7 + 0.3 * Math.sin((TAU * 26 * i) / n))
  }
  return level(out, 0.12)
}

// ---- weather & ambience ------------------------------------------------------

export function rain() {
  const out = highpass(lowpass(noise(secs(4), rng(71)), 9000), 900)
  level(out, 0.1)
  mixInto(out, level(grainLoop(4, 260, 72, (r) => tick(1800 + r() * 4200, 0.0012, 0.5, r), (r) => r() ** 3), 0.06), 1)
  return level(out, 0.16)
}
/** Drops hitting the truck roof. */
export function roofRain() {
  return level(grainLoop(4, 55, 81, (r) => tick(380 + r() * 900, 0.006 + r() * 0.012, 0.25, r), (r) => r() ** 2), 0.12)
}
export function wind() {
  const n = secs(8)
  const out = lowpass(noise(n, rng(91)), 420, 2)
  for (let i = 0; i < n; i++) out[i] *= 0.65 + 0.25 * Math.sin((TAU * i) / n) + 0.2 * Math.sin((TAU * 3 * i) / n + 1) + 0.1 * Math.sin((TAU * 7 * i) / n + 2)
  return level(out, 0.18)
}
export function crickets() {
  const n = secs(6)
  const out = new Float32Array(n)
  const voices: [number, number, number, number][] = [[4150, 18, 0.9, 1], [4620, 24, 0.75, 0.6], [3780, 12, 1.2, 0.45]]
  for (const [hz, count, , amp] of voices) {
    for (let c = 0; c < count; c++) {
      const start = ((c + 0.13 * Math.sin(c * 5.1)) / count) * n
      for (let p = 0; p < 4; p++) {
        const g = new Float32Array(secs(0.022))
        for (let i = 0; i < g.length; i++) g[i] = Math.sin((Math.PI * i) / g.length) ** 2 * Math.sin((TAU * hz * i) / SR)
        addCircular(out, g, start + p * secs(0.034), amp)
      }
    }
  }
  return level(out, 0.05)
}
export function bird(v: number) {
  const r = rng(101 + v * 13)
  const notes = 2 + Math.floor(r() * 5)
  const out = new Float32Array(secs(0.25 * notes + 0.3))
  const base = 2300 + r() * 1700
  const shape = r()
  for (let k = 0; k < notes; k++) {
    const dur = 0.06 + r() * 0.11
    const f0 = base * (0.85 + r() * 0.35)
    const f1 = shape < 0.5 ? f0 * (1.1 + r() * 0.4) : f0 * (0.65 + r() * 0.25)
    const vib = r() < 0.4 ? 260 : 0
    let ph = 0
    const n = secs(dur)
    const o = secs(0.02 + k * (0.12 + shape * 0.1))
    for (let i = 0; i < n && o + i < out.length; i++) {
      const u = i / n
      ph += (TAU * (f0 + (f1 - f0) * u + vib * Math.sin(u * 40))) / SR
      out[o + i] += Math.sin(Math.PI * u) ** 1.5 * (Math.sin(ph) + 0.15 * Math.sin(ph * 2))
    }
  }
  return level(out, 0.09, 0.5)
}
export function thunder(v: number) {
  const r = rng(201 + v)
  const n = secs(6.5)
  const out = new Float32Array(n)
  const low = level(lowpass(noise(n, r), 130, 2), 0.3, 9)
  const mid = level(lowpass(noise(n, r), 900), 0.3, 9)
  const strikes = Array.from({ length: 7 }, (_, i) => ({ t: i === 0 ? 0.05 : 0.1 + r() * 2.6, a: i === 0 ? 1 : 0.25 + r() * 0.5 }))
  for (let i = 0; i < n; i++) {
    const t = i / SR
    let e = 0
    let c = 0
    for (const s of strikes) {
      const d = t - s.t
      if (d < 0) continue
      e += s.a * Math.min(1, d / 0.05) * Math.exp(-d / 1.3)
      c += s.a * Math.min(1, d / 0.004) * Math.exp(-d / 0.16)
    }
    out[i] = low[i] * e * 1.3 + mid[i] * c * 0.8
  }
  fade(out, 0.5)
  return level(out, 0.22)
}

function fade(b: Float32Array, s: number) {
  const n = Math.min(b.length, secs(s))
  for (let i = 0; i < n; i++) b[b.length - 1 - i] *= i / n
}

// ---- one-shots -----------------------------------------------------------------

/** Damped body hit: suspension, landing. */
export function thump(v: number) {
  const r = rng(301 + v)
  const out = new Float32Array(secs(0.35))
  let ph = 0
  let lp = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / SR
    ph += (TAU * (48 + v * 8 + 60 * Math.exp(-t / 0.025))) / SR
    lp += 0.12 * (r() * 2 - 1 - lp)
    out[i] = Math.sin(ph) * Math.exp(-t / 0.075) + lp * 1.8 * Math.exp(-t / 0.03)
    out[i] += 0.25 * Math.exp(-t / 0.05) * Math.sin(TAU * (310 + 70 * v) * t) // linkage rattle
  }
  fade(out, 0.05)
  return level(out, 0.2)
}
export function crash(v: number) {
  const r = rng(401 + v)
  const out = new Float32Array(secs(0.9))
  const parts = Array.from({ length: 14 }, () => ({ f: 220 + r() ** 1.5 * 3800, d: 0.04 + r() * 0.16, p: r() * TAU, a: 0.3 + r() * 0.7 }))
  let lp = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / SR
    lp += 0.35 * (r() * 2 - 1 - lp)
    let s = lp * 3.2 * Math.exp(-t / 0.05) + Math.sin(TAU * 70 * t) * 2.5 * Math.exp(-t / 0.07)
    for (const p of parts) s += p.a * 0.45 * Math.sin(TAU * p.f * t + p.p) * Math.exp(-t / p.d)
    out[i] = Math.tanh(s * 0.8) * Math.min(1, i / 8)
  }
  fade(out, 0.1)
  return level(out, 0.2)
}
/** Rock grinding along the skid plate. */
export function scrape() {
  const r = rng(451)
  const out = new Float32Array(secs(0.5))
  const n = level(highpass(lowpass(noise(out.length, r), 2600), 400), 0.3, 9)
  for (let i = 0; i < out.length; i++) {
    const t = i / SR
    out[i] = (n[i] + 0.5 * Math.sin(TAU * 740 * t) * n[i] * 2) * Math.min(1, t / 0.04) * Math.exp(-t / 0.16) * (0.7 + 0.3 * Math.sin(TAU * 31 * t))
  }
  fade(out, 0.06)
  return level(out, 0.16)
}
export function clunk(v: number) {
  const r = rng(501 + v)
  const out = new Float32Array(secs(0.22))
  for (const [at, hz, a] of [[0, 210 + v * 60, 1], [0.035 + v * 0.02, 340 + v * 90, 0.7]] as const) {
    const g = tick(hz, 0.016, 0.3, r)
    for (let i = 0; i < g.length && secs(at) + i < out.length; i++) out[secs(at) + i] += g[i] * a
  }
  fade(out, 0.04)
  return level(out, 0.16)
}
export function hiss() {
  return level(highpass(lowpass(noise(secs(2), rng(601)), 8500), 2600), 0.12)
}
/** Small electric air compressor. */
export function compressor() {
  const n = secs(1)
  const out = new Float32Array(n)
  const r = rng(611)
  for (let c = 0; c < 34; c++) addCircular(out, tick(160 + 30 * (c % 2), 0.008, 0.45, r), (c / 34) * n, 1)
  for (let i = 0; i < n; i++) out[i] += 0.15 * Math.sin((TAU * 408 * i) / n)
  return level(out, 0.12)
}
export function winchMotor() {
  const n = secs(2)
  const out = new Float32Array(n)
  for (const [c, a] of [[92, 0.5], [184, 0.45], [368, 0.4], [736, 0.34], [1104, 0.2], [1472, 0.12]] as const)
    for (let i = 0; i < n; i++) out[i] += a * Math.sin((TAU * c * 2 * i) / n + 0.7 * Math.sin((TAU * 6 * i) / n))
  const r = rng(701)
  for (let k = 0; k < 44; k++) addCircular(out, tick(900 + r() * 700, 0.003, 0.5, r), (k / 44) * n, 0.5)
  mixInto(out, level(highpass(lowpass(noise(n, r), 3000), 500), 0.1), 0.8)
  return level(out, 0.14)
}
export function horn() {
  const n = secs(1)
  const out = new Float32Array(n)
  for (const [f, a] of [[340, 1], [428, 0.9]] as const)
    for (let h = 1; h <= 14; h++) for (let i = 0; i < n; i++) out[i] += ((a * Math.sin((TAU * f * h * i) / n + h * 0.7)) / Math.pow(h, 0.75)) * (h === 3 || h === 5 ? 1.5 : 1)
  for (let i = 0; i < n; i++) out[i] = Math.tanh(out[i] * 0.7)
  return level(out, 0.2)
}
/** Starter motor followed by the first firing. */
export function starter() {
  const r = rng(801)
  const out = new Float32Array(secs(0.95))
  let ph = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / SR
    const beat = 0.5 + 0.5 * Math.cos(TAU * 6.4 * t)
    ph += (TAU * (190 + 70 * beat)) / SR
    const env = Math.min(1, t / 0.04) * (t < 0.72 ? 1 : Math.max(0, 1 - (t - 0.72) / 0.12))
    out[i] = env * (0.5 * Math.sin(ph) + 0.35 * Math.sin(ph * 3.02) + 0.2 * Math.sin(ph * 7.1) + (r() * 2 - 1) * 0.12) * (0.5 + 0.5 * beat)
    if (t > 0.68) out[i] += Math.sin(TAU * 62 * (t - 0.68)) * Math.exp(-(t - 0.68) / 0.1) * 1.2
  }
  fade(out, 0.05)
  return level(out, 0.16)
}
export function blowOff() {
  const r = rng(851)
  const out = new Float32Array(secs(0.45))
  const n = level(highpass(noise(out.length, r), 1500), 0.3, 9)
  for (let i = 0; i < out.length; i++) {
    const t = i / SR
    out[i] = n[i] * Math.min(1, t / 0.01) * Math.exp(-t / 0.11) * (0.75 + 0.25 * Math.sin(TAU * 38 * t))
  }
  fade(out, 0.05)
  return level(out, 0.1)
}
export function uiClick() {
  const out = new Float32Array(secs(0.07))
  for (let i = 0; i < out.length; i++) {
    const t = i / SR
    out[i] = Math.exp(-t / 0.009) * Math.min(1, i / 20) * (Math.sin(TAU * 1300 * t) + 0.5 * Math.sin(TAU * 2600 * t))
  }
  fade(out, 0.01)
  return level(out, 0.09, 0.4)
}
export function chime(v: 0 | 1) {
  const notes = v ? [523.25, 659.25, 783.99, 1046.5] : [659.25, 987.77]
  const out = new Float32Array(secs(0.9 + notes.length * 0.11))
  notes.forEach((f, k) => {
    const o = secs(k * 0.11)
    for (let i = o; i < out.length; i++) {
      const t = (i - o) / SR
      out[i] += Math.exp(-t / 0.28) * Math.min(1, t / 0.004) * (Math.sin(TAU * f * t) + 0.3 * Math.sin(TAU * f * 2 * t) * Math.exp(-t / 0.1))
    }
  })
  fade(out, 0.1)
  return level(out, 0.12, 0.6)
}
/** Open-valley echo used as a convolution impulse. */
export function valleyEcho() {
  const r = rng(901)
  const n = secs(1.6)
  const out = new Float32Array(n)
  for (const [t, a] of [[0.06, 0.5], [0.13, 0.35], [0.24, 0.3], [0.41, 0.22], [0.66, 0.15], [0.95, 0.08]] as const) {
    const o = secs(t)
    for (let i = 0; i < secs(0.2) && o + i < n; i++) out[o + i] += (r() * 2 - 1) * a * Math.exp(-i / SR / 0.05)
  }
  for (let i = 0; i < n; i++) out[i] += (r() * 2 - 1) * 0.06 * Math.exp(-i / SR / 0.4)
  return level(lowpass(out, 2200), 0.05)
}
