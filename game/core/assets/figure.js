// Prototype only (phase 2): a few skinned figures as a load test. They are the old beta's standard people
// (Quaternius, CC0) loaded as they are, not yet through the bake; the real figures come with phase 4.
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader.js';
import { registerBuiltInLoaders } from '@babylonjs/loaders/dynamic.js';
import { AnimationGroup } from '@babylonjs/core/Animations/animationGroup.js';
import { Quaternion } from '@babylonjs/core/Maths/math.vector.js';

export async function createFigures(ctx, assets, spec) {
  registerBuiltInLoaders();
  const { scene, shadows } = ctx;
  const files = new Map();
  const load = (name) => {
    if (!files.has(name)) files.set(name, LoadAssetContainerAsync(assets.url(name), scene, { pluginExtension: '.glb' }));
    return files.get(name);
  };
  const clips = await load(spec.clips);
  let count = 0, tris = 0;
  for (const f of spec.at) {
    for (const part of f.parts) {
      const inst = (await load(part)).instantiateModelsToScene((n) => n, false, { doNotInstantiate: true });
      const root = inst.rootNodes[0];
      root.position.set(f.pos[0], f.pos[1], f.pos[2]);
      root.rotationQuaternion = Quaternion.FromEulerAngles(0, f.yaw, 0);
      const byName = new Map();
      for (const n of root.getChildTransformNodes(false)) byName.set(n.name, n);
      const src = clips.animationGroups.find((g) => g.name === f.clip);
      const g = new AnimationGroup(`${f.clip}:${count}`, scene);
      for (const ta of src.targetedAnimations) { const t = byName.get(ta.target.name); if (t) g.addTargetedAnimation(ta.animation, t); }
      g.start(true, 1.0); g.goToFrame(g.from + ((count * 37) % 100) / 100 * (g.to - g.from));
      for (const m of root.getChildMeshes(false)) {
        m.receiveShadows = !!shadows; m.isPickable = false; m.alwaysSelectAsActiveMesh = true;
        if (shadows) shadows.addShadowCaster(m, false);
        tris += m.getTotalIndices() / 3;
      }
    }
    count++;
  }
  return { count, tris };
}
