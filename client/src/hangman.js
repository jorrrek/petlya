// The Hangman: a seven metre orc who carries a gallows. Only his body lives here; the fight decides what he does.
// He is posed by hand: one flat array of numbers says where hips, chest, hands, feet and axe are, and two-bone
// reaching turns that into bones. Feet are planted in the world, so he never skates.
import * as THREE from 'three';
import { MOVES, BODY_MOVES } from '../../shared/moves.js';
import { clamp, smooth } from '../../shared/world.js';
import { Person } from './actors.js';
import { noir } from './look.js';

const HEIGHT = 7;
const V3 = THREE.Vector3, Qt = THREE.Quaternion, M4 = THREE.Matrix4;
const TAU = Math.PI * 2;
const lerp = (a, b, k) => a + (b - a) * k;
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

// Scratch objects. Nothing below allocates once a frame has started.
const A = new V3(), B = new V3(), C = new V3(), D = new V3(), E = new V3(), F = new V3(), G = new V3(), H = new V3();
const Q = new Qt(), Q2 = new Qt(), Q3 = new Qt(), Q4 = new Qt(), M = new M4(), M2 = new M4(), EU = new THREE.Euler();
const UP = new V3(0, 1, 0), ONE = new V3(1, 1, 1), X = new V3(1, 0, 0);

/** Orientation whose x goes along `dir` and whose y leans towards `side`. */
function basis(dir, side, out) {
  const x = E.copy(dir).normalize(), y = F.copy(side).addScaledVector(x, -side.dot(x));
  if (y.lengthSq() < 1e-6) y.set(0, 0, 1).addScaledVector(x, -x.z);
  y.normalize();
  return out.setFromRotationMatrix(M.makeBasis(x, y, G.crossVectors(x, y)));
}
/** Orientation of a weapon: y along the haft, z towards the edge. */
function haftQ(dir, edge, out) {
  const y = E.copy(dir).normalize(), z = F.copy(edge).addScaledVector(y, -edge.dot(y));
  if (z.lengthSq() < 1e-6) z.set(1, 0, 0).addScaledVector(y, -y.x);
  z.normalize();
  return out.setFromRotationMatrix(M.makeBasis(G.crossVectors(y, z), y, z));
}

// ---------- poses ----------

const PEL = 0, HIP = 3, CH = 6, HD = 9, RH = 11, AD = 14, AE = 17, LH = 20, TWO = 23, RP = 24, LP = 27, FR = 30, FL = 33, SPIN = 36, LIE = 37, PR = 38, PL = 39, SHR = 40, SIZE = 41;
const FIELDS = { pel: PEL, hip: HIP, chest: CH, head: HD, rh: RH, ad: AD, ae: AE, lh: LH, two: TWO, rp: RP, lp: LP, fr: FR, fl: FL, spin: SPIN, lie: LIE, pr: PR, pl: PL, shr: SHR };

const IDLE = make({
  pel: [0, 3.05, 0], hip: [0.05, 0, 0], chest: [0.3, 0, 0], head: [0.02, 0],
  rh: [-1.85, 2.95, 0.75], ad: [-0.08, -0.93, 0.36], ae: [0, 0.36, 0.93], lh: [1.8, 2.65, 0.45],
  rp: [-0.7, 0, -1], lp: [0.7, 0, -1],
});
function make(spec, from) {
  const p = new Float32Array(from ?? SIZE);
  for (const [name, v] of Object.entries(spec)) {
    const at = FIELDS[name];
    if (Array.isArray(v)) p.set(v, at); else p[at] = v;
  }
  return p;
}
const pose = (spec, from = IDLE) => make(spec, from);
/** The same pose struck with the other hand, for when the axe arm is gone. */
function mirrored(p) {
  const m = new Float32Array(p);
  for (const [a, b] of [[RH, LH], [RP, LP], [FR, FL]]) for (let i = 0; i < 3; i++) {
    m[a + i] = p[b + i] * (i ? 1 : -1);
    m[b + i] = p[a + i] * (i ? 1 : -1);
  }
  for (const i of [PEL, HIP + 1, HIP + 2, CH + 1, CH + 2, HD + 1, SPIN]) m[i] = -p[i];
  m[AD] = -p[AD]; m[AE] = -p[AE];
  m[PR] = p[PL]; m[PL] = p[PR];
  return m;
}

