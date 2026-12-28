// The people who trade: they stand at their places, look at whoever comes up, talk with their hands. Nobody fights them.
import * as THREE from 'three';
import { SMITH, TRADER, ROAMER } from '../../shared/trade.js';
import { wrap } from '../../shared/move.js';
import { HERO_LIGHT, Person } from './actors.js';
import { buildWagon } from './ruins.js';

const SEEN = 60, NOTICE = 7;
const LINES = {
  smith: ['Железо помнит, кого резало.', 'Перекую. Но оно останется собой.', 'Чужое правило приживётся. Не сразу.'],
  trader: ['Смотри, но не трогай.', 'Шкуры беру. Кости беру. Долги не беру.', 'Вчерашнего уже нет.'],
  roamer: ['Не спрашивай, с кого снял.', 'Завтра меня здесь не будет.', 'Это тебя само выбрало.'],
};

export function createFolk({ kit, scene, height, planks, ui }) {
  const people = [];
  function hire(id, model, at, { scale = 1, idle = 'Idle_FoldArms_Loop', act = 'Interact', long = 2, tone = 0xffffff }) {
    const body = new Person(model.scene, kit.human, { ...HERO_LIGHT, idle, scale });
    body.material.color.multiply(new THREE.Color(tone));
    scene.add(body.group);
    const one = { id, body, at, face: at.rot ?? 0, act, long, wait: 3, met: false };
    people.push(one);
    return one;
  }
  hire('smith', kit.foes.bandit_b, SMITH, { scale: 1.1, act: 'Fixing_Kneeling', long: 5.2, tone: 0xb9a48e });
  hire('trader', kit.heroF, TRADER, { idle: 'Idle_FoldArms_Loop', tone: 0xa99e90 });
  const roamer = hire('roamer', kit.foes.bandit_a, { ...ROAMER, x: 0, z: 1e4, rot: 0 }, { idle: 'Idle_Talking_Loop', tone: 0x9d8fa6 });
  const wagon = buildWagon({ planks });
  wagon.group.visible = false;
  scene.add(wagon.group);

  return {
    lamp: null,
    /** Where the wandering one has stopped today. */
    camp({ x, z, rot }) {
      const s = Math.sin(rot), c = Math.cos(rot);
      wagon.group.position.set(x, height(x, z), z);
      wagon.group.rotation.y = rot;
      wagon.group.visible = true;
      Object.assign(roamer.at, { x: x + 2.1 * c + 0.9 * s, z: z - 2.1 * s + 0.9 * c, rot: rot + Math.PI / 2 });
      roamer.face = roamer.at.rot;
      const { x: lx, y, z: lz } = wagon.lamp;
      this.lamp = { x: x + lx * c + lz * s, y: height(x, z) + y, z: z - lx * s + lz * c };
    },
    get roamer() { return wagon.group.visible ? roamer.at : null; },
    /** Whom one can talk to from here. */
    near(me) { return people.find((o) => Math.hypot(o.at.x - me.x, o.at.z - me.z) < 2.9)?.id ?? null; },
    update(dt, me) {
      for (const o of people) {
        const { body, at } = o, dx = me.x - at.x, dz = me.z - at.z, d = Math.hypot(dx, dz);
        if (!(body.group.visible = d < SEEN)) continue;
        const goal = d < NOTICE ? Math.atan2(dx, dz) : at.rot;
        o.face += wrap(goal - o.face) * (1 - Math.exp(-4 * dt));
        if (d < NOTICE && !o.met) { o.met = true; const list = LINES[o.id]; ui.say(list[Math.floor(Math.random() * list.length)]); }
        if (d > 25) o.met = false;
        if ((o.wait -= dt) < 0) { o.wait = 9 + Math.random() * 12; body.play(o.act, 0, o.long, o.long, { fade: 0.3, out: 0.4 }); }
        body.group.position.set(at.x, height(at.x, at.z), at.z);
        body.group.rotation.y = o.face;
        body.update(dt, { face: o.face });
      }
    },
  };
}
