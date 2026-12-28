// Everything between the ground and the camera: light, fog, drifting mist, dust and blood.
import * as THREE from 'three';
import { CURSED_Z, smooth } from '../../shared/world.js';
import { shared } from './look.js';

const c = (h) => new THREE.Color(h);
const DAY = { fog: c(0x6d6f70), sky: c(0x9aa0a6), earth: c(0x3d3831), sun: c(0xe2d2b4), rim: c(0x59616a), density: 0.0105, ambient: 2.1, key: 4.6 };
const NIGHT = { fog: c(0x0d1015), sky: c(0x36435a), earth: c(0x0f0e10), sun: c(0x7f95bd), rim: c(0x3d4f70), density: 0.017, ambient: 1.5, key: 1.9 };
const CURSE = c(0x2a1412);

export class Air {
  constructor(scene, { shadows, lights }) {
    this.scene = scene;
    scene.background = new THREE.Color();
    scene.fog = new THREE.FogExp2(0, 0.012);
    this.sky = new THREE.HemisphereLight();
    this.sun = new THREE.DirectionalLight();
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(shadows);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.05;
    Object.assign(this.sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 110 });
    this.lantern = new THREE.PointLight(0xffa35c, 0, 15, 1.7);
    this.pool = Array.from({ length: lights }, () => new THREE.PointLight(0xffa050, 0, 17, 1.6));
    scene.add(this.sky, this.sun, this.sun.target, this.lantern, ...this.pool);
    this.night = 0;
    this.curse = 0;
    this.lamps = [];
  }

  update(dt, focus, night) {
    this.night = night;
    this.curse += ((focus.z < CURSED_Z + 12 ? 1 : 0) - this.curse) * (1 - Math.exp(-0.7 * dt));
    const { scene, sky, sun } = this, mixC = (out, k) => out.lerpColors(DAY[k], NIGHT[k], night), mixN = (k) => DAY[k] + (NIGHT[k] - DAY[k]) * night;
    mixC(scene.fog.color, 'fog').lerp(CURSE, this.curse * 0.55 * (1 - night * 0.4));
    scene.background.copy(scene.fog.color);
    shared.sky.value.copy(scene.fog.color);
    scene.fog.density = mixN('density') + this.curse * 0.005;
    mixC(sky.color, 'sky');
    mixC(sky.groundColor, 'earth');
    sky.intensity = mixN('ambient') * (1 - this.curse * 0.25);
    mixC(sun.color, 'sun');
    sun.intensity = mixN('key') * (1 - this.curse * 0.35);
    mixC(shared.rim.value, 'rim');

    // The shadow box follows in whole texels so shadow edges do not crawl.
    const step = 52 / sun.shadow.mapSize.x, x = Math.round(focus.x / step) * step, z = Math.round(focus.z / step) * step;
    sun.target.position.set(x, focus.y, z);
    sun.position.set(x - 34, focus.y + 40, z - 26);

    const t = shared.time.value, flicker = (i) => 0.86 + 0.14 * Math.sin(t * 9.1 + i * 2.3) * Math.sin(t * 5.3 + i);
    this.lantern.position.set(focus.x + 0.5, focus.y + 2.1, focus.z + 0.7);
    this.lantern.intensity = 26 * smooth(0.25, 0.8, night) * flicker(7);
    // The nearest lamps get the real lights. Each one fades with distance, so handing a light over is never seen.
    const near = this.lamps.map((l) => ({ l, d: Math.hypot(l.x - focus.x, l.z - focus.z) })).sort((a, b) => a.d - b.d);
    this.pool.forEach((light, i) => {
      const n = near[i];
      if (!n) { light.intensity = 0; return; }
      light.position.set(n.l.x, n.l.y, n.l.z);
      light.intensity = (n.l.fire ? 60 : 34) * (n.l.fire ? 0.35 + 0.65 * night : smooth(0.2, 0.7, night)) * (1 - smooth(22, 34, n.d)) * flicker(i);
    });
  }
}

