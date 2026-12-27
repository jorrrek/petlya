// node tools/weigh.mjs — matched trials, six seeds per group and bot.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { FIGHTS, SKILLS as bots, decide } from './bots.mjs';
import { BLADES, GUNS, ELEMENTS, SWAP } from '../shared/arsenal.js';
import { RULES, CURSES, killed, canShoot } from '../shared/charms.js';
import { SKILLS } from '../shared/skills.js';
import { newFighter, stepFighter } from '../shared/fighter.js';
import { ACT } from '../shared/foes.js';
import { Danger } from '../shared/danger.js';
import { HORSE, newHorse, stepHorse, newFoot, wrap } from '../shared/move.js';
import { rng } from '../shared/world.js';
import { Realm } from '../shared/realm.js';

const dt = 1/60, blades = Object.keys(BLADES), guns = Object.keys(GUNS);
const types = {blade: blades, gun: guns};
const plain = (b='sabre',g='revolver') => ({blade:{type:b,power:1,el:null},gun:{type:g,power:1,el:null}});
const jobs = [], rows = [];
function add(section, name, config, control={}) {
  function index(c) {
    const key = JSON.stringify(c);
    let i = jobs.findIndex(j => JSON.stringify(j) === key);
    if (i < 0) i = jobs.push(c)-1;
    return i;
  }
  rows.push({section,name,a:index(config),b:index(control)});
}
for (const b of blades) for (const g of guns) add('type',b+'/'+g,{build:plain(b,g)},{build:plain()});
for (const b of ELEMENTS) for (const g of ELEMENTS) {
  const build=plain();
  build.blade.el=b;
  build.gun.el=g;
  add('element',b+'/'+g,{build},{build:plain()});
}
for (const [id,{hand,not=[]}] of Object.entries(RULES)) {
  for (const type of types[hand].filter(t=>!not.includes(t))) {
    const build=plain();
    build[hand].type=type;
    // Marks require an element. Both arms of this comparison have the same fire.
    if (id==='marks') build.blade.el=build.gun.el='fire';
    const base={build};
    if (id==='saddle') base.ride=true;
    if (['bones','hook'].includes(id)) base.heavy=true;
    if (id==='trail') base.rollThrough=true;
    const variant=structuredClone(base);
    variant.build[hand].rules=[{id,k:1}];
    add('rule',id+'/'+type,variant,base);
  }
}
for (const [id,c] of Object.entries(CURSES)) {
  for (const hand of c.hand?[c.hand]:['blade','gun']) {
    const base={build:plain()};
    if (id==='shy') base.ride=true;
    const variant=structuredClone(base);
    variant.build[hand].curse=id;
    add('curse',id+'/'+hand,variant,base);
  }
}
for (const hand of ['blade','gun']) {
  const build=plain();
  build[hand].curse='shy';
  add('foot','shy/'+hand,{build},{build:plain()});
}
for (const trick of Object.keys(SKILLS)) {
  const build=plain();
  build[trick in BLADES?'blade':'gun'].type=trick;
  add('trick',trick,{build,trick},{build});
}
for (const mode of ['still','circle']) {
  for (const id of ['plain','trail','veins','saddle','breath']) {
    const base={build:plain(),mode,ride:id==='saddle'};
    const variant=structuredClone(base);
    if (RULES[id]) variant.build[RULES[id].hand].rules=[{id,k:1}];
    add('probe',mode+'/'+id,variant,base);
  }
}

