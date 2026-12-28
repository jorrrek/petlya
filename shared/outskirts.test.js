import test from 'node:test';
import assert from 'node:assert/strict';
import { EDGE, PLACES, PROPS, TREES, ROCKS, collide, roadDistance } from './world.js';
import { RUINS, ruinBoxes } from './ruins.js';
import { POIS, DRESSING, SPAWNS } from './layout.js';
import { CURSED_SITES } from './cursed.js';
import { STASHES, TRAILS } from './trails.js';
import { SOLID, BONES } from './traces.js';
import { clearWay } from './nav.js';
import * as out from './outskirts.js';

const { OUT_SITES: sites, OUT_RUINS: ruins, OUT_DRESSING: pieces, OUT_BONES: bones,
  OUT_GIBBETS: ropes, OUT_SIGNS: signs, OUT_FENCES: fences, OUT_CLEAR: clear,
  OUT_SPAWNS: packs, OUT_TRAILS: walks, OUT_STASHES: caches } = out;
const { town, gallows, graveyard, crossing } = PLACES;
const old = [...POIS,...CURSED_SITES,graveyard,gallows,crossing,{ ...town, r:62 }];
const dist = (p,q) => Math.hypot(p.x-q.x,p.z-q.z);
const pt = ([x,z]) => ({ x,z });
const range = (n,a,b) => assert.ok(n>=a && n<=b, [n,a,b].join(' '));
const unique = ps => assert.equal(new Set(ps.map(p=>p.id)).size,ps.length);
function outside(p,r=0) {
  const id = JSON.stringify(p);
  assert.ok(Math.max(Math.abs(p.x),Math.abs(p.z))+r<=EDGE,id);
  assert.ok(roadDistance(p.x,p.z)>=4+r,id);
  for (const q of old) assert.ok(dist(p,q)>=q.r+r,id);
}
function precision(v) {
  if (typeof v==='number') assert.equal(v,Number(v.toFixed(2)));
  else if (v && typeof v==='object') for (const part of Object.values(v)) precision(part);
}

test('county inventory and plans', () => {
  precision(out);
  for (const [list,a,b] of [[sites,46,56],[ruins,75,110],[pieces,260,420],[fences,25,45],
    [bones,80,140],[ropes,10,18],[signs,6,12],[packs,85,110],[walks,10,14],[caches,34,46]])
    range(list.length,a,b);
  const minima = { house:12,barn:10,church:4,crypt:4,mine:5,tower:6,windmill:4,
    tent:16,wagon:14,well:8,hut:8,chimney:12 };
  for (const [kind,n] of Object.entries(minima)) assert.ok(ruins.filter(p=>p.kind===kind).length>=n,kind);
  for (const list of [sites,signs,fences,STASHES,[...SPAWNS,...TRAILS]]) unique(list);
  range(sites.filter(p=>p.name).length/sites.length,.4,.6);
  for (const p of sites) {
    assert.match(p.id,/^out-/);
    if (p.name!==null) assert.match(p.name,/^[А-ЯЁа-яё-]+(?: [а-яё-]+){0,2}$/u);
    assert.match(p.story,/^[А-ЯЁ][а-яё ,—-]+\.$/u);
    range(p.r,8,16);
    outside(p,p.r);
    assert.ok(sites.every(q=>p===q || dist(p,q)>=p.r+q.r),p.id);
    assert.ok(!collide({...p},6),p.id);
    assert.ok([...packs,...caches].some(q=>dist(p,q)<=p.r),p.id);
    assert.ok(Array.from({length:36},(_,i)=>i*Math.PI/18).some(a=>
      clearWay(p.x,p.z,p.x+18*Math.sin(a),p.z+18*Math.cos(a),1.3)),p.id);
  }
  for (const p of ruins) {
    assert.ok(RUINS[p.kind] && Number.isFinite(p.rot));
    assert.ok(dist(p,sites.find(s=>s.id===p.site))<16);
    for (const q of PROPS) if (dist(p,q)<11) assert.ok(gap({...p,...RUINS[p.kind]},q)>=q.r,p.site);
  }
  for (const p of pieces) {
    const s = sites.find(q=>q.id===p.poi);
    assert.ok(s && dist(p,s)+p.r<=s.r && p.s>0 && Number.isFinite(p.rot));
    const base = ROCKS.includes(p.kind)?.75:TREES.includes(p.kind)?.42:
      ({ Cart:1, Barrel:.4, Crate:.5, Bonfire:0 })[p.kind];
    assert.equal(p.r,base*p.s);
  }
  for (const b of bones) assert.ok(['ribs','cross','skull'].includes(b.kind) && b.s>0 && Number.isFinite(b.rot));
  for (const g of ropes) assert.ok(g.body && g.s>0 && Number.isFinite(g.rot));
  for (const s of signs) {
    range(roadDistance(s.x,s.z),4,10);
    for (const arm of s.arms) {
      const p = sites.find(p=>p.name===arm.text);
      assert.ok(Math.cos(Math.atan2(p.x-s.x,p.z-s.z)-arm.rot)>.99);
    }
  }
  for (const c of clear) assert.ok(c.r>0 && PROPS.every(p=>dist(p,c)>=c.r));
});

