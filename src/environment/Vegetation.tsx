import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  Color, CylinderGeometry, DoubleSide, FrontSide, InstancedBufferAttribute, InstancedMesh, MeshLambertMaterial, Object3D,
  Quaternion, Vector3, type Texture,
} from 'three'
import type { GrassChunk, LogInstance, PropInstance, TreeInstance } from './worldGen'
import { createGrassTuftGeometry, createPebbleGeometry, createTwigGeometry } from './propGeometry'
import { TREE_SPECIES, createFernGeometry, getTreeGeometry, type TreeSpecies } from './treeGeometry'
import { useStaticColliders } from '../physics/useStaticColliders'
import { Surface } from './worldConfig'

const TREE_CHUNK = 80
const dummy = new Object3D()
const tmpColor = new Color()

function buildInstanced(
  geometry: InstancedMesh['geometry'],
  material: MeshLambertMaterial,
  items: { x: number; y: number; z: number; scale: number; rot: number }[],
  opts: { cast: boolean; receive: boolean; tint?: (i: number) => number },
) {
  const mesh = new InstancedMesh(geometry, material, Math.max(1, items.length))
  mesh.count = items.length
  items.forEach((t, i) => {
    dummy.position.set(t.x, t.y, t.z)
    dummy.rotation.set(0, t.rot, 0)
    dummy.scale.setScalar(t.scale)
    dummy.updateMatrix()
    mesh.setMatrixAt(i, dummy.matrix)
    if (opts.tint) mesh.setColorAt(i, tmpColor.setScalar(opts.tint(i)))
  })
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  mesh.castShadow = opts.cast
  mesh.receiveShadow = opts.receive
  mesh.matrixAutoUpdate = false
  mesh.computeBoundingSphere()
  return mesh
}

/** Foliage: soft volume normals on both faces + a gentle wind sway. */
function foliageMaterial(time: { value: number }, sway: number) {
  const mat = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
#ifdef USE_INSTANCING
  vec3 ip = instanceMatrix[3].xyz;
  float k = position.y * position.y * ${sway.toFixed(5)};
  transformed.x += (sin(uTime * 1.1 + ip.x * 0.13 + ip.z * 0.09) + 0.4 * sin(uTime * 2.9 + ip.z + position.y)) * k;
  transformed.z += sin(uTime * 0.9 + ip.z * 0.15 + position.x * 0.6) * k;
#endif`,
    )
    // keep the hand-set normals on back faces instead of flipping them dark
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\nnormal = normalize( vNormal );',
    )
  }
  mat.customProgramCacheKey = () => `foliage-${sway}`
  return mat
}

/**
 * Forest of conifers, broadleaf trees and dead snags. Instanced per 80 m chunk
 * and species; each chunk swaps between a detailed and a simple geometry by
 * distance. Trunks get physics colliders.
 */
