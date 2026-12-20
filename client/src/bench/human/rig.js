// rig.js — the game's skeleton (53 bones: names, parents and rest rotations as in the kit's m_body.glb), this man's
// own joint positions, the pose the body is sculpted in, and the skin weights as a function of the rest position.
import { sstep, clamp } from './sdf.js';

// name, parent, rest rotation (local quaternion x, y, z, w) — read from the kit, not to be changed
export const BONE_ROT = [
  ['root', null, [-0.7071068, 0, 0, 0.7071068]],
  ['pelvis', 'root', [0.7904684, 1e-7, 1e-7, 0.6125029]],
  ['spine_01', 'pelvis', [-0.0647027, 1e-7, 0, 0.9979046]],
  ['spine_02', 'spine_01', [-0.0772799, -1e-7, 0, 0.9970095]],
  ['spine_03', 'spine_02', [-0.0002686, 0, 0, 1]],
  ['neck_01', 'spine_03', [0.110986, 0, 0, 0.993822]],
  ['Head', 'neck_01', [-0.0786743, 0, 0, 0.9969004]],
  ['clavicle_l', 'spine_03', [-0.6040205, -0.3451032, -0.3567178, 0.6235508]],
  ['upperarm_l', 'clavicle_l', [0.1802696, 0.6838499, -0.1798366, 0.6837478]],
  ['lowerarm_l', 'upperarm_l', [0.0171821, -0.0000204, 6e-7, 0.9998524]],
  ['hand_l', 'lowerarm_l', [-0.0086198, -5e-7, -2e-7, 0.9999629]],
  ['index_01_l', 'hand_l', [-1e-7, 0.7071094, -1e-7, 0.7071041]],
  ['index_02_l', 'index_01_l', [0, 0, 0, 1]],
  ['index_03_l', 'index_02_l', [0, 0, 0, 1]],
  ['middle_01_l', 'hand_l', [-0.0167024, 0.7069121, -0.0167025, 0.7069069]],
  ['middle_02_l', 'middle_01_l', [0, 0, 0.0015135, 0.9999989]],
  ['middle_03_l', 'middle_02_l', [0, 0, -0.0011295, 0.9999994]],
  ['pinky_01_l', 'hand_l', [-0.0237058, 0.7067121, -0.0237059, 0.7067065]],
  ['pinky_02_l', 'pinky_01_l', [0, -1e-7, -0.0008347, 0.9999996]],
  ['pinky_03_l', 'pinky_02_l', [0, 0, 0.0006098, 0.9999998]],
  ['ring_01_l', 'hand_l', [-0.0125886, 0.7069974, -0.0125887, 0.7069921]],
  ['ring_02_l', 'ring_01_l', [0, -1e-7, 0.0000122, 1]],
  ['ring_03_l', 'ring_02_l', [0, 0, -0.0010672, 0.9999994]],
  ['thumb_01_l', 'hand_l', [0.2474133, 0.9457945, 0.2034409, 0.0535839]],
  ['thumb_02_l', 'thumb_01_l', [-0.0001362, -0.0000742, 0.000048, 1]],
  ['thumb_03_l', 'thumb_02_l', [0.000248, 0.0000811, -0.0005361, 0.9999998]],
  ['clavicle_r', 'spine_03', [-0.6040205, 0.3451031, 0.3567176, 0.6235508]],
  ['upperarm_r', 'clavicle_r', [0.1802697, -0.68385, 0.1798366, 0.6837476]],
  ['lowerarm_r', 'upperarm_r', [0.0171822, 0.0000205, -4e-7, 0.9998524]],
  ['hand_r', 'lowerarm_r', [-0.0086197, 5e-7, 0, 0.9999629]],
  ['index_01_r', 'hand_r', [0, -0.7071095, 0, 0.7071041]],
  ['index_02_r', 'index_01_r', [0, 0, 0, 1]],
  ['index_03_r', 'index_02_r', [0, 0, 0, 1]],
  ['middle_01_r', 'hand_r', [-0.0167024, -0.7069122, 0.0167025, 0.7069068]],
  ['middle_02_r', 'middle_01_r', [0, 1e-7, -0.0015135, 0.9999989]],
  ['middle_03_r', 'middle_02_r', [0, 0, 0.0011297, 0.9999993]],
  ['pinky_01_r', 'hand_r', [-0.023706, -0.706712, 0.0237061, 0.7067066]],
  ['pinky_02_r', 'pinky_01_r', [0, 1e-7, 0.0008344, 0.9999996]],
  ['pinky_03_r', 'pinky_02_r', [0, 0, -0.0006094, 0.9999998]],
  ['ring_01_r', 'hand_r', [-0.0125887, -0.7069972, 0.0125887, 0.7069922]],
  ['ring_02_r', 'ring_01_r', [0, 1e-7, -0.0000121, 1]],
  ['ring_03_r', 'ring_02_r', [0, 0, 0.001067, 0.9999994]],
  ['thumb_01_r', 'hand_r', [0.2474133, -0.9457945, -0.2034411, 0.053584]],
  ['thumb_02_r', 'thumb_01_r', [-0.0001359, 0.0000741, -0.0000463, 1]],
  ['thumb_03_r', 'thumb_02_r', [0.000248, -0.0000812, 0.0005345, 0.9999998]],
  ['thigh_l', 'pelvis', [0.9924845, 0, 2e-7, 0.1223705]],
  ['calf_l', 'thigh_l', [0.036586, -0.0001313, -0.0000048, 0.9993305]],
  ['foot_l', 'calf_l', [-0.5290715, -0.0003281, 0.0003435, 0.8485771]],
  ['ball_l', 'foot_l', [0.000137, -0.9643067, 0.2647873, 0.0004998]],
  ['thigh_r', 'pelvis', [0.9924845, 0, 2e-7, 0.1223705]],
  ['calf_r', 'thigh_r', [0.036586, -0.0001312, -0.0000048, 0.9993305]],
  ['foot_r', 'calf_r', [-0.5290714, -0.0003281, 0.0003435, 0.8485772]],
  ['ball_r', 'foot_r', [0.0001371, -0.9643067, 0.2647876, 0.0004995]],
];
export const NB = BONE_ROT.length;
export const BI = {}; BONE_ROT.forEach((b, i) => BI[b[0]] = i);
export const PARENT = BONE_ROT.map(b => b[1] == null ? -1 : BI[b[1]]);

