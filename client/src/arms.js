// Weapons assembled from parts, built as flat-shaded vertex-coloured geometry.
// The hand is at the origin. Guns point along +z with +y up; blades point along +y with the edge towards +z.
import * as THREE from 'three';
import { rng, noise } from '../../shared/world.js';

export const GUN_PARTS = {
  revolver: { barrel: 4, drum: 3, grip: 4, hammer: 3, extra: 4 },
  pistols: { barrel: 4, grip: 4, hammer: 3, extra: 4 },
  sawnoff: { barrel: 4, stock: 3, hammer: 3, extra: 4 },
  musket: { barrel: 4, stock: 3, hammer: 3, extra: 4 },
};

export const BLADE_PARTS = {
  knife: { blade: 4, guard: 3, grip: 3, extra: 4 },
  sabre: { blade: 4, guard: 3, grip: 3, extra: 4 },
  axe: { blade: 4, guard: 3, grip: 3, extra: 4 },
  greatsword: { blade: 4, guard: 3, grip: 3, extra: 4 },
};

// ---------- paints ----------

// A paint is a linear colour plus a flag that lets wear rust it.
const paint = (hex, rusts = false) => ({ c: new THREE.Color(hex), rusts });

const METALS = {
  iron: { base: paint(0x666a71, true), light: paint(0xc3c8ce, true), dark: paint(0x34363b, true) },
  brass: { base: paint(0xa17c33, true), light: paint(0xdcba6a, true), dark: paint(0x5e461e, true) },
  bone: { base: paint(0xc4b797, false), light: paint(0xeae2ca, false), dark: paint(0x7d7058, false) },
  black: { base: paint(0x2b2d33, true), light: paint(0x858b96, true), dark: paint(0x141519, true) },
};

const WOOD = paint(0x55341f);
const WOOD_DARK = paint(0x341f13);
const HAFT = paint(0x6b4c30);
const BONE = paint(0xd5c9a9);
const BONE_DARK = paint(0x94866a);
const LEATHER = paint(0x3d2a1f);
const ROPE = paint(0x93805c);
const BRASS = paint(0xb08a3a);
const IRON = paint(0x4c4f55, true);
const STEEL = paint(0x8b9096, true);
const HOLE = paint(0x08080a);
const FLINT = paint(0x23242a);
const CLOTH = 0x86685a;
const RUST = new THREE.Color(0x6e3b1f);

// ---------- triangle soup and primitives ----------

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const vec = (p) => (p.isVector3 ? p.clone() : V(...p));

/** Adds one closed solid. Winding is fixed from the signed volume, so callers need not care about it. */
function solid(out, tris) {
  const n = V(0, 0, 0);
  const good = tris.filter(([a, b, c]) => n.subVectors(b, a).cross(c.clone().sub(a)).lengthSq() > 1e-14);
  if (!good.length) return;
  const origin = good[0][0];
  let volume = 0;
  for (const [a, b, c] of good) {
    volume += n.subVectors(a, origin).dot(b.clone().sub(origin).cross(c.clone().sub(origin)));
  }
  for (const [a, b, c, p] of good) out.push(volume < 0 ? [a, c, b, p] : [a, b, c, p]);
}

/** Skins a series of equally long rings. `color` is a paint or (side, segment) => paint. */
function loft(out, rings, color, { caps = true, hub = false } = {}) {
  const pick = typeof color === 'function' ? color : () => color;
  const tris = [], n = rings[0].length, last = rings.length - 1;
  for (let k = 0; k < last; k++) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, p = pick(i, k);
      tris.push([rings[k][i], rings[k][j], rings[k + 1][j], p], [rings[k][i], rings[k + 1][j], rings[k + 1][i], p]);
    }
  }
  if (caps) {
    for (const [ring, k, flip] of [[rings[0], 0, true], [rings[last], last - 1, false]]) {
      // Star shaped sections need a fan from the middle; convex ones get by with two triangles fewer.
      const from = hub ? ring.reduce((s, v) => s.add(v), V(0, 0, 0)).divideScalar(n) : ring[0];
      for (let i = hub ? 0 : 1; i < (hub ? n : n - 1); i++) {
        const a = ring[i], b = ring[(i + 1) % n];
        tris.push(flip ? [from, b, a, pick(i, k)] : [from, a, b, pick(i, k)]);
      }
    }
  }
  solid(out, tris);
}

/**
 * A tube along a path. `radii` is one radius, or one per point; a radius may be [across, up].
 * `lobe` pinches every other corner, which gives fluted or star sections.
 */
function sweep(out, path, radii, sides, color, { caps = true, phase = 0.5, lobe = 1 } = {}) {
  const pts = path.map(vec);
  const rings = pts.map((p, k) => {
    const t = pts[Math.min(k + 1, pts.length - 1)].clone().sub(pts[Math.max(k - 1, 0)]).normalize();
    const ref = Math.abs(t.x) < 0.9 ? V(1, 0, 0) : V(0, 1, 0);
    const u = ref.addScaledVector(t, -ref.dot(t)).normalize();
    const v = t.clone().cross(u);
    const r = Array.isArray(radii) ? radii[k] : radii;
    const [a, b] = Array.isArray(r) ? r : [r, r];
    return Array.from({ length: sides }, (_, i) => {
      const angle = ((i + phase) / sides) * Math.PI * 2, s = i % 2 ? lobe : 1;
      return p.clone().addScaledVector(u, Math.cos(angle) * a * s).addScaledVector(v, Math.sin(angle) * b * s);
    });
  });
  loft(out, rings, color, { caps, hub: lobe !== 1 });
}

/** A box; `tilt` leans it around the x axis. */
function box(out, [x, y, z], [w, h, d], color, tilt = 0) {
  const c = Math.cos(tilt), s = Math.sin(tilt);
  loft(out, [-d / 2, d / 2].map((dz) => [[-w, -h], [w, -h], [w, h], [-w, h]].map(([px, py]) =>
    V(x + px / 2, y + (py / 2) * c - dz * s, z + (py / 2) * s + dz * c))), color);
}

/** A flat dark mouth facing +z: a bore or a chamber. */
function bore(out, [x, y, z], r) {
  const at = (i) => V(x + Math.cos((i / 6) * Math.PI * 2) * r, y + Math.sin((i / 6) * Math.PI * 2) * r, z);
  for (let i = 1; i < 5; i++) out.push([at(0), at(i), at(i + 1), HOLE]);
}

/** A side profile given as [z, y] points, extruded across x. */
function plate(out, outline, width, color, x = 0) {
  let flat = outline.map(([z, y]) => new THREE.Vector2(z, y));
  if (THREE.ShapeUtils.isClockWise(flat)) flat = flat.reverse();
  const left = flat.map((v) => V(x - width / 2, v.y, v.x)), right = flat.map((v) => V(x + width / 2, v.y, v.x));
  const tris = [];
  flat.forEach((_, i) => {
    const j = (i + 1) % flat.length;
    tris.push([left[i], right[i], right[j], color], [left[i], right[j], left[j], color]);
  });
  for (let [a, b, c] of THREE.ShapeUtils.triangulateShape(flat, [])) {
    if (flat[b].clone().sub(flat[a]).cross(flat[c].clone().sub(flat[a])) < 0) [b, c] = [c, b];
    tris.push([left[a], left[b], left[c], color], [right[a], right[c], right[b], color]);
  }
  solid(out, tris);
}

const cone = (out, base, tip, r, color, sides = 4) => sweep(out, [base, tip], [r, 0], sides, color);
const rod = (out, a, b, r, color, sides = 6) => sweep(out, [a, b], r, sides, color);

/** A ring lying in the plane whose normal is 'x', 'y' or 'z'. */
function hoop(out, [x, y, z], radius, thick, normal, color, steps = 8) {
  const path = Array.from({ length: steps + 1 }, (_, i) => {
    const a = (i / steps) * Math.PI * 2, c = Math.cos(a) * radius, s = Math.sin(a) * radius;
    return normal === 'x' ? [x, y + c, z + s] : normal === 'y' ? [x + c, y, z + s] : [x + c, y + s, z];
  });
  sweep(out, path, thick, 3, color, { caps: false });
}

/** Flat links hanging from `a` to `b`, turned alternately. */
function chain(out, a, b, links, color, size = 0.012) {
  const from = vec(a), step = vec(b).sub(from).divideScalar(links);
  for (let i = 0; i < links; i++) {
    const p = from.clone().addScaledVector(step, i + 0.5);
    box(out, p.toArray(), i % 2 ? [size, step.length() * 1.25, size * 0.35] : [size * 0.35, step.length() * 1.25, size], color,
      Math.atan2(step.z, step.y));
  }
}

