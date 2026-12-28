// The one frame of the player's windows: the same header, tabs and close button, one window at a time,
// and the row in the corner that opens them.
import './menu.css';

const glyph = (body) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
export const TABS = [
  { id: 'bag', name: 'Сумка', code: 'KeyI', key: 'I', icon: glyph('<path d="M5 9h14l1.5 11h-17zM8.5 9V7a3.5 3.5 0 0 1 7 0v2M5 13h14"/>') },
  { id: 'knots', name: 'Узлы', code: 'KeyU', key: 'U', icon: glyph('<path d="M12 2v7M9 5h6M12 9c-8 3-7 13 0 12s8-9 0-12M8 14q4 3 8 0"/>') },
  { id: 'map', name: 'Карта', code: 'KeyM', key: 'M', icon: glyph('<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>') },
  { id: 'team', name: 'Отряд', code: 'Tab', key: 'Tab', icon: glyph('<path d="M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-4 3-6 6.500-6s6.500 2 6.500 6M16 5a3 3 0 0 1 0 6M17.500 14c2.500.5 4 2.500 4 6"/>') },
];

export function el(tag, className, parent, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  parent?.append(node);
  return node;
}

// Buttons never keep focus: the game ignores keys pressed on a focused button.
export function button(className, parent, text, onClick) {
  const node = el('button', className, parent, text);
  node.type = 'button';
  node.tabIndex = -1;
  node.addEventListener('mousedown', (e) => e.preventDefault());
  node.addEventListener('click', onClick);
  return node;
}

// ---------- one window at a time ----------

const windows = new Map(); // id -> { isOpen(), close(), fixed?() }

export function register(id, win) { windows.set(id, win); }
const current = () => [...windows.keys()].find((id) => windows.get(id).isOpen()) ?? null;
/** Called by a window as it opens: every other one closes. */
export function opened(id) {
  for (const [other, win] of windows) if (other !== id && win.isOpen()) win.close();
}

// The game opens its windows by their keys, so a tab presses the key for the player.
function tap(code) {
  const key = code === 'KeyM' ? 'm' : code;
  for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { code, key, bubbles: true, cancelable: true }));
}
export function go(id) {
  if (current() === id) return;
  opened(null);
  tap(TABS.find((t) => t.id === id).code);
}

// Registered on import, before any window listens, so that a key switches windows in one press.
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input,textarea,[contenteditable]')) return;
  const tab = TABS.find((t) => t.code === e.code), open = tab && current();
  if (!open) return;
  const fixed = windows.get(open).fixed?.();
  if (fixed && tab.id === 'bag') return; // I still shuts a counter the way it did
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.repeat || fixed) return;
  opened(null);
  if (tab.id !== open) tap(tab.code);
}, true);

// ---------- marks on the tabs ----------

const marks = [], counts = {};
function mark(id, parent) {
  const node = el('i', 'menu-badge', parent);
  marks.push({ id, node });
  write(id, node);
}
function write(id, node) {
  node.hidden = !counts[id];
  node.textContent = counts[id] || '';
}
/** A number on a tab: knots free to be tied. */
export function setBadge(id, n) {
  if (counts[id] === n) return;
  counts[id] = n;
  for (const m of marks) if (m.id === id) write(id, m.node);
}

function tabButton(className, parent, tab, run) {
  const node = button(className, parent, undefined, run);
  node.dataset.tab = tab.id;
  node.innerHTML = tab.icon;
  el('kbd', '', node, tab.key);
  el('span', '', node, tab.name);
  mark(tab.id, node);
  return node;
}

/** The header of a window. A player's own window has tabs; a counter has its title instead. */
export function menuHead(parent, id, close) {
  const head = el('header', 'menu-head', parent), tabs = el('nav', 'menu-tabs', head), title = el('h2', '', head);
  const info = el('div', 'menu-info', head);
  button('menu-close', head, '✕', close).setAttribute('aria-label', 'Закрыть (Esc)');
  title.hidden = true;
  for (const tab of TABS) {
    tabButton('menu-tab', tabs, tab, () => go(tab.id)).setAttribute('aria-current', tab.id === id ? 'page' : 'false');
  }
  return {
    head, info,
    /** A heading in place of the tabs, or null for the tabs. */
    title(text) {
      title.textContent = text ?? '';
      title.hidden = !text;
      tabs.hidden = Boolean(text);
    },
  };
}

/** The row of window buttons in the top left corner. */
export function menuRow(root) {
  const row = el('nav', 'menu-row', root);
  row.setAttribute('aria-label', 'Меню');
  row.hidden = true;
  for (const tab of TABS) tabButton('menu-open', row, tab, () => go(tab.id)).title = `${tab.name} (${tab.key})`;
  adoptMap(root);
  return row;
}

// The map is drawn elsewhere; it gets the same header from outside.
function adoptMap(root) {
  const overlay = root.querySelector('.county-map');
  if (!overlay) return;
  const close = () => { if (!overlay.hidden) tap('Escape'); };
  const { head } = menuHead(overlay, 'map', close);
  head.addEventListener('pointerdown', (e) => e.stopPropagation());
  register('map', { isOpen: () => !overlay.hidden, close });
  new MutationObserver(() => { if (!overlay.hidden) opened('map'); }).observe(overlay, { attributes: true, attributeFilter: ['hidden'] });
}
