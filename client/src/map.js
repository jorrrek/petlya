import './map.css';
import '@fontsource/old-standard-tt/400.css';
import '@fontsource/old-standard-tt/400-italic.css';
import { OUT_RUINS, OUT_SITES } from '../../shared/outskirts.js';
import { RUINS } from '../../shared/ruins.js';
import { HALF, EDGE, CURSED_Z, ROADS, PLACES, PROPS, BUILDINGS, GRAVES, height, rng, clamp } from '../../shared/world.js';
import { POIS, CAMPS, DRESSING } from '../../shared/layout.js';
import { WIRES, FENCES, SIGNS, GIBBETS } from '../../shared/traces.js';

const size = HALF * 2, ink = '#272421', red = '#7d1f1a', paper = '#d2c9b6';
const serif = '"Old Standard TT", serif';

function line(c, x, y, u, v) {
  c.moveTo(x, y);
  c.lineTo(u, v);
}

function circle(c, x, y, r, fill = false) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  if (fill) c.fill();
  else c.stroke();
}

function age(c, random) {
  c.fillStyle = paper;
  c.fillRect(-HALF, -HALF, size, size);
  c.fillStyle = '#7d1f1a29';
  c.fillRect(-HALF, -HALF, size, HALF + CURSED_Z);
  for (let i = 0; i < 85; i++) {
    const x = random()*size-HALF, y = random()*size-HALF, r = 4+random()*65;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, '#241d1814');
    g.addColorStop(.83, '#241d1809');
    g.addColorStop(.88, '#241d1811');
    g.addColorStop(1, '#241d1800');
    c.fillStyle = g;
    c.fillRect(x-r, y-r, 2*r, 2*r);
  }
  c.fillStyle = '#201f1e29';
  for (let i = 0; i < 22000; i++) c.fillRect(random()*size-HALF, random()*size-HALF, .6, .45);
  c.save();
  for (let side = 0; side < 4; side++) {
    const g = c.createLinearGradient(0, -320, 0, -279);
    g.addColorStop(0, '#241d18cc');
    g.addColorStop(.2, '#241d1838');
    g.addColorStop(1, '#241d1800');
    c.fillStyle = g;
    c.fillRect(-320, -320, 640, 41);
    c.rotate(Math.PI/2);
    if (side > 1) continue;
    for (const x of [-160, 0, 160]) {
      const fold = c.createLinearGradient(x-10, 0, x+9, 0);
      fold.addColorStop(0, '#0000');
      fold.addColorStop(.48, '#20191030');
      fold.addColorStop(.52, '#fff6');
      fold.addColorStop(1, '#fff0');
      c.fillStyle = fold;
      c.fillRect(x-10, -320, 19, 640);
    }
  }
  c.restore();
  const burn = c.createRadialGradient(320, 320, 12, 320, 320, 76);
  burn.addColorStop(0, '#151412');
  burn.addColorStop(.35, '#312923ec');
  burn.addColorStop(1, '#30251c00');
  c.fillStyle = burn;
  c.fillRect(244, 244, 76, 76);
}

function relief(c, random) {
  c.strokeStyle = '#312b2466';
  c.lineWidth = .56;
  c.beginPath();
  for (let y = -280; y < 280; y += 9) for (let x = -280; x < 280; x += 9) {
    const a = x+random()*8, b = y+random()*8, h = height(a, b);
    const dx = height(a+4, b)-h, dy = height(a, b+4)-h, slope = Math.hypot(dx, dy);
    if (slope < .38) continue;
    const u = dx/slope, v = dy/slope;
    for (let j = -1; j <= 1; j++) {
      const l = Math.min(8, slope*6)*(1-random()*.4);
      const p = a+j*v*1.8, q = b-j*u*1.8;
      line(c, p, q, p+l*u, q+l*v);
    }
  }
  c.stroke();
  c.save();
  c.strokeStyle = '#28231eac';
  for (let i = 0; i < 4; i++) {
    c.beginPath();
    for (let x = -EDGE; x < EDGE; x += 1.3) {
      const y = -EDGE + 5*Math.sin(x/11)+random()*6;
      line(c, x, -302, x+random()*6-3, y);
      c.lineTo(x+2, y-3);
    }
    c.stroke();
    c.rotate(Math.PI/2);
  }
  c.restore();
}