/** Turns of cord or cloth around a straight run from `a` to `b`. */
function wrap(out, a, b, radius, turns, color, sides = 6) {
  const from = vec(a), dir = vec(b).sub(from);
  const [rx, ry] = Array.isArray(radius) ? radius : [radius, radius];
  for (let i = 0; i < turns; i++) {
    const at = (k) => from.clone().addScaledVector(dir, (i + k) / turns);
    sweep(out, [at(0.04), at(0.5), at(0.96)], [[rx * 0.9, ry * 0.9], [rx * 1.1, ry * 1.1], [rx * 0.9, ry * 0.9]], sides, color, { caps: false });
  }
}

/** A loose strip of cloth falling from `at`. */
function ribbon(out, at, color, length = 0.1, width = 0.026) {
  const [x, y, z] = at;
  const path = [[x, y, z], [x + 0.004, y - length * 0.35, z - length * 0.12],
    [x - 0.006, y - length * 0.7, z - length * 0.18], [x + 0.008, y - length, z - length * 0.32]];
  sweep(out, path, [[0.005, width * 0.35], [0.004, width / 2], [0.003, width * 0.6], [0.002, width * 0.25]], 4, color);
}

/** A tooth, hanging or jutting from `at` towards `to`. */
const tooth = (out, at, to, r = 0.009) => cone(out, at, to, r, BONE);

// ---------- gun parts shared between types ----------

/** A barrel from z0 to z1 with a bore at the muzzle. */
function barrel(g, x, y, z0, z1, r, sides, m) {
  rod(g.body, [x, y, z0], [x, y, z1], r, m.base, sides);
  bore(g.body, [x, y, z1 + 0.001], r * 0.6);
}

const band = (out, y, z, r, color, width = 0.014, sides = 8) => rod(out, [0, y, z - width / 2], [0, y, z + width / 2], r, color, sides);

/** Four hand grips; `top` is [y, z] where the grip leaves the frame. */
function grip(g, kind, top, m) {
  const [y, z] = top, out = g.body;
  const path = [[0, y, z], [0, y - 0.035, z - 0.018], [0, y - 0.078, z - 0.036], [0, y - 0.118, z - 0.064]];
  if (kind === 0) {
    sweep(out, path, [[0.017, 0.026], [0.015, 0.022], [0.019, 0.027], [0.022, 0.034]], 6, (i) => (i % 3 === 0 ? WOOD_DARK : WOOD));
    sweep(out, [path[3], [0, y - 0.128, z - 0.071]], [[0.023, 0.035], [0.016, 0.026]], 6, BRASS);
    for (const s of [-1, 1]) rod(out, [s * 0.014, y - 0.038, z - 0.019], [s * 0.022, y - 0.038, z - 0.019], 0.007, BRASS, 4);
  } else if (kind === 1) {
    sweep(out, path, [[0.016, 0.025], [0.015, 0.022], [0.017, 0.025], [0.019, 0.029]], 6, (i, k) => (k === 1 ? BONE_DARK : BONE));
    sweep(out, [path[3], [0, y - 0.132, z - 0.074], [0, y - 0.147, z - 0.084]], [[0.022, 0.034], [0.026, 0.036], [0.008, 0.012]], 6, BONE);
    sweep(out, [[0, y - 0.004, z - 0.002], [0, y - 0.018, z - 0.009]], [[0.021, 0.031], [0.021, 0.031]], 6, m.dark);
  } else if (kind === 2) {
    const turns = refine(path, 2);
    sweep(out, turns, turns.map((_, i) => (i % 2 ? [0.021, 0.03] : [0.017, 0.025])), 6, (i, k) => (k % 3 === 2 ? LEATHER : g.cloth));
    ribbon(g.body, [0.012, y - 0.108, z - 0.06], g.cloth, 0.075);
  } else {
    const back = [[0, y, z - 0.022], [0, y - 0.05, z - 0.045], [0, y - 0.118, z - 0.08], [0, y - 0.134, z - 0.05],
      [0, y - 0.085, z - 0.022], [0, y - 0.03, z + 0.008], [0, y + 0.004, z + 0.016]];
    sweep(out, back, 0.0095, 5, m.base);
    rod(out, back[1], back[5], 0.006, m.dark, 4);
    rod(out, [0, y - 0.078, z - 0.06], [0, y - 0.085, z - 0.022], 0.006, m.dark, 4);
    hoop(out, [0, y - 0.148, z - 0.064], 0.017, 0.005, 'x', m.dark, 6);
  }
}

function trigger(out, y, z, m) {
  sweep(out, [[0, y, z + 0.035], [0, y - 0.022, z + 0.04], [0, y - 0.037, z + 0.022], [0, y - 0.032, z], [0, y - 0.01, z - 0.014]], 0.0055, 3, m.dark);
  sweep(out, [[0, y, z + 0.016], [0, y - 0.016, z + 0.01], [0, y - 0.026, z + 0.018]], 0.0045, 3, m.light);
}

/** Revolver style hammers, pivoting at [y, z]. */
function hammer(out, kind, [y, z], m, x = 0) {
  if (kind === 0) {
    sweep(out, [[x, y, z + 0.008], [x, y + 0.036, z - 0.004], [x, y + 0.052, z - 0.03], [x, y + 0.044, z - 0.056]],
      [[0.01, 0.017], [0.01, 0.015], [0.01, 0.011], [0.013, 0.005]], 4, m.light);
  } else if (kind === 1) {
    sweep(out, [[x, y, z + 0.006], [x, y + 0.03, z - 0.008]], [[0.007, 0.014], [0.006, 0.01]], 4, m.dark);
    hoop(out, [x, y + 0.048, z - 0.019], 0.02, 0.0095, 'x', m.light, 7);
  } else {
    plate(out, [[z - 0.006, y - 0.006], [z + 0.02, y + 0.01], [z + 0.016, y + 0.05], [z + 0.032, y + 0.074], [z - 0.002, y + 0.07],
      [z - 0.038, y + 0.058], [z - 0.062, y + 0.028], [z - 0.034, y + 0.038], [z - 0.014, y + 0.028]], 0.016, m.light, x);
  }
}

/** Flintlock cocks: a neck with jaws that hold a flint, plus the steel it strikes. `k` scales the whole lock. */
function cock(g, kind, [y, z], x, m, k = 1) {
  const out = g.body;
  const p = (dy, dz) => [x, y + dy * k, z + dz * k];
  const flat = (points) => points.map(([dz, dy]) => [z + dz * k, y + dy * k]);
  if (kind === 0) {
    sweep(out, [p(0, 0), p(0.032, -0.022), p(0.06, -0.01), p(0.064, 0.012)], [0.012 * k, 0.012 * k, 0.011 * k, 0.009 * k], 4, m.light);
    box(out, p(0.068, 0.02), [0.024, 0.018 * k, 0.026 * k], FLINT);
  } else if (kind === 1) {
    // A serpentine holding a smouldering match.
    sweep(out, [p(-0.006, 0.018), p(0.008, -0.026), p(0.042, -0.044), p(0.074, -0.024), p(0.072, 0.012)],
      [0.01, 0.013, 0.012, 0.011, 0.007].map((r) => r * k), 4, m.light);
    rod(out, p(0.082, 0.012), p(0.046, 0.022), 0.008 * k, ROPE, 4);
  } else {
    plate(out, flat([[-0.012, 0], [0.012, 0], [-0.004, 0.038], [0.028, 0.05], [0.024, 0.064], [-0.008, 0.062],
      [0.022, 0.08], [0.012, 0.096], [-0.032, 0.072], [-0.036, 0.03]]), 0.02, m.light, x);
    box(out, p(0.069, 0.022), [0.026, 0.01 * k, 0.03 * k], FLINT);
  }
  plate(out, flat([[0.036, 0], [0.054, 0], [0.066, 0.052], [0.048, 0.054]]), 0.016, m.dark, x);
}

/** An engraved plate on both flanks with glowing lines. */
function engraving(g, x, y, z, length, m) {
  for (const s of [-1, 1]) {
    plate(g.body, [[z, y - 0.018], [z + length * 0.85, y - 0.018], [z + length, y], [z + length * 0.85, y + 0.018], [z, y + 0.018], [z - length * 0.1, y]],
      0.006, BRASS, s * x);
    const line = [0, 1, 2, 3, 4].map((i) => [s * (x + 0.0045), y + (i % 2 ? 0.009 : -0.009) * (i && i < 4 ? 1 : 0), z + 0.004 + (length - 0.012) * (i / 4)]);
    sweep(g.glow, line, 0.003, 4, g.shine);
  }
}

// ---------- guns ----------

