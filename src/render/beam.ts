import { AdditiveBlending, Color, ShaderMaterial, Vector3, type Camera, type Object3D } from 'three'

/**
 * Light beam over the next checkpoint. Mountains far away cannot hide
 * it, but everything close to the camera still does (the truck, the trail
 * under it, rocks, trees): in the vertex shader every point of the beam is
 * slid along its view ray to no further than `uNear` metres, so the normal
 * depth test only lets nearer things cover it. Sliding along the view ray
 * keeps the beam exactly where it is on screen.
 */
export function makeBeamMaterial(color: string, opacity: number) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { uColor: { value: new Color(color) }, uOpacity: { value: opacity }, uNear: { value: 30 } },
    vertexShader: /* glsl */ `
      uniform float uNear;
      varying float vUp;
      void main() {
        vUp = uv.y;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float d = -mv.z;
        if (d > uNear) mv.xyz *= uNear / d;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vUp;
      void main() {
        gl_FragColor = vec4(uColor, uOpacity * (1.0 - vUp * 0.75));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
}

/** Everything nearer than the truck plus a margin may cover the beam; anything beyond may not. */
export function updateBeamNear(mat: ShaderMaterial, camera: Camera, truck: Object3D | null) {
  const d = truck ? camera.position.distanceTo(truck.getWorldPosition(_p)) : 10
  mat.uniforms.uNear.value = Math.max(20, d + 14)
}

const _p = new Vector3()
