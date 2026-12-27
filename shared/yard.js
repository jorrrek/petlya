// Town and gallows-hill dressing: one source for what client/src/town.js draws and what stops feet and bullets.
// world.js imports this, so nothing here may import from world.js; positions that depend on it are literal.

// ---------- what is drawn ----------

export const LANTERNS = [[-9.4, 150], [9.5, 161], [-9.4, 170], [9.5, 186], [-9.4, 188], [9.5, 198], [-9.4, 207]];
export const TROUGH = { x: 12.8, z: 204.5, w: 0.78, d: 2.4 };
export const HITCH = { x: 11, z: 209.3, half: 1.9, posts: [-1.7, 0, 1.7] };
export const WELL = { x: -13, z: 157, rot: 0.3, ring: 0.95 };
export const NOTICE = { x: 9.6, z: 179.5, rot: -0.6, half: 0.85 };
export const CAMPFIRE = { x: -11, z: 210, ring: 0.62, log: [[-1.4, -0.9], [-1.6, 0.9]] };
export const SKULL_STAKE = { x: 3.1, z: -205 };

// The broken fence around town, one entry per step of the ring:
// a post, null where it has broken away, false where the street or the road passes.
const BROKEN = new Set([0, 22, 27, 44, 46, 47, 50, 66, 69, 73, 85, 88, 90, 97, 101, 103]);
export const TOWN_FENCE = Array.from({ length: 105 }, (_, i) => {
  if (i >= 75 && i <= 81) return false;
  if (BROKEN.has(i)) return null;
  const a = (i / 104) * Math.PI * 2, r = 45 + Math.sin(a * 5) * 1.5;
  return [Math.cos(a) * r, 185 + Math.sin(a) * r];
});

const HILL = { x: 125, z: -85 };
const onHill = (a, r) => ({ x: HILL.x + Math.cos(a) * r, z: HILL.z + Math.sin(a) * r });
const gallows = (deg, r, spec) => {
  const a = (deg * Math.PI) / 180;
  return { ...onHill(a, r), rot: -a - Math.PI / 2, ...spec };
};
export const GALLOWS = [
  gallows(-128, 29, { h: 4.4, width: 3.4 }),
  gallows(-90, 30, { h: 6.4, width: 6, deck: true }),
  gallows(-52, 29, { h: 5.2, width: 3.8, broken: true, fallen: [[-0.6, 0.9], [2.5, 0.3]] }),
];
// Ring of crooked posts, open where the road climbs in.
export const HILL_POSTS = Array.from({ length: 16 }, (_, i) => i)
  .filter((i) => i !== 6)
  .map((i) => onHill((i / 16) * Math.PI * 2 + 0.12, 34));

// ---------- what is solid ----------

// Long things are boxes: a row of overlapping circles can leave a body wedged between two of them.
// `low` things stop feet but not bullets. Porch posts are left open: horses and brutes would wedge there.
export const YARD_SOLID = [];
export const YARD_BOXES = []; // same shape as BUILDINGS

/** A point given in the local frame of something standing at x, z and turned by rot. */
function turned({ x, z, rot = 0 }, [lx, lz]) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return { x: x + lx * c + lz * s, z: z - lx * s + lz * c };
}

const post = ({ x, z }, r) => YARD_SOLID.push({ x, z, r });
/** A box at a local point of `owner`, turned with it. */
const box = (owner, at, w, d, low = false) => YARD_BOXES.push({ ...turned(owner, at), w, d, rot: owner.rot ?? 0, low });

for (const [x, z] of LANTERNS) post({ x, z }, 0.1);
box(TROUGH, [0, 0], TROUGH.w, TROUGH.d);
box(HITCH, [0, 0], 0.2, HITCH.half * 2 + 0.2);
post(WELL, WELL.ring + 0.2);
box(NOTICE, [0, 0], NOTICE.half * 2 + 0.2, 0.2);
box(CAMPFIRE, [-0.42, 0], 2.5, 1.9, true); // the stones and the log beside them
post(SKULL_STAKE, 0.15);

TOWN_FENCE.forEach((b, i) => {
  const a = TOWN_FENCE[i - 1];
  if (!a || !b) return;
  const dx = b[0] - a[0], dz = b[1] - a[1];
  box({ x: a[0], z: a[1], rot: Math.atan2(-dz, dx) }, [Math.hypot(dx, dz) / 2, 0], Math.hypot(dx, dz) + 0.2, 0.2);
});

for (const g of GALLOWS) {
  const half = g.width / 2;
  if (g.deck) box(g, [0.5, 0.15], g.width + 1.3, 2.7); // planks and the steps on their right
  else {
    box(g, [-half, 0.45], 0.44, 1.34); // post and the foot of its brace
    if (g.broken) {
      box(g, [half / 2, 0.45], half + 1.2, 1.34, true); // fallen beam
      post(turned(g, [half, 0]), 0.22);
    } else box(g, [half, 0.45], 0.44, 1.34);
  }
}
for (const p of HILL_POSTS) post(p, 0.18);
