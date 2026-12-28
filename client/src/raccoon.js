import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Group the facets by moving part. Every mount shares the same meshes.
const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.94 });
const soot = 0x262529, fur = 0x958f87, cream = 0xe9dbc1, dark = 0x514b49, leather = 0x76412a;
const shapes = new Map();
export function piece(parent, key, x, y, z, draw) {
  if (!shapes.has(key)) {
    const parts = [];
    draw((color, x, y, z, w, h, d, tilt = 0, roll = 0) => {
      const g = new THREE.IcosahedronGeometry(1, 1);
      const c = new THREE.Color(color), attr = g.attributes.position;
      const colors = new Float32Array(attr.count * 3);
      for (let i = 0; i < attr.count; i++) c.toArray(colors, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      g.scale(w, h, d).rotateX(tilt).rotateZ(roll).translate(x, y, z);
      parts.push(g);
    });
    shapes.set(key, mergeGeometries(parts));
    parts.forEach((g) => g.dispose());
  }
  const mesh = new THREE.Mesh(shapes.get(key), material);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

export function raccoon() {
  const group = new THREE.Group();
  const body = piece(group, 'coat', 0, 0.83, 0, (oval) => {
    oval(fur, 0, 0, 0, .64, .62, 1.14);
    oval(dark, 0, .07, -.5, .65, .56, .76);
    oval(cream, 0, -.02, .68, .55, .51, .49);
    oval(0x782d22, 0, .41, -.07, .64, .28, .58);
    oval(leather, 0, .58, -.05, .52, .16, .53);
    oval(0x49271a, 0, .68, -.42, .48, .18, .16);
    for (const s of [-1, 1]) {
      oval(leather, s * .55, .16, -.43, .22, .29, .31);
      oval(0xac7845, s * .56, .3, -.43, .23, .15, .33);
      oval(0xf5bd5a, s * .774, .2, -.43, .04, .075, .075);
    }
  });
  const head = piece(body, 'mask', 0, .38, .89, (oval) => {
    oval(fur, 0, .05, 0, .61, .51, .53);
    for (const s of [-1, 1]) {
      oval(cream, s * .4, .4, -.08, .186, .265, .13, 0, -.48 * s);
      oval(soot, s * .4, .41, -.018, .147, .193, .11, 0, -.48 * s);
      oval(cream, s * .29, -.09, .16, .37, .255, .365, 0, .2 * s);
      oval(cream, s * .25, .16, .3, .32, .15, .19, 0, -.33 * s);
      oval(0x19191c, s * .29, .009, .354, .323, .163, .19, 0, -.32 * s);
      oval(0x0d0b09, s * .228, .045, .528, .069, .084, .043);
      oval(0xffdf8d, s * .228, .065, .562, .037, .042, .018);
    }
    oval(cream, 0, -.104, .45, .26, .18, .251);
    oval(soot, 0, -.067, .666, .127, .092, .08);
    oval(0x992d21, 0, -.33, -.05, .54, .12, .43);
    oval(0xe1a950, 0, -.44, .35, .089, .109, .045);
  });
  const tail = piece(body, 'rings', 0, .14, -.84, (oval) => {
    for (let i = 0; i < 9; i++) {
      const r = .21 + .13 * Math.sin(i / 8 * Math.PI);
      oval(i % 2 ? 0xb9ae9e : soot, 0, -.25 * Math.sin(i * .49), -.183 * i, r, r, .235);
    }
  });
  const legs = [];
  for (const s of [-1, 1]) for (const end of [-1, 1]) {
    const leg = piece(group, 'leg', s * .36, .72, end * .61, (oval) => {
      oval(dark, 0, -.13, 0, .22, .36, .246);
      oval(soot, 0, -.43, -.03, .15, .29, .155, -.12);
      oval(soot, 0, -.63, .07, .166, .11, .26);
    });
    legs.push({ leg, s, end });
  }
  let phase = 0, time = 0;
  return {
    group,
    seat(out) { return body.localToWorld(out.set(0, .39, -.06)); },
    animate(dt, v, air = 0) {
      time += dt;
      const tuck = 4 * air * (1 - air);
      const pitch = .43 * tuck * (2 * air - 1);
      const run = Math.min(1, Math.abs(v) / 4) * (1 - tuck);
      body.rotation.x = pitch;
      const before = phase;
      phase += dt * Math.min(18, Math.abs(v) * 2.8);
      body.position.y = .83 + .021 * Math.sin(time * 2.4) + run * .065 * Math.cos(phase * 2);
      head.rotation.x = -.13 - pitch * .5 + Math.sin(time * 2) * .075 - .12 * run;
      head.rotation.y = Math.sin(time * 1.5) * .22 * (1 - run);
      tail.rotation.y = .52 + .26 * Math.sin(time * 2.6);
      tail.rotation.x = .22 + .34 * tuck - pitch + .1 * Math.sin(time * 3 + phase);
      for (const { leg, s, end } of legs) {
        const a = phase + (s === end ? 0 : Math.PI);
        leg.rotation.x = end * .95 * tuck + run * .82 * Math.sin(a);
        leg.position.y = .72 + .13 * tuck - end * .61 * pitch + run * (.1 * Math.max(0, Math.cos(a)) - .18 * Math.sin(a) ** 2);
      }
      // Opposite pairs touch down half a stride apart.
      const pair = Math.floor(phase / Math.PI + .5);
      return pair !== Math.floor(before / Math.PI + .5) ? (pair % 2 ? 1 : .79) : 0;
    },
  };
}
