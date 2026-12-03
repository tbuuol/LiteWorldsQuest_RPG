// The mood of the picture, in three parts that work together:
//   haze    the air near the ground is not clear: what stands low and far (trunks, the valley floor) pales into the
//           haze, crowns and peaks stay clear; a little mist around sunrise and sunset;
//   grade   the look pass (grade.js) follows the time of day: warm and rich when the sun is low, cool at night,
//           duller under clouds;
//   dapple  the forest floor lies in the crowns' shade, with flecks of sun that drift; also where the real shadows
//           do not reach (far away, and on the quality levels without leaf shadows).
// ?mood=0 is the picture as it was, 1 a lighter hand, 2 the default (the owner's choice); the address chooses, once, at load.

import * as THREE from 'three';

const SETS = [
  { haze: 0, mist: 0, grade: 0, dapple: 0 },
  { haze: 0.6, mist: 0.5, grade: 1, dapple: 0.75 },
  { haze: 1.2, mist: 1, grade: 1.6, dapple: 1 },
];
const asked = Number(new URLSearchParams(location.search).get('mood') ?? 2);
const id = Number.isInteger(asked) && asked >= 0 && asked < SETS.length ? asked : 2;
export const MOOD = Object.freeze({ id, ...SETS[id] });

// The haze: three.js's own fog, changed before any material is compiled. vFogY is how far above the eye a point
// lies; the haze is thickest from the feet down and thins out upwards (a third left 14 m up). It grows with the
// distance, and with the fog the weather and the height set (fogDensity).
if (MOOD.haze > 0) {
  const C = THREE.ShaderChunk, mix = '\tgl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );';
  if (C.fog_fragment.includes(mix) && C.fog_vertex.includes('vFogDepth = - mvPosition.z;')) {
    C.fog_pars_vertex = C.fog_pars_vertex.replace('varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying float vFogY;');
    C.fog_pars_fragment = C.fog_pars_fragment.replace('varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying float vFogY;');
    C.fog_vertex = C.fog_vertex.replace('vFogDepth = - mvPosition.z;', 'vFogDepth = - mvPosition.z;\n\tvFogY = dot( viewMatrix[ 1 ].xyz, mvPosition.xyz );');
    C.fog_fragment = C.fog_fragment.replace(mix, `\t#ifdef FOG_EXP2
\t{
\t\tfloat fogLow = exp( - max( vFogY + 1.5, 0.0 ) / 14.0 );
\t\tfloat fogHaze = 1.0 - exp( - vFogDepth * fogLow * ${(MOOD.haze * 2.7).toFixed(3)} * min( fogDensity, 0.002 ) );
\t\tfogFactor = 1.0 - ( 1.0 - fogFactor ) * ( 1.0 - 0.75 * fogHaze );
\t}
\t#endif
` + mix);
  } else console.warn('mood: the fog of this three.js is not the one known; no haze');
}

// The crowns' shade on the ground. tCanopy: how much crown stands over each 2 m of the world (flora.js makes it from
// the trees); the ground and the grass read it where the sun's ray to them passes the crowns (uSunOff).
export const canopyU = {
  tCanopy: { value: null }, uCanExt: { value: new THREE.Vector4(0, 0, 1, 1) }, uSunOff: { value: new THREE.Vector2() },
  uFleck: { value: new THREE.Vector2() }, uCanSun: { value: 0 }, uLeafShadow: { value: 0 },
};
// canopyLight(world position, k): how much light reaches the spot, 1 in the open. k: how much the crowns' shade
// counts there (0 where real leaf shadows fall already).
// crownOver(world xz): how much crown stands right over the spot, 0 in the open .. 1 under a closed crown. The forest
// floor is made of it (ground.js: litter and moss for grass; grass.js: fewer blades), whatever the mood.
export const crownGLSL = `
  uniform sampler2D tCanopy; uniform vec4 uCanExt;
  float crownOver(vec2 xz) { return min(texture2D(tCanopy, (xz - uCanExt.xy) / uCanExt.zw).r, 1.0); }
  // how much of the crowns over the spot is pine (0 .. 1)
  float crownPine(vec2 xz) { vec2 c = texture2D(tCanopy, (xz - uCanExt.xy) / uCanExt.zw).rg; return clamp(c.g / max(c.r, 0.02), 0.0, 1.0); }`;
export const canopyGLSL = crownGLSL + (MOOD.dapple > 0 ? `
  uniform vec2 uSunOff, uFleck; uniform float uCanSun, uLeafShadow;
  float canHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float canNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(canHash(i), canHash(i + vec2(1.0, 0.0)), f.x), mix(canHash(i + vec2(0.0, 1.0)), canHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float canopyLight(vec3 wp, float k) {
    float can = texture2D(tCanopy, (wp.xz + uSunOff - uCanExt.xy) / uCanExt.zw).r * k;
    if (can <= 0.004) return 1.0;
    // flecks of sun between the leaves, a metre or two across, drifting
    float n = canNoise(wp.xz * 0.55 + uFleck) * 0.65 + canNoise(wp.xz * 1.7 - uFleck * 1.6) * 0.35;
    float fleck = smoothstep(0.50, 0.72, n);
    // without the sun the crowns only take some of the sky; with it: shade, and the flecks
    float lit = mix(0.82, 0.40 + 0.80 * fleck, uCanSun);
    return mix(1.0, lit, min(can, 1.0) * ${MOOD.dapple.toFixed(2)});
  }` : `
  uniform float uLeafShadow;
  float canopyLight(vec3 wp, float k) { return 1.0; }`);

/** the map of the crowns (a red texture over the world's extent [x0, z0, x1, z1]) */
export function setCanopy(texture, ext) {
  canopyU.tCanopy.value = texture;
  canopyU.uCanExt.value.set(ext[0], ext[1], ext[2] - ext[0], ext[3] - ext[1]);
}

/** each frame: where the light comes from (a unit vector towards it), how high the sun stands (degrees), how much
 *  of the sky the clouds cover (0..1), the time in seconds */
export function moodFrame(lightDir, sunAlt, cover, t) {
  // the ray to the sun passes the crowns (about 7 m up) this far from the spot
  const k = 7 / Math.max(lightDir.y, 0.3);
  canopyU.uSunOff.value.set(lightDir.x * k, lightDir.z * k);
  canopyU.uCanSun.value = THREE.MathUtils.smoothstep(sunAlt, 1, 10) * (1 - 0.85 * cover);
  canopyU.uFleck.value.set((t * 0.035) % 1000, (t * 0.021) % 1000);
}

/** the mist of the morning and the evening: how much thicker the fog is with the sun at this height */
export function mistAt(sunAlt) {
  return 1 + MOOD.mist * 0.9 * THREE.MathUtils.smoothstep(sunAlt, -6, 1) * (1 - THREE.MathUtils.smoothstep(sunAlt, 5, 16));
}