// Separating axes for rotated walls. Adjoining walls of one ruin share their corners.
const axes = b => [[Math.cos(b.rot),-Math.sin(b.rot)],[Math.sin(b.rot),Math.cos(b.rot)]];
const dot = ([x,z],[a,b]) => x*a+z*b;
function span(b,u) {
  const [x,z] = axes(b);
  return (b.w*Math.abs(dot(x,u))+b.d*Math.abs(dot(z,u)))/2;
}
function gap(b,p) {
  const v = [p.x-b.x,p.z-b.z], [x,z] = axes(b);
  return Math.hypot(Math.max(0,Math.abs(dot(x,v))-b.w/2),Math.max(0,Math.abs(dot(z,v))-b.d/2));
}
const sized = (ps,r) => ps.map(p=>({...p,r}));
test('walls, timber, scatter and loose objects do not overlap', () => {
  const walls = ruins.flatMap(parent=>ruinBoxes(parent).map(b=>({...b,parent})));
  const loose = [...pieces,...sized(bones,.3),...sized(caches,.45)];
  const fixed = [...PROPS,...SOLID,...DRESSING.filter(p=>!pieces.includes(p)),
    ...sized(BONES.filter(p=>!bones.includes(p)),.3),...sized(STASHES.filter(p=>!caches.includes(p)),.45)];
  for (const f of fences) {
    assert.ok(['rail','pale'].includes(f.kind) && f.points.length>=2 && !f.gaps.length);
    for (const [i,v] of f.points.entries()) {
      outside(pt(v),.3);
      if (i) range(dist(pt(v),pt(f.points[i-1])),1,3);
    }
  }
  for (const s of [...signs,...ropes]) outside(s,.35);
  for (const p of loose) {
    outside(p,p.r);
    for (const q of fixed) if (dist(p,q)<p.r+q.r) assert.fail(JSON.stringify([p,q]));
    fixed.push(p);
  }
  for (const b of walls) {
    outside(b,Math.hypot(b.w,b.d)/2);
    for (const q of fixed) if (dist(b,q)<12 && gap(b,q)<(q.r||.25)) assert.fail(JSON.stringify([b,q]));
    for (const a of walls) if (a.parent!==b.parent && dist(a,b)<15) {
      assert.ok([...axes(a),...axes(b)].some(u=>
        Math.abs(dot(u,[a.x-b.x,a.z-b.z]))>=span(a,u)+span(b,u)),b.parent.site);
    }
  }
});

test('front doors and both barn gates', () => {
  for (const p of ruins) {
    if (!['house','hut','barn','church','mine','tower'].includes(p.kind)) continue;
    const length = RUINS[p.kind].d/2+2, x = length*Math.sin(p.rot), z = length*Math.cos(p.rot);
    const barn = p.kind==='barn';
    assert.ok(clearWay(p.x+x,p.z+z,p.x-(barn?x:0),p.z-(barn?z:0),barn?1.1:.45),p.site);
  }
});

