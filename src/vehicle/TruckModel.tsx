import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { AdditiveBlending, CanvasTexture, Color, Object3D, Sprite, SpriteMaterial, Vector3, type Group, type PointLight, type SpotLight } from 'three'
import { buildInterior, buildTruck, driverSeat } from './truckGeometry'
import { applyLook, materialFor, paintMaterial, truckMaterials } from './materials'
import type { TruckSpec } from './trucks'
import { lighting, telemetry } from '../game/runtime'
import { useGameStore } from '../game/store'
import { VEHICLE } from './vehicleConfig'

const NO_SHADOW = new Set(['glass', 'headlight', 'lens', 'amber', 'taillight', 'reverse', 'lightbar', 'bedLiner', 'plate'])

let glowTex: CanvasTexture | null = null
function glowTexture() {
  if (glowTex) return glowTex
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  // steep fall-off that reaches zero smoothly: no visible disc edge, even under HDR grading
  for (let i = 0; i <= 16; i++) {
    const r = i / 16
    g.addColorStop(r, `rgba(255,255,255,${(Math.pow(1 - r, 3) * Math.exp(-r * 4)).toFixed(4)})`)
  }
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  glowTex = new CanvasTexture(c)
  return glowTex
}

function makeGlow(pos: [number, number, number], color: string) {
  const m = new SpriteMaterial({ map: glowTexture(), color, blending: AdditiveBlending, depthWrite: false, transparent: true, fog: false, opacity: 0 })
  const s = new Sprite(m)
  s.position.set(...pos)
  s.renderOrder = 5
  return s
}

const smoothTo = (a: number, b: number, dt: number, k = 18) => a + (b - a) * (1 - Math.exp(-dt * k))

/**
 * Static body of the truck (merged geometry per material) and all its lights:
 * headlight beams, tail / brake / reverse lamps that glow and really light the
 * ground behind, and a soft night rim light so the truck never disappears
 * into the dark.
 */
