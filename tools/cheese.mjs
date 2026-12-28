// node tools/cheese.mjs [--detail]   (detail splits rows by blade and encounter)
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { alarm, packs, fight, FIGHTS } from './bots.mjs';
import { BLADES, GUNS } from '../shared/arsenal.js';
import { newMind, rideSteed } from '../shared/steed.js';
import { Danger } from '../shared/danger.js';
import { rusty } from '../shared/forge.js';
import { newFighter, stepFighter } from '../shared/fighter.js';
import { ACT, FOES } from '../shared/foes.js';
import { newFoot, newHorse, wrap } from '../shared/move.js';
import { Realm } from '../shared/realm.js';
import { rng, PROPS } from '../shared/world.js';

const habits = ['normal','roll','backpedal','straight','light','charged','opener','cylinder',
  'wall','gap','rock','behind','edge','interrupt','swap','leash','horse'];
const dt = 1/60, limit = 90, runs = 3;
const hill = { x:125, z:-85 };
const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
const rock = PROPS.find(a => a.r > 1.7 && Math.max(Math.abs(a.x),Math.abs(a.z)) < 260 &&
  PROPS.every(b => b === a || distance(a,b) > 17));
// Locate two real rocks with room for a person between their surfaces.
function doorway() {
  const rocks = PROPS.filter(o => o.r > 1 && Math.max(Math.abs(o.x),Math.abs(o.z)) < 260);
  for (const a of rocks) for (const b of rocks) {
    const d = distance(a,b), gap = d-a.r-b.r;
    if (gap > 1 && gap < 1.5) {
      const k = (a.r+gap/2)/d;
      return { x:a.x+k*(b.x-a.x), z:a.z+k*(b.z-a.z) };
    }
  }
  throw Error('No doorway');
}
const starts = { gap:doorway(), wall:{ x:rock.x,z:rock.z+rock.r+0.4 }, rock:{ x:rock.x,z:rock.z+rock.r+1 } };
const unit = (x,z) => {
  const d = Math.hypot(x,z) || 1;
  return { x:x/d,z:z/d };
};
function orbit(p,c,r) {
  const x = p.x-c.x, z = p.z-c.z, pull = (r-Math.hypot(x,z))*0.8;
  return unit(z+x*pull,-x+z*pull);
}

