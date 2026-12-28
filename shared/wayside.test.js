import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as way from './wayside.js';
import { EDGE, PLACES, CURSED_Z, GRAVES, PROPS, collide, roadDistance } from './world.js';
import { POIS, DRESSING, SPAWNS, CAMPS } from './layout.js';
import { BONES, SOLID } from './traces.js';
import { CURSED_SITES, CURSED_LANES, CURSED_WAKES, CURSED_SIGNS } from './cursed.js';
import { OUT_SITES } from './outskirts.js';
import { TRAILS, STASHES, REFUGES } from './trails.js';
import { STALLS } from './stalls.js';
import { HILL } from './hangman.js';

const { WAY_SCENES: scenes, WAY_DRESSING: props, WAY_BONES: bones,
  WAY_SIGNS: signs, WAY_FENCES: fences, WAY_SOLID: solid } = way;
const marks = [...Object.values(PLACES), ...POIS, ...OUT_SITES, ...CURSED_SITES];
const distance = (a,b) => Math.hypot(a.x-b.x, a.z-b.z);
const lines = [...CURSED_LANES, ...TRAILS.map(t => t.loop ? [...t.points,t.points[0]] : t.points)];
const segments = lines.flatMap(line => line.slice(1).map(([x,z],i) => {
  const [a,b] = line[i], u = x-a, v = z-b;
  return p => {
    const t = Math.max(0, Math.min(1, ((p.x-a)*u+(p.z-b)*v)/(u*u+v*v || 1)));
    return Math.hypot(p.x-a-t*u, p.z-b-t*v);
  };
}));
const verge = p => Math.min(roadDistance(p.x,p.z), ...segments.map(d => d(p)));

test('repeatable plans, unique IDs and phone budget', async () => {
  const again = await import('./wayside.js?repeat');
  for (const k of Object.keys(way)) assert.deepEqual(again[k], way[k]);
  const ids = [...scenes,...fences,...signs].map(p => p.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(scenes.length >= 150 && scenes.length <= 190);
  assert.ok(new Set(scenes.map(p => p.kind)).size >= 16);
  assert.ok(signs.length > 0 && signs.length <= 6);
  assert.ok(props.length + bones.length + signs.length + fences.reduce((n,f) => n+f.points.length,0) <= 900);
  const glb = readFileSync(new URL('../client/public/assets/props.glb', import.meta.url));
  const models = JSON.parse(glb.subarray(20,20+glb.readUInt32LE(12)));
  const names = new Set(models.nodes.filter(n => n.mesh != null).map(n => n.name));
  for (const p of props) {
    assert.ok(names.has(p.kind) && p.r >= 0);
    assert.ok(scenes.some(s => s.id === p.poi && distance(p,s)+p.r <= s.r));
  }
  for (const b of bones) assert.ok(['ribs','cross','skull'].includes(b.kind));
  for (const f of fences) assert.ok(['rail','iron','pale'].includes(f.kind));
  for (const p of [...bones,...props]) assert.ok(Number.isFinite(p.rot) && p.s > 0);
  for (const s of signs) assert.match(s.arms[0].text, /^[А-ЯЁа-яё ]{1,18}$/);
});

test('distinct neighbours and clear verges, passes and encounters', () => {
  const existing = [...PROPS,...GRAVES,...DRESSING,...SOLID,...BONES,...STASHES]
    .filter(p => !props.includes(p) && !solid.includes(p) && !bones.includes(p));
  const stops = [...STALLS,...CAMPS,...REFUGES,...CURSED_WAKES];
  const passes = CURSED_SIGNS.map(p => ({ x:p.x+4.5, z:CURSED_Z }));
  for (const [i,s] of scenes.entries()) {
    assert.ok(Math.max(Math.abs(s.x),Math.abs(s.z))+s.r+2 < EDGE);
    for (const q of scenes.slice(i+1)) assert.ok(distance(s,q) > (s.kind === q.kind ? 100 : s.r+q.r+4));
    assert.ok(verge(s) >= 3.5+s.r, s.id);
    for (const p of [...marks,HILL,...SPAWNS]) assert.ok(distance(s,p) >= s.r+p.r, s.id);
    for (const p of stops) assert.ok(distance(s,p) >= s.r+6, s.id);
    for (const p of passes) assert.ok(Math.abs(s.x-p.x) > 7 || s.z < p.z-14 || s.z > p.z+27, s.id);
    for (const p of existing) assert.ok(distance(s,p) >= s.r+(p.r || .4), s.id);
  }
  assert.ok(scenes.filter(s => s.z < CURSED_Z).length >= 20);
  assert.ok(scenes.filter(s => verge(s) <= 15).length >= scenes.length / 3);
  const pieces = [...props,...solid,...bones];
  for (const [i,p] of pieces.entries()) {
    assert.ok(scenes.some(s => distance(s,p)+(p.r || .4) <= s.r));
    for (const q of pieces.slice(i+1)) {
      if (solid.includes(p) && solid.includes(q)) continue;
      assert.ok(distance(p,q) >= (p.r || .4)+(q.r || .4), JSON.stringify([p,q]));
    }
  }
});

test('even the corners of each two-metre square are within 45 m', () => {
  // The nearest sample is at most sqrt(2) metres away, including at the edge.
  const all = [...marks,...scenes], limit = (45-Math.SQRT2)**2;
  for (let x=-EDGE; x<=EDGE; x+=2) for (let z=-EDGE; z<=EDGE; z+=2) {
    if (!all.some(p => (x-p.x)**2+(z-p.z)**2 <= Math.max(limit, p.r**2))) assert.fail([x,z].join(','));
  }
});

test('continuous foot and horse circuits with or without the lists installed', () => {
  const obstacles = [...props.filter(p => p.r), ...solid];
  for (const s of scenes) {
    const local = obstacles.filter(p => distance(p,s) < 8);
    for (const r of [.45,.9]) {
      const radius = s.r+1.1, steps = 180;
      // Pad each sample by half the arc to cover the space between samples.
      const pad = r + Math.PI*radius/steps;
      for (let i=0; i<steps; i++) {
        const a = i*2*Math.PI/steps;
        const p = { x:s.x+radius*Math.sin(a), z:s.z+radius*Math.cos(a) };
        assert.ok(!collide(p,pad) && local.every(q => distance(p,q) >= pad+q.r), s.id);
      }
    }
  }
});
