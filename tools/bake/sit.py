"""Bakes how people sit: tools/core/people/std/sit.glb, the clips 'sit' and 'sit_talk'.

    blender -b --factory-startup -noaudio --python tools/bake/sit.py

Both are clips of Quaternius' Universal Animation Library (CC0) as they are (Sitting_Idle_Loop, Sitting_Talking_Loop),
on its own skeleton, which is every person's: nothing converted. The library's seat is 0.5 m high."""
import bpy, os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
STD = os.path.join(ROOT, 'tools', 'core', 'people', 'std')
UAL = os.environ.get('UAL', '/root/dl/ual/x/gltf-universal-animation-library-main/glTF/AnimationLibrary_Godot_Standard.gltf')
CLIPS = {'sit': 'Sitting_Idle_Loop', 'sit_talk': 'Sitting_Talking_Loop'}

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=UAL)
rig = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
# library bone -> this skeleton's bone (as tools/bake/standard.py names them)
UAL2UE = {'root': 'root', 'DEF-hips': 'pelvis', 'DEF-spine.001': 'spine_01', 'DEF-spine.002': 'spine_02', 'DEF-spine.003': 'spine_03',
          'DEF-neck': 'neck_01', 'DEF-head': 'Head'}
for _s, _t in (('L', 'l'), ('R', 'r')):
    UAL2UE.update({f'DEF-shoulder.{_s}': f'clavicle_{_t}', f'DEF-upper_arm.{_s}': f'upperarm_{_t}', f'DEF-forearm.{_s}': f'lowerarm_{_t}',
                   f'DEF-hand.{_s}': f'hand_{_t}', f'DEF-thigh.{_s}': f'thigh_{_t}', f'DEF-shin.{_s}': f'calf_{_t}',
                   f'DEF-foot.{_s}': f'foot_{_t}', f'DEF-toe.{_s}': f'ball_{_t}'})
    for _f in ('index', 'middle', 'pinky', 'ring'):
        for _k in (1, 2, 3):
            UAL2UE[f'DEF-f_{_f}.0{_k}.{_s}'] = f'{_f}_0{_k}_{_t}'
    for _k in (1, 2, 3):
        UAL2UE[f'DEF-thumb.0{_k}.{_s}'] = f'thumb_0{_k}_{_t}'
for b in rig.data.bones:
    if b.name in UAL2UE:
        b.name = UAL2UE[b.name]
ad = rig.animation_data or rig.animation_data_create()
for t in list(ad.nla_tracks):
    ad.nla_tracks.remove(t)
ad.action = None
for name, src in CLIPS.items():
    act = bpy.data.actions[src]
    act.name = name
    tr = ad.nla_tracks.new(); tr.name = name
    st = tr.strips.new(name, 1, act)
    if hasattr(st, 'action_slot') and act.slots:
        st.action_slot = act.slots[0]
    print(name, 'frames', tuple(act.frame_range))
for a in list(bpy.data.actions):
    if a.name not in CLIPS:
        bpy.data.actions.remove(a)
for o in list(bpy.data.objects):
    if o.type == 'MESH':
        bpy.data.objects.remove(o)
bpy.ops.object.select_all(action='DESELECT'); rig.select_set(True)
path = os.path.join(STD, 'sit.glb')
bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_animations=True,
                          export_animation_mode='NLA_TRACKS', export_yup=True, export_skins=True, export_def_bones=False,
                          export_optimize_animation_size=True, export_materials='NONE')
print(f'sit.glb: {os.path.getsize(path) // 1024} kB')