const GUNS = {
  revolver(g, p, m) {
    const out = g.body, axis = 0.07;
    // Frame: recoil shield, lower bridge, top strap and the barrel seat.
    plate(out, [[-0.028, 0.02], [0.016, 0.012], [0.016, 0.105], [-0.004, 0.103], [-0.022, 0.082], [-0.032, 0.048]], 0.032, m.base);
    plate(out, [[-0.01, 0.008], [0.125, 0.012], [0.125, 0.03], [-0.01, 0.026]], 0.026, m.dark);
    box(out, [0, 0.106, 0.052], [0.02, 0.011, 0.1], m.dark);
    box(out, [0, axis - 0.012, 0.11], [0.034, 0.072, 0.02], m.base);

    // Drum: six chambers, flutes between them and light in the gaps.
    const cy = 0.059, z0 = 0.017, z1 = 0.099, r = [0.047, 0.05, 0.0135][p.drum];
    const chambers = Array.from({ length: 6 }, (_, i) => (i / 6) * Math.PI * 2);
    const around = (a, radius, z) => [Math.cos(a) * radius, cy + Math.sin(a) * radius, z];
    if (p.drum === 2) {
      rod(out, [0, cy, z0], [0, cy, z1], 0.012, m.dark);
      rod(out, [0, cy, z0], [0, cy, z0 + 0.012], 0.044, m.base, 12);
      for (const a of chambers) {
        rod(out, around(a, 0.036, z0), around(a, 0.036, z1), r, m.light, 6);
        bore(out, around(a, 0.036, z1 + 0.001), r * 0.6);
        rod(g.glow, around(a + Math.PI / 6, 0.024, z0 + 0.014), around(a + Math.PI / 6, 0.024, z1 - 0.008), 0.006, g.shine, 4);
      }
    } else {
      sweep(out, [[0, cy, z0], [0, cy, z1 - 0.01], [0, cy, z1]], [r, r, r * 0.88], 12,
        (i) => (((i + 1) >> 1) % 2 ? m.base : m.light), { phase: 0, lobe: p.drum ? 0.9 : 0.8 });
      for (const a of chambers) {
        bore(out, around(a, r * 0.64, z1 + 0.001), 0.011);
        const gap = a + Math.PI / 6;
        rod(g.glow, around(gap, r * (p.drum ? 0.89 : 0.8), z0 + 0.016), around(gap, r * (p.drum ? 0.89 : 0.8), z1 - 0.014), 0.0045, g.shine, 4);
      }
      if (p.drum === 1) for (const z of [z0 + 0.014, z1 - 0.012]) hoop(out, [0, cy, z], r * 0.96, 0.0065, 'z', BRASS, 9);
    }

    let muzzle = 0.34, y = axis + 0.012;
    if (p.barrel === 0) {
      barrel(g, 0, y, 0.11, muzzle, 0.022, 8, m);
      band(out, y, muzzle - 0.012, 0.026, m.dark);
      plate(out, [[0.3, y + 0.016], [0.332, y + 0.016], [0.326, y + 0.042], [0.316, y + 0.042]], 0.007, m.light);
    } else if (p.barrel === 1) {
      muzzle = 0.305;
      barrel(g, 0, y - 0.006, 0.11, muzzle, 0.035, 8, m);
      band(out, y - 0.006, muzzle - 0.014, 0.042, m.light, 0.028);
      band(out, y - 0.006, 0.135, 0.04, m.dark, 0.02);
      box(out, [0, y + 0.032, muzzle - 0.016], [0.01, 0.02, 0.016], BRASS);
    } else if (p.barrel === 2) {
      muzzle = 0.325;
      barrel(g, 0, y + 0.008, 0.11, muzzle, 0.018, 8, m);
      barrel(g, 0, y - 0.036, 0.11, muzzle - 0.012, 0.018, 8, m);
      for (const z of [0.15, 0.27]) plate(out, [[z, y - 0.052], [z + 0.018, y - 0.052], [z + 0.018, y + 0.024], [z, y + 0.024]], 0.038, BRASS);
      cone(out, [0, y + 0.018, muzzle - 0.028], [0, y + 0.042, muzzle - 0.02], 0.007, m.light);
    } else {
      muzzle = 0.29;
      barrel(g, 0, y, 0.11, muzzle, 0.023, 8, m);
      band(out, y - 0.016, 0.24, 0.02, m.dark, 0.022);
      // A spike bayonet slung under the muzzle, reaching past it.
      plate(out, [[0.205, y - 0.022], [0.25, y - 0.054], [0.342, y - 0.028], [0.29, y - 0.02], [0.24, y - 0.014]], 0.012, m.light);
      cone(out, [0, y - 0.035, 0.22], [0, y - 0.07, 0.2], 0.01, m.light);
    }

    trigger(out, 0.01, 0.018, m);
    grip(g, p.grip, [0.028, -0.012], m);
    hammer(out, p.hammer, [0.088, -0.014], m);

    if (p.extra === 0) {
      // Loading lever under the barrel.
      rod(out, [0, 0.038, 0.12], [0, 0.03, muzzle - 0.04], 0.0075, m.light);
      box(out, [0, 0.039, muzzle - 0.045], [0.018, 0.03, 0.016], m.dark);
      hoop(out, [0, 0.01, 0.17], 0.014, 0.0045, 'x', m.light, 7);
    } else if (p.extra === 1) {
      // A small noose swinging from the barrel.
      const z = 0.19;
      rod(out, [0.012, 0.075, z], [0.012, -0.015, z - 0.008], 0.0045, ROPE, 4);
      wrap(out, [0.012, 0.005, z - 0.006], [0.012, -0.025, z - 0.009], 0.009, 2, ROPE, 5);
      hoop(out, [0.012, -0.055, z - 0.012], 0.028, 0.0055, 'x', ROPE, 9);
      hoop(out, [0, y, z], 0.026, 0.005, 'z', ROPE);
    } else if (p.extra === 2) {
      for (let i = 0; i < 5; i++) {
        const z = 0.135 + i * (muzzle - 0.175) / 4;
        tooth(out, [0, y + 0.01, z], [0, y + 0.052 - i * 0.003, z + 0.012], 0.01);
      }
    } else {
      engraving(g, 0.019, 0.058, -0.024, 0.04, m);
      engraving(g, 0.022, y, 0.125, 0.09, m);
    }
    return [0, y, muzzle];
  },

  pistols(g, p, m) {
    const out = g.body, y = 0.062;
    // Slim stock and lock.
    plate(out, [[-0.028, 0.012], [0.075, 0.02], [0.17, 0.038], [0.17, 0.052], [0.02, 0.058], [-0.012, 0.072], [-0.032, 0.05]], 0.032, WOOD);
    plate(out, [[-0.008, 0.038], [0.085, 0.04], [0.098, 0.054], [0.06, 0.064], [0.002, 0.062]], 0.042, m.dark);

    let muzzle = 0.27;
    if (p.barrel === 0) {
      barrel(g, 0, y + 0.01, 0, muzzle, 0.019, 8, m);
      band(out, y + 0.01, muzzle - 0.01, 0.025, BRASS);
      band(out, y + 0.01, 0.16, 0.023, BRASS, 0.01);
    } else if (p.barrel === 1) {
      sweep(out, [[0, y + 0.01, 0], [0, y + 0.01, 0.17], [0, y + 0.01, 0.235], [0, y + 0.01, muzzle]], [0.019, 0.017, 0.025, 0.046], 8, m.base);
      hoop(out, [0, y + 0.01, muzzle], 0.042, 0.007, 'z', m.light, 10);
      bore(out, [0, y + 0.01, muzzle + 0.002], 0.032);
    } else if (p.barrel === 2) {
      // Pepperbox: a cluster of six short tubes.
      muzzle = 0.24;
      rod(out, [0, y + 0.012, 0.03], [0, y + 0.012, muzzle + 0.012], 0.012, BRASS);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        barrel(g, Math.cos(a) * 0.027, y + 0.012 + Math.sin(a) * 0.027, 0.085, muzzle, 0.014, 6, m);
      }
      for (const z of [0.095, 0.195]) band(out, y + 0.012, z, 0.043, m.dark, 0.016, 12);
    } else {
      barrel(g, 0, y + 0.01, 0, muzzle - 0.012, 0.0205, 6, m);
      box(out, [0, y + 0.036, 0.11], [0.008, 0.012, 0.2], m.light);
      cone(out, [0, y - 0.006, 0.2], [0, y - 0.012, muzzle + 0.01], 0.012, m.light);
      cone(out, [0, y + 0.034, muzzle - 0.035], [0, y + 0.058, muzzle - 0.025], 0.007, BRASS);
    }

    trigger(out, 0.015, 0.012, m);
    grip(g, p.grip, [0.032, -0.012], m);
    cock(g, p.hammer, [0.064, -0.004], -0.022, m);

    if (p.extra === 0) {
      rod(out, [0, 0.032, 0.05], [0, 0.036, muzzle - 0.02], 0.0055, WOOD_DARK);
      rod(out, [0, 0.036, muzzle - 0.04], [0, 0.036, muzzle - 0.015], 0.009, BRASS);
    } else if (p.extra === 1) {
      // Charm: a tassel and a holed coin.
      chain(out, [0.014, 0.046, 0.14], [0.016, -0.035, 0.132], 5, m.light, 0.014);
      hoop(out, [0.014, -0.052, 0.13], 0.014, 0.0075, 'x', BRASS, 7);
      ribbon(out, [0.014, -0.064, 0.13], g.cloth, 0.06, 0.022);
    } else if (p.extra === 2) {
      wrap(out, [0, y - 0.002, 0.1], [0, y - 0.002, 0.155], p.barrel === 2 ? 0.046 : 0.029, 3, g.cloth, 7);
      for (let i = 0; i < 3; i++) tooth(out, [0, 0.038, 0.075 + i * 0.028], [0, -0.002, 0.082 + i * 0.028]);
    } else {
      engraving(g, 0.024, 0.047, 0.004, 0.08, m);
      engraving(g, p.barrel === 2 ? 0.038 : 0.022, y + 0.011, 0.11, 0.07, m);
    }
    for (const s of [-1, 1]) rod(g.glow, [s * 0.022, 0.051, 0.004], [s * 0.022, 0.051, 0.07], 0.0035, g.shine, 4);
    return [0, y + (p.barrel === 2 ? 0.012 : 0.01), muzzle];
  },

  sawnoff(g, p, m) {
    const out = g.body, y = 0.07, x = 0.033, muzzle = 0.44;

    if (p.stock === 0) {
      plate(out, [[-0.03, 0.062], [0.075, 0.06], [0.075, 0.022], [0.01, 0.01], [-0.035, -0.03], [-0.095, -0.105], [-0.15, -0.098], [-0.11, -0.022], [-0.068, 0.035]], 0.05, WOOD);
      plate(out, [[-0.092, -0.11], [-0.155, -0.102], [-0.163, -0.082], [-0.147, -0.082]], 0.056, BRASS);
    } else if (p.stock === 1) {
      // Rifle butt sawn short, leaving a ragged end.
      plate(out, [[-0.03, 0.062], [0.075, 0.06], [0.075, 0.02], [-0.005, 0.01], [-0.075, -0.035], [-0.165, -0.085], [-0.14, -0.052], [-0.172, -0.035],
        [-0.148, -0.012], [-0.176, 0.012], [-0.12, 0.02], [-0.07, 0.048]], 0.048, WOOD_DARK);
      for (let i = 0; i < 3; i++) rod(out, [-0.028, -0.022 + i * 0.012, -0.11 + i * 0.028], [0.028, -0.022 + i * 0.012, -0.11 + i * 0.028], 0.006, BRASS);
    } else {
      plate(out, [[-0.03, 0.06], [0.075, 0.058], [0.075, 0.025], [0.005, 0.01], [-0.05, 0.028]], 0.046, WOOD);
      sweep(out, [[0, 0.04, -0.02], [0, -0.005, -0.075], [0, -0.06, -0.115], [0, -0.095, -0.165]], [[0.024, 0.026], [0.02, 0.022], [0.022, 0.025], [0.026, 0.032]], 6, LEATHER);
      wrap(out, [0, 0.032, -0.03], [0, -0.012, -0.082], 0.028, 2, g.cloth);
      wrap(out, [0, -0.015, -0.085], [0, -0.075, -0.13], 0.027, 2, g.cloth);
      ribbon(out, [0.02, -0.07, -0.125], g.cloth, 0.11, 0.03);
    }
    // Breech and forestock.
    box(out, [0, y - 0.008, 0.045], [0.096, 0.056, 0.07], m.dark);
    plate(out, [[0.078, 0.018], [0.235, 0.028], [0.25, 0.055], [0.078, 0.055]], 0.078, WOOD);

    for (const s of [-1, 1]) {
      if (p.barrel === 0) {
        barrel(g, s * x, y, 0.07, muzzle, 0.031, 8, m);
        rod(out, [s * x, y, muzzle - 0.032], [s * x, y, muzzle - 0.004], 0.037, m.light, 8);
      } else if (p.barrel === 1) {
        barrel(g, s * x, y, 0.07, muzzle, 0.033, 6, m);
      } else if (p.barrel === 2) {
        sweep(out, [[s * x, y, 0.07], [s * x, y, 0.33], [s * (x + 0.008), y, 0.39], [s * (x + 0.018), y, muzzle]], [0.029, 0.027, 0.033, 0.048], 7, m.base);
        bore(out, [s * (x + 0.018), y, muzzle + 0.002], 0.037);
        hoop(out, [s * (x + 0.018), y, muzzle], 0.045, 0.009, 'z', m.light, 9);
      } else {
        // Hacksawed ends, ragged and uneven.
        const end = muzzle - (s > 0 ? 0.03 : 0);
        barrel(g, s * x, y, 0.07, end, 0.03, 8, m);
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + s + 0.6, cx = s * x + Math.cos(a) * 0.022, cy = y + Math.sin(a) * 0.022;
          cone(out, [cx, cy, end - 0.006], [cx * 1.08, y + Math.sin(a) * 0.034, end + 0.024 + ((i * 7 + 3) % 5) * 0.006], 0.014, m.light);
        }
      }
    }
    if (p.barrel === 1) for (const z of [0.14, 0.29, muzzle - 0.02]) box(out, [0, y, z], [0.14, 0.076, 0.026], m.light);
    if (p.barrel === 3) cone(out, [0, y - 0.005, 0.3], [0, y - 0.012, muzzle + 0.02], 0.016, STEEL);
    box(out, [0, y + 0.032, 0.23], [0.012, 0.012, 0.3], m.light);

    trigger(out, 0.016, 0.0, m);
    trigger(out, 0.016, 0.028, m);
    for (const s of [-1, 1]) {
      if (p.hammer === 0) {
        sweep(out, [[s * 0.028, y, 0.022], [s * 0.042, y + 0.05, -0.006], [s * 0.05, y + 0.082, -0.032], [s * 0.052, y + 0.082, -0.05]],
          [[0.012, 0.018], [0.011, 0.015], [0.013, 0.012], [0.014, 0.005]], 4, m.light);
      } else {
        hammer(out, p.hammer, [y + 0.012, 0.022], m, s * 0.034);
      }
    }

    if (p.extra === 0) {
      wrap(out, [0, y - 0.012, 0.15], [0, y - 0.012, 0.255], [0.074, 0.052], 3, g.cloth, 8);
      ribbon(out, [-0.055, y - 0.045, 0.2], g.cloth, 0.14, 0.042);
    } else if (p.extra === 1) {
      // Nails driven through the forestock.
      for (let i = 0; i < 4; i++) {
        const z = 0.105 + i * 0.038, s = i % 2 ? 1 : -1;
        cone(out, [s * 0.025, 0.04, z], [s * 0.105, -0.022 + (i % 3) * 0.02, z + 0.018], 0.011, m.light);
        box(out, [-s * 0.045, 0.045, z - 0.004], [0.014, 0.028, 0.028], m.dark);
      }
      tooth(out, [0, 0.028, 0.22], [0, -0.055, 0.245], 0.017);
    } else if (p.extra === 2) {
      // Chain sling.
      for (const s of [-1, 1]) hoop(out, [s * 0.046, 0.035, 0.22], 0.02, 0.007, 'x', BRASS, 6);
      chain(out, [-0.046, 0.025, 0.22], [-0.05, -0.075, 0.1], 5, m.light, 0.028);
      chain(out, [-0.05, -0.075, 0.1], [-0.04, -0.045, -0.06], 4, m.light, 0.028);
    } else {
      engraving(g, 0.052, y - 0.01, -0.012, 0.095, m);
    }
    rod(g.glow, [0, y - 0.004, 0.082], [0, y - 0.004, muzzle - 0.06], 0.006, g.shine, 4);
    for (const s of [-1, 1]) rod(g.glow, [s * 0.049, y - 0.028, 0.02], [s * 0.049, y - 0.028, 0.07], 0.0045, g.shine, 4);
    return [0, y, muzzle];
  },

  musket(g, p, m) {
    const out = g.body, y = 0.07, muzzle = 1.03;

    const fore = [[0.66, 0.048], [0.66, 0.026], [0.24, 0.008], [0.09, -0.006]];
    if (p.stock === 0) {
      plate(out, [[-0.05, 0.058], [0.1, 0.062], ...fore, [0.0, -0.008], [-0.09, -0.028], [-0.39, -0.15], [-0.415, -0.012], [-0.2, 0.028]], 0.046, WOOD);
      plate(out, [[-0.384, -0.158], [-0.408, -0.154], [-0.434, -0.008], [-0.41, -0.006]], 0.054, BRASS);
    } else if (p.stock === 1) {
      // Straight heavy butt with a raised comb and a hooked heel.
      plate(out, [[-0.05, 0.058], [0.1, 0.062], ...fore, [-0.06, -0.01], [-0.11, -0.06], [-0.17, -0.04], [-0.38, -0.085], [-0.43, -0.135], [-0.425, 0.05],
        [-0.3, 0.068], [-0.2, 0.066], [-0.11, 0.028]], 0.05, WOOD_DARK);
      plate(out, [[-0.415, -0.12], [-0.435, -0.142], [-0.438, 0.056], [-0.418, 0.056]], 0.058, IRON);
      for (let i = 0; i < 3; i++) rod(out, [-0.029, 0.01, -0.36 + i * 0.05], [0.029, 0.01, -0.36 + i * 0.05], 0.01, BRASS);
    } else {
      // Open stock: two iron-bound rails and a crutch butt.
      plate(out, [[-0.05, 0.058], [0.1, 0.062], ...fore, [-0.04, -0.012], [-0.075, 0.015]], 0.046, WOOD);
      sweep(out, [[0, 0.043, -0.04], [0, 0.028, -0.16], [0, 0.002, -0.4]], [[0.02, 0.018], [0.018, 0.016], [0.018, 0.018]], 6, WOOD);
      sweep(out, [[0, -0.004, -0.05], [0, -0.09, -0.19], [0, -0.14, -0.4]], [[0.018, 0.016], [0.016, 0.014], [0.018, 0.016]], 6, WOOD_DARK);
      sweep(out, [[0, 0.035, -0.4], [0, -0.06, -0.425], [0, -0.165, -0.4]], [[0.028, 0.012], [0.024, 0.01], [0.028, 0.012]], 6, m.dark);
      wrap(out, [0, 0.02, -0.21], [0, 0.011, -0.3], 0.025, 3, g.cloth);
    }

    const breech = 0.04;
    let end = muzzle;
    if (p.barrel === 0) {
      barrel(g, 0, y, breech, end, 0.027, 8, m);
      for (const z of [0.3, 0.52, 0.66, 0.99]) band(out, y - (z < 0.7 ? 0.01 : 0), z, z < 0.7 ? 0.043 : 0.035, BRASS, 0.028);
      cone(out, [0, y + 0.02, 0.96], [0, y + 0.06, 0.97], 0.009, m.light);
    } else if (p.barrel === 1) {
      sweep(out, [[0, y, breech], [0, y, 0.35], [0, y, 0.82], [0, y, 0.93], [0, y, muzzle]], [0.036, 0.027, 0.027, 0.038, 0.078], 8, m.base);
      hoop(out, [0, y, muzzle], 0.072, 0.012, 'z', m.light, 10);
      bore(out, [0, y, muzzle + 0.002], 0.058);
      for (const z of [0.3, 0.52, 0.66]) band(out, y - 0.01, z, 0.043, m.light, 0.028);
    } else if (p.barrel === 2) {
      // Heavy barrel under a long brass spyglass.
      barrel(g, 0, y, breech, end, 0.033, 6, m);
      for (const z of [0.32, 0.56]) {
        band(out, y - 0.005, z, 0.044, m.dark, 0.022);
        box(out, [0, y + 0.048, z], [0.012, 0.04, 0.016], m.dark);
      }
      sweep(out, [[0, y + 0.084, 0.2], [0, y + 0.084, 0.3], [0, y + 0.084, 0.56], [0, y + 0.084, 0.64]], [0.036, 0.024, 0.028, 0.043], 8, BRASS);
      bore(out, [0, y + 0.084, 0.642], 0.033);
      band(out, y, muzzle - 0.02, 0.036, m.light, 0.04);
    } else {
      end = 0.82;
      barrel(g, 0, y, breech, end, 0.028, 8, m);
      for (const z of [0.3, 0.52, 0.66]) band(out, y - 0.01, z, 0.044, m.dark, 0.03);
      // Long socket bayonet.
      band(out, y, 0.79, 0.04, m.light, 0.05);
      sweep(out, [[0, y - 0.03, 0.79], [0, y - 0.042, 0.84], [0, y - 0.035, 0.9], [0, y - 0.022, 1.06]],
        [[0.014, 0.014], [0.011, 0.033], [0.01, 0.042], [0.001, 0.001]], 4, m.light);
    }
    rod(out, [0, 0.033, 0.3], [0, 0.033, Math.min(end - 0.05, 0.9)], 0.0075, STEEL);

    plate(out, [[-0.03, 0.035], [0.13, 0.038], [0.155, 0.06], [0.11, 0.08], [-0.015, 0.075]], 0.062, m.dark);
    trigger(out, 0.0, 0.035, m);
    cock(g, p.hammer, [0.078, 0.012], -0.038, m, 1.35);

    if (p.extra === 0) {
      // An axe blade lashed under the muzzle.
      const at = p.barrel === 3 ? 0.66 : 0.82;
      plate(out, [[at, y - 0.01], [at + 0.1, y - 0.01], [at + 0.085, y - 0.07], [at + 0.165, y - 0.15], [at + 0.09, y - 0.2],
        [at - 0.005, y - 0.212], [at - 0.07, y - 0.17], [at + 0.012, y - 0.09]], 0.02, m.base);
      sweep(out, [[0, y - 0.153, at + 0.165], [0, y - 0.205, at + 0.09], [0, y - 0.219, at - 0.005], [0, y - 0.173, at - 0.073]], 0.0125, 4, m.light);
      wrap(out, [0, y - 0.008, at - 0.005], [0, y - 0.008, at + 0.095], 0.038, 3, ROPE, 7);
    } else if (p.extra === 1) {
      // A thigh bone on a cord, and a cloth knot.
      rod(out, [0.03, 0.06, 0.62], [0.032, -0.04, 0.6], 0.0055, ROPE, 4);
      sweep(out, [[0.032, -0.04, 0.6], [0.035, -0.19, 0.565]], 0.014, 6, BONE);
      for (const [by, bz] of [[-0.04, 0.6], [-0.19, 0.565]]) {
        for (const s of [-1, 1]) sweep(out, [[0.033, by - 0.012, bz + s * 0.014], [0.033, by + 0.012, bz + s * 0.02]], 0.017, 5, BONE);
      }
      wrap(out, [0, y - 0.012, 0.59], [0, y - 0.012, 0.645], 0.044, 2, g.cloth, 8);
      ribbon(out, [-0.035, 0.05, 0.62], g.cloth, 0.17, 0.04);
    } else if (p.extra === 2) {
      // Spikes and a wrapped forestock.
      for (let i = 0; i < 4; i++) {
        const z = 0.34 + i * 0.075;
        tooth(out, [0, 0.02, z], [0, -0.055, z + 0.02], 0.014);
      }
      wrap(out, [0, y - 0.022, 0.17], [0, y - 0.022, 0.28], [0.038, 0.052], 4, g.cloth, 8);
      ribbon(out, [0.035, 0.03, 0.22], g.cloth, 0.15, 0.038);
    } else {
      engraving(g, 0.034, 0.058, -0.005, 0.12, m);
      engraving(g, 0.027, y, 0.69, 0.11, m);
    }
    for (const s of [-1, 1]) {
      rod(g.glow, [s * 0.028, y, 0.17], [s * 0.028, y, 0.28], 0.006, g.shine, 4);
      rod(g.glow, [s * 0.025, y, 0.35], [s * 0.025, y, 0.49], 0.005, g.shine, 4);
    }
    return [0, y, end];
  },
};