function prop(c, { x, z, kind, s, rot }) {
  c.save();
  c.translate(x, z);
  c.scale(s, s);
  c.beginPath();
  if (kind.includes('Dead')) {
    line(c, 0, 2, 0, -4);
    line(c, -2, -2, 0, 0);
    c.lineTo(2, -3);
  } else if (kind.startsWith('Rock')) {
    c.rotate(rot);
    c.moveTo(-1, 1);
    c.lineTo(-.6, -1);
    c.lineTo(.8, -.6);
    c.lineTo(1.3, .7);
    c.closePath();
  } else if (kind !== 'Bonfire') {
    c.rotate(-rot);
    c.fillRect(-.7, -1, 1.4, kind === 'Cart' ? 4 : 1.6);
  }
  c.stroke();
  c.restore();
}

function survey(c) {
  const random = rng(1871);
  age(c, random);
  relief(c, random);
  c.strokeStyle = c.fillStyle = ink;
  c.lineWidth = .54;
  const grove = new Set();
  for (const p of PROPS) {
    if (p.kind.includes('Dead')) {
      const cell = Math.floor(p.x/8)*100+Math.floor(p.z/8);
      if (grove.has(cell)) continue;
      grove.add(cell);
    }
    prop(c, p);
  }
  c.lineWidth = 1;
  c.setLineDash([5, 1.6, 9, 2]);
  c.beginPath();
  for (const road of ROADS) for (let i = 1; i < road.length; i++) {
    const [x, y] = road[i-1], [u, v] = road[i], k = 1.85/Math.hypot(u-x, v-y);
    for (const d of [-k, k]) line(c, x+(v-y)*d, y-(u-x)*d, u+(v-y)*d, v-(u-x)*d);
  }
  c.stroke();
  c.setLineDash([]);
  c.lineWidth = .55;
  for (const {posts} of WIRES) {
    c.beginPath();
    for (const p of posts) c.lineTo(p.x, p.z);
    c.stroke();
    for (const p of posts) circle(c, p.x, p.z, 1, true);
  }
  traces(c);
  c.lineWidth = 1;
  c.beginPath();
  for (const {x, z} of GRAVES) {
    line(c, x, z-2, x, z+2);
    line(c, x-1.5, z-.7, x+1.5, z-.7);
  }
  for (const {x, z} of GIBBETS) {
    line(c, x-2, z+4, x-2, z-4);
    c.lineTo(x+3, z-4);
    line(c, x-2, z-1, x+1, z-4);
    line(c, x+2, z-4, x+2, z);
  }
  c.stroke();
  for (const {x, z, w, d, rot} of BUILDINGS) {
    c.save();
    c.translate(x, z);
    c.rotate(-rot);
    c.fillRect(-w/2, -d/2, w, d);
    c.restore();
  }
  c.lineWidth = .9;
  for (const {x, z, rot = 0, kind} of OUT_RUINS) {
    const {w, d} = RUINS[kind];
    c.save();
    c.translate(x, z);
    c.rotate(-rot);
    c.beginPath();
    // An open outline: whatever stood here stands no more.
    c.moveTo(w/2, d/4);
    c.lineTo(w/2, -d/2);
    c.lineTo(-w/2, -d/2);
    c.lineTo(-w/2, d/2);
    c.lineTo(w/6, d/2);
    c.stroke();
    c.restore();
  }
  ornaments(c, random);
}

function ornaments(c, random) {
  c.save();
  for (const r of [311, 307, 304]) {
    c.lineWidth = r === 307 ? 1.7 : .6;
    c.strokeRect(-r, -r, 2*r, 2*r);
  }
  c.textAlign = 'center';
  c.font = '22px '+serif;
  c.fillStyle = '#cec4b1';
  c.fillRect(-264, 146, 116, 38);
  c.strokeRect(-264, 146, 116, 38);
  c.lineWidth = 1.4;
  c.strokeRect(-261, 149, 110, 32);
  c.fillStyle = ink;
  c.fillText('ОКРУГ', -206, 173);
  for (const x of [-255, -157]) circle(c, x, 165, 1.7, true);
  c.font = '12px '+serif;
  c.fillText('100 шагов', 186, 205);
  c.strokeRect(148.5, 188, 75, 4);
  for (let i = 0; i < 5; i += 2) c.fillRect(148.5+i*15, 188, 15, 4);
  c.save();
  c.translate(204, 66);
  c.lineWidth = .75;
  circle(c, 0, 0, 24);
  circle(c, 0, 0, 21);
  c.fillText('С', 0, -36);
  for (let i = 0; i < 8; i++) {
    c.beginPath();
    line(c, -4, 0, 0, i%2 ? -18 : -32);
    c.lineTo(4, 0);
    c.stroke();
    c.lineTo(0, 0);
    c.lineTo(0, i%2 ? -18 : -32);
    c.fill();
    c.rotate(Math.PI/4);
  }
  circle(c, 0, 0, 4, true);
  c.restore();
  c.strokeStyle = c.fillStyle = red;
  c.setLineDash([12, 3, 2, 3]);
  c.beginPath();
  line(c, -304, CURSED_Z, 304, CURSED_Z);
  c.stroke();
  c.font = 'italic 15px "Snell Roundhand", "Segoe Script", '+serif;
  c.textAlign = 'left';
  c.translate(51, CURSED_Z+16);
  c.rotate(-.035);
  c.transform(1, 0, -.16, 1, 0, 0);
  for (const ch of 'Дальше закона нет') {
    c.fillText(ch, 0, random()*1.4);
    c.translate(c.measureText(ch).width, 0);
  }
  c.restore();
}

