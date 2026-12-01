import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Color, CylinderGeometry, MeshBasicMaterial, MeshStandardMaterial, OctahedronGeometry, Quaternion, TorusGeometry, Vector3, type Mesh } from 'three'
import { winch } from '../game/runtime'
import { useGameStore } from '../game/store'
import { MAX_TARGETS } from './winchAnchors'

const UP = new Vector3(0, 1, 0)
/** how close (px) a tap must be to a marker */
const PICK_RADIUS = 60

/**
 * Winch cable from the fairlead to the anchor (sagging when slack, glowing
 * when under heavy load) and, while choosing, a marker over every anchor in
 * reach. One tap or click on a marker hooks up to it.
 */
export function WinchVisual() {
  const cable = useRef<Mesh>(null)
  const strap = useRef<Mesh>(null)
  const markers = useRef<(Mesh | null)[]>([])
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera)
  const v = useMemo(() => ({ a: new Vector3(), b: new Vector3(), d: new Vector3() }), [])
  const res = useMemo(
    () => ({
      cableGeo: new CylinderGeometry(0.018, 0.018, 1, 6),
      cableMat: new MeshStandardMaterial({ color: '#2b2b2b', roughness: 0.6, metalness: 0.6, emissive: new Color('#ff6a1a'), emissiveIntensity: 0 }),
      strapGeo: new TorusGeometry(0.42, 0.06, 6, 16),
      strapMat: new MeshStandardMaterial({ color: '#f07a1a', roughness: 0.7 }),
      markerGeo: new OctahedronGeometry(0.45),
      idle: new MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.75, fog: false }),
      chosen: new MeshBasicMaterial({ color: '#63e08a', transparent: true, opacity: 0.95, fog: false, depthTest: false }),
    }),
    [],
  )

  // pick the marker nearest to a tap (a drag is the camera, not a pick)
  useEffect(() => {
    const el = gl.domElement
    const q = new Quaternion()
    const p = new Vector3()
    const toCam = new Vector3()
    let downX = 0
    let downY = 0
    const onDown = (e: PointerEvent) => {
      downX = e.clientX
      downY = e.clientY
    }
    const onUp = (e: PointerEvent) => {
      if (!winch.selecting || winch.attached) return
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 12) return
      const r = el.getBoundingClientRect()
      camera.getWorldQuaternion(q)
      let best = PICK_RADIUS
      let hit: (typeof winch.targets)[number] | null = null
      for (const t of winch.targets) {
        p.set(t.x, t.y + 2.2, t.z)
        toCam.subVectors(p, camera.position).applyQuaternion(q.clone().invert())
        if (toCam.z > 0) continue // behind the camera
        p.project(camera)
        const d = Math.hypot(r.left + (p.x * 0.5 + 0.5) * r.width - e.clientX, r.top + (0.5 - p.y * 0.5) * r.height - e.clientY)
        if (d < best) {
          best = d
          hit = t
        }
      }
      if (hit) {
        winch.selected = hit
        useGameStore.getState().hookWinch()
      }
    }
    el.addEventListener('pointerdown', onDown)
    el.addEventListener('pointerup', onUp)
    return () => {
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointerup', onUp)
    }
  }, [gl, camera])

  useFrame(({ clock }) => {
    const c = cable.current
    const s = strap.current
    if (!c || !s) return
    c.visible = s.visible = winch.attached
    if (winch.attached) {
      v.a.set(winch.hook.x, winch.hook.y, winch.hook.z)
      v.b.set(winch.anchor.x, winch.anchor.y, winch.anchor.z)
      v.d.subVectors(v.b, v.a)
      const len = Math.max(0.01, v.d.length())
      // a slack cable droops at its middle
      const slack = Math.max(0, winch.length - len)
      c.position.addVectors(v.a, v.b).multiplyScalar(0.5)
      c.position.y -= Math.min(1.2, slack * 0.4)
      c.quaternion.setFromUnitVectors(UP, v.d.divideScalar(len))
      c.scale.set(1, len, 1)
      res.cableMat.emissiveIntensity = Math.min(1.5, winch.tension / 30000)
      s.position.copy(v.b)
      s.rotation.set(Math.PI / 2, 0, 0)
    }
    const show = winch.selecting && !winch.attached
    markers.current.forEach((m, i) => {
      if (!m) return
      const t = show ? winch.targets[i] : undefined
      m.visible = !!t
      if (!t) return
      const on = winch.selected !== null && winch.selected.x === t.x && winch.selected.z === t.z
      m.material = on ? res.chosen : res.idle
      m.scale.setScalar(on ? 1.5 + Math.sin(clock.elapsedTime * 6) * 0.15 : 0.8)
      m.position.set(t.x, t.y + 2.2 + Math.sin(clock.elapsedTime * 3 + i) * 0.12, t.z)
      m.rotation.y = clock.elapsedTime * 1.5
    })
  })

  return (
    <>
      <mesh ref={cable} geometry={res.cableGeo} material={res.cableMat} visible={false} />
      <mesh ref={strap} geometry={res.strapGeo} material={res.strapMat} visible={false} />
      {Array.from({ length: MAX_TARGETS }, (_, i) => (
        <mesh key={i} ref={(m) => { markers.current[i] = m }} geometry={res.markerGeo} material={res.idle} visible={false} renderOrder={4} />
      ))}
    </>
  )
}
