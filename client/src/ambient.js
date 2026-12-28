import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { smooth } from '../../shared/world.js';

const { sin, cos, PI, random } = Math;
const duration = { crows: 5.6, gust: 6, lights: 10 };
const dust = new THREE.Color(0xbf996f);

function glow() {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 64;
  const ctx = tile.getContext('2d'), g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, '#fffef3');
  g.addColorStop(.09, '#fffdd9');
  g.addColorStop(.17, '#abffceaa');
  g.addColorStop(.42, '#65faba3a');
  g.addColorStop(1, '#4df2bf00');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(tile);
}

// Decorative events only. Reuse the same five instance buffers across encounters.
export function createAmbient({ scene, height, motes, phone, audio, camera }) {
  const pose = new THREE.Object3D(), count = phone ? 22 : 42;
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
  const leaves = batch(new THREE.OctahedronGeometry(1).scale(.068, .013, .133),
    new THREE.MeshBasicMaterial(), count);
  for (let i = 0; i < count; i++) leaves.setColorAt(i, new THREE.Color([0xbb7734, 0x794424, 0xd7ac64, 0x66371c][i % 4]));
  const lights = batch(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({
    map: glow(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  }), count);
  const groups = { crows: [body, left, right], gust: [leaves], lights: [lights] };
  const phases = new Float32Array(count);
  let kind = null, elapsed, x, z, direction, nextPuff, called, wait = 4 + random() * 4, last;

  function hide() {
    if (kind) for (const mesh of groups[kind]) mesh.visible = false;
    kind = null;
  }

  function start(event, me) {
    hide();
    kind = last = event;
    elapsed = nextPuff = 0;
    called = false;
    direction = random() < .5 ? 1 : -1;
    const lead = kind === 'lights' ? 1 : 2.4;
    x = me.x + me.vx * lead;
    z = me.z + me.vz * lead;
    for (let i = 0; i < count; i++) phases[i] = random() * PI * 2;
    if (kind === 'crows') body.count = left.count = right.count = 4 + Math.floor(random() * 5);
    wait = 17 + 22 * random();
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
      pose.scale.setScalar((.9 + .04 * p) * smooth(0, .45, t) * smooth(0, .55, duration.crows - t));
      pose.rotation.set(-.04, yaw, bank, 'YXZ');
      draw(body, i);
      pose.rotation.z = bank + .13 + .94 * flap;
      draw(right, i);
      pose.rotation.z = bank - .13 - .94 * flap;
      draw(left, i);
    }
  }

  function vortex(t, fade) {
    const cx = x + direction * (t - 3) * 3.1, cz = z - 1.8 + sin(t * 1.5);
    if (t >= nextPuff) {
      nextPuff = t + .09;
      motes.add(cx, height(cx, cz) + .2, cz, {
        vx: -direction, vy: 1.1, vz: cos(t * 6), color: dust, size: .62, grow: 2, life: 1.35, alpha: .24 * fade,
      });
    }
    for (let i = 0; i < count; i++) {
      const p = phases[i], a = p + t * (3 + i % 5 * .65), h = (i / count + t * .38) % 1;
      const r = .22 + 1.35 * h + .23 * sin(p + t);
      const lx = cx + r * cos(a) - direction * h, lz = cz + r * sin(a);
      pose.position.set(lx, height(lx, lz) + .12 + h * 2.8 * fade, lz);
      pose.rotation.set(a * 2, a, p + t * 7);
      pose.scale.setScalar(fade * sin(h * PI) * (1 + .35 * cos(p)));
      draw(leaves, i);
    }
  }

  function swarm(t, fade) {
    pose.quaternion.copy(camera.quaternion);
    for (let i = 0; i < count; i++) {
      const p = phases[i], a = p + direction * t * .32, r = 1.6 + i % 8 * .34;
      const lx = x + cos(a) * r + .38 * sin(i + t), lz = z + sin(a) * r * .8;
      pose.position.set(lx, height(lx, lz) + .85 + .48 * sin(i + t * 1.3) + t * .09, lz);
      pose.scale.setScalar(fade * (.5 + .32 * sin(p + t * (1.8 + i % 4))));
      draw(lights, i);
    }
  }

  return {
    start,
    get active() { return kind; },
    update(dt, me, night, busy) {
      if (!kind) {
        if (busy || (wait -= dt) > 0) return;
        const main = night > .55 ? 'lights' : 'crows';
        start(last === main || (last && random() < .28) ? 'gust' : main, me);
      }
      elapsed += dt;
      // Leaves and lights keep the traveller company instead of staying where they began.
      if (kind !== 'crows') { x += me.vx * dt * .75; z += me.vz * dt * .75; }
      const left = duration[kind] - elapsed;
      if (left <= 0) return hide();
      const fade = smooth(0, 1.4, Math.min(elapsed, left));
      if (kind === 'crows') flock(elapsed);
      if (kind === 'gust') vortex(elapsed, fade);
      if (kind === 'lights') swarm(elapsed, fade);
      for (const mesh of groups[kind]) {
        mesh.visible = true;
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
