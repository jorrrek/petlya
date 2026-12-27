// What the model builders share: colours, the triangle collector and glTF plumbing.
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';

export const OUT = path.resolve(import.meta.dirname, '../client/public/assets');
export const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptSimplifier.ready;

// ---------- small maths ----------

export const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const hex = (h) => [16, 8, 0].map((s) => lin(((h >> s) & 255) / 255));
export const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
export const mul = (a, k) => a.map((v) => v * k);
export const smooth = (lo, hi, v) => { const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo))); return t * t * (3 - 2 * t); };
export const grain = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
/** Pulls a colour towards ash: the world is grey, only blood, fire and weapons are allowed to shine. */
export const ash = (c, keep = 0.35, dim = 1) => { const g = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11; return c.map((v) => (g + (v - g) * keep) * dim); };

// ---------- geometry collector ----------

const BOX_FACES = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [0, 4, 7, 3]];

export class Soup {
  constructor(joints) { this.joints = joints; this.pos = []; this.col = []; this.jnt = []; this.wgt = []; this.idx = []; }
  get count() { return this.pos.length / 3; }
  vert(p, c, w) {
    this.pos.push(...p);
    this.col.push(...c, 1);
    if (this.joints) {
      const top = Object.entries(w).filter((e) => e[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 4);
      const sum = top.reduce((s, e) => s + e[1], 0);
      for (let i = 0; i < 4; i++) {
        this.jnt.push(top[i] ? this.joints.indexOf(top[i][0]) : 0);
        this.wgt.push(top[i] ? top[i][1] / sum : 0);
      }
    }
    return this.count - 1;
  }
  /** A sheet of nu x nv quads. `at(u, v)` gives a point; wrap closes the sheet around u. */
  sheet(nu, nv, at, color, weight = () => ({}), wrap = false) {
    const base = this.count, row = nu + (wrap ? 0 : 1);
    for (let j = 0; j <= nv; j++) for (let i = 0; i < row; i++) {
      const p = at(i / nu, j / nv);
      this.vert(p, typeof color === 'function' ? color(p, i / nu, j / nv) : color, weight(p, i / nu, j / nv));
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = base + j * row + i, b = base + j * row + ((i + 1) % row), c = a + row, d = b + row;
      this.idx.push(a, b, c, b, d, c);
    }
  }
  tube(from, to, r0, r1, sag, color, weight, sides = 6, steps = 6) {
    const dir = to.map((v, i) => v - from[i]), len = Math.hypot(...dir);
    const up = Math.abs(dir[1] / len) > 0.8 ? [1, 0, 0] : [0, 1, 0];
    const n = cross(dir, up), b = cross(dir, n);
    this.sheet(sides, steps, (u, v) => {
      const a = u * Math.PI * 2, r = r0 + (r1 - r0) * v, s = Math.sin(v * Math.PI);
      return [0, 1, 2].map((i) => from[i] + dir[i] * v + sag[i] * s + (n[i] * Math.cos(a) + b[i] * Math.sin(a)) * r);
    }, color, weight, true);
  }
  box(c, s, color, weight, turn = 0) {
    const base = this.count, cs = Math.cos(turn), sn = Math.sin(turn);
    for (const [x, y, z] of [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]) {
      const lx = x * s[0] / 2, lz = z * s[2] / 2;
      const p = [c[0] + lx * cs + lz * sn, c[1] + y * s[1] / 2, c[2] - lx * sn + lz * cs];
      this.vert(p, color, weight?.(p) ?? {});
    }
    for (const [a, b, d, e] of BOX_FACES) this.idx.push(...[a, b, d, a, d, e].map((i) => base + i));
  }
  /** A squared bar from one point to another, `w` wide and `h` thick. */
  beam(from, to, w, h, color, weight = () => ({})) {
    const base = this.count, dir = to.map((v, i) => v - from[i]);
    const side = cross(dir, Math.abs(dir[1]) > 0.8 * Math.hypot(...dir) ? [1, 0, 0] : [0, 1, 0]), lift = cross(dir, side);
    for (const end of [from, to]) for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = end.map((v, i) => v + (side[i] * a * w + lift[i] * b * h) / 2);
      this.vert(p, color, weight(p));
    }
    for (const [a, b, d, e] of BOX_FACES) this.idx.push(...[a, b, d, a, d, e].map((i) => base + i));
  }
  primitive(doc, buffer, material) {
    const acc = (type, array, norm = false) => doc.createAccessor().setType(type).setArray(array).setNormalized(norm).setBuffer(buffer);
    const prim = doc.createPrimitive().setMaterial(material)
      .setIndices(acc('SCALAR', new Uint32Array(this.idx)))
      .setAttribute('POSITION', acc('VEC3', new Float32Array(this.pos)))
      .setAttribute('COLOR_0', acc('VEC4', Uint16Array.from(this.col, (v) => Math.round(Math.min(1, Math.max(0, v)) * 65535)), true));
    if (this.joints) prim.setAttribute('JOINTS_0', acc('VEC4', new Uint8Array(this.jnt))).setAttribute('WEIGHTS_0', acc('VEC4', new Float32Array(this.wgt)));
    return prim;
  }
}
export const cross = (a, b) => { const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.hypot(...c) || 1; return c.map((v) => v / l); };

/** Reads every triangle of a mesh as { p:[3 points], n:[3 normals], w:[3 weight maps], mat }. */
export function* triangles(mesh, joints) {
  for (const prim of mesh.listPrimitives()) {
    const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL'), J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0');
    const I = prim.getIndices(), n = I ? I.getCount() : P.getCount(), mat = prim.getMaterial();
    for (let i = 0; i < n; i += 3) {
      const ids = [0, 1, 2].map((k) => (I ? I.getScalar(i + k) : i + k));
      yield {
        mat, p: ids.map((v) => P.getElement(v, [])), n: ids.map((v) => N.getElement(v, [])),
        w: ids.map((v) => {
          const out = {};
          if (J) { const j = J.getElement(v, []), w = W.getElement(v, []); j.forEach((id, k) => { if (w[k] > 0) out[joints[id]] = (out[joints[id]] ?? 0) + w[k]; }); }
          return out;
        }),
      };
    }
  }
}

// ---------- glTF plumbing ----------

/** Disposing an animation alone leaves its keyframes in the file. */
export function dropClip(anim) {
  for (const sampler of anim.listSamplers()) { sampler.getInput()?.dispose(); sampler.getOutput()?.dispose(); sampler.dispose(); }
  for (const channel of anim.listChannels()) channel.dispose();
  anim.dispose();
}

/** Rotation keys as normalised shorts: half the size, no visible difference. */
export function packRotations(doc) {
  for (const anim of doc.getRoot().listAnimations()) for (const ch of anim.listChannels()) {
    if (ch.getTargetPath() !== 'rotation') continue;
    const out = ch.getSampler().getOutput();
    if (out.getNormalized()) continue;
    out.setArray(Int16Array.from(out.getArray(), (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767))).setNormalized(true);
  }
}

export const trisOf = (prim) => prim.getIndices().getCount() / 3;
export async function write(doc, name) {
  await doc.transform(prune(), dedup());
  const file = path.join(OUT, name);
  await io.write(file, doc);
  const tris = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((s, p) => s + trisOf(p), 0);
  console.log(name.padEnd(14), `${Math.round((await io.writeBinary(doc)).length / 1024)} KB`, tris ? `${tris} tris` : '', `${doc.getRoot().listAnimations().length} clips`);
}
