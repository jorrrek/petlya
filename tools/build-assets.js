// Turns the raw CC0 downloads into the game's own grim, tiny models.
//   node tools/build-assets.js <downloads dir>
// Everything is flat shaded and coloured per vertex, so each model is a single draw call.
import path from 'node:path';
import { Document } from '@gltf-transform/core';
import { dedup, joinPrimitives, prune, resample, simplifyPrimitive, weldPrimitive } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';

import { OUT, Soup, ash, dropClip, grain, hex, io, mix, mul, packRotations, smooth, triangles, trisOf, write } from './lib.js';

const RAW = path.resolve(process.argv[2] ?? 'raw');

// ---------- the hanged hunter ----------

const C = {
  coat: hex(0x35302b), hem: hex(0x4a4035), shirt: hex(0x6f685c), pants: hex(0x272422), boot: hex(0x1b1613), skin: hex(0x8d6f5b),
  hair: hex(0x1e1a18), greyHair: hex(0x4b4642), hat: hex(0x26211d), band: hex(0x4b4035), rope: hex(0xa8946a), leather: hex(0x3d2a1c), steel: hex(0x7d8186), mud: hex(0x40372c),
};

async function hero(src, name, female) {
  const doc = await io.read(src), root = doc.getRoot(), buffer = root.listBuffers()[0];
  root.listAnimations().forEach(dropClip);
  const node = root.listNodes().find((n) => n.getMesh() && n.getSkin()), skin = node.getSkin();
  const joints = skin.listJoints().map((j) => j.getName());
  const body = new Soup(joints), extra = new Soup(joints);
  const dirt = (c, [x, y, z]) => mix(mul(c, 0.82 + 0.3 * grain(Math.round(x * 14), Math.round(y * 14), Math.round(z * 14))), C.mud, 0.55 * (1 - smooth(0.05, 0.5, y)));

  for (const t of triangles(node.getMesh(), joints)) {
    const c = [0, 1, 2].map((i) => (t.p[0][i] + t.p[1][i] + t.p[2][i]) / 3), [x, y, z] = c;
    const sum = {};
    for (const w of t.w) for (const k in w) sum[k] = (sum[k] ?? 0) + w[k];
    const bone = Object.entries(sum).sort((a, b) => b[1] - a[1])[0][0];
    let color, puff;
    if (/^(hand|index|middle|ring|pinky|thumb)/.test(bone)) [color, puff] = [C.skin, 0.001];
    else if (bone === 'Head' || bone === 'neck_01') {
      [color, puff] = [C.skin, 0];
      if (z < 0.0 || y > 1.755) [color, puff] = [female ? C.hair : C.greyHair, 0.008];
      else if (!female && y > 1.56 && y < 1.645 && z > 0.02) [color, puff] = [C.greyHair, 0.012];
      else if (y > 1.68 && y < 1.722 && z > 0.05 && Math.abs(x) < 0.056) color = mul(C.skin, 0.12);
    } else if (/^(foot|ball)/.test(bone)) [color, puff] = [C.boot, 0.012];
    else if (/^calf/.test(bone)) [color, puff] = y < 0.4 ? [C.boot, 0.012 + 0.014 * smooth(0.2, 0.4, y)] : [C.pants, 0.01];
    else if (/^(thigh|pelvis)/.test(bone)) [color, puff] = [C.pants, 0.01];
    else if (/^(spine|clav)/.test(bone) && z > 0.03 && Math.abs(x) < 0.02 + 0.055 * smooth(1.0, 1.45, y)) [color, puff] = [C.shirt, 0.008];
    else if (/^lowerarm/.test(bone)) [color, puff] = [C.coat, 0.02];
    else [color, puff] = [C.coat, 0.024];
    color = dirt(color, c);
    const ids = t.p.map((p, i) => body.vert(p.map((v, k) => v + t.n[i][k] * puff), color, t.w[i]));
    body.idx.push(...ids);
  }

  const on = (bone) => () => ({ [bone]: 1 });
  const round = (u) => [Math.sin(u * Math.PI * 2), Math.cos(u * Math.PI * 2)];
  const top = female ? 1.722 : 1.742;

  // Hat: a wide bent brim and a pinched crown. From above this is what you recognise yourself by.
  const brim = (u, v) => { const [s, c] = round(u), r = 0.09 + 0.135 * v; const x = s * r, z = c * r * 1.12 + 0.015; return [x, top + (x / 0.2) ** 2 * 0.07 - (z / 0.24) ** 2 * 0.035 - 0.012 * v, z]; };
  extra.sheet(18, 2, brim, (p) => dirt(mul(C.hat, 0.9), p), on('Head'), true);
  extra.sheet(14, 4, (u, v) => {
    const [s, c] = round(u), h = Math.min(1, v * 1.34), r = v > 0.75 ? 0.093 * (1 - (v - 0.75) * 3.2) : 0.106 - 0.013 * h;
    const pinch = v > 0.7 ? 0.03 * (1 - Math.abs(s)) : 0;
    return [s * r * (1 - 0.12 * h * Math.max(0, c)), top - 0.004 + 0.125 * h - pinch, c * r * 1.12 + 0.015];
  }, (p, u, v) => dirt(v < 0.3 ? C.band : C.hat, p), on('Head'), true);

  // The noose he was cut down from. The rope still hangs on his chest.
  const neck = female ? 0.068 : 0.082;
  extra.sheet(16, 6, (u, v) => {
    const [s, c] = round(u), [ts, tc] = round(v), r = neck + 0.018 + 0.016 * tc;
    return [s * r, 1.5 + ts * 0.016 - c * 0.028, c * r * 1.08 + 0.005];
  }, (p, u) => mul(C.rope, 0.72 + 0.3 * ((u * 16) % 2 < 1 ? 1 : 0.4)), (p) => ({ neck_01: 0.5, spine_03: 0.5 }), true);
  extra.box([0.012, 1.445, 0.125], [0.05, 0.07, 0.045], C.rope, on('spine_03'));
  extra.tube([0.014, 1.42, 0.135], [0.05, 1.1, 0.165], 0.014, 0.017, [0.012, 0, 0.02], (p, u, v) => mul(C.rope, v > 0.9 ? 1.15 : 0.8 + 0.25 * ((v * 6) % 2 < 1 ? 1 : 0)), on('spine_03'), 5, 7);

  // Coat tails: open at the front, torn at the hem, driven by the legs.
  extra.sheet(20, 5, (u, v) => {
    const a = (0.075 + u * 0.85) * Math.PI * 2, tear = v === 1 ? (grain(Math.round(u * 20), 3, 7) - 0.45) * 0.16 : 0;
    const wide = female ? 0.9 : 1;
    return [Math.sin(a) * (0.168 + 0.105 * v) * wide, 1.05 - 0.6 * v - tear, Math.cos(a) * (0.132 + 0.125 * v) - 0.012 - 0.02 * v];
  }, (p, u, v) => dirt(mix(C.coat, C.hem, v * v * 0.8), p), ([x], u, v) => {
    const leg = v * 0.72, l = smooth(-0.13, 0.13, x);
    return { pelvis: 1 - leg, thigh_l: leg * l, thigh_r: leg * (1 - l) };
  });
  // Collar, belt, holster, cartridge loops.
  extra.sheet(14, 1, (u, v) => { const a = (0.12 + u * 0.76) * Math.PI * 2; return [Math.sin(a) * (0.1 + 0.035 * v), 1.455 + 0.085 * v, Math.cos(a) * (0.09 + 0.03 * v) - 0.015]; }, (p) => dirt(C.coat, p), on('spine_03'));
  extra.sheet(16, 1, (u, v) => { const [s, c] = round(u); return [s * 0.176, 1.035 - 0.05 * v - s * 0.02, c * 0.142 - 0.006]; }, (p, u) => mul(C.leather, u * 16 % 2 < 1 ? 1 : 0.7), on('pelvis'), true);
  extra.box([0, 1.01, 0.143], [0.06, 0.05, 0.015], C.steel, on('pelvis'));
  extra.box([-0.2, 0.87, 0.01], [0.045, 0.24, 0.085], C.leather, () => ({ thigh_r: 0.7, pelvis: 0.3 }));

  if (female) extra.tube([0, 1.66, -0.085], [0.03, 1.2, -0.17], 0.03, 0.012, [0.02, 0, -0.03], (p, u, v) => mul(C.hair, (v * 8) % 2 < 1 ? 1.3 : 0.8), (p, u, v) => ({ Head: 1 - smooth(0.1, 0.6, v), spine_03: smooth(0.1, 0.6, v) }), 6, 8);

  const material = doc.createMaterial('hero').setDoubleSided(true).setRoughnessFactor(1);
  const a = body.primitive(doc, buffer, material), b = extra.primitive(doc, buffer, material);
  weldPrimitive(a);
  simplifyPrimitive(a, { simplifier: MeshoptSimplifier, ratio: Math.min(1, 5200 / trisOf(a)), error: 0.006 });
  const mesh = doc.createMesh('hero').addPrimitive(joinPrimitives([a, b]));
  node.setMesh(mesh).setName('hero');
  await write(doc, name);
}