function traces(c, site) {
  const owner = (x, z) => POIS.find(p => Math.hypot(x-p.x, z-p.z) < p.r+5);
  c.lineWidth = .55;
  c.beginPath();
  for (const {points} of FENCES) {
    if (owner(...points[0]) !== site) continue;
    for (const [x, z] of points) {
      line(c, x-1, z-1, x+1, z+1);
      line(c, x+1, z-1, x-1, z+1);
    }
  }
  c.stroke();
  c.lineWidth = 1;
  c.beginPath();
  for (const {x, z} of SIGNS) {
    if (owner(x, z) !== site) continue;
    line(c, x, z+2, x, z-2);
    line(c, x-1, z-1, x+2, z-1);
  }
  c.stroke();
}

// Reserve even undiscovered names so discoveries never shift the lettering.
function layout(c) {
  const boxes = new Map();
  const occupied = [
    [-206, 165, 61, 22], [204, 61, 35, 42], [186, 197, 42, 13], [131, CURSED_Z+9, 85, 12],
    ...POIS.map(p => [p.x, p.z, 8, 8]), ...BUILDINGS.map(b => [b.x, b.z, 8, 8]),
    [-165, 10, 25, 23],
  ];
  const roads = [];
  for (const road of ROADS) for (let i = 1; i < road.length; i++) {
    const [a, b] = road[i-1], [u, v] = road[i];
    roads.push([(a+u)/2, (b+v)/2, (u-a)/2, (v-b)/2]);
  }
  function clear(x, y, w, h) {
    if (Math.abs(x)+w > 284 || Math.abs(y)+h > 284 || Math.abs(y-CURSED_Z) < h+2) return false;
    for (const [a, b, u, v] of occupied) if (Math.abs(x-a)<w+u && Math.abs(y-b)<h+v) return false;
    // Separating axes of a padded rectangle and a road segment.
    for (const [a, b, u, v] of roads) {
      if (Math.abs(x-a)>w+4+Math.abs(u) || Math.abs(y-b)>h+4+Math.abs(v)) continue;
      if (Math.abs((x-a)*v-(y-b)*u) <= (w+4)*Math.abs(v)+(h+4)*Math.abs(u)) return false;
    }
    return true;
  }
  for (const p of [...Object.values(PLACES), ...POIS]) {
    if (!p.name) continue;
    const text = p.id ? p.name : p.name.toUpperCase();
    const font = (p.id ? 'italic 12px ' : '16px ')+serif;
    c.font = font;
    const w = c.measureText(text).width/2+4, h = p.id ? 8 : 11;
    search: for (let d = 0; d < size; d += 5) {
      for (const dz of [-1, 1, 0]) for (const dx of [0, 1, -1, .5, -.5]) {
        if (!dz && Math.abs(dx) !== 1) continue;
        const x = p.x+dx*(w+9+d);
        const y = p.z+dz*(h+9+d+(p === PLACES.town ? 36 : 0));
        if (!clear(x, y, w, h)) continue;
        occupied.push([x, y, w, h]);
        boxes.set(p, {x, y, w, h, text, font});
        break search;
      }
    }
  }
  return boxes;
}

