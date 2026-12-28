// The ground, the dead grass on it, and every tree, rock and barrel that stands on it.
import * as THREE from 'three';
import { CURSED_Z, HALF, PLACES, PROPS, height, noise, rng, roadDistance, smooth } from '../../shared/world.js';
import { DRESSING } from '../../shared/layout.js';
import { noir, shared } from './look.js';
import { STREET_READ } from './street.js';

const CHUNKS = 10;

/** The drawn surface as a height table: feet, hooves and mist sit exactly on what is seen, and lookups are cheap. */
export class Surface {
  constructor(seg) {
    this.seg = seg;
    this.cells = CHUNKS * seg;
    this.step = (HALF * 2) / this.cells;
    this.row = this.cells + 3; // one spare sample on every side for normals
    this.h = new Float32Array(this.row * this.row);
    for (let j = 0; j < this.row; j++) for (let i = 0; i < this.row; i++) this.h[j * this.row + i] = height((i - 1) * this.step - HALF, (j - 1) * this.step - HALF);
    this.at = this.at.bind(this);
  }
  sample(i, j) { return this.h[(j + 1) * this.row + i + 1]; }
  at(x, z) {
    const fx = Math.min(this.cells - 1e-3, Math.max(0, (x + HALF) / this.step)), fz = Math.min(this.cells - 1e-3, Math.max(0, (z + HALF) / this.step));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, b = this.sample(i + 1, j), c = this.sample(i, j + 1);
    // Same diagonal as the triangles of the mesh.
    return u + v < 1 ? this.sample(i, j) * (1 - u - v) + b * u + c * v : this.sample(i + 1, j + 1) * (u + v - 1) + b * (1 - v) + c * (1 - u);
  }
}

