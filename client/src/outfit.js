// Puts a pair of weapons on a body: one in the hand, the other where it can be seen.
import * as THREE from 'three';
import { weaponMesh } from './actors.js';
import { buildWeapon } from './arms.js';
import { ELEMENTS } from './fx.js';

const TWO_HANDS = { greatsword: -0.17, musket: 0.42, sawnoff: 0.24 }; // where the other hand holds: along a blade's grip, along a barrel
const BACK = new Set(['greatsword', 'axe', 'musket', 'sawnoff']);
const HOLD = new THREE.Vector3(), TURN = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), SIDE = new THREE.Vector3(1, 0, 0);

/** auras: what createAuras returned, for weapons that carry one. Returns { blade, gun, hold(hand), support(on), fly(...), caught(), dispose() }; blade and gun carry the point of the muzzle or tip. */
export function arm(person, build, auras = null) {
  const make = (item) => {
    const w = buildWeapon(item);
    return { type: item.type, mesh: weaponMesh(w, item.el ? ELEMENTS[item.el].edge : null), tip: new THREE.Vector3(...w.tip) };
  };
  const blade = make(build.blade), gun = make(build.gun), second = build.gun.type === 'pistols' ? make(build.gun) : null;
  const glows = auras ? [[build.blade, blade], [build.gun, gun]].filter(([i]) => i.aura).map(([i, w]) => auras.attach(w.mesh, i)) : [];
  let hand = 'blade';

  const gear = {
    blade, gun,
    hold(which) {
      hand = which;
      const out = which === 'gun';
      if (person.held.blade?.where !== 'air') person.carry('blade', blade.mesh, out ? (BACK.has(blade.type) ? 'back' : 'side') : 'blade r');
      person.carry('gun', gun.mesh, out ? 'gun r' : BACK.has(gun.type) ? 'back2' : 'hip');
      if (second) person.carry('second', second.mesh, out ? 'gun l' : 'hip2');
    },
    caught() { person.held.blade = null; blade.mesh.removeFromParent(); gear.hold(hand); },
    /** Long things are held with both hands. Call after the body has been posed. */
    support(on) {
      const held = hand === 'gun' ? gun : blade, at = TWO_HANDS[held.type];
      if (!on || at === undefined) return;
      if (hand === 'gun') HOLD.set(0, -0.02, at); else HOLD.set(0, at, 0);
      person.reach('l', person.tip(hand, HOLD, HOLD));
    },
    /** The blade leaves the hand and turns in the air. along: the way it flies. */
    fly(scene, { x, y, z }, along, spin) {
      const { mesh } = blade;
      if (mesh.parent !== scene) { person.held.blade = { mesh, where: 'air' }; scene.add(mesh); }
      mesh.position.set(x, y, z);
      mesh.quaternion.setFromAxisAngle(UP, along).multiply(TURN.setFromAxisAngle(SIDE, spin));
    },
    dispose() {
      glows.forEach((g) => g.dispose());
      for (const w of [blade, gun, second]) if (w) { w.mesh.removeFromParent(); w.mesh.geometry.dispose(); }
    },
  };
  gear.hold('blade');
  return gear;
}