// ---------- shared human animations ----------

const CLIPS = `Idle_Loop Walk_Loop Jog_Fwd_Loop Sprint_Loop Roll Hit_Chest Hit_Head Death01 Pistol_Aim_Neutral Pistol_Idle_Loop Pistol_Reload Pistol_Shoot
  Sword_Attack Sword_Idle PickUp_Table Interact Fixing_Kneeling Driving_Loop Sitting_Idle_Loop Sitting_Talking_Loop Jump_Start Jump_Loop Jump_Land Crouch_Idle_Loop Crouch_Fwd_Loop
  Punch_Cross Spell_Simple_Enter Spell_Simple_Shoot Idle_Torch_Loop Idle_Talking_Loop
  Consume Hit_Knockback LayToIdle Melee_Hook Melee_Hook_Rec OverhandThrow Sword_Block Sword_Dash Sword_Heavy_Combo Sword_Regular_A Sword_Regular_A_Rec
  Sword_Regular_B Sword_Regular_B_Rec Sword_Regular_C TreeChopping_Loop Walk_Carry_Loop Zombie_Idle_Loop Zombie_Scratch Zombie_Walk_Fwd_Loop Idle_FoldArms_Loop Slide_Start Slide_Loop Slide_Exit`.split(/\s+/);

async function humanClips(files, name) {
  const doc = await io.read(files[0]), root = doc.getRoot(), buffer = root.listBuffers()[0];
  root.listNodes().forEach((n) => { n.setMesh(null); n.setSkin(null); });
  root.listSkins().forEach((s) => s.dispose());
  root.listMeshes().forEach((m) => m.dispose());
  root.listAnimations().forEach(dropClip);
  const nodes = new Map(root.listNodes().map((n) => [n.getName(), n])), missing = new Set(CLIPS);
  for (const file of files) {
    for (const anim of (await io.read(file)).getRoot().listAnimations()) {
      if (!missing.delete(anim.getName())) continue;
      const copy = doc.createAnimation(anim.getName()), times = new Map();
      for (const ch of anim.listChannels()) {
        const bone = ch.getTargetNode()?.getName() ?? '', what = ch.getTargetPath(), s = ch.getSampler();
        // Bone lengths differ between the two bodies, so only the hips and the root keep their movement.
        if (/_leaf/.test(bone) || what === 'scale' || (what === 'translation' && !['root', 'pelvis'].includes(bone))) continue;
        const clone = (a) => doc.createAccessor().setType(a.getType()).setArray(a.getArray().slice()).setNormalized(a.getNormalized()).setBuffer(buffer);
        const input = s.getInput();
        if (!times.has(input)) times.set(input, clone(input));
        const sampler = doc.createAnimationSampler().setInput(times.get(input)).setOutput(clone(s.getOutput())).setInterpolation(s.getInterpolation());
        copy.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(nodes.get(bone)).setTargetPath(what).setSampler(sampler));
      }
    }
  }
  if (missing.size) throw new Error(`clips not found: ${[...missing]}`);
  await doc.transform(resample({ tolerance: 5e-4 }));
  packRotations(doc);
  await doc.transform(prune({ keepLeaves: true }), dedup());
  await io.write(path.join(OUT, name), doc);
  console.log(name.padEnd(14), `${Math.round((await io.writeBinary(doc)).length / 1024)} KB`, `${root.listAnimations().length} clips`);
}

