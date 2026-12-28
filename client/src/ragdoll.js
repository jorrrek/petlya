import { Matrix4, Quaternion, Vector3 } from 'three';

const STEP = 1 / 90;
const limbs = ['l', 'r'].flatMap(s => [
  ['thigh_' + s, 'calf_' + s, 'foot_' + s],
  ['upperarm_' + s, 'lowerarm_' + s, 'hand_' + s],
]);
const torso = ['pelvis', 'thigh_l', 'thigh_r', 'upperarm_l', 'upperarm_r', 'neck_01', 'Head'];

// Positions and velocities are in the character's upright frame. The rig stays attached to
// its gameplay origin, including when a corpse is later lowered into the ground.
export function ragdoll({ bones, group, scale }, ground, impact) {
  const points = {}, links = [], rest = new Map(), tmp = new Vector3(), v = new Vector3();
  const inv = new Quaternion(), turn = new Quaternion(), parent = new Quaternion();
  const origin = bones.pelvis.position.clone();
  group.updateWorldMatrix(true, true);
  const localHit = new Vector3(impact?.dx ?? .25, 0, impact?.dz ?? -1)
    .applyQuaternion(group.getWorldQuaternion(inv).invert());
  if (localHit.lengthSq() < .01) localHit.z = -1;
  localHit.normalize();
  for (const name of new Set([...torso, ...limbs.flat()])) {
    const bone = bones[name], p = group.worldToLocal(bone.getWorldPosition(new Vector3()));
    rest.set(bone, bone.quaternion.clone());
    const height = Math.max(.1, p.y / scale), radius = scale * (name === 'pelvis' ? .19 : name === 'Head' ? .155 : torso.includes(name) ? .13 : .085);
    const speed = (.3 + height * height) * (impact?.power > 6 ? 1.65 : 1.05);
    const old = p.clone().addScaledVector(localHit, -STEP * speed);
    old.y -= height * STEP * .68;
    points[name] = { p, old, radius };
  }
  function link(a, b, low, high) {
    const u = points[a].p, w = points[b].p;
    links.push({ u, w, low: low ?? u.distanceTo(w), high: high ?? u.distanceTo(w) });
  }
  for (let i = 0; i < torso.length; i++) for (let j = 0; j < i; j++) link(torso[i], torso[j]);
  for (const [a, b, c] of limbs) {
    link(a, b);
    link(b, c);
    const length = points[a].p.distanceTo(points[b].p) + points[b].p.distanceTo(points[c].p);
    link(a, c, length * .56, length * .997);
    link('pelvis', b, .26 * scale, Infinity);
    link('pelvis', c, .24 * scale, Infinity);
  }
  link('calf_l', 'calf_r', .18 * scale, Infinity);
  link('foot_l', 'foot_r', .14 * scale, Infinity);
  const joints = Object.values(points);

  function integrate() {
    for (const { p, old } of joints) {
      v.subVectors(p, old).multiplyScalar(.989);
      old.copy(p);
      p.add(v);
      p.y -= 12 * STEP * STEP;
    }
    for (let pass = 0; pass < 6; pass++) {
      for (const { u, w, low, high } of links) {
        v.subVectors(w, u);
        const d = v.length() || .0001;
        if (d >= low && d <= high) continue;
        v.multiplyScalar(.5 * (1 - (d < low ? low : high) / d));
        u.add(v);
        w.sub(v);
      }
      for (const { p, old, radius } of joints) {
        tmp.copy(p).applyMatrix4(group.matrixWorld);
        const floor = ground(tmp.x, tmp.z) + radius - group.position.y;
        if (p.y >= floor) continue;
        p.y = floor;
        old.y = floor;
        old.x += (p.x - old.x) * .15;
        old.z += (p.z - old.z) * .15;
      }
    }
  }

  function basis() {
    const x = new Vector3().subVectors(points.upperarm_r.p, points.upperarm_l.p).normalize();
    const y = new Vector3().subVectors(points.neck_01.p, points.pelvis.p).normalize();
    const z = new Vector3().crossVectors(x, y).normalize();
    x.crossVectors(y, z);
    return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
  }
  const initial = basis().invert();
  function restore() {
    bones.pelvis.position.copy(origin);
    for (const [bone, q] of rest) bone.quaternion.copy(q);
  }
  function pose() {
    restore();
    const hip = bones.pelvis;
    hip.position.copy(hip.parent.worldToLocal(group.localToWorld(tmp.copy(points.pelvis.p))));
    parent.copy(group.getWorldQuaternion(inv)).invert().multiply(hip.parent.getWorldQuaternion(turn));
    turn.copy(parent).invert().multiply(basis()).multiply(initial).multiply(parent);
    hip.quaternion.premultiply(turn);
    for (const chain of limbs) for (let i = 0; i < 2; i++) {
      const bone = bones[chain[i]], child = bones[chain[i + 1]];
      const target = bone.parent.worldToLocal(group.localToWorld(tmp.copy(points[child.name].p)));
      target.sub(bone.position).normalize();
      v.copy(child.position).normalize().applyQuaternion(bone.quaternion);
      bone.quaternion.premultiply(turn.setFromUnitVectors(v, target));
    }
  }

  let pending = 0, age = 0;
  return { restore, points, update(dt) {
    if (age >= 2.8) return;
    group.updateWorldMatrix(true, false);
    pending += Math.min(dt, .06);
    while (pending >= STEP) { integrate(); pending -= STEP; age += STEP; }
    pose();
  } };
}
