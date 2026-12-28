import * as out from './outskirts.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { findPath, clearWay } from './nav.js';
import { ray, collide } from './world.js';
import { DRESSING, POIS, SPAWNS } from './layout.js';
import { BONES, SOLID } from './traces.js';
import { STASHES, TRAILS } from './trails.js';
import { PROPS, EDGE, CURSED_Z, TREES, ROCKS, height } from './world.js';
import { YARD_SOLID, YARD_BOXES } from './yard.js';
import {
  CURSED_SITES as sites, CURSED_DRESSING as pieces, CURSED_FENCES as fences,
  CURSED_SIGNS as signs, CURSED_GIBBETS as ropes, CURSED_WIRES as wires,
  CURSED_BONES as bones, CURSED_WAKES as wakes, CURSED_CLEAR as clear,
  CURSED_STASHES as loot, CURSED_TRAILS as loops, CURSED_SPAWNS as packs,
  CURSED_LANES as lanes,
} from './cursed.js';

const pt = ([x,z]) => ({x,z});
const xy = p => [p.x,p.z];
const dist = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
const near = (p,a,b) => {
  const dx = b.x-a.x, dz = b.z-a.z;
  const t = Math.max(0, Math.min(1, ((p.x-a.x)*dx+(p.z-a.z)*dz)/(dx*dx+dz*dz)));
  return Math.hypot(p.x-a.x-t*dx,p.z-a.z-t*dz);
};
const segments = line => line.slice(1).map((p,i) => [pt(line[i]),pt(p)]);
const sized = (list,r) => list.map(p => ({...p,r}));
const gates = signs.map(s => ({x:s.x+4.5,z:CURSED_Z}));
const timber = fences.reduce((n,f) => n+1+segments(f.points).reduce((m,[a,b])=>m+Math.ceil(dist(a,b)/.8),0),0);
const count = timber + signs.length + ropes.length + wires.flatMap(w=>w.posts).length;
// traces.js appends outskirts timber after cursed timber, then posts, signs and ropes.
const extra = out.OUT_FENCES.reduce((n,f) => n+1+segments(f.points).reduce((m,[a,b])=>m+Math.ceil(dist(a,b)/.8),0),0);
const start = SOLID.length-count-extra-out.OUT_SIGNS.length-out.OUT_GIBBETS.length;
const added = [...pieces,...SOLID.slice(start,start+timber),
  ...SOLID.slice(start+timber+extra, start+count+extra-ropes.length),
  ...SOLID.slice(start+count+extra-ropes.length+out.OUT_SIGNS.length,start+count+extra+out.OUT_SIGNS.length)];
const fixed = [...DRESSING.filter(p=>!pieces.includes(p)),...SOLID.filter(p=>!added.includes(p)),...YARD_SOLID,
  ...sized(BONES.filter(p=>!bones.includes(p)),.3),...sized(STASHES.filter(p=>!loot.includes(p)),.5)];
const fresh = [...added,...sized(bones,.4),...sized(loot,.6),...sized(wakes,.85),...sized(packs,.85)];
const routes = lanes.flatMap(segments);

const visible = (a,b,r=0) => {
  const d = dist(a,b);
  return ray(a.x,a.z,(b.x-a.x)/d,(b.z-a.z)/d,d) >= d-r-1e-7;
};
function ride(a,b) {
  const path = findPath(...a,...b,.85);
  assert.ok(path, JSON.stringify([a,b]));
  for (const p of path) {
    assert.ok(clearWay(...a,...xy(p),.85));
    a = xy(p);
  }
  assert.deepEqual(a,b);
}

