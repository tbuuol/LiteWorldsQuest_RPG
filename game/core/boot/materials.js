// The core's materials (prototype: static, foliage, terrain, impostor, sky). All are the engine's PBR material with one
// plug-in that adds what the game needs: the dithered LOD crossfade, wind, light through leaves, tree impostors and
// the ground mix. A model's material name `<kind>:<set>` picks kind and texture set.
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';

const DEFINES = { LWQ_FADE: false, LWQ_WIND: false, LWQ_LEAF: false, LWQ_IMPOSTOR: false, LWQ_GROUND: false, LWQ_A2C: false };

const VERTEX_DEFS = `
#ifdef LWQ_WIND
attribute vec4 lwqWind;
#endif
#ifdef LWQ_GROUND
attribute float lwqMix;
varying float vLwqMix;
#endif
#if defined(LWQ_FADE) || defined(LWQ_IMPOSTOR)
varying float vLwqDist;
#endif
#ifdef LWQ_IMPOSTOR
varying vec2 vLwqQuad;
varying vec2 vLwqGrid;
varying vec3 vLwqR0;
varying vec3 vLwqR2;
#endif
`;

// After the engine made worldPos. finalWorld is the instance's matrix: its last column is where the object stands.
const VERTEX_WORLD = `
#if defined(LWQ_FADE) || defined(LWQ_WIND) || defined(LWQ_IMPOSTOR)
vec3 lwqO = finalWorld[3].xyz;
#endif
#ifdef LWQ_WIND
{
  float ph = lwqO.x * 0.13 + lwqO.z * 0.17 + lwqWind.b * 6.2832;
  float t = lwqWindU.w;
  float h = max(worldPos.y - lwqO.y, 0.0);
  float sway = 0.55 + 0.45 * sin(t * 0.83 + ph) + 0.22 * sin(t * 2.07 + ph * 1.7);
  vec3 off = vec3(lwqWindU.x, 0.0, lwqWindU.y) * (lwqWindU.z * (0.00045 * h * h + lwqWind.r * 0.16) * sway);
  float fl = lwqWind.g * lwqWindU.z * 0.035;
  off += vec3(sin(t * 5.3 + worldPos.x * 2.1 + ph), sin(t * 6.1 + worldPos.z * 2.3 + ph), cos(t * 4.7 + worldPos.x * 1.7)) * fl;
  worldPos.xyz += off;
  vPositionW = worldPos.xyz;
}
#endif
#ifdef LWQ_IMPOSTOR
{
  float s = length(finalWorld[0].xyz);
  mat3 R = mat3(finalWorld[0].xyz / s, finalWorld[1].xyz / s, finalWorld[2].xyz / s);
  vec3 c = lwqO + R * (lwqImp.xyz * s);
  vec3 toCam = normalize(vEyePosition.xyz - c);
  vec3 l = toCam * R;
  vec3 hd = vec3(l.x, -l.z, max(l.y, 0.0));
  hd /= (abs(hd.x) + abs(hd.y) + hd.z + 0.00001);
  vec2 g = vec2(hd.x + hd.y, hd.x - hd.y) * 0.5 + 0.5;
  vLwqGrid = clamp(g, 0.0, 1.0) * (lwqImp2.x - 1.001);
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
  vec3 up = cross(toCam, right);
  worldPos.xyz = c + (right * position.x + up * position.y) * (lwqImp.w * s);
  vPositionW = worldPos.xyz;
  vNormalW = toCam;
  vLwqQuad = vec2(position.x, -position.y) * 0.5 + 0.5;
  vLwqR0 = R[0];
  vLwqR2 = R[2];
}
#endif
#if defined(LWQ_FADE) || defined(LWQ_IMPOSTOR)
vLwqDist = distance(vEyePosition.xyz, lwqO);
#endif
#ifdef LWQ_GROUND
vLwqMix = lwqMix;
#endif
`;

