import * as S from './synth'
import { ENGINE_BANDS, SR, engineLoopInfo, renderEngine, type EngineKind } from './synth'
import { audioEvents, lighting, telemetry, touchInput, weather, winch } from '../game/runtime'
import { driveInput } from '../game/input'
import { VEHICLE } from '../vehicle/vehicleConfig'
import { SOUND_KEYS, useAudioSettings, type SoundKey } from './audioSettings'
import truckStartUrl from '../../sounds/truck-start-engine.wav'
import truckAccelUrl from '../../sounds/truck-accelerating.wav'
import engineStartUrl from '../../sounds/car-engine-starting-2.mp3'
import gearShiftUrl from '../../sounds/new-gear-change.mp3'
import buttonUrl from '../../sounds/button.wav'

/**
 * Recorded sounds from the sounds/ folder, and how each is cut up. If one
 * fails to load, the built-in sound is used instead.
 *  - car-engine-starting-2.mp3: the starter, when START is pressed ('rec-start')
 *  - truck-start-engine.wav: its steady idle is the engine loop heard off the gas ('rec-engine')
 *  - truck-accelerating.wav: a short low-rev stretch looped for on the gas ('rec-load')
 *  - new-gear-change.mp3: gear lever and transfer case (its first clunk only, 0.74–1.2 s)
 *  - button.wav: every button click in the game
 */
const RECORDINGS = { idle: truckStartUrl, accel: truckAccelUrl, starter: engineStartUrl, shift: gearShiftUrl, button: buttonUrl }
/** seconds of each file used (from, to) */
const CUTS = { idle: [1.5, 5.5], load: [0.6, 1.5], shift: [0.74, 1.2] } as const
/**
 * Tuning for the recorded engine loops. They are played at normal speed at
 * idle and sped up with the revs: REC_RANGE is how much faster at the rev
 * limiter (1.4 → 2.4× at full revs). REC_PITCH gives each engine type its own
 * voice. LOAD_PITCH: the on-gas stretch was recorded at higher revs than the
 * idle (about 1.37×), so it is slowed by that much to match.
 */
const REC_RANGE = 1.4
const REC_PITCH = { v8: 1, i6d: 0.88, i4: 1.15 } satisfies Record<EngineKind, number>
const LOAD_PITCH = 1.37
/** Seconds into the start sound where the engine catches: the truck gets power and the loop takes over. */
const START_CATCH = 0.9
export const ENGINE_CATCH = START_CATCH
/** Volumes of the recorded effects (1 = as loud as the built-in sounds) */
const VOL = { shift: 0.35, autoShift: 0.22, lowRange: 0.3, click: 0.35 }
/** MAX mode engine note: revs heard × (1 + pitch) + lift rpm, and the engine this much louder */
const MAX_REVS = { pitch: 0.3, lift: 500, louder: 0.18 }

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}

// ---- rendered sounds (kept for the whole session, independent of the context) ----

const buffers = new Map<string, AudioBuffer>()

function toBuffer(key: string, data: Float32Array) {
  const b = new AudioBuffer({ length: data.length, sampleRate: SR, numberOfChannels: 1 })
  b.getChannelData(0).set(data)
  buffers.set(key, b)
  return b
}

function toBufferAt(key: string, data: Float32Array, rate: number) {
  const b = new AudioBuffer({ length: data.length, sampleRate: rate, numberOfChannels: 1 })
  b.getChannelData(0).set(data)
  buffers.set(key, b)
}

const slice = (d: Float32Array, rate: number, [a, b]: readonly [number, number]) =>
  d.slice(Math.round(a * rate), Math.min(d.length, Math.round(b * rate)))

function toMono(b: AudioBuffer) {
  const out = new Float32Array(b.length)
  for (let c = 0; c < b.numberOfChannels; c++) {
    const d = b.getChannelData(c)
    for (let i = 0; i < out.length; i++) out[i] += d[i] / b.numberOfChannels
  }
  return out
}

/** Cuts the silence an mp3 encoder adds at the start and end. */
function trimSilence(d: Float32Array) {
  let peak = 0
  for (const v of d) peak = Math.max(peak, Math.abs(v))
  const thr = peak * 0.004
  let a = 0
  let b = d.length - 1
  while (a < b && Math.abs(d[a]) <= thr) a++
  while (b > a && Math.abs(d[b]) <= thr) b--
  return d.slice(a, b + 1)
}