// Wind, the middle of the cut, its end. Which side and how high must be plain from the outline alone.
const STRIKES = {};
{
  const highR = pose({ pel: [-0.25, 3.15, -0.3], chest: [-0.22, -0.45, 0.12], head: [0.12, 0.3], rh: [-2.3, 6.5, -0.1], ad: [-0.45, 0.88, -0.2], ae: [0, 0.2, 1], lh: [2.3, 4.2, 1.3], rp: [-1, -0.2, 0.2], shr: 0.35 });
  const overR = pose({ pel: [0, 3.0, 0.3], chest: [0.3, -0.1, 0], rh: [-1.7, 5.4, 2.0], ad: [-0.15, 0.45, 0.89], ae: [0, -0.89, 0.45], lh: [2.2, 3.6, 0.6], rp: [-1, -0.3, 0], shr: 0.15 });
  const downR = pose({ pel: [-0.1, 2.45, 0.7], hip: [0.2, 0, 0], chest: [0.75, 0.2, 0], head: [-0.4, 0], rh: [-1.0, 2.2, 2.55], ad: [0.02, -0.72, 0.7], ae: [0.6, -0.55, -0.58], lh: [2.0, 2.8, -0.5], rp: [-1, 0.4, -0.3], fl: [0, 0, 0.7] });
  STRIKES.chop = [highR, overR, downR];
  const highB = pose({ pel: [0, 3.25, -0.45], chest: [-0.38, 0, 0], head: [0.25, 0], rh: [-1.7, 6.9, 0.4], ad: [-0.6, 0.8, -0.05], ae: [0, 0.15, 1], two: 1, rp: [-1, 0, 0.3], lp: [1, 0, 0.3], shr: 0.6, pr: 0.25, pl: 0.25 });
  const overB = pose({ pel: [0, 3.0, 0.3], chest: [0.3, 0, 0], rh: [-0.8, 5.6, 2.2], ad: [-0.05, 0.5, 0.87], ae: [0, -0.87, 0.5], two: 1, rp: [-1, -0.3, 0], lp: [1, -0.3, 0], shr: 0.25 });
  const downB = pose({ pel: [0, 2.05, 1.05], hip: [0.3, 0, 0], chest: [0.95, 0, 0], head: [-0.65, 0], rh: [-0.35, 1.6, 3.3], ad: [0, -0.52, 0.85], ae: [0.6, -0.68, -0.42], two: 1, rp: [-1, 0.2, -0.3], lp: [1, 0.2, -0.3], fl: [0, 0, 0.9] });
  STRIKES.slam = [highB, overB, downB];
  // From low on the right, rising to high on the left.
  STRIKES.slashUp = [
    pose({ pel: [-0.6, 2.5, -0.1], hip: [0.1, -0.35, 0], chest: [0.5, -0.75, -0.2], head: [-0.2, 0.7], rh: [-2.4, 2.5, -1.0], ad: [-0.5, -0.35, -0.8], ae: [0.3, 0.9, -0.2], lh: [1.0, 3.6, 2.0] }),
    pose({ pel: [0, 2.75, 0.4], chest: [0.4, 0, 0], head: [-0.2, 0], rh: [-0.9, 3.0, 2.4], ad: [0.05, -0.15, 1], ae: [0.6, 0.8, 0], lh: [2.3, 3.6, 0.6] }),
    pose({ pel: [0.5, 3.15, 0.4], hip: [0, 0.3, 0], chest: [0.05, 0.65, 0.2], head: [0, -0.5], rh: [0.5, 5.9, 1.7], ad: [0.55, 0.78, 0.2], ae: [0.6, 0, -0.8], lh: [2.4, 3.2, -0.8], shr: 0.2, fr: [0, 0, 0.5] }),
  ];
  // Backhand: wound across to the left, cut level to the right.
  const windL = pose({ pel: [0.55, 2.85, 0], hip: [0, 0.4, 0], chest: [0.3, 0.85, 0.12], head: [-0.05, -0.8], rh: [0.55, 4.7, 1.35], ad: [0.85, 0.3, -0.42], ae: [0.4, 0, 0.9], lh: [2.0, 3.0, -1.0], rp: [-0.3, -1, 0.3] });
  // The cut itself goes down to the height of a man: he mows.
  const midH = pose({ pel: [0, 2.45, 0.5], hip: [0.15, 0, 0], chest: [0.65, 0, 0], head: [-0.4, 0], rh: [-0.9, 2.5, 2.55], ad: [-0.05, -0.5, 0.86], ae: [-1, 0, 0], lh: [2.3, 3.0, 0] });
  const endR = pose({ pel: [-0.5, 2.55, 0.3], hip: [0.1, -0.35, 0], chest: [0.5, -0.85, -0.1], head: [-0.2, 0.7], rh: [-2.75, 2.9, 0.4], ad: [-0.85, -0.38, -0.36], ae: [-0.4, 0, 0.92], lh: [1.2, 3.8, 1.5], rp: [-0.4, -1, -0.3] });
  STRIKES.wideLeft = STRIKES.slashBack = [windL, midH, endR];
  STRIKES.wideRight = [
    pose({ pel: [-0.55, 2.75, -0.2], hip: [0, -0.4, 0], chest: [0.18, -0.95, -0.1], head: [0, 0.9], rh: [-2.85, 4.9, -0.5], ad: [-0.8, 0.2, -0.57], ae: [-0.57, 0, 0.8], lh: [0.8, 4.2, 2.2], rp: [-0.4, -1, -0.3] }),
    pose({ ae: [1, 0, 0] }, midH),
    pose({ pel: [0.55, 2.5, 0.4], hip: [0.1, 0.35, 0], chest: [0.6, 0.8, 0.15], head: [-0.25, -0.6], rh: [0.8, 2.85, 1.6], ad: [0.82, -0.4, 0.4], ae: [0.42, 0, -0.9], lh: [2.4, 3.3, -1.0], rp: [-0.3, -1, 0.2], fr: [0, 0, 0.5] }),
  ];
  // A lunge with the head of the axe first.
  STRIKES.stab = STRIKES.dashCut = [
    pose({ pel: [-0.2, 2.7, -0.75], hip: [0, -0.4, 0], chest: [0.3, -0.7, 0], head: [-0.1, 0.6], rh: [-2.0, 3.8, -1.3], ad: [0.1, -0.05, 1], ae: [0, -1, 0], lh: [1.1, 4.2, 2.3] }),
    pose({ pel: [0, 2.6, 0.5], chest: [0.45, -0.1, 0], head: [-0.2, 0], rh: [-1.3, 3.6, 1.6], ad: [0.08, -0.12, 1], ae: [0, -1, 0], lh: [2.0, 3.4, 0.4] }),
    pose({ pel: [0.1, 2.4, 1.3], hip: [0.15, 0.3, 0], chest: [0.6, 0.5, 0], head: [-0.35, -0.3], rh: [-0.6, 2.9, 3.0], ad: [0.03, -0.27, 0.96], ae: [0, -0.96, -0.27], lh: [2.3, 3.0, -1.2], fl: [0, 0, 1.3] }),
  ];
  // The free hand comes down like a claw.
  STRIKES.scratch = STRIKES.swipe = [
    pose({ pel: [0.25, 3.1, -0.3], chest: [-0.15, 0.55, -0.15], head: [0.1, -0.4], lh: [3.1, 6.3, 0.2], lp: [1, -0.2, 0.2], shr: 0.3 }),
    pose({ pel: [0, 2.9, 0.4], chest: [0.3, 0, 0], lh: [1.5, 5.0, 2.3], lp: [1, -0.2, 0] }),
    pose({ pel: [-0.2, 2.45, 0.7], chest: [0.75, -0.5, 0], head: [-0.4, 0.3], lh: [-0.2, 2.1, 2.6], lp: [1, 0.3, -0.3], fr: [0, 0, 0.5] }),
  ];
  STRIKES.punch = [
    pose({ pel: [0.3, 2.85, -0.45], hip: [0, 0.45, 0], chest: [0.2, 0.75, 0], head: [0, -0.65], lh: [3.1, 4.7, -0.8], lp: [1, -0.4, -0.3] }),
    pose({ pel: [0, 2.6, 0.5], chest: [0.5, 0, 0], head: [-0.3, 0], lh: [1.5, 3.5, 1.9], lp: [1, -0.2, -0.2] }),
    pose({ pel: [-0.2, 2.2, 1.1], hip: [0.25, -0.35, 0], chest: [0.85, -0.6, 0], head: [-0.6, 0.5], lh: [0.2, 1.5, 3.4], lp: [1, 0.2, -0.2], rh: [-2.4, 3.1, -0.8], fr: [0, 0, 0.6] }),
  ];
}
const SPECIAL = {
  // Behind him without looking: the axe goes round his right side, low, as far as his spine lets it.
  backhand: [
    pose({ pel: [0.3, 2.75, 0.3], hip: [0, 0.3, 0], chest: [0.35, 0.8, 0], head: [-0.1, -1.0], rh: [0.3, 3.9, 2.1], ad: [0.7, -0.1, 0.7], ae: [-0.7, 0, 0.7], lh: [1.9, 3.7, 0.6] }),
    pose({ pel: [-0.3, 2.5, -0.1], hip: [0.05, -0.5, 0], chest: [0.5, -0.8, 0], head: [0, 0.9], spin: -0.35, rh: [-2.6, 2.7, 0.2], ad: [-0.9, -0.42, 0.1], ae: [0, 0, -1] }),
    pose({ pel: [-0.45, 2.45, -0.4], hip: [0, -0.6, 0], chest: [0.42, -1.15, -0.15], head: [0, 1.1], spin: -0.95, rh: [-2.3, 2.6, -0.9], ad: [-0.7, -0.45, -0.6], ae: [0.6, 0, -0.7], lh: [0.7, 4.0, 1.8] }),
  ],
  kick: [
    pose({ pel: [0.55, 3.0, -0.35], hip: [-0.1, -0.25, 0.1], chest: [0.1, 0.2, 0.1], head: [0.3, 0], rh: [-2.7, 3.6, 0.4], lh: [2.7, 4.0, 0.6], fr: [-0.1, 1.5, -1.1], pr: 0.6 }),
    pose({ pel: [0.4, 2.9, -0.2], chest: [-0.05, 0, 0], rh: [-2.7, 3.4, 0], lh: [2.6, 3.8, 0.5], fr: [0.2, 1.0, 1.2] }),
    pose({ pel: [0.25, 2.8, 0.15], hip: [-0.2, 0.25, 0], chest: [-0.22, -0.2, 0], head: [0.4, 0], rh: [-2.8, 3.1, -0.6], lh: [2.5, 3.6, 1.0], fr: [0.55, 1.0, 2.7], pr: -0.5 }),
  ],
  // Backwards, like a mule.
  heel: [
    pose({ pel: [0.5, 3.0, 0], hip: [0.05, 0, 0.1], chest: [0.3, -0.5, 0.1], head: [0, 1.0], rh: [-2.4, 3.4, 0.9], lh: [2.4, 3.6, 0.9], fr: [0, 1.6, 1.1], pr: -0.3 }),
    pose({ pel: [0.35, 2.85, 0.2], chest: [0.6, -0.3, 0], head: [-0.2, 0.9], fr: [0.1, 1.0, -0.9] }),
    pose({ pel: [0.2, 2.7, 0.6], hip: [0.3, 0, 0], chest: [0.85, -0.3, 0], head: [-0.4, 0.9], rh: [-2.4, 2.6, 1.6], lh: [2.4, 2.8, 1.6], fr: [0.3, 0.95, -2.6], pr: 0.8 }),
  ],
  stomp: [
    pose({ pel: [0.7, 3.2, -0.2], hip: [-0.15, 0, 0.12], chest: [-0.05, 0.15, 0.1], head: [0.35, 0], rh: [-2.8, 4.2, 0.2], ad: [-0.5, -0.8, 0.2], lh: [2.8, 4.4, 0.3], fr: [-1.15, 2.9, 0.7], pr: -0.35 }),
    pose({ pel: [0.3, 3.0, 0.3], chest: [0.2, 0, 0], rh: [-2.6, 3.8, 0.5], lh: [2.6, 4.0, 0.3], fr: [0, 1.5, 1.6] }),
    pose({ pel: [-0.45, 2.35, 0.75], hip: [0.15, 0, -0.05], chest: [0.65, -0.1, 0], head: [-0.25, 0], rh: [-2.3, 2.7, 1.2], lh: [2.3, 2.6, 0.8], fr: [0, 0, 1.3] }),
  ],
  sweep: [
    pose({ pel: [-0.45, 2.25, -0.2], hip: [0.2, -0.35, 0], chest: [0.55, -0.85, -0.15], head: [-0.35, 0.9], spin: -0.55, rh: [-2.3, 2.9, -0.9], ad: [-0.68, -0.38, -0.63], ae: [-0.63, 0, 0.68], two: 1, rp: [-1, -0.3, -0.5], lp: [0.3, -1, 0.2], fr: [-0.4, 0, -0.5], fl: [0.3, 0, 0.3] }),
    pose({ pel: [0, 2.3, 0.2], chest: [0.55, -0.2, 0], head: [-0.35, 0.3], spin: 1.9, rh: [-1.7, 2.8, 1.8], ad: [-0.45, -0.52, 0.72], ae: [1, 0, 0.3], two: 1, rp: [-1, -0.3, 0], lp: [0.3, -1, 0], fr: [-0.4, 0, 0], fl: [0.3, 0, 0] }),
    pose({ pel: [0.2, 2.35, 0.2], chest: [0.5, 0.45, 0.1], head: [-0.3, -0.4], spin: 4.7, rh: [-0.5, 3.0, 2.2], ad: [0.35, -0.45, 0.82], ae: [1, 0, -0.4], two: 1, rp: [-1, -0.3, 0], lp: [0.5, -1, 0] }),
  ],
  grab: [
    pose({ pel: [0.35, 3.1, -0.5], hip: [0, 0.35, 0], chest: [-0.1, 0.75, -0.2], head: [0.05, -0.6], lh: [2.7, 5.2, -1.3], lp: [1, -0.3, -0.2], rh: [-1.6, 3.4, 1.4], shr: 0.2 }),
    pose({ pel: [0, 2.6, 0.4], chest: [0.55, 0, 0], head: [-0.25, 0], lh: [2.0, 2.8, 2.0], lp: [1, 0.3, -0.3], fl: [0, 0, 0.8] }),
    pose({ pel: [-0.1, 1.95, 1.0], hip: [0.3, -0.25, 0], chest: [0.85, -0.45, 0], head: [-0.7, 0.3], lh: [0.5, 1.15, 3.5], lp: [1, 0.5, -0.3], rh: [-2.4, 2.6, -0.6], ad: [-0.3, -0.75, -0.6], fl: [0, 0, 1.4] }),
  ],
  overhead: STRIKES.slam,
  // The post is twice as long as the axe, so it comes down flatter.
  clubSlam: [STRIKES.slam[0], STRIKES.slam[1], pose({ ad: [0, -0.24, 0.97], ae: [0, -0.97, -0.24] }, STRIKES.slam[2])],
  clubPoke: STRIKES.stab,
  chopR: STRIKES.wideRight,
  chopL: STRIKES.wideLeft,
  punch: STRIKES.punch,
};
const TURNS = new Set(['sweep', 'clubSweep']);
const REEL = pose({ pel: [0.2, 2.75, -0.75], hip: [-0.15, 0.2, 0.1], chest: [-0.35, 0.35, 0.18], head: [-0.35, -0.3], rh: [-3.0, 4.1, 0.3], ad: [-0.6, -0.75, -0.2], lh: [2.9, 4.5, -0.2], fr: [0, 0, -0.9] });
const HUNCH = pose({ pel: [-0.15, 2.3, -0.35], hip: [0.15, 0, -0.08], chest: [0.85, -0.15, -0.12], head: [0.2, 0.2], rh: [-1.7, 2.7, 1.7], ad: [0, -1, 0.12], lh: [1.2, 2.0, 1.4], fr: [0, 0, -0.5] });
const KNEEL = pose({ pel: [0, 1.55, -0.25], hip: [0.25, 0, 0], chest: [1.18, -0.1, 0], head: [-0.1, 0], rh: [-1.35, 2.75, 1.95], ad: [-0.02, -1, 0.08], ae: [0, 0, 1], lh: [1.0, 1.7, 1.45], lp: [1, 0.4, -0.3], rp: [-1, 0, -0.4], fr: [0.1, 0.05, -1.75], fl: [0.1, 0, 1.15], pr: 1.2 });
const SPINNING = pose({ chest: [-0.02, 0.1, -0.05], head: [-0.1, 0], lh: [1.5, 7.0, 0.7], lp: [1, -0.1, 0.1], shr: 0.45 });
const FLUNG = pose({ pel: [0.15, 2.7, 0.55], hip: [0.1, -0.3, 0], chest: [0.45, -0.5, 0], head: [-0.2, 0.4], lh: [0.6, 4.7, 2.9], lp: [1, -0.5, 0], fl: [0, 0, 0.8] });
const DEAD = pose({ pel: [0, 3.0, 0], chest: [0.15, 0.1, 0], head: [-0.3, 0.6], lie: -1, rh: [-2.2, 4.6, 0.3], ad: [-0.4, 0.9, 0], lh: [2.4, 3.2, 0.2], pr: 0.9, pl: 0.9 });
const FLAT = pose({ pel: [0, 3.0, 0], chest: [-0.05, 0.1, 0], head: [0.35, 0.3], lie: 1, rh: [-3.3, 4.4, -0.3], ad: [-0.95, 0.3, -0.1], lh: [3.3, 4.8, -0.2], fr: [-0.3, 0.3, 0.3], fl: [0.35, 0, -0.2] });

const out2 = (x) => 1 - (1 - x) ** 2.4;
const in2 = (x) => x ** 2.2;
const both = (x) => x * x * (3 - 2 * x);
const linear = (x) => x;

// ---------- hand made geometry, all moving pieces in one mesh ----------

/** Triangles with colour and board coordinates, gathered piece by piece. */
class Soup {
  constructor() { this.pos = []; this.col = []; this.uv = []; }
  tri(a, b, c, color, uv) {
    for (const [i, p] of [a, b, c].entries()) {
      this.pos.push(p.x, p.y, p.z);
      this.col.push(color.r, color.g, color.b);
      this.uv.push(...(uv ? uv[i] : [0.37, 0.41]));
    }
  }
  quad(a, b, c, d, color, uv) {
    this.tri(a, b, c, color, uv && [uv[0], uv[1], uv[2]]);
    this.tri(a, c, d, color, uv && [uv[0], uv[2], uv[3]]);
  }
  /** A box between two points, w by d thick. rough: ragged far end. wood: board texture along it. */
  beam(p0, p1, w, d, color, { wood = false, rough = 0 } = {}) {
    const dir = p1.clone().sub(p0), len = dir.length();
    dir.normalize();
    const side = new V3().crossVectors(dir, Math.abs(dir.y) > 0.9 ? X : UP).normalize(), lift = new V3().crossVectors(side, dir);
    const corner = (p, i, along = 0) => p.clone().addScaledVector(side, (i === 1 || i === 2 ? 0.5 : -0.5) * w).addScaledVector(lift, (i >= 2 ? 0.5 : -0.5) * d).addScaledVector(dir, along);
    const lo = [0, 1, 2, 3].map((i) => corner(p0, i)), hi = [0, 1, 2, 3].map((i) => corner(p1, i, rough * Math.sin(i * 2.7 + len * 5)));
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4, u = i * 0.19 + len * 0.13, shade = color.clone().multiplyScalar(0.88 + 0.12 * (i % 3));
      this.quad(lo[i], lo[j], hi[j], hi[i], shade, wood ? [[0, u], [0, u + 0.12], [len / 3.25, u + 0.12], [len / 3.25, u]] : null);
    }
    this.quad(lo[3], lo[2], lo[1], lo[0], color.clone().multiplyScalar(0.7));
    const cap = color.clone().multiplyScalar(wood ? 1.45 : 0.9);
    if (rough) {
      const point = p1.clone().addScaledVector(dir, rough * 1.6).addScaledVector(side, w * 0.2);
      for (let i = 0; i < 4; i++) this.tri(hi[i], hi[(i + 1) % 4], point, cap);
    } else this.quad(hi[0], hi[1], hi[2], hi[3], cap);
  }
  /** A ring of square section around `c`, its axis along `n`. */
  ring(c, n, r, thick, color, sides = 8, gap = 0) {
    const axis = n.clone().normalize(), u = new V3().crossVectors(axis, Math.abs(axis.y) > 0.9 ? X : UP).normalize(), v = new V3().crossVectors(axis, u);
    const at = (i) => c.clone().addScaledVector(u, Math.cos((i / sides) * TAU) * r).addScaledVector(v, Math.sin((i / sides) * TAU) * r);
    for (let i = 0; i < sides - gap; i++) this.beam(at(i), at(i + 1), thick, thick, color);
  }
}