const FRAGMENT_DEFS = `
#if defined(LWQ_FADE) || defined(LWQ_IMPOSTOR)
varying float vLwqDist;
float lwqNoise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
#endif
#ifdef LWQ_IMPOSTOR
varying vec2 vLwqQuad;
varying vec2 vLwqGrid;
varying vec3 vLwqR0;
varying vec3 vLwqR2;
uniform sampler2D lwqImpColor;
uniform sampler2D lwqImpNormal;
#endif
#ifdef LWQ_GROUND
varying float vLwqMix;
uniform sampler2D lwqGround2;
#endif
`;

// The crossfade: between two LODs every pixel belongs to exactly one of them (the same noise, opposite tests).
const FRAGMENT_BEGIN = `
#if defined(LWQ_FADE) || defined(LWQ_IMPOSTOR)
{
  float lwqN = lwqNoise(gl_FragCoord.xy);
  if (lwqFade.y > 0.0 && lwqN >= clamp((vLwqDist - lwqFade.x) / (lwqFade.y - lwqFade.x), 0.0, 1.0)) discard;
  if (lwqN < clamp((vLwqDist - lwqFade.z) / (lwqFade.w - lwqFade.z), 0.0, 1.0)) discard;
}
#endif
`;

const FRAGMENT_ALPHA = `
#ifdef LWQ_IMPOSTOR
{
  vec2 gf = fract(vLwqGrid);
  vec2 gb = floor(vLwqGrid);
  float n2 = lwqNoise(gl_FragCoord.xy + vec2(17.0, 43.0));
  vec2 fr;
  if (gf.x + gf.y < 1.0) {
    fr = n2 < gf.x ? vec2(1.0, 0.0) : (n2 < gf.x + gf.y ? vec2(0.0, 1.0) : vec2(0.0));
  } else {
    float w = gf.x + gf.y - 1.0;
    fr = n2 < w ? vec2(1.0) : (n2 < w + 1.0 - gf.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
  }
  vec2 iuv = (gb + fr + clamp(vLwqQuad, 0.004, 0.996)) / lwqImp2.x;
  vec4 ic = texture2D(lwqImpColor, iuv);
  if (ic.a < 0.5) discard;
  surfaceAlbedo = lwqImp2.y > 0.5 ? toLinearSpace(ic.rgb) : ic.rgb;
  vec3 inm = texture2D(lwqImpNormal, iuv).xyz * 2.0 - 1.0;
  normalW = normalize(vLwqR0 * inm.x + vec3(0.0, 1.0, 0.0) * inm.y + vLwqR2 * inm.z);
}
#endif
#ifdef LWQ_GROUND
{
  vec3 g2 = texture2D(lwqGround2, vAlbedoUV * lwqImp.x).rgb;
  surfaceAlbedo = mix(surfaceAlbedo, lwqImp2.y > 0.5 ? toLinearSpace(g2) : g2, vLwqMix);
}
#endif
#ifdef LWQ_A2C
alpha = clamp((alpha - 0.4) / max(fwidth(alpha), 0.0001) + 0.5, 0.0, 1.0);
#endif
`;

const FRAGMENT_FINAL = `
#ifdef LWQ_LEAF
finalDiffuse += surfaceAlbedo * lwqSun.rgb * (0.55 * pow(max(dot(viewDirectionW, lwqSunDir.xyz), 0.0), 3.0) + 0.06);
#endif
`;

const UNIFORMS = [['lwqFade', 4], ['lwqWindU', 4], ['lwqSun', 4], ['lwqSunDir', 4], ['lwqImp', 4], ['lwqImp2', 4]];

