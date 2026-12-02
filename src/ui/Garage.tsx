import { Component, Suspense, useLayoutEffect, useMemo, type ReactNode } from 'react'
import { Canvas } from '@react-three/fiber'
import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei'
import { CustomToneMapping } from 'three'
import { buildTruck, createWheelGeometries } from '../vehicle/truckGeometry'
import { applyLook, materialFor, truckMaterials as M } from '../vehicle/materials'
import type { TruckSpec } from '../vehicle/trucks'

const ANCHOR_Y = 0.05

/** The real in-game truck model, parked. */
function ParkedTruck({ spec }: { spec: TruckSpec }) {
  const visual = useMemo(() => buildTruck(spec), [spec])
  const wheel = useMemo(() => createWheelGeometries(spec.wheelRadius, spec.wheelWidth, spec.tyre), [spec])
  useLayoutEffect(() => applyLook(spec.look), [spec])
  const hubY = ANCHOR_Y - spec.restLength * 0.62
  const hx = spec.track / 2
  return (
    <group position={[0, spec.wheelRadius - hubY, 0]}>
      {visual.parts.map(({ mat, geometry }) => (
        <mesh key={mat} geometry={geometry} material={materialFor(mat, spec.paint, spec.trim)} />
      ))}
      {[spec.frontAxle, spec.rearAxle].map((z) => (
        <group key={z}>
          <mesh position={[0, hubY, z]} rotation={[0, 0, Math.PI / 2]} material={M.frame}>
            <cylinderGeometry args={[0.06, 0.06, spec.track, 10]} />
          </mesh>
          {[1, -1].map((s) => (
            <group key={s} position={[s * hx, hubY, z]} rotation={[0, s > 0 ? 0 : Math.PI, 0]}>
              <mesh geometry={wheel.tire} material={M.tire} />
              <mesh geometry={wheel.rim} material={M.rim} />
              <mesh geometry={wheel.accent} material={M.rimAccent} />
            </group>
          ))}
        </group>
      ))}
    </group>
  )
}

/** Keeps the menus usable if WebGL is unavailable. */
class Fallback extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

/** Turntable showing a truck. Drag to spin it. Transparent, so any artwork can sit behind it. */
export function Garage({ spec, fallback = null }: { spec: TruckSpec; fallback?: ReactNode }) {
  return (
    <Fallback fallback={fallback}>
      <div className="garage">
        <Canvas
          dpr={[1, 1.75]}
          gl={{ antialias: true, alpha: true, toneMapping: CustomToneMapping, powerPreference: 'high-performance' }}
          camera={{ position: [6.2, 2.6, 8.8], fov: 32, near: 0.1, far: 60 }}
        >
          <Suspense fallback={null}>
            <hemisphereLight args={['#cfe0ff', '#3a2f24', 0.7]} />
            <directionalLight position={[5, 7, 4]} intensity={2.4} color="#ffe2b8" />
            <spotLight position={[-6, 4, -5]} intensity={140} angle={0.6} penumbra={1} color="#7fb0ff" />
            <pointLight position={[0, 1.2, 6]} intensity={14} color="#ffb56a" />
            <group>
              <ParkedTruck key={`truck-${spec.id}`} spec={spec} />
              {/* turntable */}
              <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.012, 0]}>
                <circleGeometry args={[3.5, 72]} />
                <meshStandardMaterial color="#1a1e21" roughness={0.35} metalness={0.6} transparent opacity={0.82} />
              </mesh>
              <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.006, 0]}>
                <ringGeometry args={[3.42, 3.5, 96]} />
                <meshBasicMaterial color="#f0a63a" />
              </mesh>
              <ContactShadows key={`shadow-${spec.id}-${spec.wheelRadius}`} position={[0, 0.004, 0]} opacity={0.75} scale={9} blur={2.2} far={2.4} resolution={512} frames={1} />
            </group>
            <Environment resolution={128} frames={1}>
              <Lightformer intensity={2.4} position={[0, 5, 2]} scale={[9, 3, 1]} color="#ffffff" rotation={[Math.PI / 2, 0, 0]} />
              <Lightformer intensity={1.6} position={[6, 2, 1]} scale={[2, 5, 1]} color="#ffd9a6" rotation={[0, -Math.PI / 2, 0]} />
              <Lightformer intensity={1.6} position={[-6, 2, -1]} scale={[2, 5, 1]} color="#8fb8ff" rotation={[0, Math.PI / 2, 0]} />
            </Environment>
            <OrbitControls
              target={[0, 0.85, 0]} autoRotate autoRotateSpeed={0.9} enableZoom={false} enablePan={false}
              minPolarAngle={1.1} maxPolarAngle={1.5}
            />
          </Suspense>
        </Canvas>
      </div>
    </Fallback>
  )
}
