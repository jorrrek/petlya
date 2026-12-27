// The enemies, built from the same mannequin and 65-bone skeleton as the hunter.
//   node tools/build-foes.js <downloads dir>
// A foe is the mannequin reshaped (joints move with the flesh, so every clip still bends it
// correctly), painted into skin and cloth, then hung with gear that copies the skin's weights.
// There are no attack markers in the game: these silhouettes are what the player reads.
import fs from 'node:fs';
import path from 'node:path';
import { joinPrimitives, simplifyPrimitive, weldPrimitive } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import { OUT, Soup, cross, dropClip, grain, hex, io, mix, mul, smooth, triangles, trisOf, write } from './lib.js';

const RAW = path.resolve(process.argv[2] ?? 'raw');
const TAU = Math.PI * 2;

const C = {
  skin: hex(0x87705f), stubble: hex(0x4d433d), hair: hex(0x211d1b), wrap: hex(0xa29d8f), boot: hex(0x1c1917), leather: hex(0x3e2e22),
  belt: hex(0x2a2019), iron: hex(0x5b6065), rust: hex(0x4a3a30), brass: hex(0x8d7b52), rope: hex(0x8a7a59), mud: hex(0x40372c),
  hat: hex(0x222325), poncho: hex(0x43474a), stripe: hex(0x77746a), kerchief: hex(0x5f3732), shirtCold: hex(0x52575a), shirtDirty: hex(0x646157), trousers: hex(0x39332d), pants: hex(0x292a2d), bandage: hex(0xb4ae9d),
  ash: hex(0x949488), bruise: hex(0x5d5a5e), pit: hex(0x0d0b0b), bone: hex(0xb3ad99), shroud: hex(0x55524a), suit: hex(0x2b2b30), claw: hex(0x2b2521),
  orc: hex(0x65675c), orcDark: hex(0x494b43), hide: hex(0x4b3a2b), tusk: hex(0xcdc3a6),
  hood: hex(0x41342a), apron: hex(0x3f2a1f), blood: hex(0x3d0f0b), scar: hex(0x9a8577), wood: hex(0x55432f), woodEnd: hex(0x7a6448),
};

// ---------- little vector kit ----------

const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const lerp = (a, b, t) => (Array.isArray(a) ? mix(a, b, t) : a + (b - a) * t);
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const bump = (v, centre, width) => Math.exp(-(((v - centre) / width) ** 2));
const only = (bone) => () => ({ [bone]: 1 });
/** Blotchy colour, caked with mud near the ground. */
const tone = (c, rough = 0.28) => (p) => mix(mul(c, 1 - rough / 2 + rough * grain(...p.map((v) => Math.round(v * 16)))), C.mud, 0.5 * (1 - smooth(0.04, 0.45, p[1])));

// ---------- reshaping the mannequin ----------

/** How much each bone's flesh and child joints are scaled, along x, y, z. */
function scales(bone, s) {
  const g = (v) => [v, v, v];
  if (/^(hand|index|middle|ring|pinky|thumb)/.test(bone)) return g(s.hand ?? 1);
  if (/^spine/.test(bone)) return [s.torso?.[0] ?? 1, 1, s.torso?.[1] ?? 1];
  if (/^pelvis/.test(bone)) return [s.hips?.[0] ?? 1, 1, s.hips?.[1] ?? 1];
  if (/^clav/.test(bone)) return [s.reach ?? 1, 1, s.torso?.[1] ?? 1];
  if (/^neck/.test(bone)) return [s.neck ?? 1, 1, s.neck ?? 1];
  if (bone === 'Head') return g(s.head ?? 1);
  if (/^upperarm/.test(bone)) return [s.upper?.[0] ?? 1, s.upper?.[1] ?? 1, s.upper?.[1] ?? 1];
  if (/^lowerarm/.test(bone)) return [s.fore?.[0] ?? 1, s.fore?.[1] ?? 1, s.fore?.[1] ?? 1];
  const leg = /^thigh/.test(bone) ? s.thigh : /^calf/.test(bone) ? s.calf : /^(foot|ball)/.test(bone) ? s.foot : 1;
  return [leg ?? 1, 1, leg ?? 1];
}

/**
 * Moves the skeleton's joints to fit the new body and rewrites the inverse bind matrices.
 * Only translations change: clips rotate bones and move just the root and hips, so they play as before.
 */
function reshape(skin, shape) {
  const nodes = skin.listJoints(), names = nodes.map((n) => n.getName());
  const old = {}, now = {}, size = {};
  for (const n of nodes) old[n.getName()] = n.getWorldMatrix().slice(12, 15);
  const parents = new Map(nodes.map((n) => [n, n.listParents().find((p) => p.propertyType === 'Node')]));
  const frames = new Map(nodes.map((n) => [n, parents.get(n).getWorldMatrix().slice()]));
  const place = (node) => {
    const name = node.getName();
    if (now[name]) return now[name];
    size[name] = scales(name, shape);
    const parent = parents.get(node), pn = parent.getName();
    if (!names.includes(pn)) return (now[name] = old[name]);
    const from = place(parent);
    return (now[name] = add(from.map((v, i) => v + (old[name][i] - old[pn][i]) * size[pn][i]), shape.nudge?.[name] ?? [0, 0, 0]));
  };
  nodes.forEach(place);
  const ibm = skin.getInverseBindMatrices(), array = ibm.getArray().slice();
  nodes.forEach((node, j) => {
    const name = node.getName(), parent = parents.get(node), m = frames.get(node);
    const d = sub(now[name], old[name]), from = names.includes(parent.getName()) ? now[parent.getName()] : m.slice(12, 15);
    const offset = sub(now[name], from);
    node.setTranslation([0, 1, 2].map((c) => {
      const axis = m.slice(c * 4, c * 4 + 3);
      return (axis[0] * offset[0] + axis[1] * offset[1] + axis[2] * offset[2]) / Math.hypot(...axis) ** 2;
    }));
    for (let r = 0; r < 3; r++) array[j * 16 + 12 + r] -= array[j * 16 + r] * d[0] + array[j * 16 + 4 + r] * d[1] + array[j * 16 + 8 + r] * d[2];
  });
  ibm.setArray(array);
  /** Where a mannequin point ends up, given the bones it follows. */
  const move = (p, w) => {
    const out = [0, 0, 0];
    let sum = 0;
    for (const bone in w) {
      sum += w[bone];
      for (let i = 0; i < 3; i++) out[i] += w[bone] * (now[bone][i] + (p[i] - old[bone][i]) * size[bone][i]);
    }
    return out.map((v) => v / sum);
  };
  return { names, at: now, move };
}

// ---------- the skin: a painted, puffed copy of the mannequin that gear can be fitted to ----------

const PARTS = [['arm_l', /^(upperarm|lowerarm|hand|index|middle|ring|pinky|thumb).*_l$/], ['arm_r', /^(upperarm|lowerarm|hand|index|middle|ring|pinky|thumb).*_r$/],
  ['leg_l', /^(thigh|calf|foot|ball).*_l$/], ['leg_r', /^(thigh|calf|foot|ball).*_r$/], ['head', /^(Head|neck)/], ['torso', /./]];
const dominant = (weights) => {
  const sum = {};
  for (const w of weights) for (const k in w) sum[k] = (sum[k] ?? 0) + w[k];
  return Object.entries(sum).sort((a, b) => b[1] - a[1])[0][0];
};

