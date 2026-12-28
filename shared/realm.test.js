import test from 'node:test';
import assert from 'node:assert/strict';
import { Realm } from './realm.js';
import { ACT, FOES, KINDS as ALL } from './foes.js';
import { Danger } from './danger.js';
import { RUST, BLADES, GUNS, ROUND } from './arsenal.js';
import { newFighter, stepFighter } from './fighter.js';
import { newFoot, wrap } from './move.js';
import { rng, collide, PROPS } from './world.js';

const KINDS = ALL.filter((k) => !FOES[k].boss); // the Hangman has a mind of his own
const close = (a,b) => assert.ok(Math.abs(a-b)<1e-7, `${a} expected ${b}`);
function arena(kinds = ['coyote'], seed = 1) {
  const events = [], pack = { members: [] };
  const realm = new Realm({ rand: rng(seed), say: e => events.push(e) });
  const p = { id: 1, ...newFoot(125,-85), build: RUST, down:false };
  realm.players.set(1,p);
  const foes = kinds.map((kind,i) => realm.spawn(kind,p.x+2*i,p.z+4,pack));
  const ticks = n => { for (let i=0; i<n; i++) realm.step(0.05); };
  return { realm, p, foes, events, ticks };
}

const pack = Array(4).fill('coyote');
test('one sighting wakes the whole pack in order', () => {
  const { foes, ticks, events } = arena(pack);
  foes[3].x += 24;
  ticks(1);
  assert.ok(foes.every(f => f.target === 1 && f.act === ACT.wake));
  assert.equal(events.filter(e => e.e === 'wake').length,1);
  const order = [];
  for (let i=0; i<24; i++) {
    ticks(1);
    for (const f of foes) if (f.act !== ACT.wake && !order[f.id-1]) order[f.id-1] = i;
  }
  assert.equal(order.length,4);
  for (let i=1; i<4; i++) assert.ok(order[i] > order[i-1]);
});

for (const kinds of [pack, ['gunman','gunman','cutter','cutter'], Array(5).fill('dead')]) {
  test(kinds.join('/') + ' respects striker and gun caps', () => {
    let peak = 0, guns = 0;
    for (let seed=1; seed<=12; seed++) {
      const { foes, ticks } = arena(kinds,seed);
      for (let i=0; i<500; i++) {
        ticks(1);
        const active = foes.filter(f => f.striking || f.act >= ACT.strike);
        peak = Math.max(peak, active.length);
        guns = Math.max(guns, active.filter(f => f.k.shooter).length);
      }
    }
    assert.equal(guns, Number(kinds.includes('gunman')));
    assert.ok(peak > 0 && peak <= (kinds[0] === 'dead' ? 3 : 2), 'peak ' + peak);
  });
}

test('neither cutter nor brute launches three heavies in succession', () => {
  for (const kind of ['brute','cutter']) {
    let heavy = 0;
    for (let seed=1; seed<=16; seed++) {
      const { events, ticks } = arena([kind],seed);
      ticks(1800);
      let streak = 0;
      for (const e of events) {
        if (e.e === 'light') streak = 0;
        if (e.e === 'heavy') { heavy++; assert.ok(++streak <= 2); }
      }
    }
    assert.ok(heavy > 10);
  }
});

// Interpolate the same three views between realm ticks as tools/bots.mjs.
function views(foes) {
  return foes.map(({ id,kind,x,z,face,t,wind,act,k }) => ({ id,kind,x,z,face,t,wind,act,r:k.r }));
}
function interpolate(a,b,k) {
  return { ...b, x:a.x+(b.x-a.x)*k, z:a.z+(b.z-a.z)*k, face:a.face+wrap(b.face-a.face)*k,
    t:a.act === b.act && a.t <= b.t ? a.t+(b.t-a.t)*k : b.t-(1-k)/20 };
}