class LwqPlugin extends MaterialPluginBase {
  constructor(material, env, opts) {
    super(material, 'Lwq', 200, { ...DEFINES });
    this.env = env; this.o = opts;
    this.fade = [0, 0, 1e9, 2e9];              // fade in from..to, fade out from..to (metres from the camera)
    this.imp = [0, 0, 0, 0]; this.imp2 = [0, 0, 0, 0];
    this.tex = {};
    this._enable(true);
  }
  getClassName() { return 'LwqPlugin'; }
  prepareDefines(d) {
    const o = this.o;
    d.LWQ_FADE = !!o.fade; d.LWQ_WIND = !!o.wind; d.LWQ_LEAF = !!o.leaf; d.LWQ_IMPOSTOR = !!o.impostor;
    d.LWQ_GROUND = !!o.ground; d.LWQ_A2C = !!o.a2c;
  }
  getAttributes(attrs) {
    if (this.o.wind) attrs.push('lwqWind');
    if (this.o.ground) attrs.push('lwqMix');
  }
  getSamplers(s) {
    if (this.o.impostor) s.push('lwqImpColor', 'lwqImpNormal');
    if (this.o.ground) s.push('lwqGround2');
  }
  getUniforms() {
    const decl = UNIFORMS.map(([n]) => `uniform vec4 ${n};`).join('\n');
    return { ubo: UNIFORMS.map(([name, size]) => ({ name, size, type: 'vec4' })), vertex: decl, fragment: decl };
  }
  isReadyForSubMesh() {
    return Object.values(this.tex).every((t) => t.isReady());
  }
  getActiveTextures(list) { for (const t of Object.values(this.tex)) list.push(t); }
  hasTexture(t) { return Object.values(this.tex).includes(t); }
  bindForSubMesh(ubo) {
    const e = this.env, f = this.fade;
    ubo.updateFloat4('lwqFade', f[0], f[1], f[2], f[3]);
    ubo.updateFloat4('lwqWindU', e.wind.x, e.wind.z, e.wind.strength, e.time);
    ubo.updateFloat4('lwqSun', e.sun.r, e.sun.g, e.sun.b, 0);
    ubo.updateFloat4('lwqSunDir', e.sunDir.x, e.sunDir.y, e.sunDir.z, 0);
    ubo.updateFloat4('lwqImp', this.imp[0], this.imp[1], this.imp[2], this.imp[3]);
    ubo.updateFloat4('lwqImp2', this.imp2[0], this.imp2[1], this.imp2[2], this.imp2[3]);
    for (const k of Object.keys(this.tex)) ubo.setTexture(k, this.tex[k]);
  }
  getCustomCode(type) {
    return type === 'vertex'
      ? { CUSTOM_VERTEX_DEFINITIONS: VERTEX_DEFS, CUSTOM_VERTEX_UPDATE_WORLDPOS: VERTEX_WORLD }
      : { CUSTOM_FRAGMENT_DEFINITIONS: FRAGMENT_DEFS, CUSTOM_FRAGMENT_MAIN_BEGIN: FRAGMENT_BEGIN,
          CUSTOM_FRAGMENT_UPDATE_ALPHA: FRAGMENT_ALPHA, CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: FRAGMENT_FINAL };
  }
}