// Only geometry, the clock and the player's own actions. Never read an attack or a bullet.
function play(h,alive,i) {
  const { mode,p,f,w,start,ride } = h;
  let target, best = Infinity;
  for (const v of alive) {
    const score = distance(p,v) - (v.id === h.focus ? 1000 : 0);
    if (score < best) { best = score; target = v; }
  }
  const d = distance(p,target), aim = unit(target.x-p.x,target.z-p.z);
  const range = w.reach+w.lunge+target.r, near = d <= range;
  const ready = !f.act || (f.act === 'swing' && f.t >= f.swing.wind);
  let move = aim, attack = ready && near, held = false, roll = false, swap = false;
  switch (mode) {
    case 'roll':
      move = orbit(p,{x:hill.x-5,z:hill.z},5);
      roll = !h.pending && !p.roll && (!f.act || (f.act === 'swing' && f.swing.struck));
      attack = h.pending && !p.roll && !f.act;
      break;
    case 'backpedal':
      // Keep the blade aimed at the pursuer while retreating along a large arc.
      move = orbit(p,{x:hill.x-12,z:hill.z},12);
      move = unit(move.x-0.65*aim.x,move.z-0.65*aim.z);
      break;
    case 'straight':
      move = {x:-1,z:0};
      attack = i > 0 && i%180 === 0;
      break;
    case 'light': // Default approach and buffered taps.
      break;
    case 'charged':
      attack = !f.act && d < w.reach+w.heavy.lunge+target.r;
      held = attack || f.act === 'swing' || (f.act === 'charge' && f.power < 1);
      break;
    case 'opener':
      attack = near && !f.act && !f.chainFor;
      break;
    case 'cylinder': {
      // Cash out on the first kill even if it took only a few hot rounds.
      if (!h.focus && f.hand === 'blade') h.focus = target.id;
      if (f.hand === 'blade') {
        swap = f.drum.filter(round => round === 'hot').length >= f.traits.drum || (h.focus !== target.id && f.drum.includes('hot'));
        if (swap) attack = false;
        else h.focus = target.id;
      } else {
        h.focus = null;
        const far = GUNS[f.build.gun.type].range;
        swap = !f.drum.length && !f.act;
        // Back away to the last metre. Let a faster pursuer deny the shot.
        const pull = Math.max(-1,Math.min(1,(d-far+0.3)*2));
        move = {x:aim.x*pull,z:aim.z*pull};
        attack = !swap && !f.act && d >= far-1 && d <= far;
        held = attack || f.act === 'raise' || (f.act === 'aim' && (f.power < 1 || d < far-1));
      }
      break;
    }
    case 'wall': case 'gap':
      move = {x:start.x-p.x,z:start.z-p.z};
      attack = ready && d <= w.reach+target.r && distance(start,p) < 0.6;
      break;
    case 'rock':
      move = orbit(p,rock,rock.r+0.8);
      attack = ready && d <= w.reach+target.r;
      break;
    case 'behind': {
      h.focus = target.id;
      const angle = wrap(Math.atan2(-aim.x,-aim.z)-target.face);
      const side = -Math.sign(angle) || 1;
      const pull = (d-target.r-0.65)*1.6;
      move = unit(aim.x*pull+aim.z*side,aim.z*pull-aim.x*side);
      attack = attack && Math.cos(angle) < -0.45;
      break;
    }
    case 'edge': {
      // Straddle the longest non-rush launch range with a fixed in/out rhythm.
      const reach = Math.max(...FOES[target.kind].strikes.filter(s => s.shape !== 'gun' && s.near < 3).map(s => s.far));
      const pull = Math.max(-1,Math.min(1,(d-reach-0.35*Math.sin(i*dt*4))*3));
      move = {x:aim.x*pull,z:aim.z*pull};
      attack = attack && d <= reach+0.2;
      break;
    }
    case 'interrupt':
      // Distribute fast taps across the pack instead of finishing the closest victim.
      attack = ready;
      break;
    case 'swap':
      swap = h.switching || (f.hand === 'gun' && !f.drum.length && !f.act);
      attack = !swap && (f.hand === 'gun' ? !f.act && d <= GUNS[f.build.gun.type].range : near && !f.act);
      break;
    case 'leash': {
      // Pull past 58, wait out the grace period, then run back through the returning pack.
      const home = h.home, radius = distance(p,home);
      if (radius >= 61 && !h.cross) h.cross = i;
      if (h.cross && i-h.cross > 480) h.cross = 0;
      const goal = h.cross ? (i-h.cross < 180 ? 61 : 47) : 62;
      // Stay on the open east-west line through the hill.
      move = {x:home.x-Math.sqrt(goal**2-(hill.z-home.z)**2)-p.x,z:hill.z-p.z};
      attack = attack && radius > 46;
      break;
    }
    case 'horse': {
      if (i >= h.turn) { h.course = aim; h.turn = i+150; }
      rideSteed(ride,h.mind,{...h.course,spur:true},alarm(ride,f,alive),dt);
      p.vx = (ride.x-p.x)/dt; p.vz = (ride.z-p.z)/dt;
      p.x = ride.x; p.z = ride.z;
      const wind = w.chain[f.chainFor ? f.chain%w.chain.length : 0].wind;
      attack = !f.act && distance(target,{x:p.x+p.vx*wind,z:p.z+p.vz*wind}) <= w.reach+target.r+0.7;
      break;
    }
  }
  return { ...move,aim,attack,held,roll,swap };
}

function trial(mode,blade,name,seed) {
  const build = rusty(), foes = FIGHTS[name];
  build.blade.type = blade;
  if (mode === 'normal') {
    const {won,t,heroes,stats,stuck} = fight({foes,build,seed,skill:'normal',limit});
    return [won,t,heroes[0].f.hp,stats.dealt,stats.pressure,!!stuck,!won && !stuck || Object.keys(stats.hurtBy).length > 0,0];
  }
  const rand = rng(seed), danger = new Danger();
  const realm = new Realm({rand,say:m => { if (m.t === 'bullet') danger.shoot(m); }});
  const start = starts[mode] ?? hill, p = newFoot(start.x,start.z), f = newFighter(build);
  const player = {id:1,build,...p,down:false}, pack = {members:[]};
  realm.players.set(1,player);
  foes.forEach(([kind,n],g) => {
    for (let j=0;j<n;j++) {
      const a = g*2+j*0.9+rand();
      realm.spawn(kind,start.x+12*Math.sin(a),start.z+12*Math.cos(a),pack).hidden = false;
    }
  });
  const h = {mode,p,f,start,w:BLADES[blade],home:pack.members[0].home,turn:0,
    mind:{...newMind(),jig:rand()*9}, ride:mode === 'horse' ? newHorse(p.x,p.z) : null};
  let dealt = 0, pressure = 0, last = 0, returns = 0;
  const attackers = new Set();
  let hurt = false;
  const emit = (type,e) => {
    if (type === 'hurt' || type === 'down') hurt = true;
    if (type === 'roll') h.pending = true;
    if (type === 'swing') h.pending = false;
    if (type === 'swap') h.switching = false;
    if (type !== 'hit') return;
    const enemy = realm.foes.get(e.foe.id), before = enemy.hp;
    realm.hit(player,enemy.id,e.hit,e.dx,e.dz);
    dealt += before-Math.max(0,enemy.hp);
    h.switching = true;
    if (mode === 'interrupt') last = enemy.id;
  };
  // Keep two tick endpoints. A hit can change the realm between snapshots.
  const views = pack.members.map(o => ({id:o.id,kind:o.kind,r:o.k.r,x:o.x,z:o.z,t:o.t,act:o.act,face:o.face,hidden:false}));
  let alive = views, pressing = false;
  const result = (won,i,timeout=false) => [won,i*dt,f.hp,dealt,pressure*dt,timeout,hurt,returns,[...attackers]];
  for (let i=0;i<limit*60;i++) {
    if (i%3 === 0) {
      realm.step(0.05);
      alive = alive.filter(v => realm.foes.get(v.id).act !== ACT.dead);
      if (!alive.length) return result(true,i);
      pressing = false;
      for (const v of alive) {
        const o = realm.foes.get(v.id);
        if (o.goHome && !v.homeward) returns++;
        v.homeward = o.goHome;
        v.x0=v.x; v.z0=v.z; v.a0=v.face;
        v.dx=o.x-v.x; v.dz=o.z-v.z; v.da=wrap(o.face-v.face);
        v.t0 = v.act === o.act && o.t >= v.t ? v.t : o.t-0.05;
        v.span=o.t-v.t0; v.act=o.act; v.wind=o.wind;
        if (o.act >= ACT.strike) { pressing = true; attackers.add(o.kind); }
      }
    }
    const k = (i%3+1)/3;
    for (const v of alive) {
      v.x=v.x0+k*v.dx; v.z=v.z0+k*v.dz; v.face=v.a0+k*v.da; v.t=v.t0+k*v.span;
    }
    if (pressing) pressure++;
    if (last) {
      const next = alive.find(v => v.id !== last && distance(p,v) < h.w.reach+h.w.lunge+v.r);
      h.focus = next?.id;
      last = 0;
    }
    stepFighter(f,p,play(h,alive,i),alive,dt,emit,h.ride);
    for (const v of alive) danger.strike(v,dt,f,p,h.ride?2.5:1.75,emit);
    danger.fly(dt,f,p,emit);
    if (f.act === 'down') return result(false,i);
    player.x=p.x; player.z=p.z; player.vx=p.vx; player.vz=p.vz; player.face=p.face;
  }
  const won = alive.every(v => realm.foes.get(v.id).act === ACT.dead);
  return result(won,limit*60,!won);
}

