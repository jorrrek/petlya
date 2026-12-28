// What people left standing out in the county: the shape of every kind of ruin, for walls, bullets, the map and the eye.
// Local axes: +x right, +z towards the door. Metres.
const T = 0.3;
const wall = (x0, z0, x1, z1, h, t = T) => ({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: Math.max(t, Math.abs(x1 - x0)), d: Math.max(t, Math.abs(z1 - z0)), h });
const block = (x, z, w, d, h) => ({ x, z, w, d, h });

/** r: a circle that holds the whole thing. boxes: what cannot be walked through. low: bullets pass over it. */
export const RUINS = {
  // Burnt farmhouse. The door in front, a breach in the back wall: one can run through it.
  house: { r: 6, w: 9, d: 7, boxes: [wall(-4.5, 3.5, -1.1, 3.5, 2.6), wall(1.1, 3.5, 4.5, 3.5, 1.7), wall(-4.5, -3.5, -4.5, 3.5, 2.6), wall(4.5, -3.5, 4.5, 3.5, 2.2), wall(-4.5, -3.5, 0.4, -3.5, 2.6), wall(2.9, -3.5, 4.5, -3.5, 1.2), block(3.7, -1, 1.2, 1.5, 4.6)] },
  hut: { r: 3.4, w: 4.6, d: 4.2, boxes: [wall(-2.3, 2.1, -0.9, 2.1, 2.3), wall(0.9, 2.1, 2.3, 2.1, 2.3), wall(-2.3, -2.1, -2.3, 2.1, 2.3), wall(2.3, -2.1, 2.3, 2.1, 1.9), wall(-2.3, -2.1, 2.3, -2.1, 2.3)] },
  // Both gates stand open: a horse goes through at a gallop.
  barn: { r: 7.6, w: 8, d: 12, boxes: [wall(-4, 6, -1.8, 6, 4), wall(1.8, 6, 4, 6, 4), wall(-4, -6, -1.8, -6, 4), wall(1.8, -6, 4, -6, 4), wall(-4, -6, -4, 6, 3.4), wall(4, -6, 4, 6, 3.4)] },
  church: { r: 7, w: 7, d: 11, boxes: [wall(-3.5, 5.5, -1.2, 5.5, 4.4), wall(1.2, 5.5, 3.5, 5.5, 3), wall(-3.5, -5.5, -3.5, 5.5, 3.4), wall(3.5, -5.5, 3.5, -1.4, 3.4), wall(3.5, 1.6, 3.5, 5.5, 2.4), wall(-3.5, -5.5, 3.5, -5.5, 4.8)] },
  crypt: { r: 3.4, w: 3.8, d: 4.8, boxes: [block(0, 0, 3.8, 4.8, 3)] },
  mine: { r: 3.4, w: 4.4, d: 3, boxes: [block(-1.7, 0, 1, 3, 2.8), block(1.7, 0, 1, 3, 2.8), block(0, -1.1, 4.4, 0.8, 2.8)] },
  chimney: { r: 1.2, w: 1.5, d: 1.2, boxes: [block(0, 0, 1.5, 1.2, 4.8)] },
  tower: { r: 2, w: 2.6, d: 2.6, boxes: [block(-1.2, -1.2, 0.3, 0.3, 5), block(1.2, -1.2, 0.3, 0.3, 5), block(-1.2, 1.2, 0.3, 0.3, 5), block(1.2, 1.2, 0.3, 0.3, 5)] },
  windmill: { r: 1.8, w: 2.2, d: 2.2, boxes: [block(0, 0, 2.2, 2.2, 8)] },
  tent: { r: 2, w: 2.4, d: 3, boxes: [block(0, 0, 2.2, 2.8, 1.7)] },
  wagon: { r: 2.5, w: 2, d: 4.2, boxes: [block(0, 0, 2, 4.2, 2.4)] },
  well: { r: 1.1, w: 1.8, d: 1.8, boxes: [{ ...block(0, 0, 1.6, 1.6, 0.9), low: true }] },
};

/** The walls of one ruin where it stands, in the same shape as BUILDINGS. */
export function ruinBoxes({ kind, x, z, rot = 0 }) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return RUINS[kind].boxes.map((b) => ({ x: x + b.x * c + b.z * s, z: z - b.x * s + b.z * c, w: b.w, d: b.d, h: b.h, rot, low: !!b.low }));
}
