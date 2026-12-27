// Plays the game's own clips on its own skeleton in Node, for measuring and baking.
import fs from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { join } from '../client/src/clips.js';
import { JOINED } from '../shared/moves.js';

globalThis.self ??= globalThis;
const load = async (name) => {
  const b = await fs.readFile(new URL(`../client/public/assets/${name}`, import.meta.url));
  return new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
};

/** Any body on the shared skeleton: 'hero_m', 'foes/brute'... Their arms differ in length, so each has its own reach. */
export async function humanRig(model = 'hero_m') {
  const [body, moves] = await Promise.all([load(`${model}.glb`), load('human.glb')]);
  const root = body.scene, bones = {}, clips = Object.fromEntries(moves.animations.map((a) => [a.name, a]));
  for (const [name, [a, b]] of Object.entries(JOINED)) clips[name] = join(name, clips[a], clips[b]);
  root.traverse((o) => (bones[o.name] = o));
  root.updateMatrixWorld(true);
  // A held weapon leaves the fist on the thumb side: from the little finger's knuckle to the index one.
  const grip = {};
  for (const s of ['l', 'r']) {
    const hand = bones[`hand_${s}`], at = (n) => hand.worldToLocal(bones[`${n}_01_${s}`].getWorldPosition(new THREE.Vector3()));
    grip[s] = { dir: at('index').sub(at('pinky')).normalize(), at: at('middle').multiplyScalar(0.85) };
  }
  const mixer = new THREE.AnimationMixer(root);
  let action = null;
  return {
    root, bones, clips, grip,
    pose(name, t) {
      if (action?.getClip() !== clips[name]) { action?.stop(); action = mixer.clipAction(clips[name]).play(); }
      action.time = Math.min(t, clips[name].duration - 1e-4);
      mixer.update(0);
      root.updateMatrixWorld(true);
    },
    /** Fist and the point `length` metres up the weapon, in the body's own frame. */
    weapon(side, length) {
      const m = bones[`hand_${side}`].matrixWorld, a = grip[side].at.clone().applyMatrix4(m), dir = grip[side].dir.clone().transformDirection(m);
      return [a, a.clone().addScaledVector(dir, length)];
    },
  };
}
