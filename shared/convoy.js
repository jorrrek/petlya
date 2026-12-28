// The guarded wagon: where it goes and what stands round it. The server drives it, every client works out the same
// place from the distance it has covered, so only that number has to travel.
import { clamp } from './world.js';

/** Along the roads, away from the town and from the Hangman's hill. */
const X = [[-14, 37.7], [-5, 37.3], [-2.6, 29]], WEST = [[-152, 13], [-120, 18], [-60, 30]], NORTH = [[-20, -60], [-8, -140]], SOUTH = [[4, 104], [1.5, 60], [-0.6, 46]];
export const ROUTES = [
  { name: 'с запада на север', points: [...WEST, ...X, ...NORTH] },
  { name: 'с севера на запад', points: [...NORTH].reverse().concat([...X].reverse(), [...WEST].reverse()) },
  { name: 'от города на север', points: [...SOUTH, [-1.6, 32], ...NORTH] },
  { name: 'от города на запад', points: [...SOUTH, [-4, 39.5], [-14, 37.7], ...[...WEST].reverse()] },
];
export const CONVOY = {
  speed: 2.4, // m/s
  reach: 3.6, // how close one stands to open the load
  first: 75, rest: [260, 380], // seconds with people about before the first one, and between two
  open: 120, // seconds the load can be taken after the guard has fallen
  lure: 30, // it stops while anybody of the guard is fighting this close
};
/** Two on horseback and two on foot. Offsets from the wagon: ahead, to the left. */
export const GUARD = [
  { kind: 'rider', ahead: 9.5, left: 1.2 },
  { kind: 'raider', ahead: -7, left: -1 },
  { kind: 'gunman', ahead: 0.6, left: 2.6 },
  { kind: 'cutter', ahead: -0.6, left: -2.6 },
];

for (const r of ROUTES) {
  r.ends = [0];
  for (let i = 1; i < r.points.length; i++) r.ends.push(r.ends[i - 1] + Math.hypot(r.points[i][0] - r.points[i - 1][0], r.points[i][1] - r.points[i - 1][1]));
  r.length = r.ends.at(-1);
}
function along(r, s) {
  const at = clamp(s, 0, r.length);
  let i = 1;
  while (i < r.ends.length - 1 && r.ends[i] < at) i++;
  const [ax, az] = r.points[i - 1], [bx, bz] = r.points[i], k = (at - r.ends[i - 1]) / (r.ends[i] - r.ends[i - 1]);
  return { x: ax + (bx - ax) * k, z: az + (bz - az) * k };
}
/** The wagon after `s` metres of the way: { x, z, face }. Bends are rounded by looking both ways. */
export function wagonAt(route, s) {
  const r = ROUTES[route], a = along(r, s - 3), b = along(r, s + 3), p = along(r, s);
  return { x: (a.x + b.x + 2 * p.x) / 4, z: (a.z + b.z + 2 * p.z) / 4, face: Math.atan2(b.x - a.x, b.z - a.z) };
}
export const placeBy = (w, ahead, left) => ({ x: w.x + Math.sin(w.face) * ahead + Math.cos(w.face) * left, z: w.z + Math.cos(w.face) * ahead - Math.sin(w.face) * left });

/** What one cannot walk through: the bed in two circles, and the horse in front while it is still there. */
export function wagonBlocks(w, horse = true) {
  const at = (ahead, r) => ({ ...placeBy(w, ahead, 0), r });
  return [at(1, 1.15), at(-1.1, 1.15), ...(horse ? [at(HARNESS, 0.8)] : [])];
}
export const HARNESS = 4.3; // metres from the middle of the wagon to the horse that pulls it