// ---------- blades ----------

/** Adds stations between control points so wear and notches have something to bite. */
function refine(pairs, steps) {
  const out = [pairs[0]];
  for (let i = 1; i < pairs.length; i++) {
    for (let s = 1; s <= steps; s++) out.push(pairs[i - 1].map((v, k) => v + (pairs[i][k] - v) * (s / steps)));
  }
  return out;
}

/**
 * A bevelled blade from stations [backY, backZ, edgeY, edgeZ, thickness]. The ground bevel is painted bright.
 * The same shape serves axe heads, with the "back" at the haft.
 */
function blade(g, stations, m, { steps = 2, bevel = 0.66, both = false } = {}) {
  const pairs = refine(stations, steps).map((s) => s.slice());
  pairs.forEach((s, i) => {
    if (i === 0 || i >= pairs.length - 1) return;
    const bite = i % 2 && g.random() < g.wear * 0.5 ? 0.06 + g.random() * 0.12 * g.wear : 0;
    s[2] += (s[0] - s[2]) * bite;
    s[3] += (s[1] - s[3]) * bite;
  });
  const at = ([by, bz, ey, ez], f, x) => V(x, by + (ey - by) * f, bz + (ez - bz) * f);
  const rings = pairs.map((s) => {
    const t = s[4] / 2;
    return both
      ? [at(s, 0, 0), at(s, 1 - bevel, t), at(s, bevel, t), at(s, 1, 0), at(s, bevel, -t), at(s, 1 - bevel, -t)]
      : [at(s, 0, t * 0.8), at(s, bevel, t), at(s, 1, 0), at(s, bevel, -t), at(s, 0, -t * 0.8)];
  });
  const bright = both ? [0, 2, 3, 5] : [1, 2];
  loft(g.body, rings, (i) => (bright.includes(i) ? m.light : m.base));
}

