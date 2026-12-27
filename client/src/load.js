// Fetches every model and picture once and hands them over ready to use.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { humanClips } from './actors.js';

const MODELS = { heroM: 'hero_m', heroF: 'hero_f', human: 'human', horse: 'horse', coyote: 'coyote', props: 'props' };
const FOES = ['bandit_a', 'bandit_b', 'dead_a', 'dead_b', 'brute'];
const BOSS = 'foes/hangman';
const PICTURES = { mud: 'brown_mud_leaves_01', rocks: 'dry_ground_rocks', road: 'gravel_road', planks: 'weathered_brown_planks' };

/** report(0..1). Returns { heroM, heroF, human, horse, coyote, props, foes, hangman, mud, rocks, road, planks }. */
export async function loadKit({ phone, report }) {
  const kit = { foes: {} }, models = new GLTFLoader(), images = new THREE.TextureLoader();
  const jobs = [
    ...Object.entries(MODELS).map(([key, file]) => models.loadAsync(`/assets/${file}.glb`).then((g) => { kit[key] = g; })),
    ...FOES.map((name) => models.loadAsync(`/assets/foes/${name}.glb`).then((g) => { kit.foes[name] = g; })),
    models.loadAsync(`/assets/${BOSS}.glb`).then((g) => { kit.hangman = g; }),
    ...Object.entries(PICTURES).map(([key, file]) => images.loadAsync(`/assets/${file}.jpg`).then((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = phone ? 2 : 8;
      kit[key] = t;
    })),
  ];
  let done = 0;
  await Promise.all(jobs.map((j) => j.then(() => report(++done / jobs.length))));

  for (const g of [kit.heroM, kit.heroF, kit.horse, kit.coyote, kit.props, ...Object.values(kit.foes)]) g.scene.traverse((o) => o.isMesh && o.geometry.computeVertexNormals());
  for (const key of ['horse', 'coyote']) kit[key].clips = Object.fromEntries(kit[key].animations.map((a) => [a.name, a]));
  kit.human = humanClips(kit.human.animations);
  const props = {};
  kit.props.scene.traverse((o) => { if (o.isMesh) props[o.name] = o.geometry; });
  kit.props = props;
  return kit;
}
