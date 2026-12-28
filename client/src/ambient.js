import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { smooth } from '../../shared/world.js';

const { sin, cos, PI, random } = Math;
const duration = 5.6;

// Reuse body and wing instances across flights.
export function createAmbient({ scene, height, phone, audio }) {
  const pose = new THREE.Object3D();
  function batch(geometry, material, n, shadows = false) {
    const mesh = new THREE.InstancedMesh(geometry, material, n);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = mesh.visible = false;
    mesh.castShadow = shadows && !phone;
    scene.add(mesh);
    return mesh;
  }
  const feather = new THREE.MeshStandardMaterial({ color: 0x181921, flatShading: true, side: THREE.DoubleSide });
  const body = batch(mergeGeometries([
    new THREE.IcosahedronGeometry(1, 1).scale(.1, .105, .25),
    new THREE.IcosahedronGeometry(1, 0).scale(.088, .09, .11).translate(0, .045, .21),
    new THREE.ConeGeometry(.047, .16, 5).toNonIndexed().rotateX(PI / 2).translate(0, .036, .34),
    new THREE.CylinderGeometry(.055, .125, .24, 6).toNonIndexed().scale(1, 1, .22).rotateX(PI / 2).translate(0, 0, -.26),
  ]), feather, 8, true);
  // Local +Z points towards the beak. The outer feathers form a serrated fan.
  const wing = new THREE.ShapeGeometry(new THREE.Shape([
    [0, .115], [.3, .18], [.54, .12], [.76, .02], [.57, .025], [.75, -.065],
    [.54, -.044], [.68, -.15], [.48, -.10], [.55, -.2], [.29, -.14], [0, -.12],
  ].map(([x, y]) => new THREE.Vector2(x, y)))).rotateX(PI / 2);
  const left = batch(wing.clone().scale(-1, 1, 1), feather, 8, true);
  const right = batch(wing, feather, 8, true);
  const flockMeshes = [body, left, right], phases = new Float32Array(8);
  let elapsed, x, z, direction, called, active = false, wait = 5 + random() * 6;

  function start(me) {
    active = true;
    elapsed = 0;
    called = false;
    direction = random() < .5 ? 1 : -1;
    x = me.x + me.vx * 2.4;
    z = me.z + me.vz * 2.4;
    for (let i = 0; i < phases.length; i++) phases[i] = random() * PI * 2;
    body.count = left.count = right.count = 4 + Math.floor(random() * 5);
    wait = 29 + 43 * random();
  }

  function draw(mesh, i) {
    pose.updateMatrix();
    mesh.setMatrixAt(i, pose.matrix);
  }

  function flock(t) {
    if (!called && t >= 1.65) {
      called = true;
      audio.crow({ near: .6, pan: -.5 * direction });
    }
    for (let i = 0; i < body.count; i++) {
      const p = phases[i], along = (t - 2.35) * 7 - i * .83;
      const bx = x + direction * along, bz = z + 1.6 + (i % 2 ? -1 : 1) * (.5 + i * .24) + .55 * sin(t + p);
      const flap = sin(t * (17 + .65 * p) + p) * smooth(-.75, .2, sin(t * 3 + p));
      const bank = .23 * cos(t + p), yaw = direction * (PI / 2 - .08 * cos(t + p));
      pose.position.set(bx, height(bx, bz) + 4.65 + .45 * sin(t * 1.7 + p) - .07 * flap, bz);
      pose.scale.setScalar((.9 + .04 * p) * smooth(0, .45, t) * smooth(0, .55, duration - t));
      pose.rotation.set(-.04, yaw, bank, 'YXZ');
      draw(body, i);
      pose.rotation.z = bank + .13 + .94 * flap;
      draw(right, i);
      pose.rotation.z = bank - .13 - .94 * flap;
      draw(left, i);
    }
  }

  return {
    start,
    get active() { return active; },
    update(dt, me, night, busy) {
      if (!active) {
        if (busy || night > .55 || (wait -= dt) > 0) return;
        start(me);
      }
      elapsed += dt;
      active = elapsed < duration;
      if (active) flock(elapsed);
      for (const mesh of flockMeshes) {
        mesh.visible = active;
        if (active) mesh.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
