import { PLACES, CURSED_Z, EDGE, GRAVES, collide, roadDistance } from './world.js';
import { SPAWNS, DRESSING, POIS } from './layout.js';
import { STASHES, TRAILS } from './trails.js';
import { OUT_RUINS, OUT_SITES } from './outskirts.js';
import { BONES, SIGNS, GIBBETS } from './traces.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { STALLS } from './stalls.js';
import { findPath, clearWay } from './nav.js';
import { RUINS } from './ruins.js';
import { CURSED_SITES } from './cursed.js';

const dist = (a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const threats = [...SPAWNS,...TRAILS.flatMap(t=>t.points.map(([x,z])=>({x,z})))];
const avoid = [...GRAVES,...STASHES,...BONES,...DRESSING];

test('merchant stops cover all four roads and the Cursed Lands', () => {
  assert.equal(STALLS.length,14);
  const county = STALLS.filter(p=>p.z>=CURSED_Z);
  assert.equal(county.length,12);
  for (const side of [p=>p.x < -90,p=>p.x>80,p=>p.z < -150,p=>p.z>60])
    assert.ok(county.some(side));
  for (const p of county) {
    const d = roadDistance(p.x,p.z);
    assert.ok(d>=6 && d<=14,p.id);
  }
  for (const key of ['id','name']) assert.equal(new Set(STALLS.map(p=>p[key])).size,14);
  for (const p of STALLS) {
    assert.match(p.id,/^[a-z-]+$/);
    assert.match(p.name,/^[а-яё][а-яёА-ЯЁ -]{2,44}$/u);
    assert.ok(Number.isFinite(p.rot));
    assert.ok(STALLS.every(q=>p===q || dist(p,q)>20),p.id);
    assert.ok(dist(p,PLACES.town)>90 && Math.max(Math.abs(p.x),Math.abs(p.z))+5<=EDGE,p.id);
    assert.ok(!collide({...p},5),p.id);
    assert.ok(threats.every(q=>dist(p,q)>=25),p.id);
    assert.ok(avoid.every(q=>dist(p,q)>=5),p.id);
    assert.ok(OUT_RUINS.every(q=>dist(p,q)>=5+RUINS[q.kind].r),p.id);
  }
});

for (const radius of [.45,.85]) test('merchant routes from crossing, radius '+radius, () => {
  for (const p of STALLS) {
    let a = PLACES.crossing;
    const path = findPath(a.x,a.z,p.x,p.z,radius);
    assert.ok(path,p.id);
    for (const b of path) {
      assert.ok(clearWay(a.x,a.z,b.x,b.z,radius),p.id);
      a = b;
    }
    assert.equal(dist(a,p),0,p.id);
  }
});

test('rumours point to nearby landmarks', () => {
  const stop = Object.fromEntries(STALLS.map(p=>[p.id,p]));
  const near = (id,r) => q => dist(stop[id],q)<=r;
  const south = (id,q,r) => assert.ok(stop[id].z>q.z && near(id,r)(q),id);
  assert.ok(stop.burial.x>PLACES.graveyard.x && GRAVES.some(near('burial',8)));
  const crosses = BONES.filter(q=>q.kind==='cross' && near('crosses',12)(q));
  for (const dir of [-1,1]) assert.ok(crosses.some(q=>dir*(q.x-stop.crosses.x)>0));
  south('mill',OUT_SITES.find(q=>q.name==='Сухой помол'),40);
  for (const [id,text] of [['camp','Ночной привал'],['pen','Пустой выгон'],
    ['turn','Развилка'],['church','Немая церковь']])
    assert.ok(SIGNS.some(q=>near(id,14)(q) && q.arms.some(a=>a.text===text)),id);
  assert.ok(near('fork',14)(PLACES.crossing) && SIGNS.some(near('fork',7)));
  assert.ok(DRESSING.some(q=>near('spur',11)(q) && q.kind.includes('Tree_Dead')));
  assert.ok(near('spur',15)(POIS.find(q=>q.name==='Каменный навес')));
  assert.ok(stop.hill.x<PLACES.gallows.x && near('hill',PLACES.gallows.r)(PLACES.gallows));
  const fire = POIS.find(q=>q.name==='Запас');
  south('fire',fire,30);
  assert.ok(stop.fire.x<fire.x);
  assert.ok(BONES.some(q=>q.kind==='skull' && near('pass',8)(q)));
  south('convoy',CURSED_SITES.find(q=>q.name==='Последний обоз'),33);
  assert.equal(GIBBETS.filter(q=>near('nooses',37)(q) && q.z<stop.nooses.z).length,3);
});