/** `paint(bone, rest, p)` gives [colour, puff] for each triangle; `warp(p, w)` sculpts the flesh. */
function flesh(mesh, rig, paint, warp) {
  const points = new Map(), tris = [];
  for (const t of triangles(mesh, rig.names)) {
    const corners = t.p.map((p, i) => {
      const key = p.map((v) => v.toFixed(4)).join();
      if (!points.has(key)) {
        const moved = rig.move(p, t.w[i]);
        points.set(key, { p: warp?.(moved, t.w[i]) ?? moved, w: t.w[i], n: [0, 0, 0], puff: 0, used: 0 });
      }
      return points.get(key);
    });
    const rest = [0, 1, 2].map((i) => (t.p[0][i] + t.p[1][i] + t.p[2][i]) / 3), bone = dominant(t.w);
    const centre = [0, 1, 2].map((i) => (corners[0].p[i] + corners[1].p[i] + corners[2].p[i]) / 3);
    const [color, puff] = paint(bone, rest, centre);
    const u = sub(corners[1].p, corners[0].p), v = sub(corners[2].p, corners[0].p);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const c of corners) { c.n = add(c.n, n); c.puff += puff; c.used++; }
    tris.push({ corners, color: tone(color)(centre), part: PARTS.find(([, r]) => r.test(bone))[0] });
  }
  // One puff per point, so that neighbouring garments never crack apart. Soles stay on the ground.
  for (const q of points.values()) {
    q.q = add(q.p, unit(q.n), q.puff / q.used);
    q.q[1] = Math.max(0, q.q[1]);
  }
  return tris;
}

/** The outermost point of the skin along a ray, with the weights found there. */
function fitter(tris) {
  return (origin, direction, parts = 'torso') => {
    const d = unit(direction);
    let far = -1, hit;
    for (const t of tris) {
      if (!parts.includes(t.part)) continue;
      const [a, b, c] = t.corners.map((k) => k.q), e = sub(b, a), f = sub(c, a);
      const h = [d[1] * f[2] - d[2] * f[1], d[2] * f[0] - d[0] * f[2], d[0] * f[1] - d[1] * f[0]];
      const det = e[0] * h[0] + e[1] * h[1] + e[2] * h[2];
      if (Math.abs(det) < 1e-10) continue;
      const s = sub(origin, a), u = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / det;
      if (u < -1e-4 || u > 1.0001) continue;
      const q = [s[1] * e[2] - s[2] * e[1], s[2] * e[0] - s[0] * e[2], s[0] * e[1] - s[1] * e[0]];
      const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det;
      if (v < -1e-4 || u + v > 1.0001) continue;
      const dist = (f[0] * q[0] + f[1] * q[1] + f[2] * q[2]) / det;
      if (dist > far) { far = dist; hit = { t, u, v }; }
    }
    if (!hit) throw new Error(`no ${parts} surface from ${origin.map((v) => v.toFixed(2))} towards ${d.map((v) => v.toFixed(2))}`);
    const w = {};
    [1 - hit.u - hit.v, hit.u, hit.v].forEach((k, i) => { for (const [bone, x] of Object.entries(hit.t.corners[i].w)) w[bone] = (w[bone] ?? 0) + k * x; });
    return { p: add(origin, d, far), w, n: d };
  };
}

// ---------- gear ----------

/** Shapes that are fitted to one body. Angles go round from the front (0) to the left side (+). */
function tailor(soup, fit, at) {
  /** A sheet whose every vertex is `f(u, v)` = { p, w }. */
  const cloth = (nu, nv, f, color, wrap) => { let v; soup.sheet(nu, nv, (a, b) => (v = f(a, b)).p, color, () => v.w, wrap); };
  const around = (y, a, lift, parts = 'torso head', z = 0) => {
    const h = fit([0, y, z], [Math.sin(a), 0, Math.cos(a)], parts);
    return { p: add(h.p, h.n, lift), w: h.w };
  };
  const from = (origin, dir, lift, parts) => { const h = fit(origin, dir, parts); return { p: add(h.p, h.n, lift), w: h.w, n: h.n }; };
  /** A closed or open band hugging the trunk or head between two heights. */
  const band = (y0, y1, lift, color, { a0 = 0, a1 = TAU, nu = 18, nv = 1, parts, z, tilt = 0 } = {}) => cloth(nu, nv, (u, v) => {
    const a = lerp(a0, a1, u);
    return around(lerp(y0, y1, v) + tilt * Math.sin(a), a, lift, parts, z);
  }, color, a1 - a0 >= TAU);
  /** A band round a forearm or upper arm between two distances from the spine. */
  const cuff = (side, x0, x1, lift, color, { nu = 9, nv = 1 } = {}) => {
    const s = side === 'l' ? 1 : -1, joint = at[`lowerarm_${side}`];
    cloth(nu, nv, (u, v) => from([s * lerp(x0, x1, v), joint[1], joint[2]], [0, Math.cos(u * TAU), Math.sin(u * TAU)], lift, `arm_${side}`), color, true);
  };
  /** A flat strap laid along a path of [origin, direction] rays. */
  const strap = (path, width, lift, color, { steps = 5, parts = 'torso head', each } = {}) => {
    const hits = [];
    for (let i = 0; i < path.length - 1; i++) for (let j = i ? 1 : 0; j <= steps; j++) {
      const t = j / steps;
      hits.push(fit(lerp(path[i][0], path[i + 1][0], t), lerp(unit(path[i][1]), unit(path[i + 1][1]), t), parts));
    }
    cloth(hits.length - 1, 1, (u, v) => {
      const i = Math.round(u * (hits.length - 1)), h = hits[i];
      const along = sub(hits[Math.min(hits.length - 1, i + 1)].p, hits[Math.max(0, i - 1)].p);
      return { p: add(add(h.p, h.n, lift), cross(along, h.n), (v - 0.5) * width), w: h.w };
    }, color);
    if (each) hits.forEach((h, i) => each(add(h.p, h.n, lift), h.w, i));
  };
  /** A small flat blob stuck on the skin: eyes, stains, holes. */
  const patch = (origin, dir, rx, ry, lift, color, parts = 'head') => {
    const d = unit(dir), side = unit(cross([0, 1, 0], d)), up = cross(d, side);
    cloth(8, 1, (u, v) => from(add(add(origin, side, Math.cos(u * TAU) * rx * v), up, Math.sin(u * TAU) * ry * v), d, lift, parts), color, true);
  };
  /** A ring of thick wire: collar, coil, noose. */
  const ring = (centre, axis, radius, thick, color, weight, sides = 12) => {
    const d = unit(axis), e = cross(d, Math.abs(d[1]) > 0.8 ? [1, 0, 0] : [0, 1, 0]), f = cross(d, e);
    soup.sheet(sides, 4, (u, v) => {
      const out = add(e.map((k) => k * Math.cos(u * TAU)), f, Math.sin(u * TAU));
      return add(add(centre, out, radius + thick * Math.cos(v * TAU)), d, thick * Math.sin(v * TAU));
    }, color, weight, true);
  };
  /** A spike, claw, tusk or horn. */
  const spike = (base, tip, r, color, weight, bend = [0, 0, 0], sides = 4, steps = 2) => soup.tube(base, tip, r, 0.0015, bend, color, weight, sides, steps);
  /**
   * Cloth hanging from a waistline, swinging with the legs. `shin` is where the calves take over.
   * `ragged` tears the hem, `flare` lets it stand off the legs lower down.
   */
  const skirt = ({ y, bottom, a0, a1, color, lift = 0.012, flare = 0.05, ragged = 0.05, stiff = 0.82, nu = 6, nv = 5 }) => cloth(nu, nv, (u, v) => {
    const a = lerp(a0, a1, u), top = around(y, a, lift, 'torso leg_l leg_r');
    const hem = bottom - (v === 1 ? (grain(Math.round(u * nu), Math.round(a0 * 9), 3) - 0.5) * ragged : 0);
    const p = [top.p[0] + Math.sin(a) * flare * v, lerp(y, hem, v), top.p[2] + Math.cos(a) * flare * v];
    const leg = stiff * smooth(0, 0.6, v), l = smooth(-0.07, 0.07, p[0]), shin = smooth(0.6, 0.38, p[1]);
    const w = {};
    for (const k in top.w) w[k] = top.w[k] * (1 - leg);
    for (const [side, share] of [['l', l], ['r', 1 - l]]) {
      w[`thigh_${side}`] = (w[`thigh_${side}`] ?? 0) + leg * share * (1 - shin);
      w[`calf_${side}`] = (w[`calf_${side}`] ?? 0) + leg * share * shin;
    }
    return { p, w };
  }, color);
  return { soup, at, fit, cloth, around, from, band, cuff, strap, patch, ring, spike, skirt };
}