/** Glowing line down both flats of a blade, `f` of the way from back to edge. */
function inlay(g, stations, f) {
  for (const s of [-1, 1]) {
    const path = stations.slice(0, -1).map(([by, bz, ey, ez, t], i) =>
      [s * (t / 2 + 0.0015), by + (ey - by) * f, bz + (ez - bz) * f + (i % 2 ? 0.005 : -0.005)]);
    sweep(g.glow, path, path.map((_, i) => (i === path.length - 1 ? 0.0012 : 0.0042)), 4, g.shine);
  }
}

/**
 * Crossguards. `span` is the half width along z, `y` the seat of the blade, `low` the bottom of the grip.
 * Sword guards also spread along x a little, so they read from above.
 */
function guard(g, kind, { y, span, r, low }, m) {
  const out = g.body;
  const collar = () => sweep(out, [[0, y - r * 1.8, 0], [0, y + r * 1.4, 0]], [[r * 2, r * 2.6], [r * 1.5, r * 2.2]], 6, m.dark);
  if (kind === 0) {
    sweep(out, [[0, y + r, -span], [0, y, -span * 0.55], [0, y, 0], [0, y, span * 0.55], [0, y + r, span]], [r * 0.8, r, r * 1.5, r, r * 0.8], 6, m.base);
    for (const s of [-1, 1]) sweep(out, [[0, y + r * 0.3, s * span * 0.92], [0, y + r * 1.7, s * span * 1.08]], [r * 1.5, r * 0.7], 6, BRASS);
    collar();
  } else if (kind === 1) {
    // Horns swept towards the point.
    for (const s of [-1, 1]) {
      sweep(out, [[0, y - r, 0], [0, y - r * 0.5, s * span * 0.65], [0, y + span * 0.4, s * span], [0, y + span * 0.95, s * span * 0.82]],
        [r * 1.5, r * 1.15, r * 0.8, 0], 5, m.base);
      sweep(out, [[0, y, 0], [s * span * 0.45, y + r, 0]], [r, r * 0.3], 4, m.dark);
    }
    collar();
  } else {
    // Knuckle bow running down to the pommel.
    sweep(out, [[0, y, -span * 0.75], [0, y, 0], [0, y - r * 0.6, span * 0.8], [0, y * 0.5 + low * 0.5, span * 0.95], [0, low + r * 2, span * 0.68], [0, low, r]],
      [r * 0.7, r * 1.3, r, r * 0.8, r * 0.8, r * 0.8], 5, BRASS);
    cone(out, [0, y, -span * 0.7], [0, y - r * 3, -span * 1.05], r, BRASS);
    hoop(out, [0, y, 0], span * 0.45, r * 0.65, 'y', BRASS, 8);
  }
}