export function buildGround({ mud, rocks, road, street }, surface) {
  const group = new THREE.Group(), { seg, step: d } = surface, row = seg + 1;
  const material = new THREE.MeshLambertMaterial({ map: mud });
  material.onBeforeCompile = (s) => {
    s.uniforms.uRocks = { value: rocks };
    s.uniforms.uRoad = { value: road };
    s.uniforms.uStreet = { value: street };
    s.uniforms.uSky = shared.sky;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 splat; varying vec2 vSplat; varying vec2 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSplat = splat; vGround = position.xz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uRocks; uniform sampler2D uRoad; uniform sampler2D uStreet; uniform vec3 uSky; varying vec2 vSplat; varying vec2 vGround;')
      .replace('#include <map_fragment>', `
        ${STREET_READ}
        vec3 wide = texture2D(map, vGround.yx / 23.0).rgb;
        float broken = wide.g * 2.2;
        vec3 soil = texture2D(map, vGround / 5.2).rgb * (0.45 + broken * 0.75);
        vec3 stone = texture2D(uRocks, vGround / 6.1).rgb * 0.8;
        vec3 track = texture2D(uRoad, vGround / 3.7).rgb * (0.75 + broken * 0.35);
        soil = mix(vec3(dot(soil, vec3(0.35, 0.5, 0.15))), soil, 0.3) * vec3(1.08, 1.0, 0.9);
        vec3 land = mix(soil, stone, smoothstep(0.35, 0.75, vSplat.y + (broken - 0.5) * 0.5));
        land = mix(land, track, smoothstep(0.25, 0.8, vSplat.x + (broken - 0.5) * 0.45));
        // The town stands on trodden mud: dark and damp where carts pass, pale and dusty where people do.
        float low = max(0.0, 0.5 - street.r) * 2.0, high = max(0.0, street.r - 0.5) * 2.0, damp = smoothstep(0.02, 0.5, street.g), water = smoothstep(0.52, 0.6, street.g), depth = smoothstep(0.55, 1.0, street.g);
        float clod = texture2D(map, vGround.yx / 9.0).g * 2.4;
        vec3 clay = mix(soil * vec3(1.05, 0.97, 0.88), track * vec3(1.06, 1.0, 0.92), smoothstep(0.3, 0.75, clod + (broken - 0.5) * 0.6));
        clay = mix(clay, track * vec3(1.25, 1.16, 1.02), street.a * 0.6);
        clay = mix(clay, vec3(0.30, 0.23, 0.12) * (0.5 + clod), street.b * 0.55);
        clay *= (1.0 - 0.42 * low) * (1.0 + 0.35 * high) * (1.0 - 0.6 * damp);
        land = mix(land, clay, inTown);
        land = mix(land, mix(land * 0.7, vec3(0.016, 0.014, 0.011), depth), water);
        // North of the border the earth is burnt.
        float burnt = smoothstep(${(CURSED_Z + 26).toFixed(1)}, ${(CURSED_Z - 18).toFixed(1)}, vGround.y + (broken - 0.5) * 22.0);
        land = mix(land, vec3(dot(land, vec3(0.3, 0.6, 0.1))) * vec3(0.5, 0.36, 0.34), burnt);
        diffuseColor.rgb = land;`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        normal = normalize(normal + (viewMatrix * vec4(-slope.x, 0.0, -slope.y, 0.0)).xyz * 4.2 * (1.0 - water));`)
      // Standing water gives back the sky, more of it the lower one looks.
      .replace('#include <opaque_fragment>', `
        vec3 eyeward = normalize(vViewPosition);
        float glance = pow(1.0 - clamp(dot(eyeward, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), 0.0, 1.0), 2.0);
        float cloud = texture2D(map, vGround.yx / 11.0 + eyeward.xy * 0.12).g * 2.4;
        outgoingLight += uSky * water * (0.25 + 0.75 * depth) * (0.16 + 0.75 * glance) * (0.35 + 1.1 * cloud * cloud);
        #include <opaque_fragment>`);
  };
  for (let cz = 0; cz < CHUNKS; cz++) for (let cx = 0; cx < CHUNKS; cx++) {
    const x0 = -HALF + cx * seg * d, z0 = -HALF + cz * seg * d, at = (i, j) => surface.sample(cx * seg + i, cz * seg + j);
    const pos = new Float32Array(row * row * 3), nor = new Float32Array(row * row * 3), splat = new Float32Array(row * row * 2), idx = [];
    for (let j = 0, k = 0; j < row; j++) for (let i = 0; i < row; i++, k++) {
      const x = x0 + i * d, z = z0 + j * d;
      pos.set([x, at(i, j), z], k * 3);
      const nx = at(i - 1, j) - at(i + 1, j), nz = at(i, j - 1) - at(i, j + 1), l = Math.hypot(nx, 2 * d, nz);
      nor.set([nx / l, (2 * d) / l, nz / l], k * 3);
      const street = 1 - smooth(9, 26, Math.hypot(x - PLACES.town.x, (z - PLACES.town.z) * 0.5));
      splat[k * 2] = Math.max(1 - smooth(1.2, 4.2, roadDistance(x, z)), street * 0.9);
      splat[k * 2 + 1] = smooth(0.5, 0.75, noise(x / 30 - 5, z / 30 + 3)) * 0.8 + smooth(0.12, 0.3, 1 - (2 * d) / l) * 0.9;
      if (i < seg && j < seg) idx.push(k, k + row, k + 1, k + 1, k + row, k + row + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('splat', new THREE.BufferAttribute(splat, 2));
    g.setIndex(idx);
    const mesh = new THREE.Mesh(g, material);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  return group;
}

/** Dry tufts that shiver in the wind and part around whoever walks through. */
export function buildGrass(count, feet, surface) {
  const group = new THREE.Group(), r = rng(99), side = 8, size = (HALF * 2) / side;
  const verts = [], tips = [];
  for (let b = 0; b < 8; b++) {
    const a = r() * 6.28, lean = 0.08 + r() * 0.26, tall = 0.22 + r() * 0.42, w = 0.014 + r() * 0.012, ox = (r() - 0.5) * 0.5, oz = (r() - 0.5) * 0.5;
    const c = Math.cos(a), s = Math.sin(a);
    verts.push(ox - s * w, 0, oz + c * w, ox + s * w, 0, oz - c * w, ox + c * lean, tall, oz + s * lean);
    tips.push(0, 0, 1);
  }
  const blade = new THREE.BufferGeometry();
  blade.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  blade.setAttribute('normal', new THREE.Float32BufferAttribute(verts.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  blade.setAttribute('tip', new THREE.Float32BufferAttribute(tips, 1));
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  material.onBeforeCompile = (s) => {
    s.uniforms.uTime = shared.time;
    s.uniforms.uFeet = { value: feet };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float tip; uniform float uTime; uniform vec4 uFeet; varying float vTip;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vTip = tip;
        vec3 root = instanceMatrix[3].xyz;
        float gust = sin(uTime * 1.7 + root.x * 0.13 + root.z * 0.09) + 0.5 * sin(uTime * 4.3 + root.x * 0.7);
        vec2 away = root.xz - uFeet.xy;
        float press = 1.0 - smoothstep(0.2, uFeet.w, length(away));
        transformed.xz += tip * (vec2(0.09, 0.03) * gust + normalize(away + 0.001) * press * 0.6);
        transformed.y *= 1.0 - tip * press * 0.6;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vTip;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 0.4 + 0.8 * vTip;')
      // Both sides of a blade are lit like the ground it grows from.
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
  };
  const bins = Array.from({ length: side * side }, () => []), m = new THREE.Matrix4(), e = new THREE.Euler(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), tint = new THREE.Color();
  for (let n = 0, tries = 0; n < count && tries < count * 8; tries++) {
    const x = (r() * 2 - 1) * (HALF - 26), z = (r() * 2 - 1) * (HALF - 26);
    if (r() > smooth(0.3, 0.75, noise(x / 17 + 3, z / 17 + 8)) || roadDistance(x, z) < 3.4 || (z < CURSED_Z && r() < 0.75)) continue;
    if (Math.hypot(x, z - PLACES.town.z) < 34) continue;
    bins[Math.floor((z + HALF) / size) * side + Math.floor((x + HALF) / size)].push([x, z, r(), r()]);
    n++;
  }
  for (const bin of bins) {
    if (!bin.length) continue;
    const mesh = new THREE.InstancedMesh(blade, material, bin.length);
    bin.forEach(([x, z, a, b], i) => {
      m.compose(p.set(x, surface.at(x, z) - 0.03, z), q.setFromEuler(e.set(0, a * 6.28, 0)), sc.setScalar(0.8 + b * 0.9));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, tint.setHex(0x857a68).multiplyScalar(0.6 + a * 0.55));
    });
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/** Every loose object in one batched mesh: one draw call, culled one by one. */
export function buildProps(models) {
  const items = [...PROPS, ...DRESSING], kinds = Object.values(models);
  const count = kinds.reduce((s, g) => [s[0] + g.attributes.position.count, s[1] + g.index.count], [0, 0]);
  const mesh = new THREE.BatchedMesh(items.length, count[0], count[1], noir({}, { fade: true }));
  const ids = Object.fromEntries(Object.entries(models).map(([name, g]) => [name, mesh.addGeometry(g)]));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (const o of items) {
    const wild = Math.sin(o.x * 12.9 + o.z * 78.2) * 0.05; // nothing out here stands quite straight
    m.compose(new THREE.Vector3(o.x, height(o.x, o.z) - 0.06, o.z), q.setFromEuler(e.set(wild, o.rot, wild * 1.4)), new THREE.Vector3(o.s, o.s, o.s));
    mesh.setMatrixAt(mesh.addInstance(ids[o.kind]), m);
  }
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
