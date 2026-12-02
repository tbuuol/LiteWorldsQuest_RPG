// The engine and the frame: Babylon.js on WebGL2, a right-handed world with Y up (as the baked models), one sun with
// cascaded shadows, sky light, fog, and the picture chain of the chosen quality. Quality is fixed for the page's life.
import { Engine } from '@babylonjs/core/Engines/engine.js';
import '@babylonjs/core/Engines/Extensions/engine.alphaToCoverage.js';
import { Scene } from '@babylonjs/core/scene.js';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
import { CascadedShadowGenerator } from '@babylonjs/core/Lights/Shadows/cascadedShadowGenerator.js';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline.js';
import { SSAO2RenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/ssao2RenderingPipeline.js';
import { FxaaPostProcess } from '@babylonjs/core/PostProcesses/fxaaPostProcess.js';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { KhronosTextureContainer2 } from '@babylonjs/core/Misc/khronosTextureContainer2.js';

export const FOV = 1.0472;                                  // 60 degrees, vertical

export function createEngine(canvas, quality, assets) {
  const pipeline = quality.ao || quality.bloom;        // these need the picture in a texture first
  const engine = new Engine(canvas, quality.aa === 'msaa4' && !pipeline, {
    powerPreference: 'high-performance', stencil: false, alpha: false, preserveDrawingBuffer: false,
    premultipliedAlpha: false, doNotHandleContextLost: true, audioEngine: false,
  }, false);
  if (engine.webGLVersion < 2) throw new Error('WebGL2 fehlt');
  const dpr = Math.min(window.devicePixelRatio || 1, quality.dpr);
  engine.setHardwareScalingLevel(1 / (dpr * quality.renderScale));

  // the texture decoders come from our own files (no outside host)
  const abs = (name) => new URL(assets.url(name), location.href).href;
  KhronosTextureContainer2.URLConfig = {
    jsDecoderModule: abs('app/ktx2/decoder.js'),
    jsMSCTranscoder: null, wasmMSCTranscoder: null,          // ETC1S is not used: its transcoder needs eval
    wasmUASTCToASTC: abs('app/ktx2/uastc_astc.wasm'), wasmUASTCToBC7: abs('app/ktx2/uastc_bc7.wasm'),
    wasmUASTCToRGBA_UNORM: abs('app/ktx2/uastc_rgba8_unorm_v2.wasm'), wasmUASTCToRGBA_SRGB: abs('app/ktx2/uastc_rgba8_srgb_v2.wasm'),
    wasmUASTCToR8_UNORM: abs('app/ktx2/uastc_r8_unorm.wasm'), wasmUASTCToRG8_UNORM: abs('app/ktx2/uastc_rg8_unorm.wasm'),
    wasmZSTDDecoder: abs('app/ktx2/zstddec.wasm'),
  };

  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  scene.skipPointerMovePicking = true; scene.autoClear = true;
  scene.clearColor = new Color4(0.55, 0.66, 0.78, 1);

  const camera = new FreeCamera('eye', new Vector3(0, 2, 0), scene);
  camera.fov = FOV; camera.minZ = 0.15; camera.maxZ = 900; camera.inputs.clear();

  // the shared light state (CORE.md: boot.env)
  const sunDir = new Vector3(-0.42, -0.78, -0.46).normalize();          // the way the light travels
  const env = { time: 0, sun: new Color3(1.0, 0.93, 0.80), sunDir, wind: { x: 0.8, z: 0.6, strength: 1.0 } };
  const sun = new DirectionalLight('sun', sunDir, scene);
  sun.diffuse = env.sun; sun.specular = env.sun; sun.intensity = 4.2;
  const sky = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
  sky.diffuse = new Color3(0.62, 0.74, 0.95); sky.groundColor = new Color3(0.30, 0.27, 0.20); sky.specular = Color3.Black();
  sky.intensity = 1.0;

  const horizon = new Color3(0.60, 0.70, 0.80), zenith = new Color3(0.16, 0.34, 0.66);
  scene.fogMode = Scene.FOGMODE_EXP2; scene.fogDensity = 0.0042; scene.fogColor = horizon;
  const ip = scene.imageProcessingConfiguration;
  ip.toneMappingEnabled = true; ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  ip.exposure = 1.0; ip.contrast = 1.08;

  let shadows = null;
  if (quality.shadows > 0) {
    shadows = new CascadedShadowGenerator(quality.shadowSize, sun);
    shadows.numCascades = quality.shadows; shadows.lambda = 0.82; shadows.shadowMaxZ = quality.shadowDist;
    shadows.stabilizeCascades = true; shadows.cascadeBlendPercentage = quality.shadows >= 3 ? 0.06 : 0;
    shadows.depthClamp = true; shadows.autoCalcDepthBounds = false;
    shadows.bias = 0.004; shadows.normalBias = 0.012; shadows.darkness = 0;
    shadows.usePercentageCloserFiltering = true;
    shadows.filteringQuality = quality.shadows >= 3 ? 1 : 2;           // 0 high, 1 medium, 2 low
    shadows.getShadowMap().refreshRate = 1;
  }

  const post = {};
  if (quality.ao) {
    post.ao = new SSAO2RenderingPipeline('ao', scene, { ssaoRatio: 0.5, blurRatio: 1 }, [camera]);
    post.ao.radius = 1.4; post.ao.totalStrength = 1.15; post.ao.base = 0.05; post.ao.samples = quality.tier === 'ultra' ? 16 : 8;
    post.ao.maxZ = 120; post.ao.minZAspect = 0.4; post.ao.expensiveBlur = true;
  }
  if (pipeline) {
    post.main = new DefaultRenderingPipeline('main', true, scene, [camera]);
    post.main.samples = quality.aa === 'msaa4' ? 4 : 1;
    post.main.fxaaEnabled = false;
    post.main.bloomEnabled = !!quality.bloom;
    if (quality.bloom) { post.main.bloomThreshold = 0.85; post.main.bloomWeight = 0.12; post.main.bloomScale = 0.5; post.main.bloomKernel = 48; }
    if (scene.prePassRenderer) scene.prePassRenderer.samples = post.main.samples;
  } else if (quality.aa === 'fxaa') {
    post.fxaa = new FxaaPostProcess('fxaa', 1.0, camera);
  }

  // the sky: a dome with colours from horizon to zenith, drawn first, always around the eye
  function skyDome(material) {
    const rings = 12, seg = 24, pos = [], col = [], idx = [];
    for (let r = 0; r <= rings; r++) {
      const el = -0.25 + (Math.PI / 2 + 0.25) * (r / rings);
      const t = Math.pow(Math.max(0, Math.sin(el)), 0.55);
      const c = el < 0 ? horizon : Color3.Lerp(horizon, zenith, t);
      for (let s = 0; s <= seg; s++) {
        const az = (s / seg) * Math.PI * 2;
        pos.push(Math.cos(el) * Math.cos(az) * 500, Math.sin(el) * 500, Math.cos(el) * Math.sin(az) * 500);
        col.push(c.r, c.g, c.b, 1);
      }
    }
    for (let r = 0; r < rings; r++) for (let s = 0; s < seg; s++) {
      const a = r * (seg + 1) + s, b = a + seg + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    const mesh = new Mesh('sky', scene);
    const vd = new VertexData(); vd.positions = pos; vd.colors = col; vd.indices = idx; vd.applyToMesh(mesh);
    mesh.material = material; mesh.infiniteDistance = true; mesh.alwaysSelectAsActiveMesh = true; mesh.isPickable = false;
    mesh.renderingGroupId = 0; mesh.hasVertexAlpha = false;
    return mesh;
  }

  return { engine, scene, camera, env, sun, shadows, post, skyDome, gl: engine._gl };
}