/** Sword and knife grips between `low` and `high`, with their pommels. */
function hilt(g, kind, low, high, r, m) {
  const out = g.body, mid = (low + high) / 2;
  if (kind === 0) {
    sweep(out, [[0, low, 0], [0, mid, 0], [0, high, 0]], [[r * 0.8, r], [r, r * 1.3], [r * 0.85, r * 1.1]], 6, WOOD);
    for (const f of [0.12, 0.88]) wrap(out, [0, low + (high - low) * (f - 0.07), 0], [0, low + (high - low) * (f + 0.07), 0], [r, r * 1.3], 1, BRASS, 6);
    sweep(out, [[0, low + r * 0.3, 0], [0, low - r, 0], [0, low - r * 1.9, 0]], [r * 1.2, r * 1.7, r * 0.6], 6, m.base);
  } else if (kind === 1) {
    sweep(out, [[0, low, 0], [0, mid, 0], [0, high, 0]], [[r * 0.85, r * 1.25], [r * 0.8, r], [r, r * 1.3]], 6, (i, k) => (i === 1 || i === 4 ? BONE_DARK : BONE));
    sweep(out, [[0, low, 0], [0, low - r * 1.3, -r * 0.4], [0, low - r * 2.6, -r * 0.2]], [[r * 1.2, r * 1.6], [r * 1.5, r * 2], [r * 0.4, r * 0.6]], 6, BONE);
    wrap(out, [0, mid - r, 0], [0, mid + r * 0.6, 0], r * 1.08, 1, m.dark);
  } else {
    sweep(out, [[0, low, 0], [0, high, 0]], r * 0.75, 6, LEATHER);
    wrap(out, [0, low, 0], [0, high, 0], [r, r * 1.2], 3, g.cloth);
    hoop(out, [0, low - r * 1.6, 0], r * 1.55, r * 0.6, 'x', m.base, 7);
  }
}

/** Things hung on a weapon. `at` is the hanging point near the guard, `size` scales them. */
function trophy(g, kind, at, size, m) {
  const out = g.body, [x, y, z] = at;
  if (kind === 0) {
    box(out, [0, y, z], [x * 2.4, size * 0.35, size * 0.35], g.cloth);
    ribbon(out, [x, y, z], g.cloth, size * 2.2, size * 0.7);
    ribbon(out, [-x, y, z - size * 0.2], g.cloth, size * 1.5, size * 0.6);
  } else if (kind === 2) {
    // Chain with a small bell.
    chain(out, [x, y, z], [x, y - size * 1.2, z - size * 0.5], 3, m.light, size * 0.25);
    const by = y - size * 1.2, bz = z - size * 0.5;
    sweep(out, [[x, by + size * 0.05, bz], [x, by - size * 0.15, bz], [x, by - size * 0.55, bz], [x, by - size * 0.65, bz]],
      [size * 0.08, size * 0.24, size * 0.3, size * 0.42], 6, BRASS);
    rod(out, [x, by - size * 0.6, bz], [x, by - size * 0.82, bz], size * 0.07, IRON, 4);
  } else if (kind === 3) {
    // A string of teeth.
    const bead = (i) => [x + size * 0.12, y - Math.sin((i / 3) * Math.PI) * size * 0.8 - size * 0.1, z + (i / 3 - 0.5) * size * 2.4];
    for (let i = 0; i < 4; i++) {
      const [px, py, pz] = bead(i);
      tooth(out, [px, py, pz], [px, py - size * (i % 3 ? 1.1 : 0.8), pz], size * 0.22);
      if (i < 3) rod(out, bead(i), bead(i + 1), size * 0.07, ROPE, 4);
    }
  }
}

/** Blade stations from level [y, back z, edge z] rows, thinning from `t` at the guard. */
const rows = (list, t, taper = 0.55) => list.map(([y, back, edge], i) => [y, back, y, edge, t * (1 - (1 - taper) * (i / (list.length - 1)))]);
const point = (y, z, t = 0.002) => [y, z, y, z, t];

const BLADE_SHAPES = {
  knife: [
    // Bowie: straight spine, clipped point.
    (t) => [...rows([[0.072, -0.03, 0.03], [0.17, -0.033, 0.036], [0.265, -0.036, 0.047], [0.315, -0.012, 0.047]], t, 0.8), point(0.4, -0.022)],
    // Hooked skinner.
    (t) => [...rows([[0.072, -0.022, 0.025], [0.16, -0.016, 0.04], [0.245, -0.036, 0.048], [0.33, -0.08, 0.018]], t, 0.7), point(0.395, -0.135)],
    // Saw back: the spine is cut into teeth separately.
    (t) => [...rows([[0.072, -0.026, 0.028], [0.17, -0.028, 0.034], [0.29, -0.03, 0.038], [0.34, -0.026, 0.03]], t, 0.8), point(0.405, 0.012)],
    // A sword broken short.
    (t) => [...rows([[0.072, -0.036, 0.036], [0.19, -0.036, 0.036], [0.3, -0.036, 0.036]], t, 0.85), [0.385, -0.036, 0.3, 0.035, t * 0.7]],
  ],
  sabre: [
    (t) => [...rows([[0.1, -0.03, 0.034], [0.34, -0.04, 0.033], [0.58, -0.072, 0.012], [0.79, -0.128, -0.036]], t), point(0.98, -0.2)],
    // Notched: bites taken out of the edge.
    (t) => [...rows([[0.1, -0.034, 0.038], [0.33, -0.04, 0.043], [0.38, -0.042, -0.006], [0.43, -0.044, 0.042], [0.57, -0.058, 0.034],
      [0.615, -0.063, -0.022], [0.66, -0.069, 0.026], [0.8, -0.094, 0.002]], t), point(0.98, -0.13)],
    // Cleaver sabre: broadens towards a chopped tip.
    (t) => [...rows([[0.1, -0.024, 0.03], [0.36, -0.038, 0.048], [0.63, -0.056, 0.088], [0.86, -0.074, 0.13]], t, 0.65), [0.985, -0.08, 0.89, 0.115, t * 0.45]],
    // Thin and nearly straight.
    (t) => [...rows([[0.1, -0.015, 0.018], [0.4, -0.016, 0.016], [0.7, -0.022, 0.008], [0.88, -0.03, -0.004]], t, 0.6), point(1.0, -0.042)],
  ],
  greatsword: [
    (t) => [...rows([[0.11, -0.088, 0.088], [0.5, -0.078, 0.078], [0.9, -0.072, 0.072], [1.17, -0.066, 0.066]], t), point(1.38, 0)],
    // Executioner: broad, flat ended.
    (t) => [...rows([[0.11, -0.055, 0.055], [0.5, -0.072, 0.072], [0.95, -0.115, 0.115], [1.31, -0.13, 0.13]], t, 0.7), [1.375, -0.1, 1.375, 0.1, t * 0.5]],
    // Flamberge: a waving edge on both sides.
    (t) => [...rows([[0.11, -0.065, 0.065], [0.24, -0.11, 0.045], [0.37, -0.045, 0.11], [0.5, -0.105, 0.04], [0.63, -0.04, 0.104],
      [0.76, -0.096, 0.036], [0.89, -0.034, 0.092], [1.02, -0.082, 0.03], [1.16, -0.03, 0.074]], t, 0.6), point(1.38, 0)],
    // Wagon spring: a long leaf, bowed, with shorter leaves stacked on its back.
    (t) => [...rows([[0.11, -0.05, 0.06], [0.45, -0.07, 0.052], [0.85, -0.074, 0.058], [1.14, -0.048, 0.095]], t * 0.9, 0.7), point(1.36, 0.13)],
  ],
};