test('inventory, bounds and footprints', () => {
  assert.ok(pieces.length <= 420);
  const kinds = [...TREES,...ROCKS,'Barrel','Crate','Bonfire','Cart'];
  for (const p of pieces) assert.ok(kinds.includes(p.kind));
  for (const c of clear) assert.ok(PROPS.every(p=>dist(c,p)>=c.r));
  for (const [all,part] of [[DRESSING,pieces],[SPAWNS,packs],[TRAILS,loops],[STASHES,loot],[BONES,bones]])
    assert.deepEqual(all.filter(p=>part.includes(p)),part);
  const old = [...PROPS,...fixed];
  for (const p of [...SPAWNS,...TRAILS.flatMap(t=>t.points.map(pt))]) {
    for (const q of added) assert.ok(dist(p,q)>=q.r+.45,JSON.stringify([p,q]));
  }
  for (const [i,p] of fresh.entries()) {
    for (const q of [...old,...fresh.slice(i+1)]) {
      if (dist(p,q) < p.r+q.r-1e-6) assert.fail(JSON.stringify([p,q]));
    }
    for (const box of YARD_BOXES) assert.ok(dist(p,box)>Math.hypot(box.w,box.d)/2+p.r);
  }
  for (const p of [...fresh,...sites,...clear,...packs,...routes.flat(),...loops.flatMap(t=>t.points.map(pt))]) {
    for (const n of xy(p)) {
      assert.ok(Math.abs(n)+(p.r||0) <= EDGE);
      if (!added.includes(p) || pieces.includes(p)) assert.equal(n*10,Math.round(n*10));
    }
  }
});

test('passes and sheltered wakes', () => {
  assert.equal(gates.length,3);
  assert.equal(wakes.length,8);
  for (const [i,g] of gates.entries()) {
    const start = {x:g.x,z:g.z+20};
    assert.ok(dist(start,signs[i]) < 6 && visible(start,signs[i],.2));
    assert.match(signs[i].arms[0].text,/Проклятые/);
    assert.ok(clearWay(...xy(start),g.x,g.z-7,3));
    ride(xy(start),sites[2*i].ways[2]);
    for (const w of wakes) {
      assert.ok(w.z>CURSED_Z && w.z<=CURSED_Z+20 && !collide({...w},.85));
      for (let dx=-4;dx<=4;dx+=.5) assert.ok(!visible(w,{x:g.x+dx,z:g.z}), JSON.stringify([w,g]));
    }
  }
});

test('two open branches per ambush, screened chords and short sight lines', () => {
  assert.equal(lanes.length,8);
  for (const [i,line] of lanes.entries()) {
    const j = i>>1;
    assert.deepEqual(line[0],sites[j].ways[1]);
    assert.deepEqual(line.at(-1),sites[j+1].ways[0]);
    const ends = [pt(line[0]),pt(line.at(-1))];
    assert.ok(!visible(...ends),String(i));
    const cover = pieces.filter(p=>p.poi===loops[j].id && p.r>=1.5);
    assert.ok(cover.some(p=>dist(p,pt(line[1]))<=9));
    for (const o of cover) {
      // Both routes pass on opposite sides, even at the outside of the bend.
      const [a,b] = segments(line).find(([a,b])=>a.x<=o.x && b.x>=o.x);
      const z = a.z+(b.z-a.z)*(o.x-a.x)/(b.x-a.x);
      assert.ok((z-o.z)*(i%2?1:-1)>=4+o.r);
    }
    assert.ok(line.some(p=> (p[1]-ends[0].z)*(i%2?1:-1) >= 15));
    for (const [a,b] of segments(line)) {
      assert.ok(clearWay(...xy(a),...xy(b),4),JSON.stringify([a,b]));
      for (const o of [...fixed,...added,...PROPS]) assert.ok(near(o,a,b)>=4+o.r,JSON.stringify([a,b,o]));
      // The diameter of the convex hull bounds every shot, including both shoulders.
      for (const v of line) assert.ok(dist(a,pt(v))+8<=70 && dist(b,pt(v))+8<=70);
    }
  }
});