// ---------- one foe from start to file ----------

async function foe(name, { budget, shape, paint, warp, dress, crook }) {
  const doc = await io.read(path.join(RAW, 'ual1/UAL1.glb')), root = doc.getRoot(), buffer = root.listBuffers()[0];
  root.listAnimations().forEach(dropClip);
  const node = root.listNodes().find((n) => n.getMesh() && n.getSkin()), skin = node.getSkin(), source = node.getMesh();
  const rig = reshape(skin, shape);
  const tris = flesh(source, rig, paint, warp);
  const fit = fitter(tris), body = new Soup(rig.names), gear = new Soup(rig.names), apart = {};
  for (const t of tris) body.idx.push(...t.corners.map((c) => body.vert(c.q, t.color, c.w)));
  dress({ ...tailor(gear, fit, rig.at), part: (key) => tailor((apart[key] ??= new Soup(rig.names)), fit, rig.at) });
  // A last twist applied to skin and gear alike, such as a broken neck.
  if (crook) for (const soup of [body, gear]) for (let v = 0; v < soup.count; v++) {
    const w = {};
    for (let k = 0; k < 4; k++) w[rig.names[soup.jnt[v * 4 + k]]] = (w[rig.names[soup.jnt[v * 4 + k]]] ?? 0) + soup.wgt[v * 4 + k];
    soup.pos.splice(v * 3, 3, ...crook(soup.pos.slice(v * 3, v * 3 + 3), w));
  }

  const material = doc.createMaterial('foe').setDoubleSided(true).setRoughnessFactor(1);
  const a = body.primitive(doc, buffer, material), b = gear.primitive(doc, buffer, material);
  const spare = budget - gear.idx.length / 3 - Object.values(apart).reduce((s, x) => s + x.idx.length / 3, 0);
  weldPrimitive(a);
  simplifyPrimitive(a, { simplifier: MeshoptSimplifier, ratio: Math.min(1, spare / trisOf(a)), error: 0.05 });
  weldPrimitive(b);
  node.setMesh(doc.createMesh(name).addPrimitive(joinPrimitives([a, b]))).setName(name);
  for (const [key, soup] of Object.entries(apart)) {
    const prim = soup.primitive(doc, buffer, material);
    weldPrimitive(prim);
    const extra = doc.createNode(key).setSkin(skin).setMesh(doc.createMesh(key).addPrimitive(prim));
    node.listParents().find((p) => p.propertyType === 'Node').addChild(extra);
  }
  source.dispose();
  await write(doc, `foes/${name}.glb`);
}

// ---------- shared pieces of a living or dead face ----------

/** Sunken eyes under a shadowed brow. */
function eyes(t, y, gap, rx, ry, color = C.pit, lift = 0.004) {
  for (const s of [-1, 1]) t.patch([s * gap, y, t.at.Head[2]], [s * 0.15, 0, 1], rx, ry, lift, color);
}

const belt = (t, y, color = C.belt, buckle = C.iron) => {
  t.band(y + 0.025, y - 0.03, 0.012, color);
  const front = t.around(y, 0, 0.02);
  t.soup.box(front.p, [0.065, 0.05, 0.016], buckle, () => front.w);
};

/** Light bindings on the hands' side of the forearm: the eye follows them to the weapon. */
const wraps = (t, x0, x1, color = C.wrap) => { for (const s of ['l', 'r']) t.cuff(s, x0, x1, 0.008, (p) => mul(color, (p[0] * 38 & 1) ? 0.78 : 1.05), { nv: 4 }); };

// ---------- bandits: men who went bad ----------

/** Shirt, rolled sleeves, trousers and tall boots. */
const rough = (shirt, pants, face) => (bone, [x, y, z]) => {
  if (/^(index|middle|ring|pinky|thumb)/.test(bone)) return [C.skin, 0.001];
  if (/^hand/.test(bone)) return [C.belt, 0.006];
  if (bone === 'Head' || bone === 'neck_01') return face(x, y, z);
  if (/^lowerarm/.test(bone)) return [C.skin, 0.004];
  if (/^(upperarm|clavicle)/.test(bone)) return [shirt, Math.abs(x) > 0.41 ? 0.022 : 0.014];
  if (/^(foot|ball)/.test(bone)) return [C.boot, 0.016];
  if (/^calf/.test(bone)) return y < 0.43 ? [C.boot, 0.014 + 0.012 * smooth(0.25, 0.43, y)] : [pants, 0.012];
  if (/^thigh/.test(bone)) return [pants, 0.012];
  return y < 1.06 ? [pants, 0.012] : [shirt, 0.012];
};

const banditShape = { torso: [1.04, 1], upper: [1, 1.04], fore: [1, 1.06], hand: 1.12, thigh: 1.02, calf: 1.02 };

const banditA = {
  budget: 5500,
  shape: banditShape,
  paint: rough(C.shirtCold, C.pants, (x, y, z) => (z < 0 || y > 1.74 ? [C.hair, 0.008] : [C.skin, 0])),
  dress(t) {
    const { soup, at, cloth, around, band } = t, head = only('Head'), cz = at.Head[2] + 0.012;
    // A low, flat, stiff hat.
    const top = 1.752;
    soup.sheet(18, 2, (u, v) => { const a = u * TAU, r = 0.09 + 0.115 * v; return [Math.sin(a) * r, top - 0.004 * v + (Math.sin(a) ** 2) * 0.012 * v, Math.cos(a) * r * 1.1 + cz]; }, (p) => tone(C.hat)(p), head, true);
    soup.sheet(14, 4, (u, v) => {
      const a = u * TAU, r = [0.106, 0.103, 0.1, 0.092, 0.002][Math.round(v * 4)], y = top + [0, 0.018, 0.064, 0.073, 0.07][Math.round(v * 4)];
      return [Math.sin(a) * r, y, Math.cos(a) * r * 1.1 + cz];
    }, (p, u, v) => (v > 0.2 && v < 0.3 ? C.stripe : C.hat), head, true);
    eyes(t, 1.7, 0.033, 0.019, 0.008);
    // The long neckerchief: over the nose, then a point down the chest.
    cloth(12, 8, (u, v) => {
      const side = Math.abs(u * 2 - 1), y = lerp(1.672, 1.27 + 0.24 * side, v), span = lerp(4.0, 1.5, smooth(0, 0.8, v));
      return around(y, (u - 0.5) * span, 0.016 + 0.006 * Math.sin(v * 9 + u * 7), 'torso head', 0.01);
    }, (p) => tone(C.kerchief, 0.35)(p));
    band(1.66, 1.632, 0.012, C.kerchief, { a0: 1.9, a1: TAU - 1.9, nu: 8, parts: 'head' });
    // Short poncho: draped over both arms to the elbows, pointed front and back. The sides ride the arms.
    const elbow = at.lowerarm_l[0];
    const drape = (u, v) => {
      const a = u * TAU, s = Math.sin(a), c = Math.cos(a), point = Math.abs(c) ** 3;
      const tear = v === 1 ? (grain(Math.round(u * 32), 5, 1) - 0.5) * 0.045 : 0;
      const hem = [s * (elbow - 0.015), 1.385 - (c > 0 ? 0.3 : 0.24) * point - 0.12 * (1 - point) * Math.abs(c) - tear, c * 0.215];
      const x = s * lerp(0.088, Math.abs(hem[0] / (s || 1)), v), z = c * lerp(0.092, 0.215, smooth(0, 0.85, v));
      const p = [x, lerp(1.54, hem[1], v ** 2.4) + 0.012 * Math.sin(v * Math.PI), z - 0.012];
      const arm = smooth(0.14, 0.3, Math.abs(x)), low = smooth(1.38, 1.14, p[1]) * (1 - arm);
      return { p, w: { [`upperarm_${x > 0 ? 'l' : 'r'}`]: arm, spine_03: (1 - arm) * (1 - low), spine_02: low } };
    };
    cloth(32, 7, drape, (p, u, v) => tone(v > 0.66 && v < 0.8 ? C.stripe : v > 0.99 ? C.hat : C.poncho, 0.22)(p), true);
    wraps(t, elbow + 0.1, at.hand_l[0] + 0.015);
    belt(t, 1.035);
    // Knife on the left, holster on the right.
    soup.box([0.19, 0.91, 0.02], [0.04, 0.2, 0.05], C.leather, () => ({ thigh_l: 0.7, pelvis: 0.3 }));
    soup.box([0.19, 1.035, 0.02], [0.032, 0.085, 0.03], C.bandage, only('pelvis'));
    soup.box([-0.195, 0.88, 0.01], [0.05, 0.23, 0.09], C.leather, () => ({ thigh_r: 0.7, pelvis: 0.3 }));
  },
};

