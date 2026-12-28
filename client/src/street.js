// The ground of the town: ruts cut by carts, standing water, straw, hoofprints and boards thrown over the mud.
// Where everything lies is in shared/street.js; here it becomes a relief for the ground shader and a few static meshes.
// The relief is computed by hand and not on a canvas: browsers that guard against tracking spoil canvas pixels.
import * as THREE from 'three';
import { BUILDINGS, PLACES, noise, rng, smooth } from '../../shared/world.js';
import { PLANKS, PUDDLES, RUTS, STRAW, TRODDEN } from '../../shared/street.js';
import { noir } from './look.js';

export const STREET = { x: PLACES.town.x, z: PLACES.town.z, size: 112 };
const WHEELS = 0.75, STEP = 0.07; // metres from the middle of a cart to its wheel; between two stamps along a rut

/** A smooth line through the points, one place every STEP metres: [x, z, side x, side z]. */
function* along(points) {
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, c, d] = [points[Math.max(0, i - 1)], points[i], points[i + 1], points[Math.min(points.length - 1, i + 2)]];
    const n = Math.max(1, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / STEP));
    const at = (k, u) => 0.5 * (2 * b[k] + (c[k] - a[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u * u + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * u * u * u);
    const way = (k, u) => c[k] - a[k] + 2 * (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u + 3 * (3 * b[k] - a[k] - 3 * c[k] + d[k]) * u * u;
    for (let j = 0; j < n; j++) { const u = j / n, x = way(0, u), z = way(1, u), l = Math.hypot(x, z) || 1; yield [at(0, u), at(1, u), z / l, -x / l]; }
  }
}

/** r: height, 0.5 is level; g: water; b: straw; a: earth trodden to dust. */
export function bakeStreet(phone) {
  const n = phone ? 1024 : 2048, cell = STREET.size / n, x0 = STREET.x - STREET.size / 2, z0 = STREET.z - STREET.size / 2, r = rng(77);
  const deep = new Float32Array(n * n), rim = new Float32Array(n * n), data = new Uint8Array(n * n * 4);
  const stamp = (x, z, far, put) => {
    const i0 = Math.max(0, Math.floor((x - far - x0) / cell)), i1 = Math.min(n - 1, Math.ceil((x + far - x0) / cell)), j1 = Math.min(n - 1, Math.ceil((z + far - z0) / cell));
    for (let j = Math.max(0, Math.floor((z - far - z0) / cell)); j <= j1; j++) for (let i = i0; i <= i1; i++) put(j * n + i, x0 + (i + 0.5) * cell - x, z0 + (j + 0.5) * cell - z);
  };
  const groove = (x, z, w, depth) => stamp(x, z, w * 2.6, (k, dx, dz) => {
    const d = Math.hypot(dx, dz) / w;
    deep[k] = Math.max(deep[k], depth * (1 - smooth(0.55, 1.15, d)));
    rim[k] = Math.max(rim[k], depth * 0.5 * smooth(0.8, 1.4, d) * (1 - smooth(1.4, 2.5, d)));
  });
  const print = (x, z, a, size, depth) => stamp(x, z, size * 1.6, (k, dx, dz) => {
    const s = Math.sin(a), c = Math.cos(a), d = Math.hypot((dx * c - dz * s) / 0.8, dx * s + dz * c) / size;
    deep[k] = Math.max(deep[k], depth * (1 - smooth(0.6, 1.1, d)));
  });

  for (const { points, w } of RUTS) for (const [x, z, sx, sz] of along(points)) {
    // A wheel rides up over hard places, so no rut is cut evenly, and some of it has fallen in.
    for (const side of [-WHEELS, WHEELS]) {
      const wx = x + sx * side, wz = z + sz * side, firm = noise(wx / 2.3 + side * 9, wz / 2.3);
      groove(wx + (noise(wx * 1.7, wz * 1.7) - 0.5) * 0.12, wz, w * (0.5 + 0.3 * firm), 0.25 + 0.75 * smooth(0.15, 0.7, firm));
    }
    // The horse walked between the wheels.
    if (r() < 0.085) print(x + sx * (r() - 0.5) * 0.7, z + sz * (r() - 0.5) * 0.7, Math.atan2(-sz, sx) + (r() - 0.5) * 0.5, 0.1, 0.55);
  }
  for (const t of TRODDEN) for (let i = 0; i < t.r * t.r * 9; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * t.r; print(t.x + Math.sin(a) * d, t.z + Math.cos(a) * d, r() * 6.28, 0.09 + r() * 0.05, 0.2 + r() * 0.25); }

  for (const p of PUDDLES) {
    const s = Math.sin(p.rot), c = Math.cos(p.rot);
    stamp(p.x, p.z, Math.max(p.rx, p.rz) * 1.8, (k, dx, dz) => {
      const x = p.x + dx, z = p.z + dz, q = Math.hypot((dx * c - dz * s) / p.rx, (dx * s + dz * c) / p.rz) + (noise(x * 1.3, z * 1.3) - 0.5) * 0.7 + (noise(x * 5, z * 5) - 0.5) * 0.16 - deep[k] * 0.22 + rim[k] * 0.3;
      data[k * 4 + 1] = Math.max(data[k * 4 + 1], 255 * (1 - smooth(0.72, 1.45, q)));
    });
  }
  const patch = (list, channel, edge) => { for (const p of list) stamp(p.x, p.z, p.r * 1.3, (k, dx, dz) => { const x = p.x + dx, z = p.z + dz; data[k * 4 + channel] = Math.max(data[k * 4 + channel], 255 * (1 - smooth(0.35, 1.05, Math.hypot(dx, dz) / p.r + (noise(x * edge, z * edge) - 0.5) * 0.6))); }); };
  patch(STRAW, 2, 3);
  patch(TRODDEN, 3, 1.4);

  for (let k = 0; k < deep.length; k++) data[k * 4] = 255 * Math.min(1, Math.max(0, 0.5 + (rim[k] * (1 - deep[k]) - deep[k]) * 0.5));
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = phone ? 2 : 8;
  t.needsUpdate = true;
  return t;
}

/** What lies on top: loose boards and stalks of straw. */
export function buildStreet({ planks, ground, phone }) {
  const group = new THREE.Group(), r = rng(78), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), tint = new THREE.Color();

  const board = new THREE.BoxGeometry(1, 1, 1), uv = board.attributes.uv, at = board.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, at.getZ(i) * 0.6, at.getX(i) * 0.075 + 0.04); // one board of the picture, along the grain
  board.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(at.count * 3).fill(1), 3));
  const boards = new THREE.InstancedMesh(board, noir({ map: planks }), PLANKS.length);
  PLANKS.forEach(({ x, z, rot, len, w }, i) => {
    const c = Math.cos(rot), n = Math.sin(rot), slope = Math.atan2(ground(x - n * len / 2, z - c * len / 2) - ground(x + n * len / 2, z + c * len / 2), len);
    m.compose(p.set(x, ground(x, z) + 0.025, z), q.setFromEuler(e.set(slope + (r() - 0.5) * 0.03, rot, (r() - 0.5) * 0.14, 'YXZ')), s.set(w, 0.05, len));
    boards.setMatrixAt(i, m);
    boards.setColorAt(i, tint.setHex(0xaea191).multiplyScalar(1.5 + r() * 0.8));
  });
  boards.castShadow = boards.receiveShadow = true;

  const stalk = new THREE.BufferGeometry(), dry = [];
  stalk.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.35, 0.06, 0.55, -0.5, 0, 0, 0.35, 0.06, 0.55, -0.35, 0.06, 0.55, -0.35, 0.06, 0.55, 0.35, 0.06, 0.55, 0.1, 0.015, 1], 3));
  stalk.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 27 }, (_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  for (const t of STRAW) for (let i = 0; i < t.r * t.r * (phone ? 45 : 130); i++) {
    const a = r() * 6.28, d = Math.pow(r(), 0.7) * t.r * 1.15, x = t.x + Math.sin(a) * d, z = t.z + Math.cos(a) * d;
    if (!BUILDINGS.some((b) => { const c = Math.cos(b.rot), n = Math.sin(b.rot), dx = x - b.x, dz = z - b.z; return Math.abs(dx * c - dz * n) < b.w / 2 && Math.abs(dx * n + dz * c) < b.d / 2; })) dry.push([x, z]);
  }
  const hay = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  // Both sides of a stalk are lit like the ground it lies on.
  hay.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'); };
  const straw = new THREE.InstancedMesh(stalk, hay, dry.length);
  dry.forEach(([x, z], i) => {
    m.compose(p.set(x, ground(x, z) + 0.008 + r() * 0.03, z), q.setFromEuler(e.set((r() - 0.6) * 0.35, r() * 6.28, 0, 'YXZ')), s.set(0.014, 1, 0.16 + r() * 0.24));
    straw.setMatrixAt(i, m);
    straw.setColorAt(i, tint.setHex(r() < 0.3 ? 0x6f6042 : 0x9c8757).multiplyScalar(0.7 + r() * 0.6));
  });
  straw.receiveShadow = true;
  group.add(boards, straw);
  return group;
}

/** For the ground shader: reads the relief at vGround and leaves `street`, `inTown` and the slope behind. */
export const STREET_READ = `
  vec2 streetAt = (vGround - vec2(${STREET.x.toFixed(1)}, ${STREET.z.toFixed(1)})) / ${STREET.size.toFixed(1)} + 0.5;
  float inTown = 1.0 - smoothstep(0.40, 0.49, length(streetAt - 0.5));
  vec4 street = mix(vec4(0.5, 0.0, 0.0, 0.0), texture2D(uStreet, streetAt), inTown);
  const float bit = 0.055 / ${STREET.size.toFixed(1)};
  vec2 slope = inTown * vec2(texture2D(uStreet, streetAt + vec2(bit, 0.0)).r - texture2D(uStreet, streetAt - vec2(bit, 0.0)).r, texture2D(uStreet, streetAt + vec2(0.0, bit)).r - texture2D(uStreet, streetAt - vec2(0.0, bit)).r);`;
