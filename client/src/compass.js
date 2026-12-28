// The piece of the map in the corner, and the arrows at the edge of the screen that lead to one's own people.
// It shows the land and friends, never enemies: those are for eyes and ears.
import './compass.css';
import { BUILDINGS, CURSED_Z, HALF, PLACES, PROPS, ROADS, clamp } from '../../shared/world.js';
import { OUT_RUINS } from '../../shared/outskirts.js';
import { RUINS } from '../../shared/ruins.js';
import { FENCES } from '../../shared/traces.js';
import { POIS } from '../../shared/layout.js';

const PX = 2, TAU = Math.PI * 2, FRIEND = '#6fc3a4', DOWN = '#d8483c', GOLD = '#e0b45c', BONE = '#d8cfbd', EMBER = '#e2703a', WAGON = '#c9c2ae'; // ember: where the sheet from the notice board leads

/** The whole county once, seen as from a height at dusk: light roads, pale roofs, dark trees. */
function survey() {
  const canvas = Object.assign(document.createElement('canvas'), { width: HALF * 2 * PX, height: HALF * 2 * PX }), c = canvas.getContext('2d');
  c.scale(PX, PX);
  c.translate(HALF, HALF);
  c.fillStyle = '#48433a';
  c.fillRect(-HALF, -HALF, HALF * 2, HALF * 2);
  c.fillStyle = '#4d2b25';
  c.fillRect(-HALF, -HALF, HALF * 2, HALF + CURSED_Z);
  c.lineCap = c.lineJoin = 'round';
  for (const [w, style] of [[7, '#6a604f'], [3.4, '#a59473']]) {
    c.lineWidth = w;
    c.strokeStyle = style;
    for (const road of ROADS) { c.beginPath(); for (const [x, z] of road) c.lineTo(x, z); c.stroke(); }
  }
  c.fillStyle = '#6b624f77';
  for (const p of POIS) { c.beginPath(); c.arc(p.x, p.z, p.r * 0.8, 0, TAU); c.fill(); }
  for (const p of PROPS) {
    const rock = p.kind.startsWith('Rock');
    if (!rock && !p.kind.includes('Dead')) continue;
    c.fillStyle = rock ? '#7d776c' : '#24201a';
    c.beginPath();
    c.arc(p.x, p.z, rock ? 1.5 * p.s : 1.9, 0, TAU);
    c.fill();
  }
  c.strokeStyle = '#8f8069';
  c.lineWidth = 0.8;
  for (const { points } of FENCES) { c.beginPath(); for (const [x, z] of points) c.lineTo(x, z); c.stroke(); }
  const house = (o, w, d, style) => { c.save(); c.translate(o.x, o.z); c.rotate(-(o.rot ?? 0)); c.fillStyle = style; c.fillRect(-w / 2, -d / 2, w, d); c.restore(); };
  for (const o of OUT_RUINS) house(o, RUINS[o.kind].w, RUINS[o.kind].d, '#a39678');
  for (const b of BUILDINGS) house(b, b.w, b.d, '#d9caa9');
  c.strokeStyle = '#a3382c';
  c.lineWidth = 1.6;
  c.setLineDash([7, 5]);
  c.beginPath();
  c.moveTo(-HALF, CURSED_Z);
  c.lineTo(HALF, CURSED_Z);
  c.stroke();
  return canvas;
}

