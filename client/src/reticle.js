// The crosshair: whatever changes by the second is told where the eyes already are.
// The ring is the magazine, the middle is the weapon in hand, and around it for a moment: the wound, the parry, the target, the eye of stealth.
// On a phone there is no cursor, so the same ring goes round the attack button.
import './reticle.css';

const SVG = 'http://www.w3.org/2000/svg';
const WOUND_MS = 2000, EMPTY_MS = 3000;
const HOT = { plain: '#f5a748', fire: '#f07a2a', rot: '#a5bf4c', storm: '#8fc0f0', blood: '#e0453a' };
const MOUSE = { r: 21, out: 30, w: 3 }, THUMB = { r: 50, out: 58, w: 4 }; // pixels

function arc(r, from, to) {
  const p = (deg) => { const a = deg * Math.PI / 180; return `${(Math.sin(a) * r).toFixed(2)} ${(-Math.cos(a) * r).toFixed(2)}`; };
  return `M${p(from)}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${p(to)}`;
}

/** Where every round sits on the ring, in degrees. Each gun cuts it in its own way, so the hand knows what it holds. */
export function slots(type, n) {
  if (n === 1) return [[2, 358]];
  if (type === 'pistols') {
    // Two clips, left and right; the hands take turns, so the rounds do too.
    const rows = Math.ceil(n / 2), step = 156 / rows;
    return Array.from({ length: n }, (_, i) => {
      const row = Math.floor(i / 2), a = 12 + row * step;
      return i % 2 ? [a + 2, a + step - 2] : [360 - a - step + 2, 360 - a - 2];
    });
  }
  const step = 360 / n, gap = Math.min(type === 'sawnoff' ? 24 : 10, step / 3);
  return Array.from({ length: n }, (_, i) => [i * step + gap / 2, (i + 1) * step - gap / 2]);
}

export function createReticle(root, canvas) {
  const node = document.createElement('div');
  node.className = 'reticle';
  node.setAttribute('aria-hidden', 'true');
  node.hidden = true;
  node.innerHTML = `
    <svg class="reticle-ring" viewBox="-60 -60 120 120"><g class="rounds"></g>
      <path class="parry"/><path class="wound-back"/><path class="wound" pathLength="100"/></svg>
    <svg class="reticle-mark" viewBox="-60 -60 120 120"><path d="M-5 5L5 -5"/><circle r="2"/></svg>
    <div class="reticle-eye"><svg viewBox="-20 -12 40 24"><path d="M-16 0Q0 -20 16 0Q0 20 -16 0Z"/><circle r="4.500"/></svg><span></span></div>
    <div class="reticle-target"><span></span><i><b></b></i></div>
    <div class="reticle-call"></div>`;
  root.append(node);
  const find = (selector) => node.querySelector(selector);
  const ring = find('.reticle-ring'), rounds = find('.rounds'), wound = find('.wound'), woundBack = find('.wound-back'), parry = find('.parry'), call = find('.reticle-call');
  const eye = find('.reticle-eye'), iris = eye.querySelector('svg'), word = eye.querySelector('span');
  const target = find('.reticle-target'), name = target.querySelector('span'), life = target.querySelector('b');
  const html = document.documentElement;
  eye.hidden = target.hidden = true;
  let size = null, magazine = null, over = false, wanted = false, hp = null, woundUntil = 0, left = 0, emptyUntil = 0, aimed = '', seen = '';

  function draw() {
    const { r, out, w } = size;
    ring.style.setProperty('--w', w);
    parry.setAttribute('d', arc(out, -60, 60));
    for (const path of [wound, woundBack]) path.setAttribute('d', arc(out, 215, 325));
    rounds.replaceChildren();
    if (!magazine) return;
    const { type, list, el } = magazine;
    slots(type, list.length).forEach(([a, b], i) => {
      const d = arc(r, a, b);
      for (const kind of list[i] ? ['slot', 'live'] : ['slot']) {
        const path = document.createElementNS(SVG, 'path');
        path.setAttribute('class', kind);
        path.setAttribute('d', d);
        if (kind === 'live') path.style.stroke = HOT[el] ?? HOT.plain;
        rounds.append(path);
      }
    });
  }

  // The first finger on the glass moves the ring from the cursor to the button.
  function fit() {
    const next = html.classList.contains('touch') ? THUMB : MOUSE;
    if (next === size) return;
    const pad = root.querySelector('.pad-attack');
    if (next === THUMB && !pad) return;
    size = next;
    if (next === THUMB) pad.append(ring, call);
    else node.append(ring, call);
    draw();
  }

  function place(e) {
    if (e.pointerType !== 'mouse') return;
    over = e.target === canvas;
    // Written at once and not on the next frame: a crosshair that lags behind the hand is worse than none.
    node.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
    show();
  }
  function show() {
    const on = wanted && over && size !== THUMB;
    if (node.hidden === on) node.hidden = !on;
    html.classList.toggle('aiming', on);
  }
  addEventListener('pointermove', place);
  addEventListener('pointerdown', place);
  document.addEventListener('pointerleave', () => { over = false; show(); });

  return {
    magazine({ type, rounds: list, el }) {
      magazine = { type, list, el };
      const now = list.filter(Boolean).length;
      if (left && !now) emptyUntil = performance.now() + EMPTY_MS; // said when the last round leaves, not all the way through town
      left = now;
      if (size) draw();
    },
    hand(which) { node.dataset.hand = which; },
    /** Every frame. active: the hero is alive and no window is open; parry: the blade would turn a blow right now. */
    update({ active, hp: now, parry: ready }) {
      fit();
      wanted = active;
      show();
      const t = performance.now();
      if (hp !== null && now < hp - 0.5) woundUntil = t + WOUND_MS;
      if (now !== hp) { hp = now; wound.style.strokeDashoffset = 100 - Math.max(0, Math.min(100, now)); }
      ring.classList.toggle('wounded', t < woundUntil);
      const text = !left && active && (t < emptyUntil || node.dataset.hand === 'gun') ? 'Патроны даёт клинок' : '';
      if (call.textContent !== text) call.textContent = text;
      ring.classList.toggle('ready', ready);
    },
    /** Who is under the cursor: { name, hp: 0..1, broken } or null. */
    target(who) {
      const key = who ? `${who.name}|${who.hp.toFixed(2)}|${!!who.broken}` : '';
      if (key === aimed) return;
      aimed = key;
      target.hidden = !who;
      if (!who) return;
      name.textContent = who.name;
      target.classList.toggle('broken', !!who.broken);
      life.style.transform = `scaleX(${who.broken ? 0 : who.hp})`;
    },
    /** The eye of stealth: { state, text, open: 0..1 } or null. */
    eye(look) {
      const key = look ? `${look.state}|${look.open.toFixed(2)}` : '';
      if (key === seen) return;
      seen = key;
      eye.hidden = !look;
      if (!look) return;
      eye.dataset.state = look.state;
      word.textContent = look.text;
      iris.style.transform = `scaleY(${look.open})`;
    },
  };
}