const banditB = {
  budget: 5500,
  shape: { ...banditShape, torso: [1.12, 1.08], upper: [1, 1.12], neck: 1.15 },
  paint: rough(C.shirtDirty, C.trousers, (x, y, z) => (y < 1.645 && z > -0.02 && y > 1.55 ? [C.stubble, 0.006] : z < -0.01 && y > 1.62 ? [C.hair, 0.006] : [C.skin, 0])),
  dress(t) {
    const { soup, at, cloth, from, band, strap, patch } = t;
    // A head wound, bandaged round and over: the brightest thing on him.
    const skull = [0, 1.7, at.Head[2]];
    cloth(16, 4, (u, v) => {
      const a = u * TAU, tilt = 1.62 - 0.34 * Math.cos(a) - 0.22 * Math.sin(a), polar = v * tilt;
      return from(skull, [Math.sin(polar) * Math.sin(a), Math.cos(polar) + 1e-3, Math.sin(polar) * Math.cos(a)], 0.011 + 0.003 * (Math.round(v * 4) % 2), 'head');
    }, (p, u, v) => mul(C.bandage, v > 0.6 && v < 0.8 ? 0.7 : 0.9 + 0.2 * grain(Math.round(p[0] * 30), Math.round(p[1] * 30), 2)), true);
    patch(skull, [0.55, 0.62, 0.45], 0.035, 0.03, 0.02, C.blood);
    soup.tube([0.03, 1.69, -0.1], [0.07, 1.47, -0.15], 0.016, 0.01, [0.015, 0, -0.02], C.bandage, (p, u, v) => ({ Head: 1 - v, spine_03: v }), 4, 4);
    eyes(t, 1.695, 0.033, 0.019, 0.009);
    // Suspenders, crossed behind.
    for (const s of [-1, 1]) {
      const x = s * 0.085;
      strap([[[x, 1.05, 0], [0, 0, 1]], [[x, 1.36, 0], [0, 0, 1]], [[x * 1.2, 1.36, 0], [0, 1, 0.55]], [[x * 1.2, 1.36, 0], [0, 1, -0.4]], [[x, 1.34, 0], [0, 0, -1]], [[-x * 0.7, 1.05, 0], [0, 0, -1]]], 0.034, 0.008 + 0.002 * s, C.belt);
    }
    // Bandolier: left shoulder to right hip, cartridges in the loops.
    strap([[[0.13, 1.35, 0], [0, 1, 0.1]], [[0.1, 1.38, 0], [0, 0, 1]], [[-0.02, 1.24, 0], [0, 0, 1]], [[-0.11, 1.11, 0], [-0.2, 0, 1]], [[0, 1.07, 0], [-1, 0, 0]], [[-0.06, 1.14, 0], [0, 0, -1]], [[0.08, 1.36, 0], [0, 0, -1]], [[0.13, 1.35, 0], [0, 1, 0.1]]],
      0.07, 0.022, C.leather, { steps: 4, each: (p, w, i) => { if (i > 1 && i < 15) soup.box(add(p, [0, 0, 0.008]), [0.022, 0.05, 0.022], C.brass, () => w, 0.4); } });
    band(1.53, 1.475, 0.014, C.shirtCold, { a0: 0.35, a1: TAU - 0.35, parts: 'head torso' });
    wraps(t, at.lowerarm_l[0] + 0.13, at.hand_l[0] + 0.02);
    for (const s of ['l', 'r']) t.cuff(s, at.lowerarm_l[0] - 0.05, at.lowerarm_l[0] + 0.015, 0.022, C.shirtCold);
    belt(t, 1.035);
    t.skirt({ y: 1.04, bottom: 0.88, a0: 2.2, a1: 4.1, color: (p) => tone(C.shirtDirty)(p), ragged: 0.12, flare: 0.02, nv: 3 });
    soup.box([-0.2, 0.87, 0.01], [0.05, 0.24, 0.09], C.leather, () => ({ thigh_r: 0.7, pelvis: 0.3 }));
    soup.box([0.185, 0.93, -0.03], [0.09, 0.14, 0.11], C.shirtCold, () => ({ thigh_l: 0.6, pelvis: 0.4 }), 0.3);
  },
};

// ---------- the dead ----------

const deadShape = { torso: [0.84, 0.74], hips: [0.82, 0.76], neck: 0.72, head: 0.97, upper: [1.14, 0.66], fore: [1.22, 0.72], hand: 1.65, thigh: 0.72, calf: 0.68, foot: 0.9, reach: 0.98 };
/** Wasted waist and a stoop that hangs the head forward. */
const wasted = (p, w) => {
  const pinch = 1 - 0.22 * bump(p[1], 1.1, 0.1) * ((w.spine_01 ?? 0) + (w.spine_02 ?? 0) + (w.pelvis ?? 0));
  return [p[0] * pinch, p[1], p[2] * pinch];
};
const rot = (bone, p) => mix(C.ash, C.bruise, /^(hand|index|middle|ring|pinky|thumb|foot|ball)/.test(bone) ? 0.45 : smooth(0.55, 0.8, grain(...p.map((v) => Math.round(v * 9)))) * 0.8);
/** Ragged patches: true where the cloth has rotted through. */
const torn = ([x, y, z], amount) => Math.sin(x * 23 + y * 11) + Math.sin(y * 29 - z * 17) + Math.sin(z * 31 + x * 13) > 3 - 6 * amount;

/** A dead face, claws on every finger, and ribs standing out of a hollow chest. */
function corpse(t, { ribs }) {
  const { soup, at, patch, strap } = t;
  eyes(t, 1.7, 0.036, 0.027, 0.022);
  patch([0, 1.632, at.Head[2]], [0, -0.1, 1], 0.03, 0.02, 0.004, C.pit);
  patch([0, 1.668, at.Head[2]], [0, 0, 1], 0.009, 0.015, 0.004, C.pit);
  for (const [side, s] of [['l', 1], ['r', -1]]) {
    for (const finger of ['index', 'middle', 'ring', 'pinky', 'thumb']) {
      const tip = at[`${finger}_04_leaf_${side}`], root = at[`${finger}_03_${side}`];
      const along = unit(sub(tip, root));
      soup.tube(add(tip, along, -0.025), add(add(tip, along, 0.085), [0, -0.04, 0]), 0.017, 0.0015, [0, 0.018, 0], C.claw, only(`${finger}_03_${side}`), 4, 3);
    }
    for (const y of ribs[side] ?? []) {
      const rake = (a) => [[0, y - 0.035 * Math.sin(a), 0], [s * Math.sin(a), 0, Math.cos(a)]];
      const path = [0.2, 0.65, 1.1, 1.55, 2.0].map(rake);
      strap(path, 0.042, 0.004, C.pit, { steps: 2, parts: 'torso' });
      strap(path, 0.019, 0.012, C.bone, { steps: 2, parts: 'torso' });
    }
  }
}

const crooked = (angle, shift) => (p, w) => {
  const k = (w.Head ?? 0) + 0.45 * (w.neck_01 ?? 0);
  if (!k) return p;
  const a = angle * k, y = p[1] - 1.53, x = p[0];
  return [x * Math.cos(a) + y * Math.sin(a) + shift * k, 1.53 - x * Math.sin(a) + y * Math.cos(a), p[2] + 0.02 * k];
};