/** Pieces with their own matrices, written into one buffer every frame. */
class Props {
  constructor(material) {
    this.soup = new Soup();
    this.pieces = [];
    this.material = material;
  }
  /** build(soup) adds the piece's triangles, around its own origin. */
  piece(build) {
    const start = this.soup.pos.length / 3;
    build(this.soup);
    const piece = { start, count: this.soup.pos.length / 3 - start, m: new M4(), on: true, dirty: true };
    this.pieces.push(piece);
    return piece;
  }
  bake() {
    this.local = new Float32Array(this.soup.pos);
    const g = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(this.local.length), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.position);
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.soup.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.soup.uv, 2));
    g.computeVertexNormals();
    this.soup = null;
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    return this.mesh;
  }
  write() {
    const to = this.position.array, from = this.local;
    for (const p of this.pieces) {
      if (!p.on && !p.dirty) continue;
      p.dirty = p.on;
      const e = p.m.elements;
      for (let i = p.start * 3, end = (p.start + p.count) * 3; i < end; i += 3) {
        if (!p.on) { to[i] = to[i + 1] = to[i + 2] = 0; continue; }
        const x = from[i], y = from[i + 1], z = from[i + 2];
        to[i] = e[0] * x + e[4] * y + e[8] * z + e[12];
        to[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
        to[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      }
    }
    this.position.needsUpdate = true;
  }
}

const tone = (hex, k = 1) => new THREE.Color(hex).multiplyScalar(k);
const WOOD = tone(0xaea191, 1.75), WOOD_DARK = tone(0x776a5d, 1.7), IRON = tone(0x4a4849, 1.5), RUST = tone(0x5a463a, 1.6), LEATHER = tone(0x4a3a2c, 1.5), HEMP = tone(0x9c8a66, 1.6);
const WRAP = tone(0x9a8f78, 1.8), GORE = tone(0x4e120d, 2), HOOD = tone(0x8a7f66, 1.5);
const v = (x, y, z) => new V3(x, y, z);

/** The executioner's axe: grip at the origin, haft along +y, edge towards +z. Nicked, dark, no spikes. */
function axeGeometry() {
  const s = new Soup(), steel = tone(0x8d9093, 1), iron = tone(0x33343a), dark = tone(0x222227), haft = tone(0x4a3624), wrap = tone(0x2e2018), stain = tone(0x3b1410);
  s.beam(v(0, -0.65, 0), v(0, 3.25, 0), 0.2, 0.24, haft);
  s.beam(v(0, -0.82, 0), v(0, -0.62, 0), 0.32, 0.34, iron);
  for (const y of [-0.3, -0.12, 0.06, 0.24, 1.1, 1.24]) s.beam(v(0, y, 0), v(0, y + 0.13, 0), 0.25, 0.29, wrap);
  for (const y of [1.95, 3.0]) s.beam(v(0, y, 0), v(0, y + 0.2, 0), 0.34, 0.4, iron);
  // The bit: stations from the lower horn to the upper one. [y at the haft, y at the edge, z at the edge]
  const rows = [[2.15, 1.45, 0.72], [2.22, 1.62, 1.18], [2.34, 1.95, 1.46], [2.42, 2.1, 1.3], [2.5, 2.25, 1.56], [2.62, 2.7, 1.66], [2.75, 3.1, 1.55], [2.8, 3.25, 1.33], [2.88, 3.42, 1.42], [3.0, 3.72, 0.98], [3.1, 3.9, 0.62]];
  const at = ([a, b, z], f, x) => v(x, lerp(a, b, f), lerp(0.14, z, f));
  for (let i = 0; i + 1 < rows.length; i++) {
    const p = rows[i], q = rows[i + 1];
    for (const side of [1, -1]) {
      const flip = (a, b, c, d, col) => (side > 0 ? s.quad(a, b, c, d, col) : s.quad(d, c, b, a, col));
      flip(at(p, 0, 0.11 * side), at(q, 0, 0.11 * side), at(q, 0.72, 0.06 * side), at(p, 0.72, 0.06 * side), i % 3 === 1 ? dark : iron);
      flip(at(p, 0.72, 0.06 * side), at(q, 0.72, 0.06 * side), at(q, 1, 0), at(p, 1, 0), i === 4 || i === 7 ? stain : steel.clone().multiplyScalar(i % 2 ? 0.75 : 1));
    }
  }
  for (const r of [rows[0], rows[rows.length - 1]]) s.quad(at(r, 0, 0.11), at(r, 0.72, 0.06), at(r, 0.72, -0.06), at(r, 0, -0.11), dark);
  // The blunt poll behind.
  s.beam(v(0, 2.62, -0.1), v(0, 2.62, -0.52), 0.24, 0.62, iron);
  s.beam(v(0, 2.62, -0.5), v(0, 2.62, -0.62), 0.3, 0.72, dark);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(s.pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(s.col, 3));
  g.computeVertexNormals();
  return g;
}

// ---------- the rope ----------

const LINKS = 18, ROUND = 5, LOOP = 16, THICK = 0.085;

class Rope {
  constructor(boss) {
    this.boss = boss;
    this.p = Array.from({ length: LINKS }, () => new V3());
    this.was = Array.from({ length: LINKS }, () => new V3());
    this.point = new V3(); // the middle of the noose
    this.state = 'hang';
    this.t = 0;
    this.length = 3.9;
    this.radius = 0.45;
    this.phase = 0;
    this.k = 0;
    this.from = new V3();
    this.goal = new V3();
    this.normal = new V3(0, 0, 1);
    this.fresh = true;

    const quads = (LINKS - 1) * ROUND + LOOP * ROUND + 3 * ROUND;
    const g = new THREE.BufferGeometry(), count = (LINKS + LOOP + 1 + 4) * ROUND, index = [], color = new Float32Array(count * 3);
    this.position = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    let ring = 0;
    const strip = (n) => {
      for (let i = 0; i + 1 < n; i++) for (let j = 0; j < ROUND; j++) {
        const a = (ring + i) * ROUND + j, b = (ring + i) * ROUND + ((j + 1) % ROUND);
        index.push(a, b, a + ROUND, b, b + ROUND, a + ROUND);
      }
      for (let i = 0; i < n; i++) for (let j = 0; j < ROUND; j++) color.set([(i % 2 ? 0.66 : 0.82), (i % 2 ? 0.58 : 0.72), (i % 2 ? 0.42 : 0.52)], ((ring + i) * ROUND + j) * 3);
      ring += n;
    };
    strip(LINKS); strip(LOOP + 1); strip(4);
    this.index = new THREE.Uint16BufferAttribute(index, 1);
    g.setIndex(this.index);
    g.setAttribute('position', this.position);
    g.setAttribute('color', new THREE.BufferAttribute(color, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3).fill(0.57), 3));
    this.quads = quads;
    // Pale hemp that keeps a little light of its own, so the noose reads at night.
    this.material = noir({ emissive: 0x1d1912 }, { rim: 1 });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
  }

  set(state) { this.state = state; this.t = 0; this.from.copy(this.point); }
  hang() { if (this.state !== 'hang') this.set('hang'); }
  spin(k) { if (this.state !== 'spin') this.set('spin'); this.k = clamp(k, 0, 1); }
  throw(at, time) { this.set('throw'); this.goal.set(at.x, at.y, at.z); this.time = Math.max(0.05, time); this.boss.flung(this.time); }
  miss() { this.set('miss'); this.drop = false; }
  catch(getPoint) { this.set('catch'); this.getPoint = getPoint; }
  lift(getPoint, time) {
    this.set('lift');
    this.getPoint = getPoint;
    this.time = Math.max(0.05, time);
    const at = getPoint();
    this.from.set(at.x, at.y + 1.45, at.z);
  }
  cut() { this.set('cut'); const m = LINKS >> 1; for (let i = 0; i < LINKS; i++) { const k = 1 - Math.abs(i - m + 0.5) / m; this.was[i].x -= (i < m ? -0.3 : 0.3) * k * k; this.was[i].y -= 0.22 * k * k; } }

  update(dt) {
    const b = this.boss, p = this.p, was = this.was, t = (this.t += dt);
    const beam = b.beamPoint(A), inHand = !['hang', 'lift', 'cut'].includes(this.state) || !b.hasBeam;
    const anchor = inHand ? b.handPoint(B) : B.copy(beam);
    const ground = b.ground;
    let pinEnd = false, total = this.length, loop = 0.45, broken = 0;
    if (this.fresh) { this.fresh = false; for (let i = 0; i < LINKS; i++) { p[i].copy(anchor); p[i].y -= (i / (LINKS - 1)) * total; was[i].copy(p[i]); } }
    const end = p[LINKS - 1];
    C.set(0, 0, 1);
    if (this.state === 'spin') {
      // The noose circles flat above his head; the rope climbs from the fist and trails behind it.
      const k = this.k, r = 1.5 + 0.9 * k, speed = 3.6 + 5.4 * k;
      this.phase += speed * dt;
      const up = smooth(0, 0.35, t), hub = D.setFromMatrixPosition(b.bones.Head.matrixWorld);
      hub.y += 2.7;
      hub.z += 0.4;
      for (let i = 1; i < LINKS; i++) {
        const f = i / (LINKS - 1), a = this.phase - (1 - f) * 3.2, out = r * smooth(0.2, 1, f);
        E.lerpVectors(anchor, hub, smooth(0, 0.5, f));
        E.x += Math.cos(a) * out;
        E.z += Math.sin(a) * out;
        p[i].lerp(E, up < 1 ? 0.08 + up * up * 0.92 : 1);
        was[i].copy(p[i]);
      }
      C.set(0, 1, 0);
      total = 0;
    } else if (this.state === 'throw' || this.state === 'catch' && t < 0) {
      const k = Math.min(1, t / this.time), e = 1 - (1 - k) ** 1.5;
      end.lerpVectors(this.from, this.goal, e);
      end.y += Math.sin(e * Math.PI) * 1.1 * (1 - e * 0.5);
      pinEnd = true;
      total = anchor.distanceTo(end) * (1.02 + 0.12 * (1 - k));
      C.set(0, 0.85, 0.5);
    } else if (this.state === 'miss') {
      // Falls where it was thrown, lies a moment, and is hauled back over the ground.
      const floor = ground(end.x, end.z) + THICK;
      if (t > 0.5) {
        D.set(anchor.x - end.x, 0, anchor.z - end.z);
        const d = D.length();
        if (d > 0.9) end.addScaledVector(D, Math.min(d, (3 + (t - 0.5) * 14) * dt) / d);
        if (d <= 1.2 || t > 2.2) this.set('hang');
      }
      end.y = Math.max(floor, end.y - (2 + t * 14) * dt);
      was[LINKS - 1].copy(end);
      pinEnd = true;
      total = Math.max(2, anchor.distanceTo(end) * 1.12);
      C.set(0, 1, 0.12);
    } else if (this.state === 'catch') {
      const at = this.getPoint(), k = smooth(0, 0.22, t);
      E.set(at.x, at.y + 1.45, at.z);
      end.lerpVectors(this.from, E, k);
      pinEnd = true;
      loop = lerp(0.45, 0.2, k);
      total = anchor.distanceTo(end) * (1.01 + 0.1 * (1 - k));
      C.set(0, 1, 0.25);
    } else if (this.state === 'lift') {
      const k = both(Math.min(1, t / this.time)), sway = Math.sin(t * 2.3) * 0.18 * k;
      D.copy(beam);
      D.y = Math.max(ground(beam.x, beam.z) + 2.6, beam.y - 3.0);
      D.x += sway;
      end.lerpVectors(this.from, D, k);
      pinEnd = true;
      loop = 0.2;
      total = anchor.distanceTo(end) * 1.005;
      C.set(0, 0.7, 0.7);
    } else if (this.state === 'cut') {
      broken = LINKS >> 1;
      total = this.length;
      if (t > 1.4) this.set('hang');
    } else {
      total = lerp(Math.max(2.5, this.from.distanceTo(anchor)), this.length, smooth(0, 0.6, t));
    }

    if (total > 0) {
      const rest = total / (LINKS - 1), h = Math.min(dt, 0.033);
      for (let i = 1; i < LINKS; i++) {
        if (pinEnd && i === LINKS - 1) continue;
        const q = p[i], o = was[i];
        D.subVectors(q, o).multiplyScalar(Math.max(0, 1 - h * (this.state === 'hang' ? 2.2 : 1.2)));
        o.copy(q);
        q.add(D);
        q.y -= 22 * h * h;
      }
      for (let n = 0; n < 12; n++) {
        p[0].copy(anchor);
        for (let i = 0; i + 1 < LINKS; i++) {
          if (i + 1 === broken) continue;
          const a = p[i], c = p[i + 1], d = D.subVectors(c, a).length() || 1e-4, over = (d - rest) / d;
          const fixedA = i === 0, fixedC = pinEnd && i + 1 === LINKS - 1;
          if (!fixedA) a.addScaledVector(D, over * (fixedC ? 1 : 0.5));
          if (!fixedC) c.addScaledVector(D, -over * (fixedA ? 1 : 0.5));
        }
        for (let i = 1; i < LINKS - (pinEnd ? 1 : 0); i++) {
          const q = p[i], floor = ground(q.x, q.z) + THICK;
          if (q.y < floor) { q.y = floor; was[i].x = lerp(was[i].x, q.x, 0.3); was[i].z = lerp(was[i].z, q.z, 0.3); }
          if (n % 4 === 3) b.pushOut(q);
        }
      }
    }
    p[0].copy(anchor);
    this.mesh.visible = !(this.state === 'hang' && !b.hasBeam);
    this.normal.lerp(C.normalize(), ease(14, dt)).normalize();
    this.radius += (loop - this.radius) * ease(16, dt);
    this.write(broken);
  }

  write(broken) {
    const p = this.p;
    this.v0 = 0;
    for (let i = 0; i < LINKS; i++) {
      D.subVectors(p[Math.min(LINKS - 1, i + 1)], p[Math.max(0, i - 1)]);
      // A cut rope has no piece across the gap.
      this.ring(p[i], D, broken && (i === broken - 1 || i === broken) ? 0 : THICK);
    }
    // The noose hangs off the last point, in the plane given by its normal.
    const end = p[LINKS - 1], r = this.radius, n = this.normal;
    const down = G.set(0, -1, 0).addScaledVector(n, n.y);
    if (down.lengthSq() < 0.05) down.set(Math.cos(this.phase), 0, Math.sin(this.phase)).addScaledVector(n, -n.x * Math.cos(this.phase) - n.z * Math.sin(this.phase));
    down.normalize();
    const side = H.crossVectors(down, n).normalize(), centre = this.point.copy(end).addScaledVector(down, r);
    for (let i = 0; i <= LOOP; i++) {
      const a = (i / LOOP) * TAU;
      A.copy(centre).addScaledVector(down, -Math.cos(a) * r).addScaledVector(side, Math.sin(a) * r);
      B.copy(down).multiplyScalar(Math.sin(a)).addScaledVector(side, Math.cos(a));
      this.ring(A, B, THICK * 1.05);
    }
    for (let i = 0; i < 4; i++) this.ring(A.copy(end).addScaledVector(down, (i - 2.6) * 0.14), down, i === 0 || i === 3 ? THICK : THICK * 2.1);
    this.position.needsUpdate = true;
  }
  ring(c, dir, r) {
    const to = this.position.array, u = E.crossVectors(dir, Math.abs(dir.y) > 0.9 * dir.length() ? X : UP).normalize(), w = F.crossVectors(dir, u).normalize();
    for (let j = 0; j < ROUND; j++) {
      const a = (j / ROUND) * TAU, cs = Math.cos(a) * r, sn = Math.sin(a) * r;
      to[this.v0++] = c.x + u.x * cs + w.x * sn; to[this.v0++] = c.y + u.y * cs + w.y * sn; to[this.v0++] = c.z + u.z * cs + w.z * sn;
    }
  }
  dispose() { this.mesh.geometry.dispose(); this.material.dispose(); this.mesh.removeFromParent(); }
}