/** Blends the end of a recording into its start, so it repeats without a click. */
function seamless(d: Float32Array, rate: number) {
  const xf = Math.min(Math.round(0.05 * rate), Math.floor(d.length / 4))
  const n = d.length - xf
  const out = d.slice(0, n)
  for (let i = 0; i < xf; i++) {
    const t = (i / xf) * (Math.PI / 2)
    out[i] = d[i] * Math.sin(t) + d[n + i] * Math.cos(t)
  }
  return out
}

/** A convolver needs its impulse at the context's own sample rate. */
function echoBuffer(rate: number) {
  const src = S.valleyEcho()
  const n = Math.floor((src.length * rate) / SR)
  const b = new AudioBuffer({ length: n, sampleRate: rate, numberOfChannels: 1 })
  const d = b.getChannelData(0)
  // fixed total energy, so the echo of a sustained sound (horn) never outgrows the sound itself
  let e = 0
  for (const v of src) e += v * v
  const k = 0.45 / Math.sqrt((e * rate) / SR)
  for (let i = 0; i < n; i++) {
    const p = (i * SR) / rate
    const j = Math.floor(p)
    d[i] = ((src[j] ?? 0) * (1 - (p - j)) + (src[j + 1] ?? 0) * (p - j)) * k
  }
  return b
}

const LOOPS = {
  gravel: S.gravel, rock: S.rockScrub, mud: S.mud, grass: S.grass, rumble: S.rumble, skid: S.skid, squeal: S.squeal,
  rain: S.rain, roof: S.roofRain, wind: S.wind, crickets: S.crickets, hiss: S.hiss, compressor: S.compressor,
  winch: S.winchMotor, horn: S.horn,
} satisfies Record<string, () => Float32Array>
type LoopName = keyof typeof LOOPS

const SHOTS: Record<string, () => Float32Array> = {
  click: S.uiClick,
  starter: S.starter,
  thump0: () => S.thump(0), thump1: () => S.thump(1), thump2: () => S.thump(2),
  crash0: () => S.crash(0), crash1: () => S.crash(1),
  scrape: S.scrape,
  clunk0: () => S.clunk(0), clunk1: () => S.clunk(1),
  blow: S.blowOff,
  chime: () => S.chime(0), finish: () => S.chime(1),
  bird0: () => S.bird(0), bird1: () => S.bird(1), bird2: () => S.bird(2), bird3: () => S.bird(3), bird4: () => S.bird(4),
  thunder0: () => S.thunder(0), thunder1: () => S.thunder(1),
}

interface LoopVoice {
  src: AudioBufferSourceNode
  gain: GainNode
  /** last value sent, to skip redundant automation */
  g: number
  r: number
}
interface EngineVoice extends LoopVoice {
  band: number
  load: boolean
  rpm: number
}

/**
 * The game's sound: engine recordings crossfaded by rpm and load, turbo, gear
 * and suspension noises, tyres on each surface, winch, air line, horn, weather
 * and wildlife. The engine and its start come from the recordings in
 * sounds/ when they load; everything else (and the engine, if a
 * recording is missing) is synthesised in synth.ts when the first stage loads.
 */
class EngineAudio {
  private ctx: AudioContext | null = null
  private master!: GainNode
  /** everything that must fall silent in menus */
  private world!: GainNode
  private engineBus!: GainNode
  private engineFilter!: BiquadFilterNode
  private fxBus!: GainNode
  private uiBus!: GainNode
  private echo!: GainNode
  private turbo!: OscillatorNode
  private turboGain!: GainNode
  private loops = new Map<LoopName, LoopVoice>()
  private engine: EngineVoice[] = []
  /** the recorded engine loop, used instead of `engine` when it loaded */
  private recLoop: LoopVoice | null = null
  /** the recorded on-gas loop, crossfaded with recLoop by throttle */
  private recGas: LoopVoice | null = null
  private recLoad: Promise<void> | null = null
  /** all recordings have been tried (loaded or failed) */
  private recDone = false
  /** the starter sound now playing, cut short if the engine is switched off again */
  private startupSrc: AudioBufferSourceNode | null = null
  /** when the engine last caught (context time), for its fade-in */
  private onSince = 0
  private lastAlive = false
  /** when the driver last moved the gear lever (context time) */
  private leverAt = -10
  private kind: EngineKind = 'v8'
  private builtKind: EngineKind | null = null
  private building = false
  private muted = false
  private active = false