const deadA = {
  budget: 5500,
  shape: { ...deadShape, nudge: { neck_01: [0, -0.015, 0.03] } },
  warp: wasted,
  // Hanged: the head lolls onto his right shoulder.
  crook: crooked(0.62, 0.035),
  paint: (bone, rest, p) => {
    const [x, y, z] = rest;
    if (/^(thigh|pelvis)/.test(bone) && !torn(p, y < 0.7 ? 0.45 : 0.1)) return [C.shroud, 0.014];
    if (/^spine_01/.test(bone) && !torn(p, 0.3)) return [C.shroud, 0.012];
    if (/^(spine_0[23])/.test(bone) && z > -0.02 && Math.abs(x) < 0.15 && y < 1.43) return [mix(C.pit, C.ash, 0.12), 0];
    if (/^(spine|clav|upperarm)/.test(bone) && z < 0.04 && !torn(p, 0.28)) return [C.shroud, 0.016];
    return [rot(bone, p), 0];
  },
  dress(t) {
    const { soup, at, cloth, band, around, skirt } = t;
    corpse(t, { ribs: { l: [1.37, 1.3, 1.23, 1.17], r: [1.37, 1.3, 1.23, 1.17] } });
    soup.tube([0, 1.42, 0.07], [0, 1.14, 0.06], 0.014, 0.011, [0, 0, 0.03], C.bone, (p, u, v) => ({ spine_03: 1 - v, spine_02: v }), 4, 4);
    // Scraps of hair.
    for (let i = 0; i < 7; i++) {
      const a = 1.9 + i * 0.4;
      soup.tube([Math.sin(a) * 0.07, 1.78, Math.cos(a) * 0.08], [Math.sin(a) * 0.13, 1.6 - grain(i, 2, 4) * 0.08, Math.cos(a) * 0.13], 0.012, 0.002, [Math.sin(a) * 0.03, 0.02, Math.cos(a) * 0.03], C.hair, only('Head'), 3, 3);
    }
    // The noose stays on; the cut end swings down his chest.
    for (const [y, lift] of [[1.515, 0.018], [1.49, 0.024]]) {
      band(y + 0.014, y - 0.014, lift, (p, u) => mul(C.rope, u * 18 % 2 < 1 ? 1.1 : 0.7), { parts: 'head torso', nu: 16, tilt: 0.012 });
    }
    soup.tube([-0.06, 1.49, 0.07], [-0.02, 1.08, 0.17], 0.017, 0.015, [-0.04, 0, 0.05], (p, u, v) => mul(C.rope, (v * 9) % 2 < 1 ? 1.1 : 0.7), (p, u, v) => ({ spine_03: 1 - v * 0.6, spine_02: v * 0.6 }), 5, 9);
    // Shroud: a torn sheet hanging from the shoulders, and rags round the hips.
    for (let i = 0; i < 5; i++) {
      const a0 = 2.0 + i * 0.46, len = 0.55 + 0.35 * grain(i, 7, 1);
      cloth(2, 6, (u, v) => {
        const a = a0 + u * 0.44, top = around(lerp(1.45, 1.05, smooth(0, 0.5, v)), a, 0.022);
        if (v <= 0.5) return top;
        const k = (v - 0.5) * 2, leg = k * 0.6, side = smooth(-0.07, 0.07, top.p[0]);
        const y = 1.05 - (len - 0.2) * k - (v === 1 ? (u - 0.5) * 0.14 * (i % 2 ? 1 : -1) : 0);
        return { p: [top.p[0] + Math.sin(a) * 0.09 * k, y, top.p[2] + Math.cos(a) * 0.09 * k], w: { pelvis: 1 - leg, thigh_l: leg * side, thigh_r: leg * (1 - side) } };
      }, (p) => tone(mul(C.shroud, 0.75 + 0.3 * (i % 3) / 2), 0.4)(p));
    }
    for (const [a0, a1, bottom] of [[-0.9, -0.25, 0.62], [0.15, 1.1, 0.78], [1.2, 1.9, 0.6], [-1.8, -1.1, 0.72]]) {
      skirt({ y: 1.02, bottom, a0, a1, color: (p) => tone(C.shroud, 0.35)(p), ragged: 0.2, flare: 0.025, nu: 3, nv: 4 });
    }
    t.cuff('l', at.lowerarm_l[0] + 0.2, at.lowerarm_l[0] + 0.25, 0.008, C.rope);
  },
};

const deadB = {
  budget: 5500,
  shape: { ...deadShape, torso: [0.92, 0.76], nudge: { neck_01: [0, -0.02, 0.045] } },
  warp: wasted,
  crook: crooked(-0.16, 0),
  // Buried in his one good suit: the left sleeve survives, the right arm is bare to the shoulder.
  paint: (bone, rest, p) => {
    const [x, y, z] = rest;
    if (/^(foot|ball)/.test(bone) || bone === 'Head' || bone === 'neck_01') return [rot(bone, p), 0];
    if (/^calf/.test(bone)) return y > 0.38 - 0.05 * Math.sin(Math.atan2(z, x - Math.sign(x) * 0.09) * 5) ? [C.suit, 0.018] : [rot(bone, p), 0];
    if (/^(thigh|pelvis)/.test(bone)) return torn(p, 0.12) ? [rot(bone, p), 0] : [C.suit, 0.018];
    if (/_l$/.test(bone) && /^(upperarm|lowerarm)/.test(bone)) return x > 0.74 ? [rot(bone, p), 0] : [C.suit, 0.022];
    if (/_r$/.test(bone) && /^(upperarm|lowerarm)/.test(bone)) return x > -0.27 - 0.05 * Math.sin(y * 90) ? [C.suit, 0.024] : [rot(bone, p), 0];
    if (/^clav/.test(bone)) return [C.suit, 0.024];
    if (/^spine/.test(bone)) {
      const open = 0.02 + 0.07 * smooth(1.05, 1.45, y);
      if (z > 0.02 && x < -0.01 && x > -0.16 && y > 1.14 && y < 1.4) return [mix(C.pit, C.ash, 0.1), 0.004];
      if (z > 0.02 && Math.abs(x) < open) return [C.shirtDirty, 0.012];
      return [C.suit, 0.022];
    }
    return [rot(bone, p), 0];
  },
  dress(t) {
    const { soup, at, band, patch, strap, skirt } = t;
    corpse(t, { ribs: { r: [1.36, 1.29, 1.22, 1.165] } });
    // Wide lapels and the knotted tie he was laid out in.
    for (const s of [-1, 1]) {
      strap([[[s * 0.09, 1.45, 0], [0, 0, 1]], [[s * 0.075, 1.32, 0], [0, 0, 1]], [[s * 0.022, 1.12, 0], [0, 0, 1]]], s > 0 ? 0.055 : 0.035, 0.012, mul(C.suit, 1.55), { parts: 'torso' });
    }
    strap([[[0.008, 1.45, 0], [0, 0, 1]], [[0.02, 1.28, 0], [0, 0, 1]], [[0.035, 1.14, 0], [0, 0, 1]]], 0.034, 0.02, C.pit, { parts: 'torso' });
    band(1.535, 1.495, 0.012, C.shirtDirty, { a0: 0.3, a1: TAU - 0.3, parts: 'head torso' });
    skirt({ y: 1.03, bottom: 0.66, a0: 1.75, a1: 3.05, color: (p) => tone(C.suit, 0.3)(p), ragged: 0.22, flare: 0.04, nu: 4 });
    skirt({ y: 1.03, bottom: 0.82, a0: 3.25, a1: 4.6, color: (p) => tone(C.suit, 0.3)(p), ragged: 0.16, flare: 0.04, nu: 4 });
    // Grave soil and a length of the rope that lowered him.
    for (const [x, y] of [[0.06, 1.36], [0.04, 1.18], [-0.05, 0.99]]) patch([x, y, 0], [x, 0, 1], 0.035, 0.055, 0.026, C.mud, 'torso');
    for (const y of [1.075, 1.045]) band(y + 0.012, y - 0.012, 0.03, (p, u) => mul(C.rope, u * 18 % 2 < 1 ? 1 : 0.65), { tilt: 0.01 });
    soup.tube([0.09, 1.05, 0.13], [0.2, 0.55, 0.16], 0.014, 0.014, [0.03, 0, 0.04], C.rope, (p, u, v) => ({ pelvis: 1 - v * 0.8, thigh_l: v * 0.8 }), 5, 7);
    for (let i = 0; i < 5; i++) {
      const a = 2.0 + i * 0.55;
      soup.tube([Math.sin(a) * 0.07, 1.78, Math.cos(a) * 0.08], [Math.sin(a) * 0.14, 1.66, Math.cos(a) * 0.14], 0.016, 0.002, [0, 0.03, 0], C.hair, only('Head'), 3, 3);
    }
    t.cuff('l', at.hand_l[0] - 0.06, at.hand_l[0] - 0.02, 0.016, C.shirtDirty);
  },
};