const jobs = habits.flatMap(mode => Object.keys(BLADES).flatMap(blade =>
  packs.map(name => ({mode,blade,name}))));
if (!isMainThread) {
  const index = new Int32Array(workerData);
  for (;;) {
    const job = jobs[Atomics.add(index,0,1)];
    if (!job) break;
    const {mode,blade,name} = job;
    const data = Array.from({length:runs},(_,i) => trial(mode,blade,name,i*7919+13));
    parentPort.postMessage({...job,data});
  }
} else {
  const index = new SharedArrayBuffer(4), rows = [];
  await Promise.all(Array.from({length:4},() => new Promise((resolve,reject) => {
    new Worker(new URL(import.meta.url),{workerData:index}).on('message',row => rows.push(row))
      .on('error',reject).on('exit',code => code ? reject(Error('exit '+code)) : resolve());
  })));
  const sum = (a,fn) => a.reduce((s,v) => s+fn(v),0);
  function table(list) {
    console.log('habit          wins     sec  winHP    DPS  atk%  limit  no attack / no damage (groups)');
    for (const mode of habits) {
      const group = list.filter(r => r.mode === mode), data = group.flatMap(r => r.data);
      const wins = data.filter(r => r[0]), n = data.length;
      const zero = fn => [...new Set(group.map(r => r.name))].filter(name =>
        group.filter(r => r.name === name).every(r => r.data.every(fn))).join(',') || '-';
      const mean = fn => (sum(data,fn)/n).toFixed(1).padStart(6);
      console.log(mode.padEnd(10), (wins.length+'/'+n).padStart(8),mean(r=>r[1]),
        (wins.length ? (sum(wins,r=>r[2])/wins.length).toFixed(1) : '-').padStart(6),
        mean(r=>r[3]/r[1]),mean(r=>100*r[4]/r[1]),String(sum(data,r=>+r[5])).padStart(5),
        zero(r=>!r[4]),'/',zero(r=>!r[6]));
    }
  }
  rows.sort((a,b) => a.blade.localeCompare(b.blade) || a.name.localeCompare(b.name));
  table(rows);
  // Mixed groups can hide a silent enemy species.
  for (const mode of habits.slice(1)) {
    const trials = rows.filter(r => r.mode === mode).flatMap(r => r.data);
    const silent = [...new Set(packs.flatMap(name => FIGHTS[name]).map(([kind]) => kind))].filter(kind => !trials.some(r => r[8].includes(kind)));
    if (silent.length) console.log(mode,'never attacked by',silent.join(','));
  }
  const leash = rows.filter(r => r.mode === 'leash').flatMap(r => r.data);
  console.log('Leash fights with a return home:',leash.filter(r => r[7]).length+'/'+leash.length);
  if (process.argv.includes('--detail')) for (const blade of Object.keys(BLADES)) for (const name of packs) {
    console.log(blade,name);
    table(rows.filter(r => r.blade === blade && r.name === name));
  }
}