  // state followed between frames
  private boost = 0
  private load = 0
  private lastGear = 1
  private lastShifting = false
  /** engine volume during a gear change: 0.5 while shifting, back to 1 after */
  private shiftDip = 1
  /** 0..1: how far the MAX-mode engine note has come in (it eases in and out) */
  private maxRev = 0
  /** context time of the last gearbox sound, so one shift makes one sound */
  private shiftSoundAt = -10
  private lastLow = false
  private lastAttached = false
  private started = false
  private nextBird = 3
  private bumpCool = 0
  private crashCool = 0
  private scrapeCool = 0
  private limiterPhase = 0
  /** 1 = this kind of sound is on, 0 = switched off in the settings */
  private mix = Object.fromEntries(SOUND_KEYS.map((k) => [k, 1])) as Record<SoundKey, number>

  /** Creates the audio graph; must first be called inside a tap / click / key press. */
  private ensure(): AudioContext | null {
    if (this.failed) return null
    try {
      return this.create()
    } catch (err) {
      // no sound on this browser – never let that stop the game
      console.warn('Audio unavailable', err)
      this.failed = true
      this.ctx = null
      return null
    }
  }

  private create() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume()
      return this.ctx
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return null
    const ctx = new Ctx({ latencyHint: 'interactive' })
    this.ctx = ctx
    const gain = (v: number, to: AudioNode) => {
      const g = ctx.createGain()
      g.gain.value = v
      g.connect(to)
      return g
    }
    const limiter = ctx.createDynamicsCompressor()
    limiter.threshold.value = -10
    limiter.knee.value = 8
    limiter.ratio.value = 8
    limiter.attack.value = 0.004
    limiter.release.value = 0.18
    limiter.connect(ctx.destination)
    this.master = gain(0, limiter)
    this.world = gain(0, this.master)
    this.uiBus = gain(1, this.master)
    this.fxBus = gain(1, this.world)
    this.engineBus = gain(1, this.world)
    this.engineFilter = ctx.createBiquadFilter()
    this.engineFilter.type = 'lowpass'
    this.engineFilter.frequency.value = 2500
    this.engineFilter.Q.value = 0.5
    this.engineFilter.connect(this.engineBus)

    const conv = ctx.createConvolver()
    conv.normalize = false
    conv.buffer = echoBuffer(ctx.sampleRate)
    conv.connect(this.world)
    this.echo = gain(0.5, conv)
    this.engineFilter.connect(gain(0.1, this.echo))