// ---------- orcs ----------

const orcSkin = (bone, p) => mix(C.orc, C.orcDark, /^(hand|index|middle|ring|pinky|thumb)/.test(bone) ? 0.35 : p[2] < -0.08 ? 0.45 : 0);

/** Heavy brow, jutting lower jaw with two tusks, torn ears. */
function orcHead(t) {
  const { soup, at, cloth, patch, spike } = t, head = only('Head'), [, hy, hz] = at.Head;
  const jaw = (y, a, out) => [Math.sin(a) * (0.07 + out * 0.5), y, hz + 0.02 + Math.cos(a) * (0.092 + out)];
  cloth(8, 3, (u, v) => {
    const a = lerp(-1.7, 1.7, u), k = Math.round(v * 3);
    return { p: jaw(hy + [0.015, 0.028, 0.068, 0.062][k], a, [-0.01, 0.045, 0.058, 0.012][k]), w: { Head: 1 } };
  }, (p, u, v) => mul(C.orc, v > 0.99 ? 0.3 : 0.95));
  for (const s of [-1, 1]) {
    spike(jaw(hy + 0.045, s * 0.48, 0.05), jaw(hy + 0.165, s * 0.66, 0.07), 0.021, C.tusk, head, [0, -0.01, 0.028], 5, 3);
    spike([s * 0.082, hy + 0.13, hz - 0.01], [s * 0.19, hy + 0.19, hz - 0.075], 0.032, C.orc, head, [0, -0.02, 0], 4, 2);
    soup.tube([s * 0.004, hy + 0.17, hz + 0.093], [s * 0.076, hy + 0.158, hz + 0.066], 0.022, 0.017, [0, 0.008, 0.012], C.orcDark, head, 5, 3);
  }
  eyes(t, hy + 0.135, 0.033, 0.016, 0.01);
  patch([0, hy + 0.085, hz], [0, 0, 1], 0.026, 0.014, 0.004, C.orcDark);
}

/** A hump of muscle high on the back, and for the boss a gut in front. */
const hulk = (hump, gut) => (p, w) => {
  const trunk = (w.spine_01 ?? 0) + (w.spine_02 ?? 0) + (w.spine_03 ?? 0) + (w.pelvis ?? 0) + (w.clavicle_l ?? 0) + (w.clavicle_r ?? 0);
  const mid = bump(p[0], 0, 0.22) * trunk, back = smooth(0.02, -0.09, p[2]) * bump(p[1], 1.43, 0.11) * mid;
  const front = smooth(-0.02, 0.09, p[2]) * bump(p[1], 1.11, 0.11) * bump(p[0], 0, 0.17) * trunk;
  return [p[0], p[1] + back * hump * 0.6, p[2] - back * hump + front * gut];
};

const brute = {
  budget: 5500,
  shape: {
    torso: [1.5, 1.38], hips: [1.18, 1.2], reach: 1.62, neck: 1.85, head: 0.86, upper: [1.04, 1.72], fore: [1.06, 1.9], hand: 1.5, thigh: 1.28, calf: 1.34, foot: 1.3,
    nudge: { neck_01: [0, -0.045, 0.075], thigh_l: [0.015, 0, 0], thigh_r: [-0.015, 0, 0] },
  },
  warp: hulk(0.13, 0.02),
  paint: (bone, [x, y], p) => {
    if (/^(foot|ball)/.test(bone)) return [C.boot, 0.018];
    if (/^calf/.test(bone)) return y < 0.42 ? [C.boot, 0.022] : [C.pants, 0.012];
    if (/^(thigh|pelvis)/.test(bone)) return [C.pants, 0.012];
    return [orcSkin(bone, p), 0];
  },
  dress(t) {
    const { soup, at, cloth, around, band, strap, skirt, ring, spike, cuff } = t;
    orcHead(t);
    // Drover's vest of hide, open down the front, thick over the hump.
    cloth(18, 5, (u, v) => {
      const a = lerp(0.55, TAU - 0.55, u);
      return around(lerp(1.47, 1.08, v) - (v === 1 ? grain(Math.round(u * 18), 1, 1) * 0.05 : 0), a, 0.016);
    }, (p) => tone(C.hide, 0.35)(p));
    belt(t, 1.035, C.belt, C.rust);
    skirt({ y: 1.03, bottom: 0.5, a0: -1.05, a1: 1.05, color: (p, u, v) => tone(v > 0.85 ? C.belt : C.apron, 0.4)(p), lift: 0.02, flare: 0.05, ragged: 0.07, nu: 8 });
    skirt({ y: 1.02, bottom: 0.76, a0: 2.2, a1: 4.1, color: (p) => tone(C.hide, 0.35)(p), ragged: 0.12, flare: 0.04, nu: 5, nv: 3 });
    // One iron plate, on the LEFT shoulder: two overlapping lames and two spikes.
    const shoulder = at.upperarm_l, w = () => ({ upperarm_l: 0.72, clavicle_l: 0.28 });
    const dome = (dx, dy, rx, ry, rz, color) => soup.sheet(12, 4, (u, v) => {
      const a = u * TAU, polar = 0.05 + v * 1.45;
      return [shoulder[0] + dx + Math.sin(polar) * Math.cos(a) * rx + Math.cos(polar) * 0.04, shoulder[1] + dy + Math.cos(polar) * ry, shoulder[2] + Math.sin(polar) * Math.sin(a) * rz];
    }, (p, u, v) => mul(color, v > 0.9 ? 1.45 : 0.85 + 0.3 * grain(Math.round(u * 12), Math.round(v * 4), 9)), w, true);
    dome(0.02, 0.035, 0.17, 0.14, 0.175, C.iron);
    dome(0.12, 0.005, 0.125, 0.12, 0.145, mul(C.iron, 0.75));
    for (const [dx, dz] of [[-0.01, 0.055], [0.05, -0.065]]) spike(add(shoulder, [dx, 0.155, dz]), add(shoulder, [dx + 0.06, 0.3, dz * 1.3]), 0.032, C.rust, w);
    strap([[[0.16, 1.38, 0], [0, 1, 0.3]], [[0.05, 1.36, 0], [0, 0, 1]], [[-0.14, 1.19, 0], [-0.4, 0, 1]], [[0, 1.14, 0], [-1, 0, 0]], [[-0.12, 1.2, 0], [-0.3, 0, -1]], [[0.12, 1.39, 0], [0, 0.5, -1]], [[0.16, 1.38, 0], [0, 1, 0.3]]],
      0.055, 0.024, C.belt, { steps: 4 });
    // Heavy bracers, lighter wraps to the knuckles.
    const elbow = at.lowerarm_l[0], wrist = at.hand_l[0];
    for (const s of ['l', 'r']) {
      cuff(s, elbow + 0.09, elbow + 0.2, 0.014, tone(C.leather), { nu: 10 });
      cuff(s, elbow + 0.105, elbow + 0.125, 0.022, C.iron, { nu: 10 });
    }
    wraps(t, elbow + 0.21, wrist + 0.035);
    // Rope coil on one hip, meat hooks on the other.
    const hip = around(0.98, 1.45, 0.05, 'torso leg_l'), side = only('pelvis');
    for (const k of [0, 1, 2]) ring(add(hip.p, [k * 0.014, -0.07 - k * 0.012, 0]), [1, 0.15, 0], 0.085, 0.015, mul(C.rope, 1 - k * 0.12), side, 10);
    for (const [a, len] of [[-1.25, 0.2], [-1.7, 0.27]]) {
      const top = around(1.0, a, 0.045, 'torso leg_r'), end = add(top.p, [-0.02, -len, 0]);
      soup.tube(top.p, end, 0.008, 0.008, [0, 0, 0], C.belt, () => ({ pelvis: 0.7, thigh_r: 0.3 }), 4, 2);
      soup.tube(end, add(end, [0, -0.12, 0]), 0.013, 0.013, [0, 0, 0], C.iron, () => ({ pelvis: 0.6, thigh_r: 0.4 }), 4, 2);
      soup.tube(add(end, [0, -0.12, 0]), add(end, [0, -0.07, 0.1]), 0.013, 0.002, [0, -0.07, 0], C.iron, () => ({ pelvis: 0.6, thigh_r: 0.4 }), 4, 5);
    }
  },
};