/** Weight and reach of each sword-like type. */
const SWORDS = {
  knife: { low: -0.075, high: 0.058, seat: 0.068, r: 0.0165, span: 0.068, thick: 0.017, bar: 0.0085 },
  sabre: { low: -0.085, high: 0.082, seat: 0.094, r: 0.019, span: 0.09, thick: 0.019, bar: 0.0095 },
  greatsword: { low: -0.215, high: 0.082, seat: 0.098, r: 0.024, span: 0.2, thick: 0.03, bar: 0.0165 },
};

function sword(g, type, p, m) {
  const s = SWORDS[type], out = g.body;
  const stations = BLADE_SHAPES[type][p.blade](s.thick);
  const great = type === 'greatsword';
  const double = great && p.blade < 3 || (type === 'knife' && p.blade === 3);
  blade(g, stations, m, {
    steps: (great && p.blade === 2) || (type === 'sabre' && p.blade === 1) ? 1 : 2,
    both: double,
    bevel: double ? 0.76 : 0.6,
  });

  if (type === 'knife' && p.blade === 2) {
    for (let y = 0.11; y < 0.31; y += 0.038) plate(out, [[-0.022, y], [-0.056, y + 0.034], [-0.022, y + 0.032]], 0.009, m.light);
  }
  if (type === 'knife' && p.blade === 3) {
    plate(out, [[-0.03, 0.3], [-0.012, 0.358], [0.004, 0.318], [0.02, 0.344], [0.03, 0.296]], s.thick * 0.6, m.dark);
  }
  if (great && p.blade === 0) box(out, [0, 0.55, 0], [s.thick + 0.003, 0.82, 0.028], m.dark);
  if (great && p.blade === 1) {
    for (const z of [-0.055, 0.055]) rod(out, [-0.015, 1.25, z], [0.015, 1.25, z], 0.028, HOLE, 7);
    box(out, [0, 0.6, 0], [s.thick + 0.002, 0.8, 0.022], m.dark);
  }
  if (great && p.blade === 3) {
    // Extra spring leaves, the rolled eyes and the bands that clamp them.
    for (const [top, back, width, paintOf] of [[0.95, -0.094, 0.036, m.dark], [0.66, -0.116, 0.028, m.base]]) {
      sweep(out, [[0, 0.11, back + 0.028], [0, top * 0.55, back], [0, top, back + 0.012]],
        [[width / 2, 0.014], [width / 2, 0.013], [width / 3, 0.005]], 4, paintOf);
    }
    hoop(out, [0, 0.975, -0.105], 0.034, 0.016, 'x', m.base, 6);
    hoop(out, [0, 1.36, 0.135], 0.03, 0.016, 'x', m.base, 6);
    for (const [y, back] of [[0.33, -0.138], [0.63, -0.136]]) box(out, [0, y, (back + 0.02) / 2], [0.056, 0.036, 0.02 - back], IRON);
  }
  if (great && p.blade !== 3) {
    // Parrying hooks above the guard.
    const z = [0.074, 0.048, 0.056][p.blade];
    for (const side of [-1, 1]) {
      sweep(out, [[0, 0.215, side * z], [0, 0.23, side * (z + 0.04)], [0, 0.3, side * (z + 0.062)]], [[0.012, 0.022], [0.01, 0.015], [0.001, 0.001]], 4, m.light);
    }
  }

  guard(g, p.guard, { y: s.seat, span: s.span, r: s.bar, low: s.low }, m);
  hilt(g, p.grip, s.low, s.high, s.r, m);

  const size = great ? 0.11 : type === 'sabre' ? 0.075 : 0.05;
  if (p.extra === 1) {
    // Inlay along the flat, a rune bar across the guard and a stone in the collar.
    inlay(g, refine(stations, stations.length > 7 ? 1 : 2), double ? 0.5 : 0.36);
    for (const x of [-1, 1]) {
      sweep(g.glow, [[x * s.bar * 2.1, s.seat - s.bar * 1.3, 0], [x * s.bar * 2.5, s.seat, 0], [x * s.bar * 1.8, s.seat + s.bar * 1.5, 0]],
        [s.bar * 0.3, s.bar * 0.95, s.bar * 0.3], 4, g.shine);
    }
  } else {
    trophy(g, p.extra, [s.r * 0.6, p.extra === 3 ? s.seat - s.bar : s.seat, p.extra === 3 ? 0 : -s.span * 0.72], size, m);
  }
  const last = stations[stations.length - 1];
  return [0, great && p.blade === 3 ? 1.39 : Math.max(last[0], last[2]), (last[1] + last[3]) / 2];
}