function label(c, box) {
  if (!box) return;
  const {x, y, font, text} = box;
  c.font = font;
  c.textAlign = 'center';
  c.lineJoin = 'round';
  c.strokeStyle = y < CURSED_Z ? '#c3ac9c' : paper;
  c.lineWidth = 3;
  c.strokeText(text, x, y+4);
  c.fillStyle = ink;
  c.fillText(text, x, y+4);
}

function discover(c, p, boxes) {
  c.strokeStyle = c.fillStyle = ink;
  traces(c, p);
  c.lineWidth = .55;
  for (const item of DRESSING) if (item.poi === p.id) prop(c, item);
  for (const fire of CAMPS) if (fire.id === 'fire-'+p.id) {
    c.save();
    c.translate(fire.x, fire.z);
    c.beginPath();
    c.moveTo(-4, 0);
    c.lineTo(-3, -4);
    c.lineTo(-2, -2);
    c.lineTo(1, -8);
    c.bezierCurveTo(1, -3, 8, 2, 0, 4);
    c.closePath();
    c.fill();
    c.fillRect(-5, 5, 10, 1);
    c.restore();
  }
  label(c, boxes.get(p));
}

function marks(c, state, pixels, cache) {
  const {me, friends, graves, roamer, job, wagon} = state;
  let i = 0, dirty = false;
  function check(value) {
    if (cache[i] !== value) dirty = true;
    cache[i++] = value;
  }
  const unit = Math.max(1, 440/pixels);
  function point(p) {
    check(Math.round(p.x*pixels/size));
    check(Math.round(p.z*pixels/size));
  }
  check(unit);
  point(me);
  check(Math.round(me.face*16*unit*pixels/size));
  check(friends.length);
  for (const f of friends) { point(f); check(f.name); }
  for (const g of graves) point(g);
  if (roamer) point(roamer);
  check(job?.name);
  if (job) point(job);
  check(!!wagon);
  if (wagon) point(wagon);
  if (!dirty && i === cache.length) return;
  cache.length = i;
  c.clearRect(-HALF, -HALF, size, size);
  c.save();
  c.scale(unit, unit);
  c.strokeStyle = red;
  c.lineWidth = 3.5;
  c.beginPath();
  for (const g of graves) {
    const x = g.x/unit, y = g.z/unit;
    line(c, x-6, y-3, x+6, y-3);
    line(c, x, y-9, x, y+10);
  }
  c.stroke();
  c.textAlign = 'center';
  c.font = '16px '+serif;
  if (roamer) {
    c.fillStyle = '#7a4b12';
    circle(c, roamer.x/unit, roamer.z/unit, 5, true);
    c.fillText('Торговец', roamer.x/unit, roamer.z/unit-12);
  }
  if (wagon) {
    c.fillStyle = '#3d372d';
    c.fillRect(wagon.x/unit-7, wagon.z/unit-5, 14, 10);
    c.fillText(wagon.name, wagon.x/unit, wagon.z/unit-12);
  }
  if (job) {
    c.fillStyle = '#a63a14';
    circle(c, job.x/unit, job.z/unit, 6, true);
    c.fillText(job.name, job.x/unit, job.z/unit + (job.z > 0 ? -12 : 22)); // never over the edge of the paper
  }
  // Keep names clear of the player's arrow and of other allies at the same camp.
  const labels = [], limit = HALF / unit;
  for (const f of friends) {
    const x = f.x/unit, y = f.z/unit;
    c.fillStyle = '#276252';
    c.strokeStyle = paper;
    circle(c, x, y, 6, true);
    circle(c, x, y, 6);
    const half = c.measureText(f.name).width / 2 + 4;
    const left = clamp(x, -limit + half, limit - half);
    const direction = y < 0 ? 1 : -1;
    let lineY = y + direction * 19;
    while (labels.some(l => Math.abs(l.x - left) < l.half + half && Math.abs(l.y - lineY) < 18) ||
        (Math.abs(me.x/unit - left) < half + 15 && Math.abs(me.z/unit - lineY) < 26)) {
      lineY += direction * 19;
    }
    labels.push({ x: left, y: lineY, half, name: f.name });
  }
  for (const label of labels) {
    c.fillStyle = '#173c32';
    c.strokeText(label.name, label.x, label.y + 5);
    c.fillText(label.name, label.x, label.y + 5);
  }
  c.translate(me.x/unit, me.z/unit);
  c.rotate(-me.face);
  c.fillStyle = red;
  c.strokeStyle = paper;
  c.lineWidth = 2;
  c.beginPath();
  line(c, 0, 17, -10, -12);
  c.lineTo(0, -6);
  c.lineTo(10, -12);
  c.closePath();
  c.stroke();
  c.fill();
  c.restore();
}