export function Trees({ trees, shadows, lodDistance }: { trees: TreeInstance[]; shadows: boolean; lodDistance: number }) {
  const time = useRef({ value: 0 })
  const meshes = useMemo(() => {
    const mat = foliageMaterial(time.current, 0.0011)
    const chunks = new Map<string, TreeInstance[]>()
    for (const t of trees) {
      const key = `${Math.floor(t.x / TREE_CHUNK)},${Math.floor(t.z / TREE_CHUNK)}`
      const list = chunks.get(key)
      if (list) list.push(t)
      else chunks.set(key, [t])
    }
    const out: InstancedMesh[] = []
    for (const [key, list] of chunks) {
      const [cx, cz] = key.split(',').map((v) => (Number(v) + 0.5) * TREE_CHUNK)
      for (const species of TREE_SPECIES) {
        const items = list.filter((t) => t.species === species)
        if (!items.length) continue
        const m = buildInstanced(getTreeGeometry(species, false), mat, items, { cast: shadows, receive: true, tint: (i) => items[i].tint })
        m.userData = { cx, cz, species, near: false }
        out.push(m)
      }
    }
    return out
  }, [trees, shadows])

  useEffect(() => () => meshes.forEach((m) => m.dispose()), [meshes])

  const frame = useRef(0)
  useFrame(({ camera }, dt) => {
    time.current.value += dt
    if (frame.current++ % 10 !== 0) return
    for (const m of meshes) {
      const u = m.userData as { cx: number; cz: number; species: TreeSpecies; near: boolean }
      // distance to the nearest edge of the chunk, with hysteresis against flicker
      const dx = Math.max(0, Math.abs(camera.position.x - u.cx) - TREE_CHUNK / 2)
      const dz = Math.max(0, Math.abs(camera.position.z - u.cz) - TREE_CHUNK / 2)
      const d = Math.hypot(dx, dz)
      const near = d < lodDistance * (u.near ? 1.12 : 1)
      if (near !== u.near) {
        u.near = near
        m.geometry = getTreeGeometry(u.species, near, lodDistance >= 50)
      }
    }
  })

  useStaticColliders(
    (rapier) =>
      trees.map((t) => {
        const radius = (t.species === 1 ? 0.28 : 0.23) * t.scale
        return {
          desc: rapier.ColliderDesc.cylinder(1.6 * t.scale, radius).setTranslation(t.x, t.y + 1.6 * t.scale, t.z).setFriction(0.6),
          surface: Surface.Wood,
        }
      }),
    [trees],
  )

  return (
    <group>
      {meshes.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
    </group>
  )
}

/** Ferns and low shrubs. */
export function Bushes({ bushes }: { bushes: PropInstance[] }) {
  const time = useRef({ value: 0 })
  const mesh = useMemo(() => {
    const mat = foliageMaterial(time.current, 0.05)
    return buildInstanced(createFernGeometry(), mat, bushes, { cast: false, receive: true, tint: (i) => 0.8 + (i % 7) * 0.06 })
  }, [bushes])
  useFrame((_, dt) => {
    time.current.value += dt
  })
  useEffect(() => () => mesh.dispose(), [mesh])
  return <primitive object={mesh} />
}

/** Fallen logs across trails and in the forest – climbable step obstacles. */
export function Logs({ logs, bark, shadows }: { logs: LogInstance[]; bark: Texture; shadows: boolean }) {
  const mesh = useMemo(() => {
    const geo = new CylinderGeometry(1, 1, 1, 9, 1)
    const mat = new MeshLambertMaterial({ map: bark, color: '#b9a690' })
    const m = new InstancedMesh(geo, mat, Math.max(1, logs.length))
    m.count = logs.length
    const q = new Quaternion()
    const along = new Vector3()
    logs.forEach((l, i) => {
      along.set(Math.sin(l.yaw), 0, Math.cos(l.yaw))
      q.setFromUnitVectors(new Vector3(0, 1, 0), along)
      dummy.position.set(l.x, l.y, l.z)
      dummy.quaternion.copy(q)
      dummy.scale.set(l.radius, l.length, l.radius)
      dummy.updateMatrix()
      m.setMatrixAt(i, dummy.matrix)
    })
    m.instanceMatrix.needsUpdate = true
    m.castShadow = shadows
    m.receiveShadow = true
    m.computeBoundingSphere()
    return m
  }, [logs, bark, shadows])
  useEffect(() => () => mesh.dispose(), [mesh])

  useStaticColliders(
    (rapier) => {
      const q = new Quaternion()
      const along = new Vector3()
      return logs.map((l) => {
        along.set(Math.sin(l.yaw), 0, Math.cos(l.yaw))
        q.setFromUnitVectors(new Vector3(0, 1, 0), along)
        return {
          desc: rapier.ColliderDesc.cylinder(l.length / 2, l.radius).setTranslation(l.x, l.y, l.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setFriction(0.7),
          surface: Surface.Wood,
        }
      })
    },
    [logs],
  )
  return <primitive object={mesh} />
}

/**
 * Small ground cover (grass, loose stones, twigs) in spatial chunks: whole
 * chunks beyond the draw distance are hidden and instances shrink smoothly to
 * nothing as they approach it, so nothing pops. Grass sways in the wind.
 */
export function Scatter({ chunks, drawDistance, kind }: { chunks: GrassChunk[]; drawDistance: number; kind: 'grass' | 'pebble' | 'twig' }) {
  const uniforms = useRef({ uTime: { value: 0 }, uFade: { value: new Vector3(drawDistance * 0.6, drawDistance, 0) } })
  const { meshes, material } = useMemo(() => {
    const geometry = kind === 'grass' ? createGrassTuftGeometry() : kind === 'pebble' ? createPebbleGeometry() : createTwigGeometry()
    const material = new MeshLambertMaterial({ vertexColors: true, side: kind === 'grass' ? DoubleSide : FrontSide, color: kind === 'grass' ? '#ffffff' : kind === 'pebble' ? '#8f877b' : '#5b4634' })
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uniforms.current.uTime
      shader.uniforms.uFade = uniforms.current.uFade
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform vec3 uFade;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
#ifdef USE_INSTANCING
  vec3 ip = instanceMatrix[3].xyz;
  float fade = 1.0 - smoothstep(uFade.x, uFade.y, distance(ip.xz, cameraPosition.xz));
  transformed *= fade;
  ${kind === 'grass' ? `float sway = sin(uTime * 1.6 + ip.x * 0.21 + ip.z * 0.17) + 0.5 * sin(uTime * 2.7 + ip.x * 0.5);
  transformed.x += sway * 0.07 * position.y * fade;
  transformed.z += sway * 0.04 * position.y * fade;` : ''}
#endif`,
        )
      // large soft colour patches so fields never look uniform
      shader.vertexShader = shader.vertexShader.replace(
        '#include <color_vertex>',
        `#include <color_vertex>
#ifdef USE_INSTANCING
  vec3 cp = instanceMatrix[3].xyz;
  float patchN = sin(cp.x * 0.11) * sin(cp.z * 0.13 + 1.7) + 0.5 * sin(cp.x * 0.31 + cp.z * 0.27);
  vColor.rgb *= ${kind === 'grass' ? 'mix(vec3(0.78, 0.92, 0.72), vec3(1.18, 1.04, 0.72), smoothstep(-0.8, 0.9, patchN))' : 'vec3(0.85 + 0.2 * fract(cp.x * 7.3 + cp.z * 3.1))'};
#endif`,
      )
      if (kind === 'grass')
        shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize( vNormal );')
    }
    material.customProgramCacheKey = () => `scatter-${kind}`
    const meshes = chunks.map((c) => {
      const m = new InstancedMesh(geometry, material, c.count)
      m.instanceMatrix = new InstancedBufferAttribute(c.matrices, 16)
      m.receiveShadow = true
      m.castShadow = false
      m.matrixAutoUpdate = false
      m.computeBoundingSphere()
      m.userData.center = [c.cx, c.cz]
      return m
    })
    return { meshes, material }
  }, [chunks, kind])

  useEffect(
    () => () => {
      meshes.forEach((m) => m.dispose())
      material.dispose()
    },
    [meshes, material],
  )

  const frame = useRef(0)
  useFrame((state, dt) => {
    uniforms.current.uTime.value += dt
    uniforms.current.uFade.value.set(drawDistance * 0.6, drawDistance, 0)
    if (frame.current++ % 8 !== 0) return
    const cam = state.camera.position
    const lim = (drawDistance + 46) ** 2
    for (const m of meshes) {
      const [cx, cz] = m.userData.center as [number, number]
      m.visible = (cam.x - cx) ** 2 + (cam.z - cz) ** 2 < lim
    }
  })

  return (
    <group>
      {meshes.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
    </group>
  )
}
