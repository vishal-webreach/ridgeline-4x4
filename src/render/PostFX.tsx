import { useMemo } from 'react'
import { Bloom, EffectComposer, N8AO, SMAA, Vignette } from '@react-three/postprocessing'
import { BlendFunction, Effect } from 'postprocessing'
import { HalfFloatType, Uniform, type WebGLRenderer } from 'three'
import { GRADE_GLSL } from './atmosphere'

/** Final tone curve + grade; identical to the one other tiers apply in-material. */
class GradeEffect extends Effect {
  constructor() {
    super(
      'RidgelineGrade',
      `uniform float exposure;
${GRADE_GLSL}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  outputColor = vec4(rlGrade(inputColor.rgb * exposure * 0.8), inputColor.a);
}`,
      { blendFunction: BlendFunction.NORMAL, uniforms: new Map([['exposure', new Uniform(1)]]) },
    )
  }

  update(renderer: WebGLRenderer) {
    this.uniforms.get('exposure')!.value = renderer.toneMappingExposure
  }
}

/** High: bloom, vignette and the colour grade. Extreme adds ambient occlusion. */
export function PostFX({ ultra }: { ultra: boolean }) {
  const grade = useMemo(() => new GradeEffect(), [])
  const bloom = <Bloom key="bloom" mipmapBlur luminanceThreshold={1.15} luminanceSmoothing={0.3} intensity={0.55} radius={0.72} levels={ultra ? 7 : 5} />
  const finish = [<primitive key="grade" object={grade} />, <Vignette key="vignette" eskil={false} offset={0.22} darkness={0.4} />, <SMAA key="smaa" />]
  return ultra ? (
    <EffectComposer multisampling={0} frameBufferType={HalfFloatType} enableNormalPass={false}>
      <N8AO aoRadius={1.6} distanceFalloff={1} intensity={2.6} quality="medium" color="#0a0d18" />
      {bloom}
      {finish}
    </EffectComposer>
  ) : (
    <EffectComposer multisampling={0} frameBufferType={HalfFloatType} enableNormalPass={false}>
      {bloom}
      {finish}
    </EffectComposer>
  )
}