    this.turbo = ctx.createOscillator()
    this.turbo.type = 'sine'
    this.turboGain = gain(0, this.engineBus)
    this.turbo.connect(this.turboGain)
    this.turbo.start()

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void this.ctx?.suspend()
      else void this.ctx?.resume()
    })
    this.applyVolumes()
    return ctx
  }

  /** Renders missing sounds in small slices so loading never freezes, then starts the loops. */
  private async build() {
    if (this.building || !this.ctx) return
    this.building = true
    const pause = () => new Promise((r) => setTimeout(r, 0))
    const want = this.kind
    await this.loadRecordings()
    // with the recorded engine there is no need to render the built-in one
    const bands = buffers.has('rec-engine') ? [] : ENGINE_BANDS
    for (const rpm of bands) {
      for (const on of [false, true]) {
        const key = `${want}-${rpm}-${on}`
        if (!buffers.has(key)) {
          toBuffer(key, renderEngine(want, rpm, on))
          await pause()
        }
      }
    }
    if (this.ctx) this.startEngine(want)
    for (const [name, make] of Object.entries(LOOPS)) {
      if (!buffers.has(name)) {
        toBuffer(name, make())
        await pause()
      }
      if (this.ctx && !this.loops.has(name as LoopName)) this.startLoop(name as LoopName)
    }
    for (const [name, make] of Object.entries(SHOTS)) {
      if (!buffers.has(name)) {
        toBuffer(name, make())
        await pause()
      }
    }
    this.building = false
    if (this.kind !== want) void this.build()
  }

  private makeVoice(key: string, out: AudioNode): LoopVoice {
    const ctx = this.ctx!
    const src = ctx.createBufferSource()
    src.buffer = buffers.get(key)!
    src.loop = true
    const gain = ctx.createGain()
    gain.gain.value = 0
    src.connect(gain).connect(out)
    src.start(0, Math.random() * src.buffer.duration)
    return { src, gain, g: 0, r: 1 }
  }

  /**
   * Fetches and decodes the files in sounds/ once, as soon as the game opens
   * (decoding needs no running audio, so menu clicks have the new sound early).
   */
  loadRecordings() {
    if (this.recLoad) return this.recLoad
    let decoder: BaseAudioContext | null = this.ctx
    try {
      decoder ??= new OfflineAudioContext(1, 1, 44100)
    } catch {
      decoder = null
    }
    if (!decoder) return Promise.resolve()
    const dec = decoder
    this.recLoad = Promise.all(
      Object.entries(RECORDINGS).map(async ([name, url]) => {
        try {
          const res = await fetch(url)
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          const decoded = await dec.decodeAudioData(await res.arrayBuffer())
          const rate = decoded.sampleRate
          const mono = toMono(decoded)
          // the same loudness as the built-in sounds, so the volume sliders keep their balance
          if (name === 'idle') {
            S.level(mono, 0.22)
            toBufferAt('rec-engine', seamless(slice(mono, rate, CUTS.idle), rate), rate)
          } else if (name === 'accel') {
            toBufferAt('rec-load', S.level(seamless(slice(mono, rate, CUTS.load), rate), 0.27), rate)
          } else if (name === 'starter') {
            toBufferAt('rec-start', S.level(trimSilence(mono), 0.22), rate)
          } else if (name === 'shift') {
            // the file holds two gear changes over a steady hiss: only the first clunk is used,
            // faded in and out so it starts and ends without a click
            const cut = slice(mono, rate, CUTS.shift)
            const fin = Math.min(cut.length, Math.round(0.01 * rate))
            const fout = Math.min(cut.length, Math.round(0.06 * rate))
            for (let i = 0; i < fin; i++) cut[i] *= i / fin
            for (let i = 0; i < fout; i++) cut[cut.length - 1 - i] *= i / fout
            toBufferAt('rec-shift', S.level(cut, 0.22), rate)
          } else {
            toBufferAt('rec-click', S.level(trimSilence(mono), 0.22), rate)
          }
        } catch (err) {
          console.warn(`Sound ${name} not loaded, using the built-in one`, err)
        }
      }),
    ).then(() => {
      this.recDone = true
    })
    return this.recLoad
  }

  private startEngine(kind: EngineKind) {
    for (const v of this.engine) v.src.stop()
    this.engine = []
    for (const v of [this.recLoop, this.recGas]) v?.src.stop()
    this.recLoop = this.recGas = null
    this.builtKind = kind
    if (buffers.has('rec-engine')) {
      this.recLoop = this.makeVoice('rec-engine', this.engineFilter)
      if (buffers.has('rec-load')) this.recGas = this.makeVoice('rec-load', this.engineFilter)
      return
    }
    ENGINE_BANDS.forEach((rpm, band) => {
      for (const load of [false, true])
        this.engine.push({ ...this.makeVoice(`${kind}-${rpm}-${load}`, this.engineFilter), band, load, rpm: engineLoopInfo(rpm).rpm })
    })
  }

  /** Plays the start sound and fades it out once the engine has caught, while the loop fades in. */
  private playStartup(vol: number) {
    const ctx = this.ctx!
    const src = ctx.createBufferSource()
    src.buffer = buffers.get('rec-start')!
    const g = ctx.createGain()
    src.connect(g).connect(this.engineBus)
    const t = ctx.currentTime
    g.gain.setValueAtTime(vol, t)
    g.gain.setValueAtTime(vol, t + START_CATCH + 0.3)
    g.gain.linearRampToValueAtTime(0, t + START_CATCH + 1.0)
    src.start(t)
    src.stop(t + START_CATCH + 1.1)
    this.startupSrc = src
  }

  private startLoop(name: LoopName) {
    const v = this.makeVoice(name, this.fxBus)
    if (name === 'horn') v.gain.connect(this.echo)
    this.loops.set(name, v)
  }

  private shot(name: string, vol: number, rate = 1, pan = 0, delay = 0, echo = 0) {
    const ctx = this.ctx
    const buffer = buffers.get(name)
    if (!ctx || !buffer || ctx.state !== 'running' || vol < 0.01) return
    const src = ctx.createBufferSource()
    src.buffer = buffer
    src.playbackRate.value = rate
    const g = ctx.createGain()
    g.gain.value = vol
    let node: AudioNode = src.connect(g)
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner()
      p.pan.value = pan
      node = node.connect(p)
    }
    node.connect(name === 'click' || name === 'rec-click' || name === 'chime' || name === 'finish' ? this.uiBus : name.startsWith('rec-') ? this.engineBus : this.fxBus)
    if (echo > 0) {
      const e = ctx.createGain()
      e.gain.value = echo
      g.connect(e).connect(this.echo)
    }
    src.start(ctx.currentTime + delay)
  }

  private set(v: LoopVoice | undefined, gain: number, rate = 1, ramp = 0.06) {
    if (!v || !this.ctx) return
    const t = this.ctx.currentTime
    if (Math.abs(gain - v.g) > 0.002 || (gain === 0 && v.g !== 0)) {
      v.gain.gain.setTargetAtTime(gain, t, ramp)
      v.g = gain
    }
    if (Math.abs(rate - v.r) > 0.002) {
      v.src.playbackRate.setTargetAtTime(rate, t, 0.035)
      v.r = rate
    }
  }

  // ---- public API --------------------------------------------------------------

  /** Called from the Play tap: unlocks audio and prepares the truck's engine. */
  start(kind: EngineKind = 'v8') {
    if (!this.ensure()) return
    this.kind = kind
    this.started = false
    this.active = true
    void this.build()
  }

  resume() {
    this.active = true
    if (!this.ensure()) return
    audioEvents.bump = audioEvents.crash = 0
  }

  suspend() {
    this.active = false
    this.applyVolumes()
  }

  stop() {
    this.active = false
    this.started = false
    this.applyVolumes()
  }

  setMuted(m: boolean) {
    this.muted = m
    this.applyVolumes()
  }

  applyVolumes() {
    const ctx = this.ctx
    if (!ctx) return
    const v = useAudioSettings.getState()
    this.readSwitches()
    const t = ctx.currentTime
    this.master.gain.setTargetAtTime(this.muted ? 0 : v.master * 1.25, t, 0.04)
    this.engineBus.gain.setTargetAtTime(v.engine, t, 0.04)
    this.fxBus.gain.setTargetAtTime(v.world, t, 0.04)
    if (!this.active) this.world.gain.setTargetAtTime(0, t, 0.08)
  }

  private readSwitches() {
    const { on } = useAudioSettings.getState()
    for (const k of SOUND_KEYS) this.mix[k] = on[k] ? 1 : 0
  }

  click() {
    if (!this.ensure()) return
    void this.loadRecordings()
    if (buffers.has('rec-click')) {
      this.shot('rec-click', VOL.click * this.mix.ui)
      return
    }
    // the old click only if gear-shift.wav could not be loaded at all
    if (!this.recDone) return
    if (!buffers.has('click')) toBuffer('click', S.uiClick())
    this.shot('click', 0.5 * this.mix.ui, 0.95 + Math.random() * 0.1)
  }

  /** The driver moved the gear lever or selector (new-gear-change.mp3). */
  gearLever() {
    if (!this.ctx) return
    this.leverAt = this.ctx.currentTime
    if (buffers.has('rec-shift')) this.shot('rec-shift', VOL.shift * this.mix.gearbox, 0.95 + Math.random() * 0.1)
    else this.shot('clunk0', 0.4 * this.mix.gearbox, 0.9 + Math.random() * 0.2)
    this.shiftSoundAt = this.ctx.currentTime
  }

  /** START pressed: the starter cranks (the store gives the truck power after ENGINE_CATCH seconds). */
  engineStart() {
    if (!this.ensure() || this.ctx?.state !== 'running') return
    if (buffers.has('rec-start')) this.playStartup(0.75 * this.mix.engine)
    else this.shot('starter', 0.6 * this.mix.engine)
  }

  /**
   * STOP pressed, handbrake pulled or out of fuel: the engine winds down. Made
   * from the running engine's own loop (slowing and fading out over about a
   * second), so it always matches the engine you heard.
   */
  engineStop() {
    this.startupSrc?.stop()
    this.startupSrc = null
    const ctx = this.ctx
    if (!ctx || ctx.state !== 'running') return
    const loop = this.recLoop
    const buffer = buffers.get('rec-engine')
    const level = Math.max(loop?.g ?? 0, this.recGas?.g ?? 0)
    if (loop && buffer && level > 0.01) {
      const t = ctx.currentTime
      const src = ctx.createBufferSource()
      src.buffer = buffer
      src.loop = true
      src.playbackRate.setValueAtTime(loop.r, t)
      src.playbackRate.exponentialRampToValueAtTime(loop.r * 0.4, t + 0.9)
      const g = ctx.createGain()
      g.gain.setValueAtTime(level, t)
      g.gain.setTargetAtTime(0, t + 0.12, 0.25)
      src.connect(g).connect(this.engineFilter)
      src.start(t, Math.random() * buffer.duration)
      src.stop(t + 1.6)
    }
  }

  checkpoint(final: boolean) {
    this.shot(final ? 'finish' : 'chime', 0.7 * this.mix.ui, 1, 0, 0, 0.1)
  }

  thunder(delay: number) {
    this.shot(Math.random() < 0.5 ? 'thunder0' : 'thunder1', this.mix.weather, 0.85 + Math.random() * 0.25, Math.random() - 0.5, delay, 0.2)
  }

  /** Once per rendered frame. */
  update(dt: number, playing: boolean, lowRange: boolean, interior: boolean) {
    const ctx = this.ctx
    if (!ctx || ctx.state !== 'running') return
    const now = ctx.currentTime
    const T = telemetry
    const run = playing && this.active
    this.world.gain.setTargetAtTime(run && (this.engine.length || this.recLoop) ? 1 : 0, now, run ? 0.15 : 0.06)
    if (!run) return
    if (this.builtKind !== this.kind) void this.build()

    if (!this.started) {
      this.started = true
      this.lastGear = T.gear
      this.lastLow = lowRange
    }

    // ---- engine ----
    // heard only while it runs (after START, with fuel); it fades in as it catches
    const alive = T.engineOn
    if (alive && !this.lastAlive) this.onSince = now
    this.lastAlive = alive
    this.load += (T.engineLoad * (T.shifting ? 0.2 : 1) - this.load) * Math.min(1, dt * 12)
    const realRpm = Math.max(500, T.rpm)
    const limiting = realRpm >= VEHICLE.engine.limiterRpm - 30 && T.engineLoad > 0.5
    // MAX mode: the engine sounds as if it is working hard at high revs – higher pitch and a
    // little louder (only the sound: the revs on the gauge and the engine itself are unchanged)
    this.maxRev += ((T.maxMode ? 1 : 0) - this.maxRev) * Math.min(1, dt * 2.5)
    const rpm = Math.min(Math.max(realRpm, VEHICLE.engine.limiterRpm + 300), realRpm * (1 + MAX_REVS.pitch * this.maxRev) + MAX_REVS.lift * this.maxRev)
    this.limiterPhase = (this.limiterPhase + dt * 17) % 1
    const cut = limiting && this.limiterPhase > 0.5 ? 0.35 : 1
    const lg = Math.log(rpm)
    const on = Math.sqrt(clamp01(this.load * 1.1))
    const off = Math.sqrt(1 - clamp01(this.load * 1.1) * 0.9)
    const hi = smooth(900, 4300, rpm)
    const mix = this.mix
    const catchUp = smooth(0, 0.6, now - this.onSince)
    // while the gear changes (power off) the engine drops back, then comes in again with the new gear
    this.shiftDip += ((T.shifting ? 0.5 : 1) - this.shiftDip) * Math.min(1, dt * (T.shifting ? 14 : 5))
    const vol = alive ? (0.36 + 0.3 * this.load + 0.22 * hi) * cut * mix.engine * catchUp * this.shiftDip * (1 + MAX_REVS.louder * this.maxRev) : 0
    if (this.recLoop) {
      const E = VEHICLE.engine
      const rev = (rpm - E.idleRpm) / (E.limiterRpm - E.idleRpm)
      const rate = REC_PITCH[this.kind] * Math.max(0.8, 1 + rev * REC_RANGE)
      if (this.recGas) {
        this.set(this.recLoop, vol * off, rate, 0.04)
        this.set(this.recGas, vol * on, rate / LOAD_PITCH, 0.04)
      } else this.set(this.recLoop, vol, rate, 0.03)
    }
    for (const v of this.engine) {
      const b = ENGINE_BANDS
      const c = Math.log(b[v.band])
      let w = 0
      if (lg <= c) w = v.band === 0 ? 1 : clamp01((lg - Math.log(b[v.band - 1])) / (c - Math.log(b[v.band - 1])))
      else w = v.band === b.length - 1 ? 1 : clamp01(1 - (lg - c) / (Math.log(b[v.band + 1]) - c))
      const eq = Math.sin((w * Math.PI) / 2)
      this.set(v, eq * (v.load ? on : off) * vol, Math.min(3, rpm / v.rpm), 0.03)
    }
    // a recording already has its own tone, so it is only muffled a little when off the gas
    const bright = (this.recLoop ? 1800 + 3500 * this.load + 3000 * hi : 900 + 2600 * this.load + 2400 * hi) * (interior ? 0.42 : 1)
    this.engineFilter.frequency.setTargetAtTime(bright, now, 0.05)

    // turbo: spools with load and revs, whistles, dumps when the throttle lifts
    const turbo = this.kind === 'i6d' ? 1 : this.kind === 'i4' ? 0.6 : 0.25
    const want = alive ? this.load * smooth(1300, 2900, rpm) : 0
    const was = this.boost
    this.boost += (want - this.boost) * Math.min(1, dt * (want > this.boost ? 2 : 5))
    if (was > 0.5 && T.engineLoad < 0.1 && turbo > 0.5 && was - this.boost > 0.005 && this.boost > 0.2 && !this.blown) {
      this.blown = true
      this.shot('blow', 0.5 * was * turbo * mix.gearbox, 0.95 + Math.random() * 0.1)
    }
    if (T.engineLoad > 0.4) this.blown = false
    this.turbo.frequency.setTargetAtTime(2100 + this.boost * 3800 + rpm * 0.25, now, 0.06)
    this.turboGain.gain.setTargetAtTime(this.boost * this.boost * 0.02 * turbo * mix.gearbox, now, 0.08)

    // gearbox & transfer case
    // the gearbox engaging (automatic shifts too); a lever the driver just moved has already made its sound
    const leverJustMoved = now - this.leverAt < 0.6
    // automatic shifts (and a manual gear engaging) use the recorded gear-shift sound too, a little quieter;
    // a shift that starts and then engages makes one sound, not two
    const gearboxMoved = T.gear !== this.lastGear || (T.shifting && !this.lastShifting)
    if (gearboxMoved && !leverJustMoved && alive && now - this.shiftSoundAt > 0.5) {
      this.shiftSoundAt = now
      if (buffers.has('rec-shift')) this.shot('rec-shift', VOL.autoShift * mix.gearbox, 0.95 + Math.random() * 0.1)
      else this.shot('clunk0', 0.28 * mix.gearbox, 0.9 + Math.random() * 0.2)
    }
    if (lowRange !== this.lastLow) {
      if (buffers.has('rec-shift')) this.shot('rec-shift', VOL.lowRange * mix.gearbox, 0.8)
      else this.shot('clunk1', 0.6 * mix.gearbox, 0.8)
    }
    this.lastGear = T.gear
    this.lastShifting = T.shifting
    this.lastLow = lowRange

    // ---- tyres ----
    const v = Math.abs(T.speed)
    const roll = Math.max(v, T.tyreSpeed * 0.8)
    const grounded = T.wheelsGrounded / 4
    const sp = smooth(0.1, 13, roll) * grounded
    const spin = clamp01(T.wheelspin / 5)
    const k = T.surface
    const rate = 0.7 + Math.min(0.75, roll / 24)
    const ty = mix.tyres
    const inMix = (interior ? 0.6 : 1) * ty
    this.set(this.loops.get('gravel'), k.dirt * (sp * 0.75 + spin * 0.5 * grounded) * inMix, rate)
    this.set(this.loops.get('rock'), (k.rock + k.wood * 0.5) * (Math.min(1, sp * 1.3) * 0.65 + spin * 0.5 * grounded) * inMix, rate * 0.92)
    this.set(this.loops.get('mud'), k.mud * (Math.min(1, sp * 1.4) * 0.9 + spin * 0.6 * grounded) * ty, rate)
    this.set(this.loops.get('grass'), k.grass * sp * 0.5 * inMix, rate)
    this.set(this.loops.get('rumble'), (sp * 0.7 + spin * 0.2) * grounded * ty, 0.8 + roll / 40)
    this.set(this.loops.get('skid'), clamp01(T.slip * smooth(0.3, 4, roll) * 0.6 + spin * 0.4) * grounded * (1 - k.mud) * 0.8 * ty, 0.85 + spin * 0.35)
    this.set(this.loops.get('squeal'), T.brake > 0.5 && v > 0.8 && v < 7 ? T.brake * smooth(7, 2, v) * smooth(0.8, 1.6, v) * 0.07 * (0.4 + weather.wetness) * ty : 0, 0.92 + v * 0.01, 0.12)
    this.set(this.loops.get('wind'), (0.06 + 0.5 * clamp01(v / 32) ** 2 + weather.overcast * 0.1 + (weather.type === 'storm' ? 0.2 : 0)) * mix.nature, 0.9 + v / 60, 0.2)

    // ---- knocks ----
    this.bumpCool -= dt
    this.crashCool -= dt
    this.scrapeCool -= dt
    if (audioEvents.crash > 0.9 && this.crashCool <= 0) {
      const e = clamp01((audioEvents.crash - 0.9) / 4)
      this.shot(Math.random() < 0.5 ? 'crash0' : 'crash1', (0.25 + 0.75 * e) * mix.damage, 0.85 + Math.random() * 0.3, 0, 0, 0.25)
      this.crashCool = 0.22
      this.bumpCool = 0.1
    } else if (audioEvents.bump > 1.1 && this.bumpCool <= 0) {
      const e = clamp01((audioEvents.bump - 1.1) / 3)
      this.shot(`thump${Math.floor(Math.random() * 3)}`, (0.18 + 0.75 * e) * mix.suspension, 0.85 + Math.random() * 0.35, audioEvents.bumpSide * 0.35)
      this.bumpCool = 0.09
    }
    if (audioEvents.scrape > 0.3 && this.scrapeCool <= 0) {
      this.shot('scrape', Math.min(0.8, 0.2 + audioEvents.scrape * 0.2) * mix.damage, 0.8 + Math.random() * 0.4)
      this.scrapeCool = 0.28
    }
    audioEvents.bump = audioEvents.crash = audioEvents.scrape = 0

    // ---- winch, air, horn ----
    const reelIn = winch.attached && (driveInput.winchIn || touchInput.winchIn) && winch.length > 1.6
    const reelOut = winch.attached && !reelIn && (driveInput.winchOut || touchInput.winchOut)
    const strain = clamp01(winch.tension / VEHICLE.winch.maxForce)
    this.set(this.loops.get('winch'), (reelIn ? 0.5 + 0.3 * strain : reelOut ? 0.35 : 0) * mix.winch, reelIn ? 1.05 - 0.4 * strain : 1.2, 0.05)
    if (winch.attached !== this.lastAttached) this.shot('clunk1', 0.5 * mix.winch, 1.35)
    this.lastAttached = winch.attached
    const P = VEHICLE.tirePressure
    const airOut = (driveInput.deflate || touchInput.deflate) && T.tirePressure > P.min + 0.05
    const airIn = (driveInput.inflate || touchInput.inflate) && T.tirePressure < P.max - 0.05
    this.set(this.loops.get('hiss'), (airOut ? 0.5 : airIn ? 0.08 : 0) * mix.winch, 1, 0.05)
    this.set(this.loops.get('compressor'), airIn ? 0.6 * mix.winch : 0, 1, 0.05)
    this.set(this.loops.get('horn'), driveInput.horn || touchInput.horn ? 0.65 * mix.horn : 0, this.kind === 'i4' ? 1.12 : this.kind === 'i6d' ? 0.86 : 1, 0.015)

    // ---- weather & wildlife ----
    this.set(this.loops.get('rain'), weather.rain * (interior ? 0.5 : 0.75) * mix.weather, 1, 0.3)
    this.set(this.loops.get('roof'), weather.rain * (interior ? 0.9 : 0.4) * mix.weather, 1, 0.3)
    const calm = (1 - weather.rain) * (1 - smooth(4, 16, v) * 0.7)
    this.set(this.loops.get('crickets'), smooth(0.35, 0.05, lighting.daylight) * calm * 0.5 * mix.nature, 1, 0.5)
    this.nextBird -= dt
    if (this.nextBird <= 0) {
      this.nextBird = 1.5 + Math.random() * 6
      const a = smooth(0.25, 0.6, lighting.daylight) * calm
      this.shot(`bird${Math.floor(Math.random() * 5)}`, a * (0.12 + Math.random() * 0.25) * mix.nature, 0.85 + Math.random() * 0.35, Math.random() * 1.6 - 0.8, 0, 0.15)
    }
  }

  private blown = false
  private failed = false

  /** Development: an analyser on the final mix. */
  tap() {
    if (!this.ctx) return null
    const a = this.ctx.createAnalyser()
    a.fftSize = 8192
    this.master.connect(a)
    return a
  }
}

export const engineAudio = new EngineAudio()
useAudioSettings.subscribe(() => engineAudio.applyVolumes())