test('packs, closed patrols and caches', () => {
  assert.deepEqual([packs.length,loops.length,loot.length],[14,4,12]);
  for (const list of [packs,loops]) {
    assert.ok(list.some(p=>p.kind==='dead') && list.some(p=>p.kind==='bandits'));
  }
  assert.ok(packs.some(p=>p.kind==='brute'));
  for (const p of packs) {
    assert.ok(p.z+p.r<CURSED_Z && p.count.length===2 && p.count[0]>=1 && p.count[0]<=p.count[1]);
  }
  for (const group of [[...SPAWNS,...TRAILS],STASHES]) assert.equal(new Set(group.map(p=>p.id)).size,group.length);
  for (const p of [...packs,...loops,...loot]) assert.equal([...SPAWNS,...TRAILS,...STASHES].filter(q=>q.id===p.id).length,1);
  for (const p of [...packs,...loops]) {
    assert.ok(p.when==='night' ? p.kind==='dead' : p.when==='day' && ['bandits','brute'].includes(p.kind));
  }
  for (const p of [...packs,...loot]) {
    assert.ok(p.z<CURSED_Z && !collide({...p},.85),p.id);
    for (const g of gates) assert.ok(dist(p,g)>=25);
  }
  for (const p of loot) assert.ok([2,3].includes(p.rank));
  for (const t of loops) {
    assert.ok(t.loop);
    for (const [a,b] of segments([...t.points,t.points[0]])) {
      assert.ok(a.z<CURSED_Z && dist(a,b)>=8 && dist(a,b)<=25);
      assert.ok(clearWay(...xy(a),...xy(b),.85));
    }
  }
});

// Check a continuous approach, not just eight isolated pairs.
function chain(pool, path = []) {
  if (path.length >= 8) return true;
  return pool.some(p => {
    if (path.includes(p)) return false;
    const last = path.at(-1);
    if (last) {
      const gap = dist(last,p)-last.r-p.r;
      if (gap < 3-1e-6 || dist(last,p) > 7) return false;
    }
    return chain(pool,[...path,p]);
  });
}

test('five distinct sites, three gates and no central firing position', t => {
  assert.equal(sites.length,5);
  assert.equal(new Set(sites.map(p=>p.name)).size,5);
  for (const [i,s] of sites.entries()) {
    const adjacent = dist(s,sites[i-1]??sites[1]);
    assert.ok(adjacent>=60 && adjacent<=120);
    for (const p of [...POIS,...sites.slice(i+1)]) assert.ok(dist(s,p)>s.r+p.r);
    assert.ok(s.z+s.r<CURSED_Z && loot.some(p=>!dist(p,pt(s.heart))));
    assert.ok(s.ways.length>=2 && s.ways.length<=4);
    for (const w of s.ways) ride(w,s.heart);
    assert.ok(s.ways.some(w=>clearWay(...w,...s.heart,3)),s.id);
    // At the rock centre's x, even the extreme rays of the 3 m
    // heart disc are inside its silhouette (similar triangles).
    const west = pt(s.ways[0]);
    const screen = pieces.find(p=>p.poi===s.id && p.z===west.z && p.x>west.x && p.x<s.x-3);
    assert.ok(screen.r > 3*(screen.x-west.x)/(s.x-3-west.x));
    const pool = pieces.filter(p=>p.r && dist(s,p)<=25 &&
      Math.abs(ray(p.x,p.z+p.r+.1,0,-1,p.r+.1)-.1)<1e-6);
    assert.ok(chain(pool),s.id);
    let slope = 0;
    for (let x=s.x-s.r;x<=s.x+s.r;x+=.25) for (let z=s.z-s.r;z<=s.z+s.r;z+=.25) {
      const dx = height(x+.1,z)-height(x-.1,z), dz = height(x,z+.1)-height(x,z-.1);
      slope = Math.max(slope,Math.atan(Math.hypot(dx,dz)/.2)*180/Math.PI);
      if (dist({x,z},s)<=3 && !collide({x,z},.45)) {
        assert.ok(s.ways.some(w=>!visible({x,z},pt(w))),JSON.stringify([x,z]));
      }
    }
    t.diagnostic(s.id+' '+pool.length+' cover, '+slope.toFixed(2)+' degrees');
    assert.ok(slope<20);
  }
});