// ---------- animals ----------

async function animal(src, name, paint, keep, dress) {
  const doc = await io.read(src), root = doc.getRoot(), buffer = root.listBuffers()[0];
  const node = root.listNodes().find((n) => n.getMesh() && n.getSkin()), joints = node.getSkin().listJoints().map((j) => j.getName());
  const soup = new Soup(joints);
  // The mesh is stored lying down and a hundred times smaller; work in upright metres instead.
  const up = ([x, y, z]) => [x * 100, z * 100, -y * 100], down = ([x, y, z]) => [x / 100, -z / 100, y / 100];
  const all = [...triangles(node.getMesh(), joints)].map((t) => ({ ...t, p: t.p.map(up), n: t.n.map(([x, y, z]) => [x, z, -y]) }));
  const put = (t, color, puff) => soup.idx.push(...t.p.map((p, i) => soup.vert(p.map((v, k) => v + t.n[i][k] * puff), color, t.w[i])));
  for (const t of all) {
    const c = [0, 1, 2].map((i) => (t.p[0][i] + t.p[1][i] + t.p[2][i]) / 3);
    const base = paint[t.mat.getName()] ?? hex(0x222222);
    put(t, mix(mul(base, 0.85 + 0.3 * grain(...c.map((v) => Math.round(v * 5)))), C.mud, 0.5 * (1 - smooth(0.1, 0.9, c[1]))), 0);
  }
  dress?.(all, put, soup);
  soup.pos = Array.from({ length: soup.count }, (_, i) => down(soup.pos.slice(i * 3, i * 3 + 3))).flat();
  const prim = soup.primitive(doc, buffer, doc.createMaterial('hide').setDoubleSided(true).setRoughnessFactor(1));
  weldPrimitive(prim);
  node.setMesh(doc.createMesh('animal').addPrimitive(prim)).setName('animal');
  // Clips may share key times, so copy those before throwing the unused clips away.
  for (const a of root.listAnimations()) {
    a.setName(a.getName().replace(/^.*\|/, ''));
    for (const s of a.listSamplers()) s.setInput(s.getInput().clone()).setOutput(s.getOutput().clone());
  }
  for (const a of root.listAnimations()) if (!keep.includes(a.getName())) dropClip(a);
  await doc.transform(resample({ tolerance: 5e-4 }));
  packRotations(doc);
  await write(doc, name);
}

