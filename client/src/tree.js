// The thirty knots: three ropes hanging from one beam. A knot is tied by a press on it and a press on the button under the words.
import { BRANCHES, TREE, canTie, levelOf, MOST_LEVEL } from '../../shared/tree.js';
import { el, button as press, menuHead, menuRow, opened, register, setBadge } from './menu.js';
import './tree.css';

const NS = 'http://www.w3.org/2000/svg', W = 300, H = 470, STEP = 88;
// A short screen has room for one rope at a time, so it lies on its side.
const short = () => matchMedia('(max-height: 520px)').matches;
function svg(tag, attrs, parent) { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); parent?.append(n); return n; }

/** net: { send }. blocked() says that another window is open. */
export function createTree(root, net, { blocked, atFire, audio }) {
  const row = menuRow(root), panel = el('section', 'menu knots');
  let xp = 0, perks = [], picked = 'warm', sure = 0;
  const head = menuHead(panel, 'knots', () => close());
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Узлы');
  const body = el('div', 'menu-body knots-body', panel);
  const bar = el('div', 'knots-xp', body), fill = el('i', '', bar), summary = el('p', 'knots-sum', body);
  const flat = short(), picks = el('nav', 'knots-picks', body), boxes = {};
  const ropes = el('div', 'knots-ropes', body), foot = el('footer', '', body), nodes = {}, lines = [];
  const at = flat ? (k) => [66 + k.row * 130, 66 + k.col * 56] : (k) => [W / 2 + k.col * 92, H - 34 - k.row * STEP];
  let shownBranch = 'gunman';
  panel.classList.toggle('flat', flat);
  for (const [branch, { name, text }] of Object.entries(BRANCHES)) {
    const box = el('div', `knots-branch ${branch}`, ropes);
    el('h3', '', box, name);
    el('small', '', box, text);
    const pick = press('knots-pick', picks, name, () => { shownBranch = branch; picked = Object.keys(TREE).find((id) => TREE[id].branch === branch); draw(); });
    boxes[branch] = { box, pick };
    const s = svg('svg', { viewBox: flat ? '0 0 652 176' : `0 0 ${W} ${H}` }, box), mine = Object.entries(TREE).filter(([, k]) => k.branch === branch);
    for (const [id, k] of mine) for (const from of k.from) {
      const [x, y] = at(k), [u, v] = at(TREE[from]);
      const d = flat ? `M${u} ${v}C${(u + x) / 2} ${v} ${(u + x) / 2} ${y} ${x} ${y}` : `M${u} ${v}C${u} ${(v + y) / 2} ${x} ${(v + y) / 2} ${x} ${y}`;
      lines.push({ id, from, node: svg('path', { d, class: 'rope' }, s) });
    }
    for (const [id, k] of mine) {
      const [x, y] = at(k), g = svg('g', { transform: `translate(${x} ${y})`, class: 'knot', role: 'button', tabindex: -1 }, s);
      svg('circle', { r: flat ? 28 : 40, class: 'reach' }, g);
      svg('path', { d: k.row === 4 ? 'M0 -21C15 -21 20 -6 10 5 4 12 0 14 0 21 0 14 -4 12 -10 5 -20 -6 -15 -21 0 -21Z' : 'M-14 -5C-10 -16 10 -16 14 -5 17 6 7 14 0 14 -7 14 -17 6 -14 -5Z', class: 'body' }, g);
      svg('path', { d: 'M-11 -7Q0 3 12 -5M-13 1Q1 11 13 2', class: 'turn' }, g);
      svg('text', { y: flat ? 30 : 33 }, g).textContent = k.name;
      g.addEventListener('click', () => { picked = id; draw(); });
      nodes[id] = g;
    }
  }
  const points = () => levelOf(xp).level - perks.length;

  function draw() {
    const { level, left: have, next } = levelOf(xp), free = points();
    setBadge('knots', Math.max(0, free));
    if (!panel.isConnected) return;
    const top = level >= MOST_LEVEL;
    head.info.replaceChildren('Свободно узлов', el('b', '', null, Math.max(0, free)));
    summary.textContent = `Уровень ${level}. ${top ? 'Дальше верёвка кончается.' : `До следующего ${Math.ceil(next - have)} опыта.`} `
      + (free > 0 ? 'Светлые узлы можно завязать: нажми на узел, потом «Завязать».' : 'За каждый новый уровень дают один узел.');
    fill.style.transform = `scaleX(${top ? 1 : have / next})`;
    for (const [branch, { box, pick }] of Object.entries(boxes)) {
      box.classList.toggle('off', flat && branch !== shownBranch);
      pick.setAttribute('aria-pressed', branch === shownBranch);
      pick.textContent = `${BRANCHES[branch].name} · ${perks.filter((id) => TREE[id].branch === branch).length}`;
    }
    for (const [id, g] of Object.entries(nodes)) g.setAttribute('class', `knot${perks.includes(id) ? ' tied' : canTie(perks, id, 1) ? ' free' : ''}${id === picked ? ' picked' : ''}`);
    for (const l of lines) l.node.setAttribute('class', `rope${perks.includes(l.id) && perks.includes(l.from) ? ' tied' : ''}`);
    const k = TREE[picked], words = el('div', 'knots-words'), acts = el('div', 'knots-acts');
    const tied = perks.includes(picked), can = canTie(perks, picked, free), under = k.from.map((f) => `«${TREE[f].name}»`).join(' или ');
    const reachable = canTie(perks, picked, 1);
    el('h3', '', words, k.name);
    el('p', '', words, k.text);
    el('small', '', words, `${BRANCHES[k.branch].name} · ${tied ? 'уже завязан' : can ? 'можно завязать' : reachable ? 'не хватает свободного узла' : `сначала завяжи ${under}`}`);
    const tie = press('act main', acts, tied ? 'Завязан' : 'Завязать', () => { net.send({ t: 'tie', id: picked }); });
    tie.disabled = !can;
    el('small', '', tie, tied ? 'действует всегда' : can ? 'потратит 1 узел' : reachable ? 'нет свободных узлов' : 'пока закрыт');
    if (perks.length) {
      const fire = atFire(), armed = sure > performance.now();
      const b = press(`act danger${armed ? ' armed' : ''}`, acts, armed ? 'Точно развязать' : 'Развязать всё', () => { if (sure > performance.now()) { sure = 0; net.send({ t: 'untie' }); } else { sure = performance.now() + 4000; draw(); } });
      el('small', '', b, !fire ? 'только у костра в городе' : armed ? 'нажми ещё раз' : 'узлы вернутся свободными');
      b.disabled = !fire;
    }
    foot.replaceChildren(words, acts);
  }
  function close() { panel.remove(); }
  function toggle() { if (panel.isConnected) return close(); if (blocked()) return; audio.cloth?.({ near: 1 }); opened('knots'); root.append(panel); draw(); }
  addEventListener('keydown', (e) => {
    if (e.repeat || e.target.closest?.('input,textarea')) return;
    if (e.code === 'KeyU' && !e.ctrlKey && !e.metaKey) toggle();
    if (e.code === 'Escape') close();
  });
  register('knots', { isOpen: () => panel.isConnected, close });
  return {
    get isOpen() { return panel.isConnected; },
    get perks() { return perks; },
    close,
    /** Called every frame of the game: the corner row is there while no counter or map is. */
    show(on) { if (row.hidden === on) row.hidden = !on; },
    /** News from the server. True when the knots themselves have changed. */
    hear(m) { const was = perks.join(); xp = m.xp; perks = m.perks; draw(); return was !== perks.join(); },
  };
}