export function createCompass(root, { phone, onOpen }) {
  const box = document.createElement('button'), view = document.createElement('canvas'), arrows = document.createElement('div'), size = phone ? 84 : 156, ratio = Math.min(2, devicePixelRatio || 1);
  box.type = 'button';
  box.tabIndex = -1;
  box.className = 'compass';
  box.setAttribute('aria-label', 'Открыть карту');
  box.addEventListener('mousedown', (e) => e.preventDefault());
  box.addEventListener('click', onOpen);
  view.width = view.height = size * ratio;
  box.append(view);
  arrows.className = 'leads';
  root.append(arrows, box);
  const land = survey(), c = view.getContext('2d'), R = size / 2, leads = new Map();
  let span = 46, due = 0;

  /** A thing of interest: inside the glass it is a dot, beyond it a wedge on the rim. */
  function spot(dx, dz, style, r, cross = false) {
    const d = Math.hypot(dx, dz), k = (R - 9) / span, far = d * k > R - 9, x = far ? (dx / d) * (R - 7) : dx * k, y = far ? (dz / d) * (R - 7) : dz * k;
    c.save();
    c.translate(x, y);
    c.fillStyle = style;
    c.strokeStyle = '#0c0b0a';
    c.lineWidth = 1.4;
    c.beginPath();
    if (far) { c.rotate(Math.atan2(dz, dx)); c.moveTo(6, 0); c.lineTo(-3.5, -4.6); c.lineTo(-3.5, 4.6); c.closePath(); }
    else if (cross === 'box') c.rect(-5, -3.6, 10, 7.2);
    else if (cross) { c.rect(-1.2, -5, 2.4, 10); c.rect(-3.8, -2.8, 7.6, 2.2); }
    else c.arc(0, 0, r, 0, TAU);
    c.stroke();
    c.fill();
    c.restore();
  }
  function draw(me, face, friends, graves, roamer, job, wagon) {
    const k = (R - 9) / span;
    c.setTransform(ratio, 0, 0, ratio, view.width / 2, view.height / 2);
    c.clearRect(-R, -R, size, size);
    c.save();
    c.beginPath();
    c.arc(0, 0, R - 4, 0, TAU);
    c.fillStyle = '#0d0c0b';
    c.fill();
    c.clip();
    c.globalAlpha = 0.92;
    c.drawImage(land, (-HALF - me.x) * k, (-HALF - me.z) * k, HALF * 2 * k, HALF * 2 * k);
    c.restore();
    c.strokeStyle = '#0b0a09';
    c.lineWidth = 4;
    c.beginPath(); c.arc(0, 0, R - 3, 0, TAU); c.stroke();
    c.strokeStyle = '#8a7a5c';
    c.lineWidth = 1.2;
    c.beginPath(); c.arc(0, 0, R - 4.5, 0, TAU); c.stroke();
    if (Math.hypot(PLACES.town.x - me.x, PLACES.town.z - me.z) > span) spot(PLACES.town.x - me.x, PLACES.town.z - me.z, BONE, 3);
    for (const g of graves) spot(g.x - me.x, g.z - me.z, '#c43a2e', 3, true);
    if (roamer) spot(roamer.x - me.x, roamer.z - me.z, GOLD, 3.4);
    if (job) spot(job.x - me.x, job.z - me.z, EMBER, 4.6);
    if (wagon) spot(wagon.x - me.x, wagon.z - me.z, WAGON, 5, 'box');
    for (const f of friends) spot(f.x - me.x, f.z - me.z, f.down ? DOWN : FRIEND, 3.8);
    c.save();
    c.rotate(-face);
    c.fillStyle = '#f1e8d3';
    c.strokeStyle = '#0c0b0a';
    c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(0, 8); c.lineTo(-5, -5); c.lineTo(0, -2.4); c.lineTo(5, -5); c.closePath(); c.stroke(); c.fill();
    c.restore();
  }

  /** Friends who cannot be seen: an arrow with the name and the way in paces, on an ellipse inside the edge of the screen. */
  function lead(me, friends, project) {
    const W = innerWidth, H = innerHeight, seen = new Set();
    for (const f of friends) {
      const p = project(f.x, f.z), out = !p.seen || p.x < 24 || p.x > W - 24 || p.y < 30 || p.y > H - 20;
      if (!out) continue;
      seen.add(f.id);
      let node = leads.get(f.id);
      if (!node) {
        node = document.createElement('div');
        node.append(document.createElement('i'), document.createElement('b'), document.createElement('span'));
        arrows.append(node);
        leads.set(f.id, node);
      }
      const a = Math.atan2(f.z - me.z, f.x - me.x), x = W / 2 + Math.cos(a) * (W / 2 - (phone ? 150 : 210)), y = H / 2 + Math.sin(a) * (H / 2 - (phone ? 62 : 96));
      node.className = f.down ? 'lead down' : 'lead';
      node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      node.firstChild.style.transform = `rotate(${a.toFixed(3)}rad)`;
      const text = f.down ? 'лежит' : `${Math.round(Math.hypot(f.x - me.x, f.z - me.z))} м`;
      if (node.children[1].textContent !== f.name) node.children[1].textContent = f.name;
      if (node.children[2].textContent !== text) node.children[2].textContent = text;
    }
    for (const [id, node] of leads) if (!seen.has(id)) { node.remove(); leads.delete(id); }
  }
  return {
    wagon: null, // the guarded one, while it is on the road
    update(dt, { me, friends, graves, roamer, job, riding, hidden, boss, project }) {
      const off = hidden || (phone && boss);
      if (box.hidden !== off) box.hidden = off;
      if (arrows.hidden !== hidden) arrows.hidden = hidden;
      if (hidden) return;
      span += ((riding ? 74 : 46) - span) * (1 - Math.exp(-1.6 * dt));
      lead(me, friends, project);
      if (off || (due -= dt) > 0) return;
      due = 1 / 30;
      draw(me, me.face, friends, graves, roamer, job, this.wagon);
    },
  };
}