function choose(h, alive, q, rand, t, cfg) {
  const {me,f}=h, {rules}=f.traits, w=BLADES[f.build.blade.type], g=GUNS[f.build.gun.type];
  const input=decide(h,alive,q,rand,t);
  let target, d=Infinity;
  for (const o of alive) {
    const gap=Math.hypot(o.x-me.x,o.z-me.z);
    if (gap<d) { target=o; d=gap; }
  }
  const x=(target.x-me.x)/(d||1), z=(target.z-me.z)/(d||1);
  const swing=f.act==='swing', close=d<w.reach+target.r+w.lunge*.7;
  const last=swing && f.swing.step===w.chain.length-1;
  if (f.hand==='blade') {
    const ready=f.landed>0 && f.warm>=SWAP.warm && canShoot(f);
    // Finish a live chain before drawing, including when a full drum would tempt a swap.
    input.swap=ready && (swing ? f.swing.struck && (last || f.swing.heavy) :
      !f.act && (!f.chainFor || !f.chain || f.chain>=w.chain.length || !close));
    if (!f.act && !close && (f.free || f.drum.length>=q.fill)) input.swap=true;
    if (!f.act && input.attack) h.heavy=!f.chainFor && (cfg.heavy ||
      target.act===ACT.stagger || h.swings%4===0);
    input.held=f.act==='charge' ? f.power<.9 : !!h.heavy && (swing || input.attack);
    if (swing && !f.swing.struck) input.attack=false;
  } else if (canShoot(f)) {
    input.swap=false;
    if (!f.act && d<g.range*.94 && !input.heal) input.attack=true;
    if (f.draw>0 && !g.needsAim) input.held=false;
  }
  if ((cfg.rollThrough || rules.trail) && d<3.6 && !me.roll && f.breath>=1 && (!f.act || input.roll)) {
    Object.assign(input,{x,z,roll:true,attack:false,swap:false});
  }
  const id=cfg.trick, hand=id in BLADES?'blade':'gun';
  if (id && !f.cool[hand] && !me.roll && (!f.act || (swing && f.swing.struck))) {
    const range={knife:6.5,sabre:6,axe:9,greatsword:4,revolver:12,pistols:10,sawnoff:4.4,musket:25}[id];
    if (d<range && (id!=='revolver'||f.drum.length) &&
      (id!=='greatsword'||alive.some(o=>o.act>=ACT.strike && o.wind-o.t<.65))) {
      Object.assign(input,{x,z,roll:false,swap:false,attack:false,[hand==='blade'?'skill1':'skill2']:true});
    }
  }
  if (cfg.ride || cfg.mode) {
    if (cfg.ride || cfg.mode==='circle') {
      const pull=Math.max(-1,Math.min(1,(d-(canShoot(f)?6:1))/3));
      input.x=x*pull-z*.8;
      input.z=z*pull+x*.8;
      const m=Math.max(1,Math.hypot(input.x,input.z));
      input.x/=m; input.z/=m;
    }
    if (cfg.mode==='still') { input.x=input.z=0; input.roll=false; }
    if (cfg.ride) {
      // Ride directly through the target on a dry drum. Keep the sawnoff close.
      if (!cfg.mode && (!canShoot(f) || g.cone || d>g.range*.78)) {
        input.x=x; input.z=z;
        if (!f.act && f.hand==='blade' && close) input.attack=true;
      }
      input.roll=false;
      if (!f.act && f.hand==='blade' && canShoot(f)) input.swap=true;
    }
  }
  return input;
}

function fight(cfg,skill,foes,seed,night) {
  const rand=rng(seed), events=[], realm=new Realm({rand,say:m=>events.push(m)});
  const me=newFoot(125,-85), f=newFighter(cfg.build), ride=cfg.ride?newHorse(me.x,me.z):null;
  f.night=night;
  const h={me,f,danger:new Danger(),plan:new Map(),think:0,strafe:1,lost:0,swings:0};
  const pack={members:[]};
  foes.forEach(([kind,n],j)=>{
    for(let i=0;i<n;i++) {
      const a=j*2+i*.9+rand();
      realm.spawn(kind,125+12*Math.sin(a),-85+12*Math.cos(a),pack).hidden=false;
    }
  });
  const player={id:1,x:me.x,z:me.z,vx:0,vz:0,down:false,build:f.build};
  realm.players.set(1,player);
  const snapshot=()=>Array.from(realm.foes.values(),o=>({
    id:o.id,kind:o.kind,x:o.x,z:o.z,face:o.face,act:o.act,t:o.t,wind:o.wind,
    hidden:o.hidden,r:o.k.r,hp:o.hp,max:o.max,mark:o.mark && {...o.mark}
  }));
  let now=snapshot(), old, alive, hurt=0, lock=0, longest=0, draws=0, casts=0, heavy=0, ends=0;
  function emit(type,e) {
    if (type==='hit') {
      if (![e.dx,e.dz,e.hit.k??1].every(Number.isFinite)) throw Error('nonfinite hit');
      realm.hit(player,e.foe.id,e.hit,e.dx,e.dz);
    }
    if (type==='swing' && !e.again) { h.swings++; if(e.heavy) heavy++; }
    if (type==='shot' && e.drawn) draws++;
    if (type==='skill') casts++;
    if (type==='hurt') hurt++;
    if (type==='hit' && e.hit.by==='blade' && e.hit.charge==null && e.hit.step===BLADES[f.build.blade.type].chain.length-1) ends++;
  }
  for(let i=0;i<60*105;i++) {
    if (i%3===0) {
      old=now;
      realm.step(.05);
      now=snapshot();
      for(const o of now) if(!Number.isFinite(o.x+o.z+o.hp+o.t)) throw Error('nonfinite foe');
      const brute=now.find(o=>o.kind==='brute');
      lock=brute?.act===ACT.stagger ? lock+.05 : 0;
      longest=Math.max(longest,lock);
    }
    const k=(i%3+1)/3;
    const views=now.map((b,j)=>{
      const a=old[j]?.id===b.id?old[j]:b;
      return {...b,x:a.x+(b.x-a.x)*k,z:a.z+(b.z-a.z)*k,face:a.face+wrap(b.face-a.face)*k,
        t:a.act===b.act && b.t>=a.t?a.t+(b.t-a.t)*k:b.t-(1-k)*.05};
    });
    alive=views.filter(o=>o.act!==ACT.dead);
    if(i%3===0) for(const m of events.splice(0)) {
      if(m.t==='bullet') h.danger.shoot({...m,gone:-m.v*.05});
      if(m.heal && m.by===1) f.hp=Math.min(100-f.scar,f.hp+m.heal);
      if(m.t==='dead' && m.by===1) {
        const o=realm.foes.get(m.f);
        killed(f,me,{x:o.x,z:o.z,hand:m.h,heavy:m.v},alive,emit);
      }
    }
    if(!alive.length) return {time:i*dt,hp:f.hp,clean:!hurt,longest,draws,casts,heavy,ends};
    const input=choose(h,alive,bots[skill],rand,i*dt,cfg);
    if(ride) {
      stepHorse(ride,input.x,input.z,!!cfg.mode || canShoot(f),dt);
      ride.v=Math.min(ride.v,HORSE.spur*f.traits.horse);
      Object.assign(me,{x:ride.x,z:ride.z,vx:Math.sin(ride.face)*ride.v,vz:Math.cos(ride.face)*ride.v});
      if(!f.act && f.ready<=0) me.face=ride.face;
    }
    stepFighter(f,me,input,alive,dt,emit,ride);
    for(const v of views) h.danger.strike(v,dt,f,me,ride?2.5:1.75,emit);
    h.danger.fly(dt,f,me,emit);
    if(!Number.isFinite(me.x+me.z+me.face+f.hp+f.scar+f.breath)) throw Error('nonfinite hero');
    if(f.act==='down') return {longest};
    Object.assign(player,{x:me.x,z:me.z,vx:me.vx,vz:me.vz,face:me.face});
  }
  return {timeout:true,longest};
}