// ---------- the man himself ----------

const SIDES = ['r', 'l'];
const HANDS_ON_POST = { rh: [-1.15, 4.4, 1.0], ad: [-0.45, 0.82, -0.33], ae: [0, 0, 1], rp: [-1, -0.5, 0], lp: [0.2, -1, 0.3] };
const OTHER_HAND = [1.3, 4.2, 1.0], DEAD_POLE = [-1, 0, -0.3];
const KEEP_OUT = [['spine_02', 1.35, 0], ['Head', 0.8, 0.45], ['pelvis', 1.15, 0]];
const STANCE = { r: new V3(-0.9, 0, 0.05), l: new V3(0.9, 0, -0.1) };
const SPINE = [['spine_01', 0.35, 0], ['spine_02', 0.7, 0], ['spine_03', 1, 0], ['neck_01', 1, 0.45], ['Head', 1, 1]];
const DRIPS = 48;

export class Hangman extends Person {
  constructor(kit, scene, { ground = () => 0, planks = kit.planks, phone = false } = {}) {
    const source = kit.hangman.scene;
    let top = 0;
    source.traverse((o) => {
      if (!o.isMesh) return;
      if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
      if (o.name === 'hangman') { o.geometry.computeBoundingBox(); top = o.geometry.boundingBox.max.y; }
    });
    const scale = HEIGHT / (top || 1.909);
    super(source, kit.human, { scale, bright: 1.75, rim: 2.4 });
    this.ground = ground;
    this.phone = phone;
    this.scene = scene;

    // The model's own gallows is left out: this one has to sway, splinter and be swung.
    this.root.traverse((o) => { if (o.isMesh && o.name === 'gallows') o.visible = false; if (o.isMesh && o.name === 'hangman') this.skin = o; });
    this.skin.geometry = this.skin.geometry.clone();

    // Clenched fists, once.
    for (const tr of kit.human.Sword_Idle.up.tracks) {
      const [bone, what] = tr.name.split('.');
      if (what === 'quaternion' && /^(thumb|index|middle|ring|pinky)_/.test(bone)) this.bones[bone]?.quaternion.fromArray(tr.values);
    }
    this.measure();

    this.material2 = noir({ map: planks ?? null, emissive: 0x000000 }, { rim: 1.3 });
    this.props = new Props(this.material2);
    this.buildGallows();
    this.buildHarness();
    this.buildWounds();
    // Everything that does not ride on a bone lives beside the group, in world space.
    this.loose = new THREE.Group();
    this.loose.add(this.props.bake());

    this.axeMaterial = noir({}, { rim: 1.8 });
    this.axeMaterial.color.setScalar(1.7);
    this.axe = new THREE.Mesh(axeGeometry(), this.axeMaterial);
    this.axe.castShadow = true;
    this.axe.frustumCulled = false;
    this.hold3 = 'hand'; // hand | falling | ground
    this.axeVel = new V3();
    this.axeGoal = new Qt();
    this.tipAt = new V3(0, 2.6, 1.66);
    this.carry('blade', this.axe, 'blade r');
    this.axe.position.copy(this.grips.r.at);
    this.axe.scale.setScalar(1 / scale);

    this.rope = new Rope(this);
    this.loose.add(this.rope.mesh);

    const disc = new THREE.CircleGeometry(1, 7).rotateX(-Math.PI / 2);
    this.drips = new THREE.InstancedMesh(disc, new THREE.MeshLambertMaterial({ color: 0x3d0a07, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), DRIPS);
    this.drips.frustumCulled = false;
    this.drips.count = 0;
    this.drip = 0;
    this.dripT = 0;
    this.loose.add(this.drips);
    scene.add(this.group, this.loose);

    this.pose = new Float32Array(IDLE);
    this.goal = new Float32Array(IDLE);
    this.walkPose = new Float32Array(IDLE);
    this.began = new Float32Array(IDLE);
    this.keys = Array.from({ length: 9 }, () => ({ t: 0, p: null, ease: linear, own: new Float32Array(SIZE) }));
    this.n = 0;
    this.action = null;
    this.now = 0;
    this.time = 0;
    this.speed = 0;
    this.want = 0;
    this.kneeling = false;
    this.stuck = false;
    this.broken = { leg: false, legR: false, arm: false, gallows: false, head: false };
    this.hasBeam = true;
    this.wield = 0;
    this.wielding = false;
    this.onStep = null;

    this.feet = ['r', 'l'].map((s) => ({ s, at: new V3(), from: new V3(), to: new V3(), world: new V3(), yaw: 0, yawFrom: 0, step: -1, dur: 0.6, lift: 0, landed: 0 }));
    this.lastFoot = 0;
    this.pause = 0;
    this.thud = 0;
    this.thudV = 0;
    this.weight = 0;
    this.prev = new V3(NaN, 0, 0);
    this.vel = new V3();

    this.spring = new THREE.Vector2();
    this.springV = new THREE.Vector2();
    this.attach = new V3(NaN, 0, 0);
    this.attachV = new V3();
    this.gallowsM = new M4();
    this.bodyM = new M4();
    this.bodyQ = new Qt();
    this.chestQ = new Qt();
    this.hitParts = Object.fromEntries(['head', 'armR', 'legL', 'legR', 'gallows'].map((n) => [n, { x: 0, y: 0, z: 0, r: 0, on: true }]));
    this.out = new V3();
    this.update(0.001);
    this.update(0.001);
  }

  /** Rest directions, lengths and turns of the bones, all in the body's own frame. */
  measure() {
    this.group.updateMatrixWorld(true);
    this.rest = {};
    for (const [name, b] of Object.entries(this.bones)) if (b.isBone) this.rest[name] = { q: b.getWorldQuaternion(new Qt()), p: b.getWorldPosition(new V3()) };
    const limb = (a, b, c, pole) => {
      const pa = this.rest[a].p, pb = this.rest[b].p, pc = this.rest[c].p;
      const inv = (dir) => basis(dir, pole, new Qt()).invert();
      return { a, b, c, l1: pa.distanceTo(pb), l2: pb.distanceTo(pc), q1: inv(pb.clone().sub(pa)), q2: inv(pc.clone().sub(pb)), turn: new Qt() };
    };
    this.limbs = {
      armr: limb('upperarm_r', 'lowerarm_r', 'hand_r', v(0, 0, -1)), arml: limb('upperarm_l', 'lowerarm_l', 'hand_l', v(0, 0, -1)),
      legr: limb('thigh_r', 'calf_r', 'foot_r', v(0, 0, 1)), legl: limb('thigh_l', 'calf_l', 'foot_l', v(0, 0, 1)),
    };
    this.ankle = this.rest.foot_r.p.y;
  }

  // ---------- what he carries and wears ----------

  buildGallows() {
    const p = this.props, s3 = this.rest.spine_03.p;
    const rel = (x, y, z) => v(x, y, z).sub(s3);
    this.wood = [];
    const add = (name, from, to, build, opts = {}) => {
      const mid = from.clone().add(to).multiplyScalar(0.5), dir = to.clone().sub(from);
      const len = dir.length();
      // Each piece is built along +y around its middle, and placed on his back by `home`.
      const home = new M4().compose(mid, new Qt().setFromUnitVectors(UP, dir.normalize()), ONE);
      const piece = p.piece((s) => build(s, len / 2));
      Object.assign(piece, { name, home, half: len / 2, thick: opts.thick ?? 0.2, pos: new V3(), q: new Qt(), vel: new V3(), spin: new V3(), free: false, still: false });
      this.wood.push(piece);
      return piece;
    };
    const timber = (w, d, opts = {}) => (s, h) => {
      s.beam(v(0, -h, 0), v(0, h, 0), w, d, opts.color ?? WOOD, { wood: true, rough: opts.rough ?? 0 });
      for (const k of opts.bands ?? []) s.beam(v(0, k * h - 0.09, 0), v(0, k * h + 0.09, 0), w * 1.12, d * 1.12, RUST);
    };
    this.post = add('post', rel(0.5, 1.9, -1.45), rel(0.5, 8.55, -1.3), (s, h) => {
      timber(0.48, 0.44, { bands: [-0.55, 0.2, 0.82] })(s, h);
      for (let i = 0; i < 5; i++) s.ring(v(0, 0.3 - i * 0.11, 0), UP, 0.33, 0.09, HEMP, 8);
    }, { thick: 0.45 });
    this.beam = add('beam', rel(0.68, 8.4, -1.95), rel(-2.3, 8.4, 1.85), (s, h) => {
      timber(0.4, 0.44, { bands: [-0.62, 0.5], rough: 0 })(s, h);
      for (let i = -2; i <= 2; i++) s.ring(v(0, h - 0.3 + i * 0.075, 0), UP, 0.31, 0.085, HEMP, 8);
    }, { thick: 0.4 });
    this.tipLocal = v(0, this.beam.half - 0.28, 0);
    add('brace', rel(0.45, 6.75, -1.25), rel(-0.05, 8.3, 0.25), timber(0.26, 0.24), { thick: 0.24 });
    add('cross', rel(-1.55, 5.35, -1.55), rel(1.6, 5.05, -1.55), timber(0.32, 0.26, { bands: [-0.3, 0.55], color: WOOD_DARK }), { thick: 0.26 });
    add('stump', rel(-0.95, 1.95, -1.4), rel(-1.05, 6.0, -1.35), timber(0.36, 0.34, { rough: 0.22, bands: [0.3], color: WOOD_DARK }), { thick: 0.34 });
    // What is left of the platform and its trap.
    add('plank1', rel(-1.5, 2.9, -1.75), rel(1.45, 3.05, -1.75), timber(0.5, 0.14, { bands: [-0.7, 0.7] }), { thick: 0.14 });
    add('plank2', rel(-1.65, 2.25, -1.8), rel(1.1, 2.1, -1.8), timber(0.46, 0.13, { rough: 0.2 }), { thick: 0.13 });
    add('plank3', rel(1.3, 3.65, -1.72), rel(-0.7, 3.5, -1.72), timber(0.4, 0.12, { rough: 0.25, color: WOOD_DARK }), { thick: 0.12 });
    add('trap', rel(0.9, 1.3, -1.95), rel(1.15, 3.3, -1.85), (s, h) => {
      for (const x of [-0.24, 0.02, 0.28]) s.beam(v(x, -h + Math.abs(x), 0), v(x, h, 0), 0.23, 0.1, WOOD_DARK, { wood: true });
      for (const y of [-0.3, 0.6]) s.beam(v(-0.42, y * h, 0.08), v(0.45, y * h, 0.08), 0.1, 0.05, IRON);
    }, { thick: 0.12 });
    // Splinters that only show when it comes apart.
    this.chips = Array.from({ length: 10 }, (_, i) => {
      const c = add('chip', rel(0, 4 + i * 0.4, -1.4), rel(0.1, 4.5 + i * 0.4, -1.4), timber(0.09 + (i % 3) * 0.03, 0.05, { rough: 0.1, color: WOOD.clone().multiplyScalar(1.2) }), { thick: 0.08 });
      c.on = false;
      return c;
    });
  }

  buildHarness() {
    const p = this.props, s3 = this.rest.spine_03.p;
    const rel = (x, y, z) => v(x, y, z).sub(s3);
    // Two broad belts from the shoulders, crossing on the chest.
    this.belts = p.piece((s) => {
      for (const k of [1, -1]) {
        const path = [rel(k * 0.95, 5.4, -0.95), rel(k * 1.0, 5.93, -0.25), rel(k * 0.93, 5.7, 0.55), rel(k * 0.55, 5.05, 0.98), rel(-k * 0.1, 4.45, 1.08), rel(-k * 0.75, 3.95, 0.82)];
        for (let i = 0; i + 1 < path.length; i++) s.beam(path[i], path[i + 1], 0.34, 0.13 + k * 0.008, LEATHER);
        s.ring(rel(k * 0.55, 5.05, 1.08), v(0, 0.4, 1), 0.2, 0.075, IRON, 7);
      }
      s.ring(rel(0, 4.45, 1.2), v(0, 0, 1), 0.3, 0.1, RUST, 9);
    });
    // Chains from the post over the shoulders down to the chest ring.
    this.chains = [1, -1].map((k) => ({
      from: rel(0.5 + k * 0.1, 6.55, -1.3), over: rel(k * 1.18, 6.05, -0.2), to: rel(k * 0.22, 4.5, 1.25),
      links: Array.from({ length: 15 }, (_, i) => p.piece((s) => {
        const flat = i % 2 ? v(1, 0, 0) : v(0, 0, 1);
        const a = (x, y) => flat.clone().multiplyScalar(x).add(v(0, y, 0));
        const c = [a(-0.09, -0.11), a(0.09, -0.11), a(0.09, 0.11), a(-0.09, 0.11)];
        for (let j = 0; j < 4; j++) s.beam(c[j], c[(j + 1) % 4], 0.065, 0.065, IRON);
      })),
    }));
  }

  /** Rags, blood and the torn hood: hidden until something is broken. Each follows one bone. */
  buildWounds() {
    const p = this.props;
    this.wounds = [];
    const on = (what, bone, build) => {
      const piece = p.piece((s) => build(s, (x, y, z) => v(x, y, z).sub(this.rest[bone].p)));
      piece.on = false;
      this.wounds.push({ what, bone, piece });
    };
    const bind = (s, c, axis, r, n) => {
      for (let i = 0; i < n; i++) s.ring(c.clone().addScaledVector(axis, (i - (n - 1) / 2) * 0.15), axis.clone().add(v(Math.sin(i * 3) * 0.2, 0, Math.cos(i * 2) * 0.2)), r + (i % 2) * 0.03, 0.16, i === 2 ? GORE : WRAP, 10);
    };
    const knee = this.rest.calf_l.p;
    on('leg', 'calf_l', (s, rel) => {
      bind(s, rel(knee.x, knee.y - 0.05, knee.z + 0.02), v(0, 1, 0), 0.66, 6);
      // A splint lashed outside the leg.
      s.beam(rel(knee.x + 0.78, knee.y + 0.95, knee.z + 0.2), rel(knee.x + 0.72, knee.y - 1.25, knee.z + 0.2), 0.2, 0.16, WOOD);
      s.beam(rel(knee.x + 0.15, knee.y, knee.z + 0.55), rel(knee.x + 0.22, knee.y - 1.1, knee.z + 0.42), 0.2, 0.06, GORE);
      s.beam(rel(knee.x - 0.2, knee.y - 0.2, knee.z + 0.55), rel(knee.x - 0.24, knee.y - 0.75, knee.z + 0.45), 0.12, 0.06, GORE);
    });
    const el = this.rest.lowerarm_r.p;
    on('worn arm', 'lowerarm_r', (s, rel) => bind(s, rel(el.x - 0.1, el.y, el.z), v(1, 0, 0), 0.4, 5));
    // What is left of the arm: raw meat with a splinter of bone, tied off above.
    on('arm', 'upperarm_r', (s, rel) => {
      bind(s, rel(el.x + 0.45, el.y, el.z), v(1, 0, 0), 0.45, 3);
      s.beam(rel(el.x + 0.4, el.y, el.z), rel(el.x - 0.06, el.y - 0.02, el.z), 0.58, 0.56, GORE, { rough: 0.12 });
      s.beam(rel(el.x + 0.1, el.y + 0.04, el.z), rel(el.x - 0.34, el.y + 0.1, el.z + 0.03), 0.15, 0.13, WRAP, { rough: 0.05 });
    });
    const h = this.rest.Head.p;
    on('head', 'Head', (s, rel) => {
      // A long flap of sacking hanging off, and the gash under it.
      const flap = [rel(h.x - 0.15, h.y + 1.05, h.z + 0.1), rel(h.x - 0.72, h.y + 0.65, h.z + 0.15), rel(h.x - 1.15, h.y - 0.05, h.z + 0.35), rel(h.x - 1.05, h.y - 0.7, h.z + 0.5)];
      for (let i = 0; i + 1 < flap.length; i++) s.beam(flap[i], flap[i + 1], 0.55 - i * 0.12, 0.07, HOOD, { rough: i === 2 ? 0.15 : 0 });
      s.beam(rel(h.x - 0.5, h.y + 0.9, h.z + 0.35), rel(h.x - 0.1, h.y + 0.55, h.z + 0.62), 0.16, 0.08, GORE);
      s.beam(rel(h.x - 0.35, h.y + 0.55, h.z + 0.62), rel(h.x - 0.45, h.y - 0.05, h.z + 0.66), 0.1, 0.05, GORE);
    });
  }

  /** Cuts a ragged hole in the hood and lets green flesh and an eye show through. */
  tearHood() {
    const g = this.skin.geometry, pos = g.attributes.position, color = g.attributes.color;
    const h = this.rest.Head.p, s = this.scale;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) * s - h.x, y = pos.getY(i) * s - h.y, z = pos.getZ(i) * s - h.z;
      if (y < 0.0 || y > 1.4 || Math.abs(x) > 0.95) continue;
      const eye = z > 0 && Math.hypot(Math.abs(x) - 0.22, y - 0.45) < 0.13, raw = y > 1.0 || Math.sin(i * 7.3) > 0.8;
      const c = eye ? [0.9, 0.72, 0.4] : raw ? [0.09, 0.008, 0.006] : [0.21, 0.26, 0.15];
      color.setXYZ(i, c[0], c[1], c[2]);
    }
    color.needsUpdate = true;
  }

  /**
   * Takes a part of his skin off the body and throws it on the ground: triangles that belong mostly to `bones`.
   * keep: the flesh under it stays (a sack, a boot), painted by `flesh(i)`; otherwise the limb is gone.
   */
  shed(bones, from, to, { keep = null, power = 1 } = {}) {
    const { skin } = this, g = skin.geometry, { position: pos, color, skinIndex, skinWeight } = g.attributes, ours = new Set();
    skin.skeleton.bones.forEach((b, i) => { if (bones.test(b.name)) ours.add(i); });
    const share = (i) => { let k = 0; for (let j = 0; j < 4; j++) if (ours.has(skinIndex.getComponent(i, j))) k += skinWeight.getComponent(i, j); return k; };
    const shares = Array.from({ length: pos.count }, (_, i) => share(i)), stay = [], gone = [];
    const index = g.index ? g.index.array : Array.from({ length: pos.count }, (_, i) => i);
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i], b = index[i + 1], c = index[i + 2];
      (shares[a] + shares[b] + shares[c] > 1.5 ? gone : stay).push(a, b, c);
    }
    if (!gone.length) return;
    this.group.updateMatrixWorld(true);
    const start = this.boneAt(from, new V3()), end = this.boneAt(to, new V3()), dir = end.clone().sub(start).normalize(), turn = new Qt().setFromUnitVectors(UP, dir), back = turn.clone().invert();
    const seen = new Map(), points = [], colors = [], faces = [], middle = new V3(), P = new V3();
    for (const i of gone) {
      if (!seen.has(i)) {
        seen.set(i, points.length);
        points.push(skin.getVertexPosition(i, P).clone().applyMatrix4(skin.matrixWorld));
        middle.add(points.at(-1));
        colors.push(color.getX(i), color.getY(i), color.getZ(i));
      }
      faces.push(seen.get(i));
    }
    middle.divideScalar(points.length);
    const flat = [];
    let half = 0, thick = 0;
    for (const p of points) {
      p.sub(middle).applyQuaternion(back);
      half = Math.max(half, Math.abs(p.y));
      thick = Math.max(thick, Math.hypot(p.x, p.z));
      flat.push(p.x, p.y, p.z);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(flat, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(faces);
    geometry.computeVertexNormals();
    this.hide ??= Object.assign(this.material.clone(), { side: THREE.DoubleSide, onBeforeCompile: this.material.onBeforeCompile, customProgramCacheKey: this.material.customProgramCacheKey });
    const mesh = new THREE.Mesh(geometry, this.hide), yaw = this.group.rotation.y, out = new V3(middle.x - this.group.position.x, 0, middle.z - this.group.position.z).normalize();
    mesh.castShadow = true;
    mesh.matrixAutoUpdate = false;
    this.loose.add(mesh);
    (this.shreds ??= []).push({ mesh, m: mesh.matrix, pos: middle, q: turn, half, thick, flat, still: false, vel: new V3(out.x * 3.4 * power + Math.sin(yaw) * 1.2, 4.2 * power, out.z * 3.4 * power + Math.cos(yaw) * 1.2), spin: new V3(out.z * 5, 1.5, -out.x * 5).multiplyScalar(power) });
    if (keep) {
      for (const i of seen.keys()) { const c = keep(i); if (c) color.setXYZ(i, c[0], c[1], c[2]); }
      color.needsUpdate = true;
    } else g.setIndex(stay);
  }

  // ---------- orders ----------

  begin(name, dur) {
    this.began.set(this.pose);
    // Cut short in the middle of a turn, he finishes it the short way.
    if (Math.abs(this.began[SPIN]) > Math.PI) this.pose[SPIN] = this.began[SPIN] -= Math.sign(this.began[SPIN]) * TAU;
    this.action = name;
    this.now = 0;
    this.dur = dur;
    this.n = 0;
    this.key(0, this.began);
  }
  key(t, p, how = linear) {
    const k = this.keys[this.n++];
    k.t = t;
    k.ease = how;
    k.own.set(p);
    k.p = k.own;
    return k.own;
  }
  /** Three poses played with the fight's own timing, with a creep at the top and an overshoot at the bottom. */
  swing(name, set, wind, cut, rest, { since = 0, back = 0.3, left = this.broken.arm } = {}) {
    const [w, m, e] = left ? set.map(mirrored) : set;
    this.begin(name, wind + cut + rest);
    const early = this.key(wind * 0.62, w, out2);
    for (let i = 0; i < SIZE; i++) early[i] = lerp(this.began[i], w[i], 0.9);
    const top = this.key(wind, w, both);
    for (let i = 0; i < SIZE; i++) if (i !== SPIN && i !== LIE) top[i] = w[i] + (w[i] - m[i]) * 0.05;
    this.key(wind + cut * 0.55, m, in2);
    this.key(wind + cut, e, linear);
    const over = this.key(wind + cut + rest * 0.18, e, out2);
    for (let i = 0; i < SIZE; i++) if (i !== SPIN && i !== LIE && i !== FR + 1 && i !== FL + 1) over[i] = e[i] + (e[i] - m[i]) * 0.07;
    this.key(wind + cut + rest * (1 - back - 0.05), e, both);
    this.key(wind + cut + rest, this.base(), both);
    this.now = since;
  }
  strike(name, wind, cut, rest, { since = 0, hold = false } = {}) {
    if (!(name in MOVES) && !(name in BODY_MOVES)) return;
    const set = STRIKES[name] ?? STRIKES.chop;
    this.stuck = false;
    if (hold) return this.hold(name);
    this.swing(name, set, wind, cut, rest, { since });
  }
  hold(name) {
    const w = (STRIKES[name] ?? STRIKES.chop)[0];
    this.begin('hold', Infinity);
    this.key(0.35, w, out2);
  }
  stop() {
    this.action = null;
    this.stuck = false;
    for (const l of this.anim.stack) if (!l.keep) l.leaving = true;
  }
  /** Any blow of the fight by its name in shared/hangman.js. */
  blow(move, wind, cut, rest, since = 0) {
    this.stuck = false;
    const name = move.replace(/^(stomp|heel)[LR]$/, '$1'), left = name === move ? undefined : move.endsWith('L');
    if (TURNS.has(move)) this.sweep(wind, cut, rest);
    else if (move === 'fallBack') this.fallBack(wind, cut, rest);
    else {
      this.swing(name, SPECIAL[name], wind, cut, rest, { left });
      if (name === 'stomp') { this.stompFrom = wind + cut; this.stomped = false; this.stompFoot = left ? 1 : 0; }
    }
    this.now = since;
  }
  stomp(wind, cut, rest) { this.swing('stomp', SPECIAL.stomp, wind, cut, rest); this.stompFrom = wind + cut; this.stomped = false; }
  elbow(wind, cut, rest) { this.swing('backhand', SPECIAL.backhand, wind, cut, rest); }
  grab(wind, cut, rest) { this.swing('grab', SPECIAL.grab, wind, cut, rest); }
  overhead(wind, cut, rest) { this.swing('overhead', SPECIAL.overhead, wind, cut, rest); }
  /** 300 degrees, low. He winds up over his right side and ends facing where he began. */
  sweep(wind, cut, rest) {
    this.swing('sweep', SPECIAL.sweep, wind, cut, rest, { back: 0.55 });
    const turn = this.broken.arm ? -TAU : TAU;
    this.keys[this.n - 1].own[SPIN] = turn;
    this.keys[this.n - 2].own[SPIN] = this.keys[this.n - 3].own[SPIN] + (turn > 0 ? 0.25 : -0.25);
  }
  /** Down on his back and, in the last two seconds of the rest, up again. */
  fallBack(wind, cut, rest) {
    const up = Math.min(2, rest), dur = wind + cut + rest;
    this.begin('fallBack', dur);
    this.key(wind, pose({ pel: [0, 2.3, 0.4], chest: [0.75, 0, 0], head: [-0.3, 0], lh: [2.4, 2.5, 1.4], rh: [-2.4, 2.6, 1.4] }), out2);
    this.key(wind + cut, FLAT, in2);
    const bounce = this.key(wind + cut + 0.16, FLAT, out2);
    bounce[LIE] = 0.93; bounce[HD] = 0.7;
    this.key(wind + cut + 0.34, FLAT, in2);
    this.key(Math.max(wind + cut + 0.35, dur - up), FLAT);
    this.key(dur - up * 0.55, pose({ lie: 0.55, chest: [0.6, -0.3, 0], head: [0.5, 0], rh: [-2.4, 2.4, 0.4], lh: [2.2, 2.6, 1.5], fr: [0, 0, -0.3] }), both);
    this.key(dur - up * 0.25, HUNCH, both);
    this.key(dur, this.base(), both);
    this.fellAt = wind + cut;
    this.landed = false;
  }
  stagger(time) {
    this.stuck = false;
    this.stop();
    this.begin('stagger', time);
    this.key(Math.min(0.3, time * 0.2), REEL, out2);
    this.key(Math.min(0.9, time * 0.45), HUNCH, both);
    this.key(time * 0.72, HUNCH);
    this.key(time, this.base(), both);
  }
  flinch(strong) {
    this.leanV.y -= strong ? 2.4 : 1.1;
    this.leanV.x += (Math.random() - 0.5) * (strong ? 2 : 1);
    this.flash = Math.max(this.flash, strong ? 1 : 0.6);
  }
  thrown() { this.stagger(1.2); }
  roll() {}
  slide() {}
  mount() {}
  guard() { this.hold('wideLeft'); }
  /** To his knees, then on his face. */
  fall() {
    this.stop();
    this.kneeling = false;
    this.fallen = true;
    this.begin('dead', Infinity);
    this.key(1.0, KNEEL, in2);
    this.key(1.6, KNEEL);
    this.key(2.7, DEAD, in2);
    this.fellAt = 2.7;
    this.landed = false;
    if (this.hold3 === 'hand') this.dropAxe();
  }
  rise(time) {
    this.fallen = false;
    this.begin('rise', time);
    this.key(time * 0.5, KNEEL, both);
    this.key(time, IDLE, both);
  }
  stand() { if (this.fallen) { this.fallen = false; this.action = null; } }
  kneel(on) {
    if (on === this.kneeling) return;
    this.kneeling = on;
    this.stuck = false;
    this.begin(on ? 'down' : 'up', on ? 0.9 : 1.9);
    if (on) {
      const low = this.key(0.62, KNEEL, in2);
      low[PEL + 1] -= 0.12;
      this.key(0.9, KNEEL, out2);
      this.thudAt = 0.62;
      this.landed = false;
    } else {
      this.key(0.6, HUNCH, both);
      this.key(1.9, IDLE, both);
    }
  }
  walk(speed) { this.want = speed; }
  stuckAxe(on) {
    if (on === this.stuck) return;
    this.stuck = on;
    if (on) {
      this.begin('stuck', Infinity);
      this.key(0.12, this.broken.gallows ? STRIKES.chop[2] : STRIKES.slam[2], out2);
    } else {
      this.begin('pull', 0.9);
      this.key(0.3, STRIKES.slam[1], out2);
      this.key(0.9, IDLE, both);
    }
  }
  /** The free hand lets the noose fly. */
  flung(time) { this.begin('fling', time + 0.7); this.key(Math.min(0.2, time * 0.5), FLUNG, out2); this.key(time, FLUNG); this.key(time + 0.7, this.base(), both); }

  dropAxe(at) {
    if (this.hold3 !== 'hand') return;
    this.axe.updateWorldMatrix(true, false);
    this.axe.matrixWorld.decompose(this.axe.position, this.axe.quaternion, this.axe.scale);
    this.axe.scale.setScalar(1);
    this.loose.add(this.axe);
    this.hold3 = 'falling';
    const x = at?.x ?? this.group.position.x - Math.cos(this.group.rotation.y) * 2.8 + Math.sin(this.group.rotation.y) * 1.2;
    const z = at?.z ?? this.group.position.z + Math.sin(this.group.rotation.y) * 2.8 + Math.cos(this.group.rotation.y) * 1.2;
    this.axeGoalPos = this.axeGoalPos ?? new V3();
    // Laid so that its middle falls on the asked spot, flat on a cheek of the blade.
    A.set(x - this.axe.position.x, 0, z - this.axe.position.z);
    if (A.lengthSq() < 0.04) A.set(0, 0, 1);
    A.normalize();
    haftQ(A, B.set(-A.z, 0, A.x), this.axeGoal);
    this.axeGoalPos.set(x - A.x * 1.4, this.ground(x, z) + 0.16, z - A.z * 1.4);
    this.axeVel.set(0, 0, 0);
    this.axeT = 0;
    this.axeFrom = (this.axeFrom ?? new V3()).copy(this.axe.position);
    this.axeFromQ = (this.axeFromQ ?? new Qt()).copy(this.axe.quaternion);
  }
  takeAxe() {
    if (this.broken.arm || this.wielding) return;
    this.hold3 = 'hand';
    this.held.blade = null;
    this.carry('blade', this.axe, 'blade r');
    this.axe.scale.setScalar(1 / this.scale);
  }

  breakPart(name) {
    if (this.broken[name] !== false) return;
    this.broken[name] = true;
    this.flash = 1;
    for (const w of this.wounds) if (w.what === name) w.piece.on = true;
    if (name === 'gallows') return this.breakGallows();
    for (const w of this.wounds) if (w.what === `worn ${name}`) w.piece.on = false;
    const raw = (i) => (Math.sin(i * 12.9) > 0.35 ? [0.07, 0.01, 0.008] : [0.045, 0.018, 0.012]);
    if (name === 'head') { this.shed(/^Head$/, 'Head', 'spine_03', { keep: () => null, power: 0.9 }); this.tearHood(); }
    if (name === 'arm') { this.dropAxe(); this.stuck = false; this.shed(/^(lowerarm|hand|thumb|index|middle|ring|pinky).*_r$/, 'lowerarm_r', 'hand_r', { power: 1.15 }); }
    if (name === 'leg') this.shed(/^(foot|ball)_l$/, 'calf_l', 'foot_l', { keep: raw, power: 0.7 });
    if (name === 'legR') this.shed(/^(foot|ball)_r$/, 'calf_r', 'foot_r', { keep: raw, power: 0.7 });
    if (name === 'arm' || name === 'head') this.stagger(1.4);
  }
  /** Nearly there: the part is bound up and bleeds before it comes off. */
  wear(name) { for (const w of this.wounds) if (w.what === `worn ${name}` && !this.broken[name]) w.piece.on = true; }
  breakGallows() {
    if (!this.hasBeam) return;
    this.broken.gallows = true;
    this.hasBeam = false;
    const c = this.hitParts.gallows, yaw = this.group.rotation.y;
    let i = 0;
    for (const w of this.wood) {
      w.on = true;
      w.m.decompose(w.pos, w.q, A);
      if (w.name === 'chip') w.pos.set(c.x, c.y + (i % 5) * 0.4 - 0.8, c.z);
      const a = i++ * 2.4, k = w.name === 'chip' ? 4 : 1.6;
      // Away from him: mostly backwards, spread to the sides.
      w.vel.set(-Math.sin(yaw) * 2.4 + Math.cos(a) * k, 1 + (i % 3), -Math.cos(yaw) * 2.4 + Math.sin(a) * k);
      w.spin.set(Math.sin(a * 1.7) * 2.5, Math.cos(a) * 2, Math.sin(a) * 2.5);
      w.free = true;
      w.still = false;
    }
    for (const chain of this.chains) for (const [n, l] of chain.links.entries()) if (n < 6 || n > 11) l.on = false;
    this.rope.set('miss');
  }
  wieldGallows() {
    if (this.wielding) return;
    this.breakGallows();
    if (this.hold3 === 'hand') this.dropAxe();
    this.wielding = true;
    this.wield = 0;
    this.post.free = false;
    this.beam.free = false;
    this.postFrom = (this.postFrom ?? new M4()).copy(this.post.m);
    this.stagger(1.0);
  }

  // ---------- points the fight asks for ----------

  beamPoint(out) { return out.copy(this.tipLocal).applyMatrix4(this.beam.m); }
  handPoint(out) { return this.bones.hand_l.getWorldPosition(out); }
  /** Keeps a point of the rope out of his chest, head and hips. */
  pushOut(p) {
    for (const [name, r, up] of KEEP_OUT) {
      const c = G.setFromMatrixPosition(this.bones[name].matrixWorld);
      c.y += up;
      const d = H.subVectors(p, c).length();
      if (d < r && d > 1e-3) p.addScaledVector(H, (r - d) / d);
    }
  }
  parts() { return this.hitParts; }
  /** 'blade', 'club', 'clubEnd' give a world point. With (key, local, out) it serves Person.smear. */
  tip(name, local, out) {
    if (out) return super.tip(name, local, out);
    const to = local ?? this.out;
    if (name === 'blade') return super.tip('blade', this.tipAt, to);
    return to.set(0, name === 'clubEnd' ? -this.post.half : this.post.half, 0).applyMatrix4(this.post.m);
  }

  // ---------- every frame ----------

  /** What he looks like with nothing particular to do. */
  base() {
    const g = this.goal;
    if (this.kneeling) { g.set(KNEEL); g[CH] += Math.sin(this.time * 2.6) * 0.06; g[PEL + 1] += Math.sin(this.time * 2.6) * 0.04; return g; }
    g.set(IDLE);
    const breath = Math.sin(this.time * 1.35), going = this.weight;
    g[CH] += breath * 0.035 + going * 0.08 + (this.broken.leg ? 0.12 : 0);
    g[PEL + 1] += breath * 0.03;
    g[HD + 1] = Math.sin(this.time * 0.31) * 0.12 * (1 - going);
    g[SHR] += breath * 0.04;
    // On the move the axe is dragged behind him.
    g[RH] -= going * 0.15; g[RH + 1] += going * 0.2; g[RH + 2] -= going * 0.55;
    g[AD] = lerp(g[AD], -0.18, going); g[AD + 1] = lerp(g[AD + 1], -0.72, going); g[AD + 2] = lerp(g[AD + 2], -0.67, going);
    if (this.rope.state === 'spin') {
      for (const i of [CH, CH + 1, CH + 2, HD, LH, LH + 1, LH + 2, LP, LP + 1, LP + 2, SHR]) g[i] = SPINNING[i];
      const a = this.rope.phase;
      g[LH] += Math.cos(a) * 0.35; g[LH + 2] += Math.sin(a) * 0.35; g[CH + 2] += Math.cos(a) * 0.06;
    }
    if (this.wielding) {
      // The post over the right shoulder, held in both fists.
      const H = HANDS_ON_POST;
      g.set(H.rh, RH); g.set(H.ad, AD); g.set(H.ae, AE); g.set(H.rp, RP); g.set(H.lp, LP);
      g[TWO] = 1; g[CH] += 0.06;
    }
    return g;
  }

  /** Strikes made with the post: the same arcs, held by both hands. */
  posture(dt) {
    const p = this.pose;
    if (this.action) {
      this.now += dt;
      const keys = this.keys, n = this.n;
      let i = 1;
      while (i < n && keys[i].t <= this.now) i++;
      if (i >= n) p.set(keys[n - 1].p);
      else {
        const a = keys[i - 1], b = keys[i], k = b.ease(clamp((this.now - a.t) / Math.max(1e-4, b.t - a.t), 0, 1));
        for (let j = 0; j < SIZE; j++) p[j] = lerp(a.p[j], b.p[j], k);
      }
      if (this.wielding) p[TWO] = this.action === 'grab' || this.action === 'punch' ? 0 : 1;
      if (this.action === 'stuck') {
        // Hauling at it: two jerks and a breath.
        const c = (this.now % 1.4) / 1.4, pull = c < 0.5 ? Math.sin(c * TAU * 2) ** 2 : 0;
        p[PEL + 2] -= pull * 0.35; p[PEL + 1] += pull * 0.2; p[CH] -= pull * 0.25; p[SHR] += pull * 0.3; p[HD] -= pull * 0.15;
      }
      if (this.now >= this.dur) {
        this.action = null;
        p[SPIN] = 0;
      }
    } else {
      const g = this.base(), k = ease(this.wielding ? 4 : 3.2, dt);
      for (let j = 0; j < SIZE; j++) p[j] += (g[j] - p[j]) * k;
    }
    if (this.broken.arm && this.wielding && !this.action) p.set(OTHER_HAND, LH);
    if (this.broken.arm) {
      // The dead arm swings on its own.
      const s = this.springV.x * 0.5 + Math.sin(this.time * 2.1) * 0.12;
      p[RH] = -1.45 + p[PEL]; p[RH + 1] = p[PEL + 1] + 0.1; p[RH + 2] = p[PEL + 2] + 0.35 + p[CH] * 0.9 + s;
      p.set(DEAD_POLE, RP);
      p[TWO] = 0;
    }
  }

  thudding(power, x, z) {
    this.thudV -= 1.1 * power;
    this.springV.x += 0.5 * power;
    this.onStep?.(x, z, power);
  }

  /** Feet stay where they are put until it is their turn to move. */
  gait(dt, face) {
    const g = this.group.position;
    if (Number.isNaN(this.prev.x) || this.prev.distanceToSquared(g) > 9) {
      this.prev.copy(g);
      this.vel.set(0, 0, 0);
      for (const f of this.feet) { f.at.copy(STANCE[f.s]).applyAxisAngle(UP, face).add(g); f.yaw = face; f.step = -1; }
    }
    A.subVectors(g, this.prev).divideScalar(Math.max(dt, 1e-3));
    A.y = 0;
    this.prev.copy(g);
    this.vel.lerp(A, ease(10, dt));
    this.speed = this.vel.length();
    const busy = this.action !== null && this.action !== 'fling';
    const moving = this.speed > 0.25 || this.want > 0.25;
    this.weight += ((moving && !busy ? 1 : 0) - this.weight) * ease(2.5, dt);
    this.pause -= dt;
    const limp = this.broken.leg, v2 = this.speed;
    const stepping = this.feet[0].step >= 0 || this.feet[1].step >= 0;
    const swingTime = clamp(0.78 - v2 * 0.085, 0.42, 0.72);
    if (!stepping && this.pause <= 0 && !this.fallen && !this.kneeling) {
      // Which foot is further from where it belongs? While walking they strictly take turns.
      let pick = -1, worst = 0.45;
      this.feet.forEach((f, i) => {
        A.copy(STANCE[f.s]).applyAxisAngle(UP, face).add(g);
        let d = Math.hypot(A.x - f.at.x, A.z - f.at.z) + Math.abs(Math.atan2(Math.sin(face - f.yaw), Math.cos(face - f.yaw))) * 0.8;
        if (moving && i !== this.lastFoot) d += 0.5;
        if (d > worst) { worst = d; pick = i; }
      });
      if (pick >= 0) {
        const f = this.feet[pick];
        f.step = 0;
        f.from.copy(f.at);
        f.yawFrom = f.yaw;
        f.dur = swingTime * (limp ? (f.s === 'l' ? 1.25 : 0.85) : 1);
        this.lastFoot = pick;
      }
    }
    for (const f of this.feet) {
      if (f.step < 0) { f.lift = 0; continue; }
      f.step += dt / f.dur;
      const k = Math.min(1, f.step), left = (1 - k) * f.dur;
      // Aim where the body will be in the middle of the coming stance.
      f.to.copy(STANCE[f.s]).applyAxisAngle(UP, face).add(g).addScaledVector(this.vel, left + f.dur * (limp && f.s === 'l' ? 0.35 : 0.55));
      const e = k < 1 ? k * k * (3 - 2 * k) : 1;
      f.at.lerpVectors(f.from, f.to, e);
      f.yaw = f.yawFrom + Math.atan2(Math.sin(face - f.yawFrom), Math.cos(face - f.yawFrom)) * e;
      // Up slowly, down like a hammer.
      f.lift = Math.sin(Math.PI * k ** 1.35) * (limp && f.s === 'l' ? 0.25 : 0.55 + Math.min(0.3, v2 * 0.1));
      if (k >= 1) {
        f.step = -1;
        f.lift = 0;
        this.pause = v2 > 2.5 ? 0 : limp && f.s === 'r' ? 0.16 : 0.07;
        this.thudding(clamp(0.45 + v2 * 0.18, 0.4, 1), f.at.x, f.at.z);
        if (limp && f.s === 'l') this.bleed(f.at.x, f.at.z, 0.6);
      }
    }
  }

  bleed(x, z, size) {
    const i = this.drip++ % DRIPS;
    for (let n = 0; n < 1; n++) {
      A.set(x + Math.sin(this.drip * 12.9) * 0.6, 0, z + Math.cos(this.drip * 7.7) * 0.6);
      A.y = this.ground(A.x, A.z) + 0.04;
      const r = size * (0.5 + Math.abs(Math.sin(this.drip * 3.1)));
      this.drips.setMatrixAt(i, M2.compose(A, Q.setFromAxisAngle(UP, this.drip), B.set(r, 1, r * 0.6)));
    }
    this.drips.count = Math.min(DRIPS, this.drip);
    this.drips.instanceMatrix.needsUpdate = true;
  }

  /** Sets a bone to a turn given in the world, on top of its rest. */
  place(name, turn, k = 1) {
    const bone = this.bones[name];
    this.bend(bone);
    bone.parent.updateWorldMatrix(false, false);
    const want = Q4.copy(turn).multiply(this.rest[name].q);
    const local = bone.parent.getWorldQuaternion(Q3).invert().multiply(want);
    if (k < 1) bone.quaternion.slerp(local, k); else bone.quaternion.copy(local);
    bone.updateWorldMatrix(false, false);
  }

  /** Two bones reaching for `goal`, the middle joint pushed towards `pole`. */
  limb(L, goal, pole, k) {
    const upper = this.bones[L.a];
    upper.updateWorldMatrix(true, false);
    const root = A.setFromMatrixPosition(upper.matrixWorld), dir = B.subVectors(goal, root);
    const d = clamp(dir.length(), Math.abs(L.l1 - L.l2) + 0.02, (L.l1 + L.l2) * 0.999);
    dir.normalize();
    const along = (L.l1 * L.l1 - L.l2 * L.l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, L.l1 * L.l1 - along * along));
    const perp = C.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
    const first = D.copy(dir).multiplyScalar(along).addScaledVector(perp, h);
    const second = H.copy(dir).multiplyScalar(d).sub(first);
    // basis() borrows E, F, G and M.
    basis(first, perp, L.turn).multiply(L.q1);
    Q2.copy(L.turn);
    basis(second, perp, L.turn).multiply(L.q2);
    this.place(L.a, Q2, k);
    this.place(L.b, L.turn, k);
  }

  /** From the pose to bones, matrices and everything that hangs off him. */
  skeleton(dt, face) {
    const p = this.pose, g = this.group, b = this.bones;
    let covered = 0;
    for (const l of this.anim.stack) covered = Math.max(covered, l.k);
    const k = 1 - covered;

    // The frame he is posed in: where he stands, how far he has spun, and whether he is on his back or face.
    const lie = p[LIE], yaw = face + p[SPIN], pivot = lie > 0 ? -0.9 : 0.9, tilt = -lie * Math.PI / 2;
    Q.setFromAxisAngle(UP, yaw);
    this.bodyQ.copy(Q).multiply(Q2.setFromAxisAngle(X, tilt));
    A.set(0, Math.abs(Math.sin(tilt)) * (lie > 0 ? 1.55 : 0.9), pivot).sub(B.set(0, 0, pivot).applyQuaternion(Q2));
    A.applyQuaternion(Q).add(g.position);
    this.bodyM.compose(A, this.bodyQ, ONE);

    // Weight: over the standing foot, sinking as the other one lands.
    for (let left = dt; left > 0; left -= 0.012) {
      const h = Math.min(left, 0.012);
      this.thudV += (-90 * this.thud - 11 * this.thudV) * h;
      this.thud += this.thudV * h;
    }
    let shift = 0, sag = 0;
    for (const f of this.feet) if (f.step >= 0) {
      const s = Math.sin(Math.PI * Math.min(1, f.step));
      shift += (f.s === 'r' ? 1 : -1) * s * 0.34;
      if (this.broken.leg && f.s === 'r') sag = s * 0.45; // he drops onto the bad leg
    }
    this.shift = (this.shift ?? 0) + (shift - (this.shift ?? 0)) * ease(8, dt);
    const upright = 1 - Math.min(1, Math.abs(lie));

    const lx = this.lean.x, ly = this.lean.y;
    const hipQ = Q.setFromEuler(EU.set(p[HIP], p[HIP + 1], p[HIP + 2] - this.shift * 0.12, 'YXZ'));
    const pelvisPos = C.set(p[PEL] + this.shift * upright, p[PEL + 1] + (this.thud * 0.7 - sag - this.weight * 0.14) * upright, p[PEL + 2]).applyMatrix4(this.bodyM);
    // Pelvis.
    const pelvis = b.pelvis;
    this.bend(pelvis);
    pelvis.parent.updateWorldMatrix(true, false);
    const pq = Q2.copy(this.bodyQ).multiply(hipQ).multiply(this.rest.pelvis.q);
    pelvis.quaternion.slerp(pelvis.parent.getWorldQuaternion(Q3).invert().multiply(pq), k);
    pelvis.position.lerp(pelvis.parent.worldToLocal(pelvisPos), k);
    pelvis.updateWorldMatrix(false, false);

    // Spine and head. turns: hips, then a growing share of the chest, then the head on top.
    for (const [name, share, head] of SPINE) {
      const turn = Q2.setFromEuler(EU.set(p[HIP] + (p[CH] + ly * 0.3) * share + p[HD] * head, p[HIP + 1] + p[CH + 1] * share + p[HD + 1] * head, p[HIP + 2] + (p[CH + 2] - lx * 0.3) * share + this.shift * 0.1 * share, 'YXZ'));
      this.place(name, turn.premultiply(this.bodyQ), k);
      if (name === 'spine_03') this.chestQ.copy(turn);
    }

    // Shoulders, then arms.
    for (const s of SIDES) {
      const sign = s === 'r' ? -1 : 1;
      this.place(`clavicle_${s}`, Q2.copy(this.chestQ).multiply(Q3.setFromEuler(EU.set(0, 0, sign * p[SHR] * 0.6, 'XYZ'))), k);
    }

    // The right hand and what it holds.
    // With the right arm gone only the post is held, in the left.
    const lefty = this.broken.arm && this.wielding, hasHaft = (this.hold3 === 'hand' && !this.broken.arm) || this.wielding;
    const dir = A.set(p[AD], p[AD + 1], p[AD + 2]).applyQuaternion(this.bodyQ).normalize(), edge = B.set(p[AE], p[AE + 1], p[AE + 2]).applyQuaternion(this.bodyQ);
    haftQ(dir, edge, this.haft ??= new Qt());
    const grip = (this.gripAt ??= new V3()).set(p[RH], p[RH + 1], p[RH + 2]).applyMatrix4(this.bodyM);
    // The head of the axe rests on the ground, it does not sink into it.
    if (hasHaft && !this.wielding && !this.stuck && upright > 0.9) {
      const tipY = D.copy(this.tipAt).applyQuaternion(this.haft).y + grip.y, floor = this.ground(grip.x, grip.z) + 0.05;
      if (tipY < floor) grip.y += floor - tipY;
    }
    this.arm('r', grip, hasHaft && !lefty ? this.haft : null, p, RP, k);
    const left = (this.leftAt ??= new V3()).set(p[LH], p[LH + 1], p[LH + 2]).applyMatrix4(this.bodyM);
    const two = hasHaft && !this.broken.arm ? clamp(p[TWO], 0, 1) : 0;
    if (two > 0) left.lerp(D.set(0, this.wielding ? 1.15 : 0.95, 0).applyQuaternion(this.haft).add(grip), two);
    this.arm('l', left, two > 0.5 || lefty ? this.haft : null, p, LP, k);

    // Legs.
    for (const f of this.feet) {
      const right = f.s === 'r', off = right ? FR : FL;
      // Spinning pivots about him; lying down the feet go with the body.
      const w = f.world.copy(f.at).sub(g.position).applyAxisAngle(UP, p[SPIN]).add(g.position);
      w.y = this.ground(w.x, w.z);
      D.set(p[off], p[off + 1], p[off + 2]).applyAxisAngle(UP, yaw);
      w.add(D);
      w.y += this.ankle + f.lift;
      const air = smooth(0, 0.35, Math.abs(lie));
      if (air > 0) w.lerp(D.set(STANCE[f.s].x + p[off], this.ankle + p[off + 1], STANCE[f.s].z + p[off + 2]).applyMatrix4(this.bodyM), air);
      const footYaw = f.yaw + p[SPIN] + (right ? -0.22 : 0.22);
      D.set(right ? -0.25 : 0.25, p[PR + (right ? 0 : 1)] > 0.8 ? -0.8 : 0, 1).applyAxisAngle(UP, footYaw);
      if (air > 0) D.lerp(E.set(0, 0, 1).applyQuaternion(this.bodyQ), air).normalize();
      this.limb(this.limbs[`leg${f.s}`], w, H.copy(D), k);
      const pitch = p[PR + (right ? 0 : 1)] + (f.step >= 0 ? Math.sin(Math.min(1, f.step) * TAU) * 0.25 : 0);
      Q2.setFromAxisAngle(UP, footYaw).multiply(Q3.setFromAxisAngle(X, pitch));
      if (air > 0) Q2.slerp(Q3.copy(this.bodyQ).multiply(Q4.setFromAxisAngle(X, pitch)), air);
      this.place(`foot_${f.s}`, Q2, k);
      this.place(`ball_${f.s}`, Q2.multiply(Q3.setFromAxisAngle(X, -Math.max(0, pitch) * 0.9)), k);
    }
    g.updateMatrixWorld(true);
  }

  arm(s, goal, haft, p, at, k) {
    const L = this.limbs[`arm${s}`], grip = this.grips[s];
    let wrist = goal, handTurn = null;
    if (haft) {
      // The fist closes around the haft; the wrist sits where that puts it.
      handTurn = (this.handQ ??= new Qt()).copy(haft).multiply(Q.copy(grip.blade).invert());
      wrist = (this.wristAt ??= new V3()).copy(grip.at).multiplyScalar(this.scale).applyQuaternion(handTurn).negate().add(goal);
    }
    const pole = (this.poleAt ??= new V3()).set(p[at], p[at + 1], p[at + 2]).applyQuaternion(this.bodyQ);
    this.limb(L, wrist, pole, k);
    const hand = this.bones[`hand_${s}`];
    this.bend(hand);
    if (handTurn) {
      const local = hand.parent.getWorldQuaternion(Q3).invert().multiply(handTurn);
      hand.quaternion.slerp(local, k);
      hand.updateWorldMatrix(false, false);
    } else this.place(`hand_${s}`, L.turn, k);
  }

  update(dt, { speed = null, face = this.group.rotation.y } = {}) {
    dt = Math.min(dt, 0.05);
    this.time += dt;
    this.group.rotation.y = face;
    if (speed !== null) this.want = speed;
    this.group.updateWorldMatrix(true, false);
    this.posture(dt);
    this.gait(dt, face);
    for (const [bone, was] of this.bent) bone.quaternion.copy(was);
    this.bent.clear();
    if (this.anim.stack.length) this.anim.update(dt, {});
    // The body's lean from blows, on a slow spring: he is heavy.
    for (let left = dt; left > 0; left -= 0.012) {
      const h = Math.min(left, 0.012);
      this.leanV.addScaledVector(this.lean, -110 * h).multiplyScalar(Math.max(0, 1 - 9 * h));
      this.lean.addScaledVector(this.leanV, h * 0.45);
    }
    this.lean.clampLength(0, 0.6);
    this.skeleton(dt, face);
    this.events();
    this.hang(dt);
    this.fallingAxe(dt);
    if (this.shreds) for (const w of this.shreds) if (!w.still) this.tumble(w, dt);
    this.points();
    this.rope.update(dt);
    this.props.write();
    if (this.broken.leg && (this.dripT -= dt) < 0 && !this.fallen) {
      this.dripT = 0.55;
      A.setFromMatrixPosition(this.bones.calf_l.matrixWorld);
      this.bleed(A.x, A.z, 0.35);
    }
    this.flash = Math.max(0, this.flash - dt * 6);
    const glow = this.flash * this.flash * 0.16;
    this.material.emissive.setScalar(glow);
    this.material2.emissive.setScalar(glow * 0.5);
  }

  /** Things that happen at a moment inside an action. */
  events() {
    const p = this.group.position, s = Math.sin(this.group.rotation.y), c = Math.cos(this.group.rotation.y);
    if (this.action === 'stomp' && !this.stomped && this.now >= this.stompFrom) {
      this.stomped = true;
      const f = this.feet[this.stompFoot ?? 0].world;
      this.thudding(1.4, f.x, f.z);
    }
    if ((this.action === 'fallBack' || this.action === 'dead') && !this.landed && this.now >= this.fellAt) {
      this.landed = true;
      const way = this.action === 'dead' ? 3.5 : -3.5;
      this.thudding(2, p.x + s * way, p.z + c * way);
    }
    if (this.action === 'down' && !this.landed && this.now >= this.thudAt) {
      this.landed = true;
      this.thudding(1.1, p.x - s, p.z - c);
    }
  }

  /** The gallows on his back: lags behind him on a damped spring, chains stretching to follow. */
  hang(dt) {
    const chest = A.setFromMatrixPosition(this.bones.spine_03.matrixWorld);
    if (Number.isNaN(this.attach.x) || this.attach.distanceToSquared(chest) > 16) { this.attach.copy(chest); this.attachV.set(0, 0, 0); }
    B.subVectors(chest, this.attach).divideScalar(Math.max(dt, 1e-3));
    C.subVectors(B, this.attachV).clampLength(0, 3);
    this.attach.copy(chest);
    this.attachV.copy(B);
    // Acceleration in his own frame pushes the top of it the other way.
    C.applyQuaternion(Q.copy(this.bodyQ).invert());
    this.springV.x -= C.z * 0.09;
    this.springV.y += C.x * 0.09;
    for (let left = dt; left > 0; left -= 0.012) {
      const h = Math.min(left, 0.012);
      this.springV.addScaledVector(this.spring, -26 * h).multiplyScalar(Math.max(0, 1 - 2.6 * h));
      this.spring.addScaledVector(this.springV, h);
    }
    const flat = Math.abs(this.pose[LIE]);
    this.spring.clampLength(0, 0.2 * (1 - flat));
    // Stays a little more upright than his back.
    Q.copy(this.chestQ).multiply(Q2.setFromEuler(EU.set(-(this.pose[CH] + this.pose[HIP]) * 0.8 * (1 - flat) + this.spring.x, 0, this.spring.y, 'XZY')));
    D.set(0, Math.min(0, this.thud) * 0.25, 0).add(chest);
    this.gallowsM.compose(D, Q, ONE);

    for (const w of this.wood) {
      if (w.free) this.tumble(w, dt);
      else if (this.hasBeam) w.m.multiplyMatrices(this.gallowsM, w.home);
    }
    if (this.wielding) this.club(dt);

    this.belts.m.compose(chest, this.chestQ, ONE);
    for (const chain of this.chains) {
      const from = E.copy(chain.from).applyMatrix4(this.hasBeam ? this.gallowsM : this.belts.m);
      const over = F.copy(chain.over).applyMatrix4(this.belts.m), to = G.copy(chain.to).applyMatrix4(this.belts.m);
      const n = chain.links.length;
      chain.links.forEach((link, i) => {
        const u = i / (n - 1), first = u < 0.55, t = first ? u / 0.55 : (u - 0.55) / 0.45;
        const a = first ? from : over, c = first ? over : to;
        B.lerpVectors(a, c, t);
        B.y -= Math.sin(t * Math.PI) * (first ? 0.18 : 0.05);
        C.subVectors(c, a).normalize();
        link.m.compose(B, Q2.setFromUnitVectors(UP, C), ONE);
      });
    }
    for (const w of this.wounds) if (w.piece.on) w.piece.m.compose(D.setFromMatrixPosition(this.bones[w.bone].matrixWorld), Q2.setFromRotationMatrix(M2.extractRotation(this.bones[w.bone].matrixWorld)).multiply(Q3.copy(this.rest[w.bone].q).invert()), ONE);
  }

  tumble(w, dt) {
    if (!w.still) {
      w.vel.y -= 14 * dt;
      w.pos.addScaledVector(w.vel, dt);
      const turn = w.spin.length();
      if (turn > 1e-3) w.q.premultiply(Q.setFromAxisAngle(A.copy(w.spin).divideScalar(turn), turn * dt));
      // How high its middle must be for neither end to be underground.
      const axis = B.set(0, 1, 0).applyQuaternion(w.q);
      let low = Math.abs(axis.y) * w.half + w.thick / 2;
      if (w.flat) { low = 0; for (let i = 0; i < w.flat.length; i += 3) low = Math.max(low, -D.fromArray(w.flat, i).applyQuaternion(w.q).y); low -= 0.05; }
      const floor = this.ground(w.pos.x, w.pos.z) + low;
      if (w.pos.y < floor) {
        w.pos.y = floor;
        w.vel.multiplyScalar(0.55);
        w.vel.y = Math.abs(w.vel.y) * 0.3;
        w.spin.multiplyScalar(0.5);
        // Topple until it lies flat.
        C.set(axis.x, 0, axis.z);
        if (C.lengthSq() < 1e-3) C.set(1, 0, 0);
        C.normalize();
        if (axis.y < 0) C.negate();
        w.q.premultiply(Q.setFromUnitVectors(axis, C).slerp(Q2.identity(), 0.6));
        if (Math.abs(axis.y) < 0.03 && w.vel.lengthSq() < 0.3) w.still = true;
      }
    }
    w.m.compose(w.pos, w.q, ONE);
  }

  /** The post torn from his back and held in both fists, its broken beam still on the end. */
  club(dt) {
    this.wield = Math.min(1, this.wield + dt / 0.8);
    const k = both(this.wield), h = this.post.half;
    const s = this.broken.arm ? 'l' : 'r', fist = this.bones[`hand_${s}`];
    const hand = B.copy(this.grips[s].at).multiplyScalar(this.scale).applyQuaternion(fist.getWorldQuaternion(Q)).add(C.setFromMatrixPosition(fist.matrixWorld));
    const dir = D.set(0, 1, 0).applyQuaternion(this.haft);
    // Gripped a metre from its foot.
    M2.compose(C.copy(hand).addScaledVector(dir, h - 1.1), this.haft, ONE);
    if (k < 1) {
      this.postFrom.decompose(E, Q, F);
      M2.decompose(G, Q2, F);
      M2.compose(E.lerp(G, k), Q.slerp(Q2, k), ONE);
    }
    this.post.m.copy(M2);
    this.beam.m.multiplyMatrices(this.post.m, M.compose(E.set(0, h - 0.35, 0.75), Q.setFromAxisAngle(X, Math.PI / 2), F.set(1, 0.45, 1)));
    this.post.m.decompose(this.post.pos, this.post.q, F);
    this.beam.on = true;
  }

  fallingAxe(dt) {
    if (this.hold3 !== 'falling') return;
    this.axeT = Math.min(1, this.axeT + dt / 0.55);
    const k = this.axeT;
    this.axe.position.lerpVectors(this.axeFrom, this.axeGoalPos, k);
    this.axe.position.y = lerp(this.axeFrom.y, this.axeGoalPos.y, k * k);
    this.axe.quaternion.slerpQuaternions(this.axeFromQ, this.axeGoal, k * k);
    if (k >= 1) {
      this.hold3 = 'ground';
      this.onStep?.(this.axe.position.x, this.axe.position.z, 0.6);
    }
  }

  /** Where he can be hit. */
  points() {
    this.mark('head', this.boneAt('Head', A).add(B.set(0, 0.45, 0).applyQuaternion(this.chestQ)), 0.75);
    this.mark('armR', this.boneAt('lowerarm_r', A).add(this.boneAt('hand_r', B)).multiplyScalar(0.5), 0.9, !this.broken.arm);
    this.mark('legL', this.boneAt('calf_l', A), 0.85);
    this.mark('legR', this.boneAt('calf_r', A), 0.85);
    this.mark('gallows', A.set(0, 1.2, -1.45).applyMatrix4(this.gallowsM), 1.7, this.hasBeam);
  }
  boneAt(bone, out) { return out.setFromMatrixPosition(this.bones[bone].matrixWorld); }
  mark(name, at, r, on = true) { const p = this.hitParts[name]; p.x = at.x; p.y = at.y; p.z = at.z; p.r = r; p.on = on; }

  dispose() {
    this.rope.dispose();
    this.props.mesh.geometry.dispose();
    this.material2.dispose();
    this.axe.geometry.dispose();
    this.axeMaterial.dispose();
    this.axe.removeFromParent();
    this.drips.geometry.dispose();
    this.drips.material.dispose();
    this.drips.dispose();
    this.skin.geometry.dispose();
    this.loose.removeFromParent();
    super.dispose();
  }
}
