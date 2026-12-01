import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from 'three'
import { lighting, weather } from '../game/runtime'

/** Colours shared with the lighting rig, written by it every frame. */
export const skyState = {
  sunDir: new Vector3(0, 1, 0),
  horizon: new Color('#bcd3e0'),
  zenith: new Color('#3f7fc4'),
  sunColor: new Color('#fff0da'),
}

/**
 * Art-directed sky: gradient from the fog colour at the horizon (so the land
 * dissolves into it) to the zenith, sun disc + halo, moon, and drifting
 * procedural clouds lit by the sun.
 */
export function SkyDome({ radius, octaves }: { radius: number; octaves: number }) {
  const mesh = useMemo(() => {
    const mat = new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
      uniforms: {
        uSun: { value: skyState.sunDir },
        uHorizon: { value: skyState.horizon },
        uZenith: { value: skyState.zenith },
        uSunColor: { value: skyState.sunColor },
        uTime: { value: 0 },
        uDay: { value: 1 },
        uCover: { value: 0.35 },
        uFlash: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSun; uniform vec3 uHorizon; uniform vec3 uZenith; uniform vec3 uSunColor;
        uniform float uTime; uniform float uDay; uniform float uCover; uniform float uFlash;
        varying vec3 vDir;
        float hash(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
        float vnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }
        float fbm(vec2 p) {
          float a = 0.5, s = 0.0;
          for (int i = 0; i < ${octaves}; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
          return s;
        }
        void main() {
          vec3 d = normalize(vDir);
          float up = max(d.y, 0.0);
          vec3 col = mix(uHorizon, uZenith, 1.0 - exp(-up * 3.6));
          float sd = max(dot(d, uSun), 0.0);
          float above = smoothstep(-0.12, 0.05, uSun.y);
          col += uSunColor * above * (pow(sd, 6.0) * 0.16 + pow(sd, 48.0) * 0.35) * (1.0 - uCover * 0.6);
          col += uSunColor * above * smoothstep(0.9994, 0.9998, sd) * 14.0 * (1.0 - smoothstep(0.55, 0.95, uCover));
          // moon
          vec3 md = normalize(vec3(0.35, 0.55, -0.4));
          float m = dot(d, md);
          col += vec3(0.75, 0.82, 1.0) * (1.0 - uDay) * (smoothstep(0.9990, 0.9994, m) * 1.6 + pow(max(m, 0.0), 220.0) * 0.18) * (1.0 - smoothstep(0.5, 0.9, uCover));
          // clouds on a flat layer
          if (d.y > 0.015) {
            vec2 cp = d.xz / (d.y + 0.16) * 1.25 + uTime * vec2(0.006, 0.003);
            float n = fbm(cp);
            float lo = mix(0.62, 0.12, uCover);
            float c = smoothstep(lo, lo + 0.28, n);
            float lit = clamp((n - fbm(cp + uSun.xz * 0.35)) * 2.2 + 0.55, 0.0, 1.0);
            vec3 shade = mix(uHorizon * 0.62 + uZenith * 0.12, uHorizon * 0.8 + uSunColor * (0.5 * above), lit);
            shade = mix(shade, uHorizon * 0.9, uCover * 0.55);
            col = mix(col, shade + pow(sd, 10.0) * uSunColor * 0.25 * above * (1.0 - c), c * smoothstep(0.015, 0.16, d.y) * 0.92);
          }
          col += vec3(0.55, 0.62, 0.8) * uFlash * 0.6;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
    const m = new Mesh(new SphereGeometry(radius, 32, 20), mat)
    m.frustumCulled = false
    m.renderOrder = -10
    m.matrixAutoUpdate = true
    return m
  }, [radius, octaves])

  useEffect(() => () => {
    mesh.geometry.dispose()
    ;(mesh.material as ShaderMaterial).dispose()
  }, [mesh])

  useFrame(({ camera }, dt) => {
    mesh.position.copy(camera.position)
    const u = (mesh.material as ShaderMaterial).uniforms
    u.uTime.value += dt
    u.uDay.value = lighting.daylight
    u.uCover.value = 0.3 + 0.68 * weather.overcast
    u.uFlash.value = weather.flash
  })
  return <primitive object={mesh} />
}

/** Static daylight dome used only to bake the reflection map. */
export function EnvDome() {
  const mesh = useMemo(() => {
    const mat = new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 sky = mix(vec3(0.85, 0.92, 1.0), vec3(0.22, 0.42, 0.75), smoothstep(0.0, 0.8, d.y));
          vec3 ground = mix(vec3(0.30, 0.27, 0.2), vec3(0.12, 0.13, 0.08), smoothstep(0.0, -0.6, d.y));
          vec3 c = mix(ground, sky, smoothstep(-0.04, 0.06, d.y));
          float s = max(dot(d, normalize(vec3(-0.42, 0.62, 0.66))), 0.0);
          c += vec3(1.0, 0.9, 0.7) * (pow(s, 300.0) * 12.0 + pow(s, 12.0) * 0.5);
          // dark tree line gives the paint something to reflect
          c *= 1.0 - 0.55 * smoothstep(0.02, 0.06, d.y) * (1.0 - smoothstep(0.08, 0.2, d.y + 0.05 * sin(atan(d.x, d.z) * 23.0)));
          gl_FragColor = vec4(c, 1.0);
        }`,
    })
    return new Mesh(new SphereGeometry(40, 24, 16), mat)
  }, [])
  return <primitive object={mesh} />
}