export function createMaterials(scene, engine, quality, env, assets) {
  const textures = new Map();
  const a2c = quality.aa === 'msaa4';

  /** A baked texture in the pack of the player's quality. colour = sRGB data. */
  function texture(name, colour) {
    const key = name + (colour ? ':c' : ':d');
    if (textures.has(key)) return textures.get(key);
    const t = new Texture(assets.url(name), scene, { noMipmap: false, invertY: false, samplingMode: Texture.TRILINEAR_SAMPLINGMODE, useSRGBBuffer: colour });
    t.anisotropicFilteringLevel = quality.aniso;
    textures.set(key, t);
    return t;
  }
  const setTex = (set, kind) => texture(`tex/${set}/${kind}.${quality.texturePack}.ktx2`, kind === 'color');

  function base(name) {
    const m = new PBRMaterial(name, scene);
    m.metallic = 0; m.roughness = 0.85;
    m.invertNormalMapX = false; m.invertNormalMapY = true;      // baked normals: OpenGL style, right-handed scene
    m.maxSimultaneousLights = 2; m.sideOrientation = 1;        // counter-clockwise fronts, as glTF
    m.environmentIntensity = 0.0;
    m.specularIntensity = 0.5;
    return m;
  }
  function surface(m, set) {
    m.albedoTexture = setTex(set, 'color');
    if (quality.normalMaps) {
      m.bumpTexture = setTex(set, 'normal');
      m.metallicTexture = setTex(set, 'orm');
      m.metallic = 1; m.roughness = 1;
      m.useRoughnessFromMetallicTextureAlpha = false; m.useRoughnessFromMetallicTextureGreen = true;
      m.useMetallnessFromMetallicTextureBlue = true; m.useAmbientOcclusionFromMetallicTextureRed = true;
    }
  }
  const gamma = (t) => (t.gammaSpace ? 1 : 0);

  return {
    texture,
    /** The material for one mesh of a model: `name` is `<kind>:<set>`. Each mesh gets its own (its own fade). */
    forModel(name, { wind = false } = {}) {
      const [kind, set] = name.split(':');
      const m = base(name);
      surface(m, set);
      const leaf = kind === 'foliage';
      if (leaf) {
        m.albedoTexture.hasAlpha = true; m.useAlphaFromAlbedoTexture = true;
        m.transparencyMode = 1; m.alphaCutOff = a2c ? 0.3 : 0.45;       // alpha test; with MSAA the edge goes through coverage
        m.backFaceCulling = false; m.twoSidedLighting = false;         // cards carry the crown's soft normals
        m.specularIntensity = 0.25;
        if (quality.shadows > 0) {                                     // the shadow pass tests against the thinned picture
          const thin = texture(`tex/${set}/shadow.ktx2`, true);
          thin.hasAlpha = true; thin.anisotropicFilteringLevel = 1;
          m.getAlphaTestTexture = () => thin;
        }
        if (a2c) {
          m.onBindObservable.add(() => engine.setAlphaToCoverage(true));
          m.onUnBindObservable.add(() => engine.setAlphaToCoverage(false));
        }
      } else {
        m.backFaceCulling = true;
      }
      m.lwq = new LwqPlugin(m, env, { fade: true, wind, leaf: leaf && quality.leafLight, a2c: leaf && a2c });
      return m;
    },
    impostor(meta) {
      const m = base('impostor');
      const tex = meta.textures[quality.texturePack];
      m.backFaceCulling = false; m.roughness = 0.85; m.specularIntensity = 0.25;
      const p = m.lwq = new LwqPlugin(m, env, { impostor: true, leaf: quality.leafLight });
      p.tex.lwqImpColor = texture(tex.color, true); p.tex.lwqImpNormal = texture(tex.normal, false);
      for (const t of Object.values(p.tex)) { t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE; t.anisotropicFilteringLevel = 1; }
      // hero space (Z up) -> game space (Y up)
      p.imp = [meta.centre[0], meta.centre[2], -meta.centre[1], meta.radius];
      p.imp2 = [meta.frames, 0, 0, 0];
      m.onBindObservable.add(() => { p.imp2[1] = gamma(p.tex.lwqImpColor); });
      return m;
    },
    ground(sets, tiles) {
      const m = base('terrain');
      surface(m, sets[0]);
      m.specularIntensity = 0.3;
      const p = m.lwq = new LwqPlugin(m, env, { ground: true });
      p.tex.lwqGround2 = setTex(sets[1], 'color');
      p.imp = [tiles[0] / tiles[1], 0, 0, 0];
      m.onBindObservable.add(() => { p.imp2[1] = gamma(p.tex.lwqGround2); });
      return m;
    },
    sky() {
      const m = new PBRMaterial('sky', scene);
      m.unlit = true; m.backFaceCulling = false; m.disableDepthWrite = true; m.fogEnabled = false;
      m.albedoColor = new Color3(1, 1, 1);
      return m;
    },
    ready: () => Promise.all([...textures.values()].map((t) => new Promise((res) => (t.isReady() ? res() : t.onLoadObservable.addOnce(res))))),
  };
}