test('at most 2% of consecutive melee contacts are under 0.35 s apart', () => {
  let count = 0, short = 0, first;
  for (let seed=1; seed<=100; seed++) {
    const { foes, ticks, p } = arena(seed%2 ? pack : Array(4).fill('cutter'),seed);
    const danger = new Danger(), f = newFighter(RUST);
    let last, now = views(foes);
    for (let tick=0; tick<400; tick++) {
      const old = now;
      ticks(1);
      now = views(foes);
      for (let j=1; j<=3; j++) for (const [i,b] of now.entries()) {
        const v = interpolate(old[i],b,j/3);
        // A stationary target with no mercy frames measures contact, even for simultaneous cuts.
        f.hp = 100;
        f.scar = f.mercy = 0;
        if (!danger.strike(v,1/60,f,p,1.75,()=>{})) continue;
        const frame = 3*tick+j;
        if (last && frame-last.frame < 21) {
          short++;
          first ??= { seed, last, frame, id:v.id };
        }
        if (last) count++;
        last = { frame, id:v.id };
      }
    }
  }
  assert.ok(count > 500);
  assert.ok(short * 50 <= count,JSON.stringify({ count,short,first }));
});

const light = { dmg:1, poise:1 };
for (const early of [true,false]) test('light hit ' + (early ? 'interrupts early bite' : 'leaves committed bite running'), () => {
  const { realm, p, foes:[f], ticks } = arena();
  ticks(1);
  realm.launch(f,0,p);
  ticks(early ? 2 : 6);
  realm.wound(f,light,1,0,p);
  assert.equal(f.act,early ? ACT.flinch : ACT.strike);
});

test('third quick hit does not interrupt a new bite', () => {
  const { realm, p, foes:[f], ticks } = arena();
  ticks(1);
  for (let i=0; i<2; i++) {
    realm.wound(f,light,1,0,p);
    assert.equal(f.act,ACT.flinch);
    ticks(7);
  }
  realm.launch(f,0,p);
  ticks(1);
  realm.wound(f,light,1,0,p);
  assert.equal(f.act,ACT.strike);
});

test('poise depletion staggers and amplifies damage until recovery', () => {
  const { realm,p,foes:[f],ticks } = arena();
  ticks(1);
  realm.wound(f,{ dmg:1, poise:f.poise },1,0,p);
  assert.equal(f.act,ACT.stagger);
  const hp = f.hp;
  realm.wound(f,light,1,0,p);
  close(hp-f.hp,1.35);
  ticks(Math.ceil(f.k.stagger*20)+1);
  assert.notEqual(f.act,ACT.stagger);
});

test('nearby coyotes scatter on death when fear triggers', () => {
  const { realm, p, foes:[first,...rest], ticks } = arena(pack);
  ticks(15);
  realm.rand = () => 0.1;
  realm.wound(first,{ dmg:first.hp, poise:0 },1,0,p);
  const distance = f => Math.hypot(f.x-p.x,f.z-p.z);
  const before = rest.map(distance);
  assert.ok(rest.every(f => f.fear > 0 && !f.striking));
  ticks(12);
  rest.forEach((f,i) => assert.ok(distance(f)>before[i]));
});

test('all kinds lose distant prey, return home and heal', () => {
  for (const kind of KINDS) {
    const { p, foes:[f], ticks } = arena([kind]);
    ticks(50);
    assert.equal(f.target,p.id);
    f.x += 15;
    f.hp /= 2;
    p.x += 100;
    for (let i=0; i<500 && f.hp < f.max; i++) ticks(1);
    assert.equal(f.target,null,kind);
    assert.equal(f.hp,f.max,kind);
    assert.ok(Math.hypot(f.x-f.home.x,f.z-f.home.z)<6.5,kind);
  }
});

test('downed player draws no attacks', () => {
  const { p, foes, ticks, events } = arena(KINDS);
  p.down = true;
  ticks(400);
  assert.ok(foes.every(f => f.target === null));
  assert.equal(events.length,0);
});

