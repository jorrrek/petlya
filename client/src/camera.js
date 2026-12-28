// The eye of the game. It never turns: on foot it looks down at a fight, in the saddle it drops lower, pulls back and looks ahead.
import * as THREE from 'three';
import { HORSE } from '../../shared/move.js';
import { shared } from './look.js';

const PITCH = 47, NEAR = 15.5, FOV = 34;

export function createCamera(renderer, height) {
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 190);
  const focus = new THREE.Vector3(), lead = new THREE.Vector2(), push = new THREE.Vector2(), pushV = new THREE.Vector2(), spot = new THREE.Vector3();
  let ride = 0, fast = 0, zoom = 0, big = 0, tremble = 0, punch = 0, time = 0;

  return {
    camera, focus,
    jump(x, z) { zoom = 0; focus.set(x, height(x, z) + 1, z); lead.set(0, 0); },
    /** A blow moves the eye along with it and lets it spring back. Metres. */
    kick(dx, dz, m) { pushV.x += dx * m * 26; pushV.y += dz * m * 26; },
    /** Heavy things shake the ground. */
    shake(power) { tremble = Math.min(1, Math.max(tremble, power)); },
    /** The picture tightens for an instant. */
    punch(k) { punch = Math.max(punch, k); },
    /** The point of the ground under the cursor. */
    ground(px, py, out) {
      out.set((px / innerWidth) * 2 - 1, 1 - (py / innerHeight) * 2, 0.5).unproject(camera).sub(camera.position);
      const k = (focus.y - camera.position.y) / out.y;
      return out.multiplyScalar(k).add(camera.position);
    },
    /** me: { x, z, vx, vz }, riding: bool, look: extra metres towards what is aimed at. giant: { x, z } of somebody who does not fit into the picture. */
    update(dt, me, riding, look, giant = null) {
      const ease = (r) => 1 - Math.exp(-r * dt);
      time += dt;
      ride += ((riding ? 1 : 0) - ride) * ease(2.2);
      fast += (Math.min(1, Math.hypot(me.vx, me.vz) / HORSE.spur) * ride - fast) * ease(1.8);
      // A giant pushes the eye back and pulls it towards himself, never so far that one's own feet leave the picture.
      const gx = giant ? giant.x - me.x : 0, gz = giant ? giant.z - me.z : 0, far = Math.hypot(gx, gz) || 1;
      big += ((giant ? 1 - THREE.MathUtils.smoothstep(far, 16, 30) : 0) - big) * ease(1.6);
      const lean = Math.min(far * 0.4, 4.2) * big / far;
      // The lead never carries the rider further than a third of the way to the edge of the screen.
      const ahead = 0.24 + 0.3 * ride, widest = 6.2 * Math.min(1, camera.aspect / 1.78), deepest = 4.6;
      const lx = THREE.MathUtils.clamp(me.vx * ahead, -widest, widest) + look.x + gx * lean, lz = THREE.MathUtils.clamp(me.vz * ahead, -deepest, deepest) + look.z + gz * lean;
      lead.x += (lx - lead.x) * ease(2.4);
      lead.y += (lz - lead.y) * ease(2.4);
      focus.x += (me.x + lead.x - focus.x) * ease(9);
      focus.z += (me.z + lead.y - focus.z) * ease(9);
      focus.y += (height(me.x, me.z) + 1 + 1.3 * big - focus.y) * ease(4);

      for (let left = dt; left > 0; left -= 0.008) {
        const h = Math.min(left, 0.008);
        pushV.addScaledVector(push, -420 * h).multiplyScalar(Math.max(0, 1 - 30 * h));
        push.addScaledVector(pushV, h);
      }
      tremble = Math.max(0, tremble - dt * 2.6);
      punch = Math.max(0, punch - dt * 5);
      const jolt = tremble * tremble * 0.32, jx = Math.sin(time * 71) * jolt, jy = Math.sin(time * 83 + 1) * jolt;

      const pitch = THREE.MathUtils.degToRad(PITCH - 10 * ride), dist = NEAR + 4.5 * ride + 4 * fast + 5.5 * big * (1 - 0.5 * ride);
      const x = focus.x + push.x + jx, z = focus.z + push.y + Math.cos(pitch) * dist;
      // Behind the southern cliffs the ground rises: stay above it and look down more steeply.
      const y = Math.max(focus.y + Math.sin(pitch) * dist, height(x, z) + 2.5) + jy;
      camera.position.set(x, y, z);
      camera.lookAt(focus.x + push.x + jx, focus.y + jy, focus.z + push.y);
      // Hold the framing between shots, even when the weapon starts to settle again.
      zoom += ((look.sighting ? 1 : 0) - zoom) * ease(look.sighting ? 5 : 8);
      const fov = (FOV + 6 * fast) * (1 - 0.05 * punch - 0.095 * zoom * (1 - 0.6 * big));
      if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
      camera.updateMatrixWorld();
    },
    /** Tells the world where the hero is on screen, so walls and trees in front of him dissolve. */
    reveal(body) {
      const ratio = renderer.getPixelRatio();
      spot.copy(body).setY(body.y + 1).applyMatrix4(camera.matrixWorldInverse);
      const depth = -spot.z;
      spot.applyMatrix4(camera.projectionMatrix);
      shared.focus.value.set((spot.x + 1) / 2 * innerWidth * ratio, (spot.y + 1) / 2 * innerHeight * ratio, depth);
      shared.fadeRadius.value = innerHeight * ratio * 0.2;
    },
    /** Screen pixels of a world point, and whether it is in the picture. */
    screen(p) {
      spot.copy(p).project(camera);
      return { x: (spot.x + 1) * innerWidth / 2, y: (1 - spot.y) * innerHeight / 2, seen: spot.z < 1 && Math.abs(spot.x) < 1.05 && Math.abs(spot.y) < 1.05 };
    },
  };
}
