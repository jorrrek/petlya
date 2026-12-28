// The guarded wagon as it is seen: the server says how far along the road it has come, the rest is worked out here.
import * as THREE from 'three';
import { CONVOY, HARNESS, ROUTES, placeBy, wagonAt, wagonBlocks } from '../../shared/convoy.js';
import { collide } from '../../shared/world.js';
import { Horse, Person } from './actors.js';
import { buildCart } from './ruins.js';

const SEEN = 130, FLED = 9; // metres; seconds the driver and his horse are seen running

/** world: { scene, kit, height, planks, ui, audio, ear, hoof } */
export function createConvoy({ scene, kit, height, planks, ui, audio, ear, hoof }) {
  const cart = buildCart({ planks }), horse = new Horse(kit), driver = new Person(kit.foes.bandit_a.scene, kit.human, { bright: 1.9, rim: 2 });
  const STAND = driver.names.idle, h = { x: 0, z: 0, face: 0, v: 0, lean: 0, skid: false, jump: 0, rear: 0 }, man = { x: 0, z: 0, face: 0 };
  horse.select('horse');
  horse.onHoof = hoof;
  cart.group.rotation.order = 'YXZ';
  for (const g of [cart.group, horse.group, driver.group]) { g.visible = false; scene.add(g); }
  let c = null, at = null, v = 0, fled = 0, took = false, near = Infinity, greeted = false, blocks = [];

  return {
    tell(m) {
      if (!m) {
        if (c && c.state !== 'open') ui.say('Обоз ушёл.');
        c = at = null;
        greeted = true;
        blocks = [];
        return;
      }
      if (!c || c.id !== m.id) {
        c = { ...m };
        took = false;
        fled = 0;
        v = m.v;
        if (m.state !== 'open') ui.say(`Обоз с охраной ${greeted ? 'вышел' : 'идёт'} ${ROUTES[m.route].name}.`);
        else fled = FLED;
      } else {
        if (m.state === 'open' && c.state !== 'open') {
          Object.assign(man, { x: driver.group.position.x, z: driver.group.position.z, face: h.face + Math.PI * 0.75 });
          audio.neigh(ear(h.x, h.z));
          if (near < 70) ui.say('Охрана легла. Груз можно забрать.');
        }
        // A small difference is made up on the way, not jumped over.
        Object.assign(c, m, { s: Math.abs(m.s - c.s) > 4 ? m.s : c.s, goal: m.s });
      }
      greeted = true;
    },
    shared() { took = true; },
    /** For the compass and the map: where it is, as long as there is something in it for us. */
    get mark() { return at && !(c.state === 'open' && took) ? { x: at.x, z: at.z, name: 'Обоз' } : null; },
    near(me) { return !!at && c.state === 'open' && !took && Math.hypot(at.x - me.x, at.z - me.z) < CONVOY.reach; },
    /** Keeps somebody out of the boards. */
    block(p, r) {
      for (const b of blocks) {
        const dx = p.x - b.x, dz = p.z - b.z, d = Math.hypot(dx, dz), room = b.r + r;
        if (d < room && d > 1e-3) { p.x = b.x + (dx / d) * room; p.z = b.z + (dz / d) * room; }
      }
    },
    update(dt, me) {
      if (!c) { cart.group.visible = horse.group.visible = driver.group.visible = false; return; }
      v += (c.v - v) * (1 - Math.exp(-3 * dt));
      const step = v * dt;
      c.s += step;
      if (c.goal !== undefined) { c.goal += c.v * dt; c.s += (c.goal - c.s) * (1 - Math.exp(-2 * dt)); }
      at = wagonAt(c.route, Math.min(c.s, ROUTES[c.route].length));
      const open = c.state === 'open', seen = (near = Math.hypot(at.x - me.x, at.z - me.z)) < SEEN, g = cart.group;
      blocks = seen ? wagonBlocks(at, !open) : [];
      g.visible = seen;
      if (open) fled += dt;
      horse.group.visible = driver.group.visible = seen && fled < FLED;
      if (!seen) return;
      const front = placeBy(at, 1.6, 0), back = placeBy(at, -1.6, 0), left = placeBy(at, 0, 0.9), right = placeBy(at, 0, -0.9), y = height(at.x, at.z);
      g.position.set(at.x, y, at.z);
      g.rotation.set(-Math.atan2(height(front.x, front.z) - height(back.x, back.z), 3.2), at.face, Math.atan2(height(left.x, left.z) - height(right.x, right.z), 1.8) + Math.sin(c.s * 2.1) * 0.012);
      cart.roll(step);
      if (fled >= FLED) return;

      if (open) {
        // The traces are cut: the horse makes off one way, the driver the other.
        h.v = Math.min(11, h.v + 6 * dt);
        h.face += 0.35 * dt * Math.max(0, 1 - fled / 2);
        h.x += Math.sin(h.face) * h.v * dt;
        h.z += Math.cos(h.face) * h.v * dt;
        collide(h, 0.7);
        driver.names.idle = STAND;
        man.x += Math.sin(man.face) * 5.4 * dt;
        man.z += Math.cos(man.face) * 5.4 * dt;
        collide(man, 0.4);
        driver.update(dt, { speed: 5.4, heading: man.face, face: man.face });
        driver.group.position.set(man.x, height(man.x, man.z), man.z);
        driver.group.rotation.set(0, man.face, 0);
      } else {
        Object.assign(h, placeBy(at, HARNESS, 0), { face: at.face, v });
        driver.names.idle = 'Driving_Loop';
        driver.update(dt, { face: at.face });
        driver.group.position.copy(g.localToWorld(SEAT.clone()));
        driver.group.quaternion.copy(g.quaternion);
      }
      horse.update(dt, h, height);
    },
  };
}
const SEAT = new THREE.Vector3(0, 0.82, 1.6); // his feet, when he sits on the bench