// ---------- the Hangman ----------

const hangman = {
  budget: 9000,
  shape: {
    torso: [1.62, 1.5], hips: [1.3, 1.34], reach: 1.85, neck: 2, head: 1.02, upper: [1.08, 1.95], fore: [1.1, 2.15], hand: 1.7, thigh: 1.55, calf: 1.6, foot: 1.45,
    nudge: { neck_01: [0, -0.035, 0.06], thigh_l: [0.035, 0, 0], thigh_r: [-0.035, 0, 0] },
  },
  warp: hulk(0.11, 0.085),
  paint: (bone, [x, y], p) => {
    if (/^(foot|ball)/.test(bone)) return [C.boot, 0.03];
    if (/^calf/.test(bone)) return y < 0.45 ? [C.boot, 0.03] : [C.pants, 0.012];
    if (/^(thigh|pelvis)/.test(bone)) return [C.pants, 0.012];
    if (bone === 'Head') return [C.hood, 0.01];
    return [orcSkin(bone, p), 0];
  },
  dress(t) {
    const { soup, at, cloth, around, from, band, strap, patch, skirt, ring, cuff } = t;
    const [, hy, hz] = at.Head, head = only('Head');
    // The hood: a peaked hide sack that spreads into a ragged mantle over the shoulders.
    const skull = [0, hy + 0.12, hz];
    cloth(20, 5, (u, v) => {
      const a = u * TAU, polar = v * 1.62;
      const hit = from(skull, [Math.sin(polar) * Math.sin(a), Math.cos(polar) + 1e-3, Math.sin(polar) * Math.cos(a)], 0.03, 'head');
      const peak = (1 - smooth(0, 0.45, v));
      return { p: add(hit.p, [0, 0.07, -0.06], peak), w: hit.w };
    }, (p, u) => tone(C.hood, 0.3)(p), true);
    cloth(20, 5, (u, v) => {
      const a = u * TAU, tooth = v === 1 ? (Math.round(u * 20) % 2 ? 0.09 : -0.02) : 0;
      // Every ring is fitted to the flesh, from the hood's rim down over chest, shoulders and back.
      const origin = lerp(skull, [Math.sin(a) * 0.17, 1.36, Math.cos(a) * 0.03 - 0.01], v);
      const rim = [Math.sin(1.62) * Math.sin(a), Math.cos(1.62), Math.sin(1.62) * Math.cos(a)];
      const low = [Math.sin(a) * 0.35, 0.55 - 0.35 * Math.abs(Math.cos(a)) - tooth, Math.cos(a)];
      return from(origin, lerp(rim, unit(low), v), 0.032 + 0.004 * v, 'torso head arm_l arm_r');
    }, (p, u, v) => tone(v > 0.8 ? C.belt : C.hood, 0.3)(p), true);
    // Two ragged eye holes and the seam between them.
    for (const s of [-1, 1]) {
      const eye = [s * 0.045, hy + 0.135, hz];
      patch(eye, [s * 0.2, 0, 1], 0.033, 0.024, 0.036, C.wrap);
      patch(eye, [s * 0.2, 0, 1], 0.024, 0.016, 0.042, C.pit);
    }
    strap([[skull, [0, 1, 0.15]], [skull, [0, 0.75, 0.8]], [skull, [0, 0.2, 1]], [skull, [0, -0.3, 1]]], 0.012, 0.038, C.belt, { parts: 'head' });
    // Iron collar, a heavy ring hanging from it.
    const neck = at.neck_01, collar = () => ({ neck_01: 0.45, spine_03: 0.55 });
    cloth(16, 3, (u, v) => {
      const a = u * TAU, k = Math.round(v * 3), r = [0.145, 0.165, 0.165, 0.145][k];
      return { p: [Math.sin(a) * r * 1.08, neck[1] + [-0.005, 0.012, 0.06, 0.068][k] - 0.025 * Math.cos(a), neck[2] + 0.02 + Math.cos(a) * r], w: collar() };
    }, (p, u, v) => mul(C.iron, u * 16 % 2 < 1 ? 0.95 : 0.7), true);
    ring([0, neck[1] - 0.08, neck[2] + 0.215], [0, 0.2, 1], 0.045, 0.011, C.iron, only('spine_03'), 9);
    // Old cuts across the bare belly and chest.
    for (const [a, b] of [[[-0.19, 1.3], [-0.04, 1.2]], [[0.05, 1.13], [0.17, 1.22]], [[-0.1, 1.09], [-0.02, 1.14]], [[0.11, 1.35], [0.15, 1.26]]]) {
      const ray = (k) => [[lerp(a[0], b[0], k), lerp(a[1], b[1], k), 0], [0, 0, 1]];
      strap([ray(0), ray(0.5), ray(1)], 0.014, 0.006, C.scar, { steps: 2, parts: 'torso' });
      for (const k of [0.25, 0.7]) {
        const c = ray(k)[0];
        strap([[add(c, [-0.012, 0.022, 0]), [0, 0, 1]], [add(c, [0.012, -0.022, 0]), [0, 0, 1]]], 0.007, 0.008, C.scar, { steps: 2, parts: 'torso' });
      }
    }
    patch([0, 1.075, 0], [0, 0, 1], 0.014, 0.02, 0.006, C.pit, 'torso');
    // Broad belt and the butcher's apron, split so the legs show as they move.
    band(1.055, 0.975, 0.02, tone(C.belt), { nu: 20 });
    const front = around(1.01, 0, 0.035);
    soup.box(front.p, [0.11, 0.085, 0.025], C.iron, () => front.w);
    const splash = ([x, y]) => Math.sin(x * 17 + y * 9) * Math.sin(y * 13 - x * 7) * 0.5 + bump(y, 0.66, 0.2);
    const stained = (p) => mix(tone(C.apron, 0.16)(p), C.blood, smooth(0.45, 0.9, splash(p)));
    for (const s of [-1, 1]) {
      skirt({ y: 0.99, bottom: 0.34, a0: s * 0.17, a1: s * 1.25, color: (p, u, v) => (u > 0.99 || v > 0.99 ? C.belt : stained(p)), lift: 0.028, flare: 0.075, ragged: 0.06, stiff: 0.93, nu: 6, nv: 9 });
    }
    skirt({ y: 0.99, bottom: 0.66, a0: 2.15, a1: 4.15, color: (p) => tone(C.hide, 0.3)(p), flare: 0.05, ragged: 0.14, nu: 7, nv: 4 });
    // Chain wound round the LEFT forearm, an end hanging loose by the wrist.
    const elbow = at.lowerarm_l, wrist = at.hand_l[0];
    const link = (p, i, along, out, w) => {
      const flat = i % 2 ? out : unit(cross(out, along));
      const side = cross(flat, along);
      soup.sheet(6, 3, (u, v) => {
        const rim = add(along.map((k) => k * Math.cos(u * TAU) * 0.036), side, Math.sin(u * TAU) * 0.022);
        return add(add(p, rim, 1 + 0.34 * Math.cos(v * TAU)), flat, 0.011 * Math.sin(v * TAU));
      }, mul(C.iron, i % 2 ? 0.85 : 1.15), w, true);
    };
    const coil = (i) => {
      const k = i / 27, a = k * TAU * 3;
      return from([lerp(elbow[0] + 0.06, wrist - 0.04, k), elbow[1], elbow[2]], [0, Math.cos(a), Math.sin(a)], 0.02, 'arm_l');
    };
    for (let i = 0; i < 28; i++) {
      const h = coil(i);
      link(h.p, i, unit(sub(coil(i + 1).p, coil(i - 1).p)), h.n, () => h.w);
    }
    const end = from([wrist - 0.04, elbow[1], elbow[2]], [0, -1, 0.2], 0.02, 'arm_l');
    for (let i = 1; i < 7; i++) link(add(end.p, [0.004 * i, -0.052 * i, 0.003 * i]), i, unit([0.08, -1, 0.06]), [0, 0, 1], only('lowerarm_l'));
    // The right arm has no chain, only a pale binding.
    cuff('r', elbow[0] + 0.1, wrist + 0.02, 0.012, (p) => mul(C.wrap, (p[0] * 26 & 1) ? 0.7 : 1), { nu: 11, nv: 5 });
    cuff('l', wrist - 0.02, wrist + 0.03, 0.02, C.iron, { nu: 11 });
    for (const s of ['l', 'r']) {
      const upper = at.upperarm_l;
      cuff(s, upper[0] + 0.17, upper[0] + 0.24, 0.016, tone(C.belt), { nu: 10 });
      // Iron-bound boots.
      for (const [y, bone] of [[0.41, `calf_${s}`], [0.23, `calf_${s}`]]) {
        cloth(10, 1, (u, v) => from([at[`foot_${s}`][0], y + v * 0.035, lerp(at[`foot_${s}`][2], at[bone][2], y / 0.55)], [Math.sin(u * TAU), 0, Math.cos(u * TAU)], 0.012, `leg_${s}`), C.iron, true);
      }
      const toe = at[`ball_${s}`];
      cloth(10, 1, (u, v) => from([toe[0], 0.045, toe[2] + v * 0.055], [Math.cos(u * TAU), Math.sin(u * TAU), 0], 0.01, `leg_${s}`), C.iron, true);
      soup.box([at[`calf_${s}`][0], at[`calf_${s}`][1] + 0.01, 0.135], [0.12, 0.11, 0.035], C.hide, () => ({ [`calf_${s}`]: 0.5, [`thigh_${s}`]: 0.5 }));
    }
    gallows(t);
  },
};