function axe(g, p, m) {
  const out = g.body, top = 0.84;
  // Haft with a swelling end, slightly curved.
  sweep(out, [[0, -0.215, -0.022], [0, -0.17, -0.008], [0, 0.05, 0.004], [0, 0.45, -0.006], [0, top, 0]],
    [[0.024, 0.036], [0.019, 0.026], [0.021, 0.028], [0.02, 0.026], [0.022, 0.03]], 6, (i) => (i % 3 ? HAFT : WOOD));

  const T = 0.052;
  if (p.blade === 0) {
    // Felling axe.
    blade(g, [[0.66, 0, 0.58, 0.215, T], [0.72, -0.01, 0.68, 0.252, T], [0.77, -0.01, 0.78, 0.252, T], [0.82, 0, 0.865, 0.205, T]], m, { bevel: 0.66 });
    box(out, [0, 0.74, -0.04], [0.058, 0.13, 0.07], m.base);
  } else if (p.blade === 1) {
    // Bearded axe: the edge drops far below the socket.
    blade(g, [[0.52, 0.095, 0.4, 0.19, 0.024], [0.62, 0.07, 0.51, 0.265, 0.028], [0.69, 0.005, 0.65, 0.29, T],
      [0.77, -0.01, 0.78, 0.275, T], [0.82, 0, 0.87, 0.22, T]], m, { bevel: 0.68 });
    box(out, [0, 0.755, -0.038], [0.055, 0.1, 0.062], m.base);
    cone(out, [0, 0.755, -0.06], [0, 0.755, -0.14], 0.026, m.base, 6);
  } else if (p.blade === 2) {
    for (const s of [1, -1]) {
      blade(g, [[0.66, 0, 0.53, s * 0.165, T], [0.69, s * 0.01, 0.62, s * 0.215, T], [0.705, s * 0.015, 0.71, s * 0.232, T],
        [0.72, s * 0.01, 0.8, s * 0.215, T], [0.75, 0, 0.87, s * 0.165, T]], m, { bevel: 0.7, steps: 1 });
    }
    cone(out, [0, top, 0], [0, 0.905, 0], 0.026, m.light, 5);
  } else {
    // A railroad tie plate bolted to a split haft: square holes, ribs and a spike driven through.
    plate(out, [[-0.085, 0.63], [0.17, 0.6], [0.2, 0.655], [0.2, 0.83], [0.165, 0.875], [-0.085, 0.85]], 0.044, m.base);
    plate(out, [[0.195, 0.635], [0.235, 0.69], [0.235, 0.82], [0.195, 0.85]], 0.014, m.light);
    for (const [hy, hz] of [[0.665, 0.12], [0.815, 0.12], [0.665, -0.052], [0.815, -0.052]]) box(out, [0, hy, hz], [0.05, 0.036, 0.036], HOLE);
    for (const z of [0.065, -0.012]) box(out, [0, 0.74, z], [0.064, 0.235, 0.018], m.dark);
    rod(out, [0, 0.74, -0.08], [0, 0.74, -0.17], 0.015, IRON);
    box(out, [0, 0.74, -0.177], [0.04, 0.06, 0.022], IRON);
  }
  box(out, [0, top + 0.005, 0], [0.026, 0.014, 0.04], IRON);

  // Fitting under the head.
  if (p.guard === 0) {
    for (const [y, h] of [[0.645, 0.035], [0.83, 0.02]]) sweep(out, [[0, y - h / 2, 0], [0, y + h / 2, 0]], [[0.033, 0.042], [0.033, 0.042]], 8, m.dark);
    if (p.blade === 2) sweep(out, [[0, 0.68, 0], [0, 0.8, 0]], [[0.038, 0.046], [0.038, 0.046]], 8, BRASS);
  } else if (p.guard === 1) {
    wrap(out, [0, 0.52, 0], [0, 0.66, 0], [0.028, 0.036], 4, ROPE, 6);
    for (const s of [-1, 1]) rod(out, [s * 0.031, 0.62, -0.02], [s * 0.031, 0.8, 0.045], 0.008, ROPE, 4);
  } else {
    for (const s of [-1, 1]) {
      plate(out, [[-0.012, 0.42], [0.012, 0.42], [0.016, 0.7], [-0.016, 0.7]], 0.009, m.base, s * 0.025);
      for (const y of [0.45, 0.54, 0.63]) rod(out, [s * 0.026, y, 0], [s * 0.04, y, 0], 0.011, BRASS, 4);
    }
    sweep(out, [[0, 0.4, 0], [0, 0.43, 0]], [[0.034, 0.04], [0.034, 0.04]], 8, m.dark);
  }

  // Hand hold.
  if (p.grip === 0) {
    for (const y of [-0.11, 0.11]) sweep(out, [[0, y, 0], [0, y + 0.022, 0]], [[0.025, 0.033], [0.025, 0.033]], 6, BRASS);
    sweep(out, [[0, -0.226, -0.024], [0, -0.198, -0.018]], [[0.028, 0.041], [0.027, 0.04]], 6, m.dark);
  } else if (p.grip === 1) {
    wrap(out, [0, -0.13, -0.004], [0, 0.1, 0.004], [0.025, 0.032], 4, LEATHER, 6);
    sweep(out, [[0, -0.21, -0.022], [0, -0.228, -0.028], [0, -0.242, -0.03]], [[0.027, 0.04], [0.032, 0.042], [0.012, 0.016]], 6, BONE);
  } else {
    wrap(out, [0, -0.09, 0], [0, 0.11, 0.004], [0.026, 0.033], 3, g.cloth, 6);
    hoop(out, [0, -0.219, -0.026], 0.025, 0.007, 'x', ROPE, 7);
    ribbon(out, [0.014, -0.07, -0.02], g.cloth, 0.13, 0.03);
  }

  if (p.extra === 1) {
    // Glowing runes on the cheeks of the head and rings down the haft.
    const x = p.blade === 3 ? 0.034 : T / 2 + 0.002;
    for (const s of [-1, 1]) {
      for (const dir of p.blade === 2 ? [1, -1] : [1]) {
        const z = p.blade === 3 ? 0.03 : 0.085;
        sweep(g.glow, [[s * x, 0.675, z * dir], [s * x, 0.725, (z + 0.04) * dir], [s * x, 0.755, z * dir], [s * x, 0.805, (z + 0.035) * dir]], 0.006, 4, g.shine);
      }
    }
    for (const y of [0.27, 0.34]) sweep(g.glow, [[0, y, -0.002], [0, y + 0.014, -0.002]], [[0.024, 0.031], [0.024, 0.031]], 8, g.shine);
  } else {
    trophy(g, p.extra, [0.04, p.extra === 3 ? 0.6 : 0.62, p.extra === 3 ? 0 : -0.045], 0.085, m);
  }
  return [0, p.blade === 2 ? 0.905 : 0.87, p.blade === 2 ? 0 : 0.08];
}

// ---------- assembly ----------

/** Cloth bound over cracks: where each type gets mended when badly worn. [from, to, radius] */
const REPAIRS = {
  revolver: [[0, 0.084, 0.135], [0, 0.084, 0.17], 0.025],
  pistols: [[0, 0.055, 0.115], [0, 0.055, 0.15], 0.031],
  sawnoff: [[0, 0.065, 0.29], [0, 0.065, 0.335], [0.062, 0.035]],
  musket: [[0, 0.06, 0.4], [0, 0.06, 0.46], 0.04],
  knife: [[0, 0.078, 0], [0, 0.105, 0], [0.014, 0.038]],
  sabre: [[0, 0.11, 0], [0, 0.155, 0], [0.016, 0.034]],
  axe: [[0, 0.22, 0], [0, 0.29, 0], [0.025, 0.032]],
  greatsword: [[0, -0.15, 0], [0, -0.09, 0], [0.029, 0.033]],
};

const hashText = (text) => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

/** Turns the triangle list into one geometry; wear dents the surface and dirties the colours. */
function bake(tris, random, wear) {
  if (!tris.length) return null;
  const position = new Float32Array(tris.length * 9), color = new Float32Array(tris.length * 9);
  const dents = new Map(), shade = new THREE.Color();
  // Vertices that share a position move together, so dents never tear the surface.
  const dented = (v) => {
    const key = `${Math.round(v.x * 4000)},${Math.round(v.y * 4000)},${Math.round(v.z * 4000)}`;
    if (!dents.has(key)) dents.set(key, [random() - 0.5, random() - 0.5, random() - 0.5].map((d) => d * 0.004 * wear));
    const [x, y, z] = dents.get(key);
    return [v.x + x, v.y + y, v.z + z];
  };
  tris.forEach(([a, b, c, p], i) => {
    shade.copy(p.c);
    const mx = (a.x + b.x + c.x) / 3, my = (a.y + b.y + c.y) / 3, mz = (a.z + b.z + c.z) / 3;
    if (p.rusts) {
      const patch = noise(mz * 28 + mx * 19 + 3, my * 28 + mx * 11);
      shade.lerp(RUST, THREE.MathUtils.smoothstep(patch, 0.85 - wear * 0.4, 1 - wear * 0.25) * wear * 0.85);
    }
    shade.multiplyScalar(1 - wear * (0.1 + random() * 0.3) + (random() - 0.5) * 0.08);
    [a, b, c].forEach((v, k) => {
      position.set(dented(v), i * 9 + k * 3);
      color.set([shade.r, shade.g, shade.b], i * 9 + k * 3);
    });
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

export function buildWeapon({ type, parts = {}, wear = 0, metal = 'iron', tint } = {}) {
  const gun = type in GUN_PARTS;
  const counts = GUN_PARTS[type] ?? BLADE_PARTS[type];
  if (!counts) throw new Error(`unknown weapon type: ${type}`);
  // Out of range indexes wrap, so any integer names a real part.
  const p = Object.fromEntries(Object.entries(counts).map(([k, n]) => [k, (((parts[k] ?? 0) % n) + n) % n]));
  const m = METALS[metal] ?? METALS.iron;
  const worn = THREE.MathUtils.clamp(wear, 0, 1);
  const random = rng(hashText(`${type} ${Object.values(p).join(' ')} ${metal}`));
  const g = {
    body: [], glow: [], random, wear: worn,
    cloth: paint(tint ?? CLOTH),
    shine: paint(tint ?? 0xffffff),
  };

  const tip = gun ? GUNS[type](g, p, m) : type === 'axe' ? axe(g, p, m) : sword(g, type, p, m);
  if (worn > 0.55) {
    const [a, b, r] = REPAIRS[type];
    wrap(g.body, a, b, r, 2, g.cloth, 6);
  }
  // A tinted weapon carries a small stone in its pommel or butt, even without other accents.
  if (tint !== undefined && !gun) {
    const y = type === 'axe' ? -0.19 : SWORDS[type].low - SWORDS[type].r * 0.8;
    const r = type === 'axe' ? 0.015 : SWORDS[type].r * 0.55;
    for (const s of [-1, 1]) cone(g.body, [s * r * 1.6, y, 0], [s * r * 3.4, y, 0], r, g.shine, 6);
  }

  const geometry = bake(g.body, random, worn);
  const glow = bake(g.glow, random, 0);
  const { min, max } = geometry.boundingBox;
  return { geometry, tip, length: gun ? max.z - min.z : max.y - min.y, glow };
}