test('gunman stops firing when the only target goes down during aim', () => {
  const { p, realm, foes:[f], ticks, events } = arena(['gunman']);
  ticks(1);
  realm.launch(f,0,p);
  ticks(5);
  p.down = true;
  ticks(40);
  assert.equal(events.filter(e => e.t === 'bullet').length,0);
});

for (const [el, rate] of Object.entries({ fire:2.2, rot:1.3, storm:0, blood:1.6 })) {
  test(el + ' caps at three, ticks for seven seconds and expires', () => {
    const { realm, foes:[f], ticks } = arena(['brute']);
    ticks(1);
    for (let i=0; i<4; i++) realm.wound(f,{ dmg:0,poise:0,el },0,0);
    assert.equal(f.mark.n,3);
    close(f.mark.until-realm.now,7);
    ticks(20);
    close(f.max-f.hp,rate*3);
    ticks(121);
    assert.equal(f.mark,null);
    const hp = f.hp;
    ticks(20);
    close(f.hp,hp);
  });
}

test('matching barrel doubles mark life and increases damage without reacting', () => {
  const { realm,foes:[f],events,ticks } = arena(['brute']);
  ticks(1);
  realm.mark(f,'fire',1,false);
  realm.wound(f,{ ...light,el:'fire' },0,0,{ id:9,build:{ blade:{ el:'fire' },gun:{ el:'fire' } } });
  assert.equal(events.at(-1).r,undefined);
  close(f.mark.until-realm.now,14);
  const hp = f.hp;
  ticks(20);
  close(hp-f.hp,2*2.2*1.5);
});

for (const [el,barrel,kind,bonus] of [
  ['fire','rot','explosion',13], ['fire','storm','spread',7], ['fire','blood','cauterize',4],
  ['rot','storm','collapse',4], ['rot','blood','wither',5], ['blood','storm','rupture',6],
]) test(kind + ' consumes shared marks and leaves the element of the gun', () => {
  for (const n of [1,3]) {
    const { realm,p,foes:[f,...others],events } = arena(Array(6).fill('brute'));
    others.forEach((o,i) => { o.x = f.x + [2,4,5,6,9][i]; });
    for (let i=0; i<n; i++) realm.wound(f,{ ...light,el },0,0,{ ...p,id:2 });
    const hp = f.hp, poise = f.poise, bleed = f.bleed;
    p.build = { ...RUST,gun:{ ...RUST.gun,el:barrel } };
    realm.hit(p,f.id,{ by:'gun', hot:0, far:0 },0,1);
    const news = events.at(-1);
    assert.equal(news.r,kind);
    assert.equal(news.n,n);
    assert.equal(news.by,1);
    close(hp-f.hp,17*ROUND.cold+bonus*n+(kind==='rupture' ? bleed*1.6 : 0));
    assert.equal(f.mark.el,barrel);
    assert.equal(f.mark.n,1);
    if (kind==='rupture') close(f.bleed,0);
    if (kind==='cauterize') assert.equal(news.heal,4*n);
    if (kind==='collapse') close(poise-f.poise,10*ROUND.cold+17*n);
    if (kind==='wither') {
      assert.equal(f.weak,6);
      const before = f.hp;
      realm.wound(f,light,0,0);
      close(before-f.hp,1.25);
    }
    if (kind==='explosion' || kind==='spread') others.forEach((o,i) => {
      const affected = i < (kind==='spread' ? 3 : 1);
      close(o.max-o.hp,affected ? bonus*n : 0);
      if (affected && kind==='spread') assert.deepEqual([o.mark.el,o.mark.n],['fire',2]);
    });
  }
});

test('a heavy shot restores one mark', () => {
  const { realm,p,foes:[f] } = arena(['brute']);
  realm.mark(f,'fire',3,false);
  p.build = { ...RUST, gun:{ ...RUST.gun,el:'rot' } };
  realm.hit(p,f.id,{ by:'gun', hot:0, aimed:true, far:0 },1,0);
  assert.equal(f.mark.n,1);
});