export function TruckModel({ spec, headlightCount, rimLight }: { spec: TruckSpec; headlightCount: 1 | 2; rimLight: boolean }) {
  const visual = useMemo(() => buildTruck(spec), [spec])
  // the cab interior exists only while the driver's view is on (no cost in the other views)
  const inside = useGameStore((s) => s.cameraMode === 'driver')
  const interior = useMemo(() => (inside ? buildInterior(spec) : null), [inside, spec])
  const seat = useMemo(() => driverSeat(spec), [spec])
  const steeringWheel = useRef<Group>(null)
  useLayoutEffect(() => applyLook(spec.look), [spec])
  const root = useRef<Group>(null)
  const beams = useRef<(SpotLight | null)[]>([])
  const tailLight = useRef<SpotLight>(null)
  const tailTarget = useMemo(() => new Object3D(), [])
  const rim = useRef<PointLight>(null)
  const targets = useMemo(() => visual.headlights.map(() => new Object3D()), [visual])
  const state = useRef({ brake: 0, rev: 0, head: 0 })
  const tmp = useMemo(() => ({ cam: new Vector3(), red: new Color('#ff0a04'), white: new Color('#fff2de') }), [])

  const lifted = useMemo(
    () =>
      [paintMaterial(spec.paint), paintMaterial(spec.trim), truckMaterials.canvas, truckMaterials.boards, truckMaterials.strap, truckMaterials.red, truckMaterials.case, truckMaterials.plastic, truckMaterials.tire, truckMaterials.plate].map((m) => {
        m.emissive.copy(m.color)
        return m
      }),
    [spec],
  )

  const lamps = useMemo(() => {
    const [l, r] = visual.headlights
    // with one light it sits between the headlamps
    return headlightCount === 2 ? visual.headlights : [[(l[0] + r[0]) / 2, l[1], l[2]] as [number, number, number]]
  }, [visual, headlightCount])

  const glows = useMemo(
    () => ({
      tails: visual.tails.map((p) => makeGlow(p, '#ff1206')),
      stop: makeGlow([visual.stopLamp[0], visual.stopLamp[1], visual.stopLamp[2] - 0.08], '#ff1206'),
      reverses: visual.reverses.map((p) => makeGlow(p, '#fff4e0')),
      heads: visual.headlights.map((p) => makeGlow([p[0], p[1], p[2] + 0.08], spec.look.light)),
      bar: visual.lightBar ? makeGlow(visual.lightBar, '#eef4ff') : null,
    }),
    [visual, spec.look.light],
  )

  useFrame(({ camera }, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const s = state.current
    const night = 1 - lighting.daylight
    const on = lighting.headlightsOn
    const braking = telemetry.brake > 0.2
    s.brake = smoothTo(s.brake, braking ? 1 : 0, dt)
    s.rev = smoothTo(s.rev, telemetry.gear === -1 ? 1 : 0, dt)
    s.head = smoothTo(s.head, on ? 1 : 0, dt, 10)

    for (const l of beams.current) if (l) l.intensity = s.head * (headlightCount === 2 ? 145 : 255) * (0.35 + 1.0 * night)
    truckMaterials.headlight.emissiveIntensity = 0.4 + s.head * 2.2
    truckMaterials.lens.emissiveIntensity = 0.8 + s.head * 3.6
    truckMaterials.lightbar.emissiveIntensity = 0.4 + s.head * 2
    truckMaterials.taillight.emissiveIntensity = 0.25 + (on ? 0.9 : 0) + s.brake * 5
    truckMaterials.reverse.emissiveIntensity = 0.05 + s.rev * 5
    truckMaterials.amber.emissiveIntensity = 0.35 + (on ? 0.7 : 0)

    const t = tailLight.current
    if (t) {
      const red = ((on ? 1.5 : 0) + s.brake * 6) * (0.3 + 0.7 * night)
      const white = s.rev * 22 * (0.3 + 0.7 * night)
      t.intensity = red + white
      t.color.copy(tmp.red).lerp(tmp.white, white / Math.max(0.001, red + white))
    }
    if (rim.current) rim.current.intensity = 16 * night
    // the steering wheel turns with the front wheels (+ = left, anticlockwise for the driver)
    if (steeringWheel.current) steeringWheel.current.rotation.z = (telemetry.steer / VEHICLE.steering.maxAngle) * 2.4
    // the body keeps a little light of its own at night, so it never turns into a silhouette
    for (const m of lifted) m.emissiveIntensity = 0.28 * night

    // glow sprites are only visible from the side the lamp faces
    const g = root.current
    if (!g) return
    tmp.cam.copy(camera.position)
    g.worldToLocal(tmp.cam)
    const d = Math.max(0.1, tmp.cam.length())
    const behind = Math.min(1, Math.max(0, (-tmp.cam.z / d - 0.05) * 2.2))
    const ahead = Math.min(1, Math.max(0, (tmp.cam.z / d - 0.05) * 2.2))
    const amb = 0.55 + 0.45 * night
    const set = (sp: Sprite, size: number, alpha: number) => {
      sp.visible = alpha > 0.01
      sp.material.opacity = alpha
      sp.scale.setScalar(size)
    }
    for (const sp of glows.tails) set(sp, 0.9 + s.brake * 1.3, behind * amb * ((on ? 0.4 : 0) + s.brake * 0.75))
    set(glows.stop, 0.35 + s.brake * 0.6, behind * amb * ((on ? 0.12 : 0) + s.brake * 0.6))
    for (const sp of glows.reverses) set(sp, 1.3, behind * amb * s.rev * 0.9)
    for (const sp of glows.heads) set(sp, 1.6, ahead * amb * s.head * 0.55)
    if (glows.bar) set(glows.bar, 2.1, ahead * amb * s.head * 0.45)
  })

  return (
    <group ref={root}>
      {visual.parts.map(({ mat, geometry }) => (
        <mesh
          key={mat}
          geometry={geometry}
          material={materialFor(mat, spec.paint, spec.trim)}
          castShadow={!NO_SHADOW.has(mat)}
          receiveShadow={mat === 'paint' || mat === 'trim'}
          // from the driver's seat the tinted glass would black out the windshield
          visible={!(inside && mat === 'glass')}
        />
      ))}
      {interior && (
        <group>
          {interior.parts.map(({ mat, geometry }) => (
            <mesh key={`in-${mat}`} geometry={geometry} material={materialFor(mat, spec.paint, spec.trim)} />
          ))}
          <group position={seat.wheel} rotation={[Math.PI + seat.tilt, 0, 0]}>
            <group ref={steeringWheel}>
              {interior.wheel.map(({ mat, geometry }) => (
                <mesh key={`sw-${mat}`} geometry={geometry} material={materialFor(mat, spec.paint, spec.trim)} />
              ))}
            </group>
          </group>
        </group>
      )}
      {[...glows.tails, glows.stop, ...glows.reverses, ...glows.heads, ...(glows.bar ? [glows.bar] : [])].map((g, i) => (
        <primitive key={`g${i}`} object={g} />
      ))}
      {/* brake / tail / reverse light falling on the ground behind */}
      <primitive object={tailTarget} position={[0, -1.2, visual.rear - 4]} />
      <spotLight ref={tailLight} target={tailTarget} position={[0, 0.7, visual.rear - 0.1]} color="#ff0a04" intensity={0} angle={1.05} penumbra={1} distance={11} decay={1.5} />
      {/* night rim light from above and behind */}
      {rimLight && <pointLight ref={rim} position={[-1.6, 4.4, visual.rear - 2.2]} color="#a9c2ff" intensity={0} distance={17} decay={1.4} />}
      {lamps.map((p, i) => (
        <group key={i} position={p}>
          <primitive object={targets[i] ?? targets[0]} position={[0, -1.6, 18]} />
          <spotLight
            ref={(l) => {
              beams.current[i] = l
            }}
            target={targets[i] ?? targets[0]}
            color={spec.look.light}
            intensity={0}
            angle={0.62}
            penumbra={0.7}
            distance={95}
            decay={1.35}
          />
        </group>
      ))}
    </group>
  )
}