export function createMap(root) {
  // Load both faces before the first canvas measurement.
  for (const style of ['', 'italic ']) document.fonts.load(style+'16px '+serif, 'Округ');
  const overlay = document.createElement('div');
  overlay.className = 'county-map';
  overlay.hidden = true;
  const view = document.createElement('div'), sheet = document.createElement('section');
  view.append(sheet);
  overlay.append(view);
  root.append(overlay);
  const resolution = matchMedia('(pointer: coarse)').matches ? 1200 : 2048;
  function layer() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = resolution;
    sheet.append(canvas);
    const c = canvas.getContext('2d');
    c.scale(resolution/size, resolution/size);
    c.translate(HALF, HALF);
    return c;
  }
  const shown = new Set(), cache = [], pointers = new Map();
  let boxes, sites, live, zoom, x, y, width;
  let state = {me: {x: 0, z: 0, face: 0}, friends: [], graves: [], known: new Set()};
  function update(next) {
    state = next;
    if (overlay.hidden || !boxes) return;
    for (const p of shown) if (!state.known.has(p.id)) {
      sites.clearRect(-HALF, -HALF, size, size);
      shown.clear();
      break;
    }
    for (const p of POIS) if (state.known.has(p.id) && !shown.has(p)) {
      discover(sites, p, boxes);
      shown.add(p);
    }
    marks(live, state, width*zoom, cache);
  }
  function position() {
    const inset = (zoom-1)*width/2;
    // Allow the outer cliffs to reach the centre at maximum magnification.
    const limit = Math.max(inset, (zoom-2)*width*EDGE*3/size);
    x = clamp(x, -limit, limit);
    y = clamp(y, -limit, limit);
    sheet.style.transform = 'translate('+(x-inset)+'px, '+(y-inset)+'px) scale('+zoom+')';
    update(state);
  }
  function center() {
    width = view.clientWidth;
    const distance = Math.max(Math.abs(state.me.x), Math.abs(state.me.z));
    zoom = Math.min(3, HALF/(HALF-distance));
    x = -state.me.x*width*zoom/size;
    y = -state.me.z*width*zoom/size;
    position();
  }
  function open() {
    if (!overlay.hidden) return;
    overlay.hidden = false;
    if (!boxes) {
      const base = layer();
      survey(base);
      boxes = layout(base);
      for (const place of Object.values(PLACES)) label(base, boxes.get(place));
      sites = layer();
      live = layer();
    }
    center();
  }
  function close() {
    overlay.hidden = true;
    pointers.clear();
  }
  function move(a, b, factor) {
    const rect = view.getBoundingClientRect(), next = clamp(zoom*factor, 1, 3);
    x += b.x-a.x+(a.x-rect.left-width/2-x)*(1-next/zoom);
    y += b.y-a.y+(a.y-rect.top-width/2-y)*(1-next/zoom);
    zoom = next;
    position();
  }
  function gesture() {
    const [a, b] = pointers.values();
    if (!b) return {x: a.x, y: a.y, d: 1};
    return {x: (a.x+b.x)/2, y: (a.y+b.y)/2, d: Math.max(1, Math.hypot(a.x-b.x, a.y-b.y))};
  }
  overlay.addEventListener('pointerdown', e => {
    e.stopPropagation();
    if (e.target === overlay || e.target === view) return close();
    view.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, e);
  });
  view.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    const a = gesture();
    pointers.set(e.pointerId, e);
    const b = gesture();
    move(a, b, b.d/a.d);
  });
  view.addEventListener('lostpointercapture', e => pointers.delete(e.pointerId));
  view.addEventListener('wheel', e => {
    e.preventDefault();
    e.stopPropagation();
    move(e, e, Math.exp(-e.deltaY*.0015));
  }, {passive: false});
  window.addEventListener('resize', () => { if (!overlay.hidden) center(); });
  window.addEventListener('keydown', e => {
    if (overlay.hidden || (e.key !== 'Escape' && e.code !== 'KeyM' && e.key.toLowerCase() !== 'm')) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    if (!e.repeat) close();
  }, true);
  return {
    open, close, update,
    toggle() { if (overlay.hidden) open(); else close(); },
    get isOpen() { return !overlay.hidden; },
  };
}