const tack = (all, put, soup) => {
  const mid = (t, i) => (t.p[0][i] + t.p[1][i] + t.p[2][i]) / 3;
  for (const t of all) {
    if (!/Main/.test(t.mat.getName())) continue;
    const y = mid(t, 1), z = mid(t, 2);
    if (z > -0.95 && z < 0.75 && y > 2.15) put(t, mul(hex(0x4a423a), 0.8 + 0.4 * grain(Math.round(z * 6), Math.round(y * 6), 1)), 0.05);
    if (z > -0.55 && z < 0.5 && y > 2.5) put(t, C.leather, 0.13);
  }
  const back = () => ({ Torso: 0.5, Torso2: 0.5 }), rear = () => ({ Torso: 1 });
  soup.box([0, 3.42, 0.5], [0.16, 0.3, 0.14], C.leather, back);
  soup.box([0, 3.32, -0.6], [0.75, 0.24, 0.14], C.leather, back);
  for (const s of [-1, 1]) {
    soup.box([s * 0.66, 2.3, -0.95], [0.3, 0.72, 0.75], C.leather, rear);
    soup.box([s * 0.7, 2.52, -0.95], [0.34, 0.24, 0.8], mul(C.leather, 0.7), rear);
    soup.box([s * 0.72, 1.85, 0.12], [0.1, 0.3, 0.24], hex(0x2b2b2c), back);
  }
  soup.tube([-0.62, 3.2, -1.15], [0.62, 3.2, -1.15], 0.2, 0.2, [0, 0.12, 0], hex(0x5d564c), rear, 7, 4);
};

// ---------- props and blades ----------