// The joints at rest (T-pose, metres, y up, z to the front, the man's left at +x). Left side and middle; the right
// side is the mirror. They are this body's own, within a few centimetres of the kit's.
export const JOINT = {
  root: [0, 0, 0],
  pelvis: [0, 0.9383, 0.0068],
  spine_01: [0, 1.0257, -0.0252],
  spine_02: [0, 1.0964, -0.0164],
  spine_03: [0, 1.1585, -0.0184],
  neck_01: [0, 1.4963, 0.0639],
  Head: [0, 1.5961, 0.0831],
  clavicle_l: [0.0231, 1.4202, 0.0665],
  upperarm_l: [0.1675, 1.4201, -0.0185],
  lowerarm_l: [0.4215, 1.4201, -0.0229],
  hand_l: [0.6835, 1.4201, -0.0184],
  index_01_l: [0.7997, 1.42, -0.0012],
  index_02_l: [0.8284, 1.42, -0.0012],
  index_03_l: [0.8544, 1.42, -0.0012],
  middle_01_l: [0.796, 1.4246, -0.0298],
  middle_02_l: [0.8339, 1.4246, -0.0316],
  middle_03_l: [0.8638, 1.4246, -0.0329],
  pinky_01_l: [0.7749, 1.4172, -0.0696],
  pinky_02_l: [0.7982, 1.4172, -0.0712],
  pinky_03_l: [0.8155, 1.4172, -0.0724],
  ring_01_l: [0.7871, 1.4243, -0.0504],
  ring_02_l: [0.8203, 1.4243, -0.0516],
  ring_03_l: [0.8477, 1.4243, -0.0526],
  thumb_01_l: [0.7278, 1.4193, 0.0043],
  thumb_02_l: [0.7551, 1.404, 0.0184],
  thumb_03_l: [0.7872, 1.3859, 0.0351],
  thigh_l: [0.1098, 0.9326, -0.0037],
  calf_l: [0.1098, 0.5031, -0.0067],
  foot_l: [0.1098, 0.0678, -0.0417],
  ball_l: [0.1098, -0.0052, 0.0812],
};
// rest position of every bone, in the order of BONE_ROT
export const REST = BONE_ROT.map(([n]) => {
  if (JOINT[n]) return JOINT[n].slice();
  const l = JOINT[n.replace(/_r$/, '_l')]; return [-l[0], l[1], l[2]];
});

const J = JOINT;
export const SH = J.upperarm_l, EL = J.lowerarm_l, WR = J.hand_l, HIP = J.thigh_l, KNEE = J.calf_l, ANK = J.foot_l, BALL = J.ball_l;

// ---------------------------------------------------------------- the sculpt pose
// The body is modelled with the arms hanging 50° below the horizontal: half way between the T-pose the skeleton
// rests in and the arms at the sides, where they are most of the time. toSculpt() is the skin's own motion from
// the rest pose into that pose (linear blend of "arm turned" and "not turned"), so the skinned mesh shows exactly
// the modelled shape when the arm is there.
export const SCULPT_ANGLE = 50 * Math.PI / 180;
const CA = Math.cos(SCULPT_ANGLE), SA = Math.sin(SCULPT_ANGLE);
// how much of a point (rest pose, left side) goes with the arm
export function armW(ax, y, z) {
  if (ax < 0.125 || y < 1.22) return 0;
  const t = sstep(-0.075, 0.035, y - SH[1]);          // 1 on top of the shoulder, 0 under the arm
  const mid = 0.218 - 0.045 * t;
  return sstep(mid - 0.042, mid + 0.042, ax) * sstep(1.22, 1.3, y);
}
const tmp = [0, 0, 0, 0];
// rest position (left side, x >= 0) -> sculpt position
export function toSculpt(ax, y, z, out = tmp) {
  const a = armW(ax, y, z);
  out[3] = a;
  if (a <= 0) { out[0] = ax; out[1] = y; out[2] = z; return out; }
  const dx = ax - SH[0], dy = y - SH[1];
  out[0] = ax + a * (dx * CA + dy * SA - dx); out[1] = y + a * (-dx * SA + dy * CA - dy); out[2] = z;
  return out;
}
// sculpt position -> the arm's own coordinates (= rest coordinates where the arm's weight is 1)
export function toArm(qx, qy, qz, out = tmp) {
  const dx = qx - SH[0], dy = qy - SH[1];
  out[0] = SH[0] + dx * CA - dy * SA; out[1] = SH[1] + dx * SA + dy * CA; out[2] = qz;
  return out;
}