function run(cfg) {
  const result=[];
  for(const skill of ['normal','master']) for(const [name,foes] of Object.entries(FIGHTS)) {
    for(let i=0;i<6;i++) {
      const seed=13+7919*i;
      try { result.push(fight(cfg,skill,foes,seed,i%2)); }
      catch(e) {
        if(!result.some(r=>r.error)) console.error(JSON.stringify(cfg),skill,name,seed,e.stack);
        result.push({error:true});
      }
    }
  }
  return result;
}
if (!isMainThread) {
  for(const i of workerData) parentPort.postMessage([i,run(jobs[i])]);
} else {
  const count=Math.min(6,availableParallelism()), data=[];
  await Promise.all(Array.from({length:count},(_,n)=>new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:jobs.map((_,i)=>i).filter(i=>i%count===n)});
    worker.on('message',([i,result])=>data[i]=result);
    worker.on('error',reject);
    worker.on('exit',code=>code?reject(Error('worker '+code)):resolve());
  })));
  function metrics(list) {
    const wins=list.filter(r=>r.time!=null);
    const mean=key=>wins.length?wins.reduce((s,r)=>s+r[key],0)/wins.length:null;
    return [mean('time'),mean('hp'),wins.length/list.length];
  }
  const fmt=v=>v==null?'—':v.toFixed(3);
  function print(name,a,b) {
    const values=metrics(a), base=metrics(b);
    const ratios=values.map((v,i)=>v==null||!base[i]?null:v/base[i]);
    console.log(name.padEnd(28),[...values,...ratios].map(fmt).join(' '),a.filter(r=>r.clean).length,
      Math.max(...a.map(r=>r.longest||0)).toFixed(2),a.filter(r=>r.timeout).length,a.filter(r=>r.error).length,a.filter((r,i)=>r.time===b[i].time && r.hp===b[i].hp && r.time!=null).length);
  }
  console.log('60 trials per combination, pooled normal/master. Time and HP on wins. Clean = wins without enemy hits.');
  console.log('case                         sec hp win t/base hp/base w/base clean maxBruteStun(s) timeout error identical');
  const groups=new Map();
  for(const {section,name,a,b} of rows) {
    print(section+' '+name,data[a],data[b]);
    if(section==='rule'||section==='curse') {
      const key=section+' avg '+name.split('/')[0];
      if(!groups.has(key)) groups.set(key,[[],[]]);
      const [x,y]=groups.get(key);
      x.push(...data[a]); y.push(...data[b]);
    }
  }
  for(const [name,[a,b]] of groups) print(name,a,b);
  // A pooled result can conceal a safe strategy against one kind of pack.
  for (const {section,name,a} of rows) {
    const clean=Object.keys(FIGHTS).filter((_,i)=>data[a].filter((r,j)=>Math.floor(j/6)%5===i && r.clean).length===12);
    if(clean.length) console.log('12/12 untouched',section,name,clean.join(','));
  }
  const all=data.flat();
  console.log('Trials',all.length,'errors',all.filter(r=>r.error).length,'timeouts',all.filter(r=>r.timeout).length);
  for(const key of ['draws','heavy','ends','casts']) console.log(key,'in wins',all.reduce((s,r)=>s+(r[key]||0),0));
  if(all.some(r=>r.error)) process.exitCode=1;
}