/** Many still models in one file: baked transforms, vertex colours, one node each. */
async function still(list, name) {
  const doc = new Document(), buffer = doc.createBuffer(), scene = doc.createScene();
  const material = doc.createMaterial('prop').setDoubleSided(true).setRoughnessFactor(1);
  for (const { file, scale, lift = 0, base = false, keep = 0.35, dim = 1 } of list) {
    const src = await io.read(path.join(RAW, 'props', `${file}.glb`)), soup = new Soup();
    for (const node of src.getRoot().listNodes()) {
      if (!node.getMesh()) continue;
      const m = node.getWorldMatrix();
      for (const t of triangles(node.getMesh())) {
        const color = ash(t.mat.getBaseColorFactor().slice(0, 3), keep, dim);
        soup.idx.push(...t.p.map(([x, y, z]) => soup.vert([0, 1, 2].map((r) => (m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]) * scale), color)));
      }
    }
    const lowest = base ? Math.min(...soup.pos.filter((_, i) => i % 3 === 1)) : 0;
    for (let i = 1; i < soup.pos.length; i += 3) soup.pos[i] += lift - lowest;
    const prim = soup.primitive(doc, buffer, material);
    weldPrimitive(prim);
    scene.addChild(doc.createNode(file).setMesh(doc.createMesh(file).addPrimitive(prim)));
  }
  await write(doc, name);
}

const tree = (file, scale) => ({ file, scale, lift: -0.15, base: true, keep: 0.3, dim: 0.75 });
const jobs = [
  hero(path.join(RAW, 'ual1/UAL1.glb'), 'hero_m.glb', false),
  hero(path.join(RAW, 'fem/F.glb'), 'hero_f.glb', true),
  humanClips([path.join(RAW, 'ual1/UAL1.glb'), path.join(RAW, 'ual2/UAL2.glb')], 'human.glb'),
  animal(path.join(RAW, 'horse/Horse.glb'), 'horse.glb', {
    Main: hex(0x2c2724), Hair: hex(0x100e0e), Main_Dark: hex(0x1d1a18), Muzzle: hex(0x171412), Hooves: hex(0x1f1c19), Main_Light: hex(0x3a332e), Eye_Black: hex(0x050505), Eye_White: hex(0xa39d90),
  }, ['Idle', 'Idle_2', 'Idle_Headlow', 'Eating', 'Walk', 'Gallop', 'Gallop_Jump', 'Attack_Kick', 'Attack_Headbutt', 'Idle_HitReact_Left', 'Idle_HitReact_Right', 'Death'], tack),
  animal(path.join(RAW, 'horse/Wolf.glb'), 'coyote.glb', {
    Main: hex(0x4b443c), Main_Light: hex(0x6e665a), Eyes_Black: hex(0x090806), Nose: hex(0x0c0a09),
  }, ['Idle', 'Idle_2_HeadLow', 'Walk', 'Gallop', 'Gallop_Jump', 'Attack', 'Idle_HitReact_Left', 'Idle_HitReact_Right', 'Death']),
  still([
    tree('CommonTree_Dead_1', 3.3), tree('CommonTree_Dead_3', 3.1), tree('CommonTree_Dead_5', 3.4), tree('Willow_Dead_2', 3.3), tree('Willow_Dead_4', 3), tree('BirchTree_Dead_2', 3.2),
    ...['Rock_1', 'Rock_3', 'Rock_4', 'Rock_6'].map((file) => ({ file, scale: 1.7, lift: -0.15, base: true, keep: 0.25, dim: 0.62 })),
    { file: 'Barrel', scale: 4.7, base: true }, { file: 'Crate', scale: 4.6, base: true }, { file: 'Cart', scale: 2.7, base: true }, { file: 'Bonfire', scale: 3.4, base: true },
  ], 'props.glb'),
  // Blades point up and are held at the origin.
  still([
    { file: 'Axe', scale: 0.2, lift: 0.2 }, { file: 'Axe_Small', scale: 0.2, lift: 0.14 }, { file: 'Axe_Double', scale: 0.24, lift: 0.42 }, { file: 'Dagger', scale: 0.17, lift: 0.05 },
    { file: 'Dagger_2', scale: 0.16, lift: 0.05 }, { file: 'Sword', scale: 0.19, lift: 0.07 }, { file: 'Sword_2', scale: 0.19, lift: 0.07 }, { file: 'Sword_Big', scale: 0.25, lift: 0.05 },
  ], 'blades.glb'),
];
await Promise.all(jobs);