test('a spawn exactly on a trunk is pushed clear', () => {
  const { realm } = arena([]);
  const tree = PROPS.find(o => o.r);
  const f = realm.spawn('coyote',tree.x,tree.z);
  assert.ok(Math.hypot(f.x-tree.x,f.z-tree.z) >= tree.r+f.k.r-1e-6);
});

test('first sighting preserves existing area damage', () => {
  const { realm,foes:[f],ticks } = arena();
  realm.wound(f,{ dmg:13,poise:0 },1,0);
  ticks(1);
  assert.equal(f.hp,f.max-13);
});

test('ten simulated minutes of random fights keep enemies finite and clear of solids', () => {
  const blades = Object.keys(BLADES), guns = Object.keys(GUNS);
  let hits = 0, hurt = 0;
  for (let seed=1; seed<=30; seed++) {
    const r = rng(seed+500), { realm,foes,p,ticks,events } = arena(KINDS,seed);
    // Alternate open ground with a fight near the saloon.
    if (seed%2) {
      p.x = -12;
      p.z = 175;
      for (const [i,o] of foes.entries()) {
        o.home = { x:o.x=p.x+2*i, z:o.z=p.z+4 };
        collide(o,o.k.r);
      }
    }
    p.build = { blade:{ type:blades[seed%4],el:'fire',power:1 }, gun:{ type:guns[(seed>>2)%4],el:'rot',power:1 } };
    let f = newFighter(p.build);
    const danger = new Danger();
    const emit = (name,e) => {
      if (name==='hit') { realm.hit(p,e.foe.id,e.hit,e.dx,e.dz); hits++; }
      if (name==='hurt') hurt++;
    };
    let now = views(foes), held = 0, a;
    for (let tick=0; tick<400; tick++) {
      const old = now;
      ticks(1);
      now = views(foes);
      for (const e of events) if (e.t==='bullet') danger.shoot(e);
      events.length = 0;
      if (tick%8===0) a = r()*Math.PI*2;
      for (let j=1; j<=3; j++) {
        if (f.act==='down') f = newFighter(p.build);
        const live = now.map((v,i) => interpolate(old[i],v,j/3)).filter(v => v.act!==ACT.dead);
        const attack = held<=0 && r()<0.08;
        if (attack) held = Math.floor(r()**2*55);
        stepFighter(f,p,{ x:Math.sin(a), z:Math.cos(a), attack, held:held-- > 0,
          swap:r()<0.017,roll:r()<0.012,heal:r()<0.005 },live,1/60,emit);
        for (const v of live) danger.strike(v,1/60,f,p,1.75,emit);
        danger.fly(1/60,f,p,emit);
        p.down = f.act==='down';
        assert.ok(Number.isFinite(p.x+p.z+p.face+p.vx+p.vz+f.hp+f.t));
      }
      for (const o of foes) {
        assert.ok(Number.isFinite(o.x+o.z+o.vx+o.vz+o.face+o.t+o.wind+o.hp+o.poise+o.bleed+o.pause));
        const q = { x:o.x,z:o.z };
        collide(q,o.k.r-1e-6);
        if (q.x!==o.x || q.z!==o.z) assert.fail(`seed ${seed} tick ${tick} ${o.kind} at ${o.x},${o.z} corrected to ${q.x},${q.z}`);
      }
    }
  }
  assert.ok(hits>0 && hurt>0);
});

test('a sharp shot knocks a raised weapon aside, a cold one does not', () => {
  for (const hot of [0,1]) {
    const { realm,p,foes:[f] } = arena(['cutter']);
    f.target = 1;
    realm.launch(f,0,p);
    f.t = f.wind * 0.8;
    realm.hit(p,f.id,{ by:'gun', hot, far:0 },0,1);
    assert.equal(f.act >= ACT.strike, !hot);
  }
});

test('one that has outlived its pack is tougher and keeps its own poise', () => {
  const { realm } = arena([]);
  const f = realm.spawn('cutter',130,-80,undefined,{ elite:true });
  assert.ok(f.max > FOES.cutter.hp*2 && f.full > FOES.cutter.poise);
});
