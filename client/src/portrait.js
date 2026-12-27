// Large pictures of weapons for the bag and the cards. One small renderer draws them all.
import * as THREE from 'three';
import { GUN_PARTS, buildWeapon } from './arms.js';

const WIDTH = 960;
const HEIGHT = 480;
const KEPT = 48; // pictures held at once
const FOV = 20;
const ELEMENT = { fire: 0xff7426, rot: 0x9ec232, storm: 0x74b4ff, blood: 0xe0241a };
const COLD_STEEL = 0x77736a; // inlay of a weapon with no element

const canvasOf = (width, height) => Object.assign(document.createElement('canvas'), { width, height });
const css = (hex, alpha) => `rgb(${hex >> 16} ${(hex >> 8) & 255} ${hex & 255} / ${alpha})`;

export function createPortraits() {
  let renderer = null; // made on the first picture, so a game without a bag pays nothing
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, WIDTH / HEIGHT, 0.05, 40);
  const cache = new Map(); // id -> { look, picture }

  const light = (color, strength, x, y, z) => {
    const lamp = new THREE.DirectionalLight(color, strength);
    lamp.position.set(x, y, z);
    scene.add(lamp);
  };
  scene.add(new THREE.HemisphereLight(0x8d97a6, 0x17130f, 1.1));
  light(0xf2c9a0, 2.7, -2, 2.5, 3); // warm key
  light(0x9fc4ff, 4.5, 1.5, 2.5, -2); // cold edge from behind
  light(0x6f8fbf, 1.6, 3, -1.5, -0.5);
  const spark = new THREE.PointLight(0xffffff, 0, 2, 2); // the element lighting its own metal
  scene.add(spark);

  const steel = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide, metalness: 0.35, roughness: 0.46 });
  const shine = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
  const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });

  function start() {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(WIDTH, HEIGHT, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
  }

  // Lays the weapon across the frame, muzzle or point to the right, turned a little towards the viewer.
  function pose(item, meshes) {
    const gun = item.type in GUN_PARTS;
    const flat = new THREE.Group();
    flat.add(...meshes);
    if (gun) flat.rotation.y = Math.PI / 2;
    else {
      // Profile to the viewer, edge down; a little broader than life so thin blades read.
      flat.setRotationFromMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, -1, 0)));
      flat.scale.z = 1.35;
    }
    const turned = new THREE.Group();
    turned.add(flat);
    // Long things lie on a steeper diagonal and fill the frame better.
    turned.rotation.set(0.14, gun ? -0.34 : -0.3, gun ? 0.11 : 0.36, 'ZYX');
    return turned;
  }

  // A soft glow that works everywhere: shrink the lit parts, then stretch them back over the picture.
  function bloom(ctx, source) {
    ctx.globalCompositeOperation = 'lighter';
    for (const [shrink, strength] of [[8, 0.5], [24, 0.7], [60, 0.6]]) {
      const small = canvasOf(WIDTH / shrink, HEIGHT / shrink);
      const to = small.getContext('2d');
      to.imageSmoothingQuality = 'high';
      to.drawImage(source, 0, 0, small.width, small.height);
      ctx.globalAlpha = strength;
      ctx.drawImage(small, 0, 0, WIDTH, HEIGHT);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function backdrop(ctx, color) {
    const back = ctx.createRadialGradient(WIDTH * 0.46, HEIGHT * 0.42, 20, WIDTH / 2, HEIGHT / 2, WIDTH * 0.6);
    back.addColorStop(0, '#2a2b2e');
    back.addColorStop(1, '#0b0b0d');
    ctx.fillStyle = back;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    if (color === null) return;
    const haze = ctx.createRadialGradient(WIDTH / 2, HEIGHT * 0.55, 10, WIDTH / 2, HEIGHT * 0.55, WIDTH * 0.45);
    haze.addColorStop(0, css(color, 0.2));
    haze.addColorStop(1, css(color, 0));
    ctx.fillStyle = haze;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }

  function paint(item) {
    if (!renderer) start();
    const { geometry, glow } = buildWeapon(item);
    const color = ELEMENT[item.el] ?? null;
    const body = new THREE.Mesh(geometry, steel);
    const lines = glow && new THREE.Mesh(glow, shine);
    shine.color.set(color ?? item.tint ?? COLD_STEEL);
    const model = pose(item, lines ? [body, lines] : [body]);
    scene.add(model);
    model.updateMatrixWorld(true);

    // Stand just far enough back for the whole weapon.
    const box = new THREE.Box3().setFromObject(model, true);
    const size = box.getSize(new THREE.Vector3());
    const centre = box.getCenter(new THREE.Vector3());
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const distance = Math.max(size.y / 2 / tan, size.x / 2 / (tan * camera.aspect)) * 1.05 + size.z / 2;
    camera.position.set(centre.x, centre.y, centre.z + distance);
    camera.lookAt(centre);
    spark.color.set(color ?? 0);
    spark.intensity = color === null ? 0 : 0.2;
    spark.position.set(centre.x, centre.y - size.y * 0.1, centre.z + size.z / 2 + 0.12);

    const picture = canvasOf(WIDTH, HEIGHT);
    const ctx = picture.getContext('2d');
    backdrop(ctx, color);
    renderer.render(scene, camera);
    ctx.drawImage(renderer.domElement, 0, 0);
    if (lines && color !== null) {
      body.material = unseen; // still hides the glow that is behind the metal
      renderer.render(scene, camera);
      bloom(ctx, renderer.domElement);
    }

    scene.remove(model);
    geometry.dispose();
    glow?.dispose();
    return picture;
  }

  return {
    /** Fits the picture of `item` inside `canvas`, keeping its proportions. */
    draw(item, canvas) {
      const look = JSON.stringify([item.type, item.parts, item.wear, item.metal, item.tint, item.el]);
      let entry = cache.get(item.id);
      if (entry?.look !== look) {
        entry = { look, picture: paint(item) };
        cache.delete(item.id);
        cache.set(item.id, entry);
        if (cache.size > KEPT) cache.delete(cache.keys().next().value);
      }
      const ctx = canvas.getContext('2d');
      const scale = Math.min(canvas.width / WIDTH, canvas.height / HEIGHT);
      const w = WIDTH * scale;
      const h = HEIGHT * scale;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(entry.picture, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
    },
  };
}