/** Slow banks of ground mist draped over the land at knee height, so legs and hooves wade through them. */
export class Mist {
  constructor(count) {
    // Counted by hand, not painted on a canvas: browsers that guard against tracking stir coloured noise into every canvas,
    // and a sheet this faint would show it as a rainbow on the ground.
    const N = 128, data = new Uint8Array(N * N * 4).fill(255), thin = new Float32Array(N * N).fill(1);
    for (let i = 0; i < 26; i++) {
      // Every puff stays inside the picture, otherwise the sheet shows its edges.
      const x = 34 + Math.random() * 60, y = 34 + Math.random() * 60, r = Math.min(34, x, y, N - x, N - y) * (0.6 + Math.random() * 0.4);
      for (let v = 0; v < N; v++) for (let u = 0; u < N; u++) thin[v * N + u] *= 1 - 0.13 * Math.max(0, 1 - Math.hypot(u + 0.5 - x, v + 0.5 - y) / r);
    }
    thin.forEach((t, i) => { data[i * 4 + 3] = (1 - t) * 255; });
    const map = new THREE.DataTexture(data, N, N);
    map.magFilter = map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    this.material = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, fog: false });
    this.puffs = Array.from({ length: count }, () => ({ x: Math.random() * 80, z: Math.random() * 80, v: 0.4 + Math.random() * 0.9, s: 0.7 + Math.random() * 0.8, lift: 0.5 + Math.random() * 0.8 }));
    const nx = 8, nz = 6, uv = [], idx = [];
    this.shape = [];
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) this.shape.push([(i / nx - 0.5) * 26, (j / nz - 0.5) * 18]);
    for (let n = 0; n < count; n++) for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      uv.push(i / nx, j / nz);
      const k = n * this.shape.length + j * (nx + 1) + i;
      if (i < nx && j < nz) idx.push(k, k + nx + 1, k + 1, k + 1, k + nx + 1, k + nx + 2);
    }
    const geometry = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(count * this.shape.length * 3), 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.pos);
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(idx);
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }
  update(dt, focus, air, ground) {
    const around = (v, mid) => mid + ((((v - mid) % 80) + 120) % 80) - 40, out = this.pos.array;
    let k = 0;
    for (const f of this.puffs) {
      f.x += f.v * dt;
      const x = around(f.x, focus.x), z = around(f.z, focus.z - 8);
      for (const [ox, oz] of this.shape) {
        const px = x + ox * f.s, pz = z + oz * f.s;
        out[k++] = px; out[k++] = ground(px, pz) + f.lift; out[k++] = pz;
      }
    }
    this.pos.needsUpdate = true;
    this.material.color.copy(air.scene.fog.color).multiplyScalar(1.5).addScalar(0.02);
    this.material.opacity = 0.24 + 0.4 * air.night;
  }
}

/** One pool of soft square motes for dust, blood, sparks and smoke. */
export class Motes {
  constructor(max) {
    this.max = max;
    this.next = 0;
    this.live = Array.from({ length: max }, () => null);
    const g = (this.geometry = new THREE.BufferGeometry());
    this.pos = new THREE.BufferAttribute(new Float32Array(max * 3), 3);
    this.tint = new THREE.BufferAttribute(new Float32Array(max * 4), 4);
    this.size = new THREE.BufferAttribute(new Float32Array(max), 1);
    g.setAttribute('position', this.pos);
    g.setAttribute('tint', this.tint);
    g.setAttribute('size', this.size);
    this.uniforms = { uScale: { value: 1 }, uFog: { value: new THREE.Color() }, uDensity: { value: 0 } };
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false,
      vertexShader: `attribute vec4 tint; attribute float size; uniform float uScale; varying vec4 vTint; varying float vDepth;
        void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vTint = tint; vDepth = -p.z; gl_Position = projectionMatrix * p; gl_PointSize = size * uScale / vDepth; }`,
      fragmentShader: `uniform vec3 uFog; uniform float uDensity; varying vec4 vTint; varying float vDepth;
        void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = vTint.a * (1.0 - smoothstep(0.35, 1.0, d)); if (a < 0.01) discard;
          float f = 1.0 - exp(-uDensity * uDensity * vDepth * vDepth); gl_FragColor = vec4(mix(vTint.rgb, uFog, f), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
  }
  add(x, y, z, { vx = 0, vy = 0, vz = 0, size = 0.3, grow = 0, life = 1, color, alpha = 0.6, drag = 1.5, fall = 0 }) {
    this.live[this.next] = { x, y, z, vx, vy, vz, size, grow, life, age: 0, color, alpha, drag, fall };
    this.next = (this.next + 1) % this.max;
  }
  /** Dust kicked up at a point, thrown roughly along (dx, dz). */
  dust(x, y, z, dx, dz, k, color) {
    for (let i = 0; i < 2 + k * 3; i++) {
      this.add(x + (Math.random() - 0.5) * 0.4, y + 0.08, z + (Math.random() - 0.5) * 0.4, {
        vx: dx * (0.4 + Math.random()) + (Math.random() - 0.5) * 0.9, vz: dz * (0.4 + Math.random()) + (Math.random() - 0.5) * 0.9, vy: 0.35 + Math.random() * 0.9 * k,
        size: 0.35 + Math.random() * 0.4 * k, grow: 1.5 + k, life: 0.6 + Math.random() * 0.8, alpha: 0.16 + 0.14 * k, color, drag: 2.2,
      });
    }
  }
  update(dt, air, scale) {
    this.uniforms.uScale.value = scale;
    this.uniforms.uFog.value.copy(air.scene.fog.color);
    this.uniforms.uDensity.value = air.scene.fog.density;
    this.live.forEach((p, i) => {
      if (!p) return;
      p.age += dt;
      if (p.age >= p.life) { this.live[i] = null; this.size.array[i] = 0; this.tint.array[i * 4 + 3] = 0; return; }
      const slow = Math.exp(-p.drag * dt), t = p.age / p.life;
      p.vx *= slow; p.vz *= slow; p.vy = p.vy * slow - p.fall * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.size += p.grow * dt * (1 - t);
      this.pos.array.set([p.x, p.y, p.z], i * 3);
      this.tint.array.set([p.color.r, p.color.g, p.color.b, p.alpha * (1 - t) * Math.min(1, t * 8)], i * 4);
      this.size.array[i] = p.size;
    });
    this.pos.needsUpdate = this.tint.needsUpdate = this.size.needsUpdate = true;
  }
}