test('encounters, patrols and cache ranks', () => {
  const schedule = { bandits:['day','any'], coyotes:['day','any'], brute:['any'], dead:['night'] };
  for (const p of [...packs,...walks]) assert.ok(schedule[p.kind].includes(p.when));
  assert.ok(packs.filter(p=>p.kind==='brute').length<=6);
  const sizes = [[1,2],[2,3],[3,5]];
  for (const [i,size] of sizes.entries()) {
    const share = packs.filter(p=>String(p.count)===String(size)).length/packs.length;
    assert.ok(Math.abs(share-[.55,.35,.1][i])<.03);
  }
  for (const p of packs) {
    outside(p);
    assert.ok(p.r>0 && dist(p,town)>=72 && dist(p,gallows)>=62);
    assert.deepEqual(p.count,sizes[p.count[0]-1]);
    if (dist(p,town)<=140) assert.deepEqual(p.count,[1,2]);
    if (p.kind==='brute') assert.ok(dist(p,town)>=170);
    for (const q of SPAWNS) if (p!==q && (p.when===q.when || p.when==='any' || q.when==='any'))
      assert.ok(dist(p,q)>=24,p.id+' '+q.id);
  }
  for (const t of walks) {
    assert.ok(t.loop===false && t.points.length>=2 && Number.isInteger(t.count) && t.count>0);
    for (const v of [t.points[0],t.points.at(-1)]) assert.ok(sites.some(p=>dist(p,pt(v))<=p.r));
    for (const v of t.points) for (const q of SPAWNS) {
      if (q.when==='any' || q.when===t.when) assert.ok(dist(pt(v),q)>=24,t.id+' '+q.id);
    }
    for (let i=1;i<t.points.length;i++) {
      const a = pt(t.points[i-1]), b = pt(t.points[i]);
      range(dist(a,b),8,25);
      assert.ok(clearWay(a.x,a.z,b.x,b.z,.9),t.id);
      for (let j=0;j<=50;j++) {
        const p = {x:a.x+(b.x-a.x)*j/50,z:a.z+(b.z-a.z)*j/50};
        outside(p);
        assert.ok(dist(p,town)>=72 && dist(p,gallows)>=62,t.id);
      }
    }
  }
  assert.deepEqual([1,2,3].map(rank=>caches.filter(p=>p.rank===rank).length),[24,10,4]);
  for (const c of caches) {
    assert.match(c.hint,/^[А-ЯЁ].{1,44}$/u);
    assert.ok(Number.isFinite(c.face) && ['satchel','chest','grave','cart'].includes(c.look));
    if (c.rank===3) assert.ok(c.z < -140);
  }
});

for (const when of ['day','night']) test(when+' coverage by distinct groups', t => {
  const groups = [...SPAWNS,...TRAILS].filter(p=>p.when===when || p.when==='any')
    .map(p=>p.points?.map(pt) ?? [p]);
  let total=0, near=0, min=Infinity;
  for (let x=-EDGE;x<=EDGE;x+=8) for (let z=-EDGE;z<=EDGE;z+=8) {
    if (dist({x,z},town)<75 || dist({x,z},gallows)<60) continue;
    let n=0, best=Infinity;
    for (const points of groups) {
      let r=Infinity;
      for (const p of points) r=Math.min(r,(p.x-x)**2+(p.z-z)**2);
      if (r<=70**2) n++;
      best=Math.min(best,r);
    }
    assert.ok(n>=2,[x,z].join(','));
    min=Math.min(min,n);
    if (best<=45**2) near++;
    total++;
  }
  t.diagnostic(when+' minimum '+min+', close '+near+'/'+total+' = '+(100*near/total).toFixed(2)+'%');
  assert.ok(near>=total*.8);
});

for (const r of [.45,.85]) test('flood from crossing, radius '+r, () => {
  const width=2*EDGE+1, seen=new Uint8Array(width*width), queue=new Int32Array(seen.length);
  const index=(x,z)=>(z+EDGE)*width+x+EDGE;
  let size=0;
  function visit(i) {
    seen[i]=1;
    queue[size++]=i;
  }
  visit(index(crossing.x,crossing.z));
  for (let head=0;head<size;head++) {
    const i=queue[head], x=i%width-EDGE, z=Math.floor(i/width)-EDGE;
    for (const j of [i-1,i+1,i-width,i+width]) {
      if (seen[j]!==0) continue;
      const a=j%width-EDGE,b=Math.floor(j/width)-EDGE;
      if (Math.abs(a-x)<=1 && clearWay(x,z,a,b,r)) visit(j);
    }
  }
  const interiors=ruins.filter(p=>['house','hut','barn','church'].includes(p.kind));
  const targets=r===.85?sites:[...sites,...packs,...caches,...interiors,...walks.flatMap(t=>t.points.map(pt))];
  for (const p of targets) {
    let reached=false;
    for (let x=Math.floor(p.x);x<=Math.ceil(p.x);x++) for (let z=Math.floor(p.z);z<=Math.ceil(p.z);z++)
      if (seen[index(x,z)] && clearWay(x,z,p.x,p.z,r)) reached=true;
    assert.ok(reached,JSON.stringify(p));
  }
});

test('neighbouring sites have different plans', () => {
  assert.ok(new Set(sites.map(p=>p.plan)).size>=9);
  for (const [i,p] of sites.entries()) {
    assert.ok(p.plan);
    for (const q of sites.slice(i+1)) if (dist(p,q)<=120)
      assert.notEqual(p.plan,q.plan,p.id+' / '+q.id);
  }
});