/** The gallows he carries: its own mesh, so the engine can drop it when it breaks. */
function gallows(t) {
  const { soup: g, ring, strap } = t.part('gallows'), rigid = only('spine_03');
  const back = t.fit([0.16, 1.2, 0], [0, 0, -1]).p[2] - 0.075;
  const timber = (a, b, w, h = w) => {
    g.beam(a, b, w, h, mul(C.wood, 0.85 + 0.3 * grain(...a.map((v) => Math.round(v * 9)))), rigid);
    const d = unit(sub(b, a));
    for (const [end, dir] of [[a, -1], [b, 1]]) g.beam(end, add(end, d, dir * 0.014), w * 0.82, h * 0.82, C.woodEnd, rigid);
  };
  const iron = (p, axis, w, h) => g.beam(add(p, unit(axis), -0.025), add(p, unit(axis), 0.025), w, h, C.iron, rigid);
  // Posts climb from the shoulder blades and crane forward over the head.
  const foot = (s) => [s * 0.25, 1.06, back], knee = (s) => [s * 0.3, 1.72, back - 0.05], top = (s) => [s * 0.34, 2.64, -0.14];
  for (const s of [-1, 1]) {
    timber(foot(s), knee(s), 0.105, 0.095);
    timber(add(knee(s), [0, -0.04, -0.004]), top(s), 0.1, 0.09);
    iron(knee(s), [0, 1, 0.2], 0.122, 0.11);
    iron(lerp(knee(s), top(s), 0.55), sub(top(s), knee(s)), 0.115, 0.105);
  }
  // One tie lashes the posts together behind the head.
  timber([-0.36, 1.52, back - 0.09], [0.36, 1.52, back - 0.09], 0.075, 0.06);
  // The crossbeam: from past the left post out over the right shoulder, reaching forward.
  const tail = [0.5, 2.69, -0.2], nose = [-0.84, 2.69, 0.1];
  timber(tail, nose, 0.115, 0.12);
  for (const s of [-1, 1]) {
    const low = lerp(knee(s), top(s), 0.66), mitre = lerp(tail, nose, s > 0 ? 0.33 : 0.46);
    timber(low, add(mitre, [0, -0.06, 0]), 0.065, 0.06);
  }
  timber(lerp(knee(-1), top(-1), 0.7), add(lerp(tail, nose, 0.83), [0, -0.05, 0]), 0.065, 0.06);
  for (const k of [0.24, 0.6]) iron(lerp(tail, nose, k), sub(nose, tail), 0.135, 0.14);
  // Rope wound on the beam, dropping to a noose over the right shoulder.
  const hemp = (k) => mul(C.rope, k), along = sub(nose, tail), hang = lerp(tail, nose, 0.93);
  for (let i = -2; i <= 2; i++) ring(add(hang, unit(along), i * 0.03), along, 0.084, 0.017, hemp(i % 2 ? 0.8 : 1.1), rigid, 8);
  const eye = add(hang, [0, -0.36, 0.035]);
  g.tube(add(hang, [0, -0.06, 0.035]), eye, 0.022, 0.022, [0, 0, 0.01], (p, u, v) => hemp((v * 8) % 2 < 1 ? 1.15 : 0.8), rigid, 5, 8);
  for (let i = 0; i < 4; i++) ring(add(eye, [0, -0.01 - i * 0.032, 0]), [0, 1, 0], 0.022, 0.017, hemp(i % 2 ? 0.75 : 1.05), rigid, 7);
  ring(add(eye, [0, -0.27, 0]), [0.25, 0, 1], 0.13, 0.024, hemp(1.05), rigid, 14);
  // A spare coil slung on the left post.
  const peg = lerp(knee(1), top(1), 0.5);
  for (let i = 0; i < 3; i++) ring(add(peg, [0.075 + i * 0.022, -0.15 - i * 0.015, 0]), [1, 0.1, 0], 0.13 - i * 0.008, 0.017, hemp(1 - i * 0.14), rigid, 11);
  // Harness: the straps that hold all this to him, over the shoulders and across the chest.
  for (const s of [-1, 1]) {
    strap([[[s * 0.25, 1.3, 0], [0, 0, -1]], [[s * 0.26, 1.3, 0], [0, 1, -0.45]], [[s * 0.24, 1.3, 0], [0, 1, 0.45]], [[s * 0.2, 1.3, 0], [0, 0.25, 1]], [[s * 0.02, 1.28, 0], [0, 0, 1]], [[-s * 0.13, 1.18, 0], [-s * 0.5, 0, 1]]],
      0.055, 0.05 + 0.004 * s, (p, u) => mul(C.leather, u * 25 % 2 < 1 ? 1 : 0.8), { steps: 4, parts: 'torso head arm_l arm_r' });
  }
}

fs.mkdirSync(path.join(OUT, 'foes'), { recursive: true });
for (const [name, spec] of Object.entries({ bandit_a: banditA, bandit_b: banditB, dead_a: deadA, dead_b: deadB, brute, hangman })) await foe(name, spec);
