import { ShaderChunk } from 'three'

/**
 * Global look of the game, patched into three's shader chunks once at start-up
 * so every material on every quality tier shares it at almost no cost:
 *
 *  - a filmic tone curve + colour grade (cool shadows, warm highlights). It
 *    works per channel, so saturated lamps (brake lights) stay red instead of
 *    bleaching to orange/white;
 *  - atmospheric fog mixed in linear light *before* tone mapping: distance fog,
 *    thicker haze low in the valley, and a glow when looking toward the sun.
 */
export const GRADE_GLSL = /* glsl */ `
vec3 rlGrade( vec3 c ) {
  c = max( c, vec3( 0.0 ) );
  c = clamp( ( c * ( 2.51 * c + 0.03 ) ) / ( c * ( 2.43 * c + 0.59 ) + 0.14 ), 0.0, 1.0 );
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c = mix( vec3( l ), c, 1.14 );
  c += vec3( - 0.006, 0.0, 0.02 ) * ( 1.0 - smoothstep( 0.0, 0.45, l ) ) * smoothstep( 0.0, 0.06, l );
  c *= mix( vec3( 1.0 ), vec3( 1.045, 1.005, 0.945 ), smoothstep( 0.3, 1.0, l ) );
  return clamp( c, 0.0, 1.0 );
}
`

let installed = false

export function installAtmosphere() {
  if (installed) return
  installed = true
  const chunks = ShaderChunk as unknown as Record<string, string>

  chunks.tonemapping_pars_fragment = chunks.tonemapping_pars_fragment.replace(
    'vec3 CustomToneMapping( vec3 color ) { return color; }',
    `${GRADE_GLSL}\nvec3 CustomToneMapping( vec3 color ) { return rlGrade( color * toneMappingExposure * 0.8 ); }`,
  )

  // fog is applied here (linear, pre tone mapping) instead of in fog_fragment
  chunks.fog_fragment = ''
  chunks.opaque_fragment += /* glsl */ `
#ifdef USE_FOG
{
  vec3 rlFogCol = fogColor;
  #ifdef TONE_MAPPING
    // when drawing to the screen three passes the fog colour already sRGB-encoded
    rlFogCol = mix( rlFogCol / 12.92, pow( ( rlFogCol + 0.055 ) / 1.055, vec3( 2.4 ) ), step( 0.04045, rlFogCol ) );
  #endif
  #ifdef FOG_EXP2
    float rlF = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float rlF = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  #if defined( LAMBERT ) || defined( STANDARD )
    vec3 rlRay = ( vec4( - vViewPosition, 0.0 ) * viewMatrix ).xyz;
    float rlLow = exp( - max( cameraPosition.y + rlRay.y + 14.0, 0.0 ) * 0.03 );
    float rlHaze = ( 1.0 - exp( - length( rlRay ) * 0.006 * rlLow ) ) * 0.7;
    rlF = 1.0 - ( 1.0 - rlF ) * ( 1.0 - rlHaze );
    #if NUM_DIR_LIGHTS > 0
      float rlSun = max( dot( normalize( - vViewPosition ), directionalLights[ 0 ].direction ), 0.0 );
      rlFogCol += directionalLights[ 0 ].color * ( pow( rlSun, 5.0 ) * 0.09 + pow( rlSun, 40.0 ) * 0.1 );
    #endif
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, rlFogCol, rlF );
}
#endif
`
}
