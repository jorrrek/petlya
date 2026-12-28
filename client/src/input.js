// Keyboard, mouse and two-thumb touch, folded into one state the game polls.

const BUFFER_MS = 150; // how long an unread press stays alive
const RUN_HOLD_MS = 180; // dodge held longer than this means "run"
const STICK_FULL = 56; // px of travel for full tilt
const STICK_REACH = 84; // past this the base follows the thumb
const STICK_DEAD = 0.12;
const DRAG_DEAD = 14; // px before a press on attack counts as a drag
const DRAG_FULL = 64;

const MOVE_KEYS = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};
const ACTION_KEYS = { KeyG: 'toss', KeyV: 'switchMount', Space: 'roll', KeyC: 'parry', KeyX: 'sneak', KeyQ: 'swap', KeyE: 'skill1', KeyR: 'skill2', KeyF: 'use', KeyH: 'whistle', Digit1: 'heal', KeyI: 'bag' };
// Keys pressed on these belong to the page, not to the game.
const FIELDS = 'input, textarea, select, button, [contenteditable]';
const TEXT_FIELDS = 'input, textarea, [contenteditable]';

const icon = (body) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const GLYPHS = {
  attack: icon('<path d="M5 21 19 4.500M13.500 11C11 11 8.500 11.500 6.500 13 5.500 8.500 7.500 4 12 2c0 2.500 1.800 4.500 5 5"/>'),
  jump: icon('<path d="M3 19h5m8 0h5M4 15Q12 -5 20 15m-6-3 6 3 1-6"/>'),
  roll: icon('<path d="m8 5 7 7-7 7M15 5l7 7-7 7M2 9h5M2 15h5"/>'),
  parry: icon('<path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6zM8 15l8-8M14 7h2v2"/>'),
  swap: icon('<path d="M3 7h4l10 10h4M3 17h4L17 7h4M18 4l3 3-3 3M18 14l3 3-3 3"/>'),
  skill1: icon('<path d="M12 5v14M9 5h6M9 19h6"/>'),
  skill2: icon('<path d="M9 5v14M15 5v14M6 5h12M6 19h12"/>'),
  heal: icon('<path d="M4.500 15.500 15.500 4.500a2.800 2.800 0 0 1 4 4L8.500 19.500a2.800 2.800 0 0 1-4-4zM9 11l4 4M11 9l4 4M11.500 12.500h.01"/>'),
  sneak: icon('<path d="M2 12Q12 0 22 12Q12 24 2 12Z"/><circle cx="12" cy="12" r="3"/>'),
  whistle: icon('<path d="M3 9h11a5.500 5.500 0 1 1-5.300 7L3 13zM14 14.500h.01M15 3v3M19.500 4.500 18 7"/>'),
};
const LABELS = { sneak: 'Красться', attack: 'Удар', roll: 'Уклонение', parry: 'Парировать', swap: 'Сменить оружие', skill1: 'Первый приём', skill2: 'Второй приём', heal: 'Перевязать', whistle: 'Свистнуть', use: '' };
const COMBAT = ['attack', 'parry', 'swap', 'skill1', 'skill2', 'heal'];

export function createInput(canvas) {
  const move = { x: 0, z: 0 };
  const aim = { x: 0, y: 0, moved: 0, right: false };
  const attack = { held: false, dx: 0, dy: 0, dragging: false };
  const keys = new Set();
  const pressed = new Map(); // action -> time of the latest unread press
  const fingers = new Map(); // pointerId -> { act, el, x, y }
  let stick = null; // { id, bx, by, x, z }
  let mouseHeld = false, ctrlTap = false;
  let dodgeSince = 0;

  const layer = document.createElement('div');
  layer.className = 'touch-layer';
  const stickEl = document.createElement('div');
  stickEl.className = 'stick';
  stickEl.hidden = true;
  const knob = document.createElement('i');
  stickEl.append(knob);
  layer.append(stickEl);
  const buttons = {};
  for (const act of Object.keys(LABELS)) {
    const el = document.createElement('button');
    el.type = 'button';
    el.tabIndex = -1;
    el.className = `pad pad-${act}`;
    el.dataset.act = act;
    if (GLYPHS[act]) {
      el.innerHTML = GLYPHS[act];
      el.setAttribute('aria-label', LABELS[act]);
    }
    buttons[act] = el;
    layer.append(el);
  }
  buttons.use.hidden = true;
  (document.getElementById('ui') ?? document.body).append(layer);
  // What F would do right now, for those with a keyboard; a phone has a button for it.
  const useKey = document.createElement('div'), useWord = document.createElement('span');
  useKey.className = 'use-key';
  useKey.hidden = true;
  useKey.append(Object.assign(document.createElement('kbd'), { textContent: 'F' }), useWord);
  layer.before(useKey);

  const press = (name) => pressed.set(name, performance.now());

  function updateMove() {
    let x = 0;
    let z = 0;
    if (stick && (stick.x || stick.z)) {
      ({ x, z } = stick);
    } else {
      // A set per direction, so W and ArrowUp together do not count twice.
      const dirs = new Set([...keys].map((code) => MOVE_KEYS[code]?.join()).filter(Boolean));
      for (const dir of dirs) {
        const [dx, dz] = dir.split(',').map(Number);
        x += dx;
        z += dz;
      }
    }
    const len = Math.hypot(x, z);
    move.x = len > 1 ? x / len : x;
    move.z = len > 1 ? z / len : z;
  }

  function startAttack() {
    attack.held = true;
    attack.dx = attack.dy = 0;
    attack.dragging = false;
    press('attack');
  }

  // dx, dy and dragging survive the release, so the game can read where the throw was aimed.
  function endAttack() {
    attack.held = false;
    press('release');
  }

  function releaseAll() {
    ctrlTap = false;
    keys.clear();
    pressed.clear();
    for (const { el } of fingers.values()) el?.classList.remove('down');
    fingers.clear();
    stick = null;
    stickEl.hidden = true;
    mouseHeld = false;
    dodgeSince = 0;
    aim.right = attack.held = attack.dragging = false;
    attack.dx = attack.dy = 0;
    updateMove();
  }

  function drawStick() {
    stickEl.style.transform = `translate(${stick.bx}px, ${stick.by}px)`;
    knob.style.transform = `translate(${stick.kx}px, ${stick.ky}px)`;
  }

  function moveStick(px, py) {
    let dx = px - stick.bx;
    let dy = py - stick.by;
    let len = Math.hypot(dx, dy);
    if (len > STICK_REACH) {
      const excess = 1 - STICK_REACH / len;
      stick.bx += dx * excess;
      stick.by += dy * excess;
      dx -= dx * excess;
      dy -= dy * excess;
      len = STICK_REACH;
    }
    const tilt = Math.min(len / STICK_FULL, 1);
    const live = tilt < STICK_DEAD ? 0 : (tilt - STICK_DEAD) / (1 - STICK_DEAD);
    stick.x = len ? (dx / len) * live : 0;
    stick.z = len ? (dy / len) * live : 0;
    const shown = len > STICK_FULL ? STICK_FULL / len : 1;
    stick.kx = dx * shown;
    stick.ky = dy * shown;
    drawStick();
    updateMove();
  }

  function moveAttack(finger, px, py) {
    if (!attack.dragging && Math.hypot(px - finger.x, py - finger.y) < DRAG_DEAD) return;
    attack.dragging = true;
    const rect = finger.el.getBoundingClientRect();
    const dx = (px - rect.left - rect.width / 2) / DRAG_FULL;
    const dy = (py - rect.top - rect.height / 2) / DRAG_FULL;
    const len = Math.max(1, Math.hypot(dx, dy));
    attack.dx = dx / len;
    attack.dy = dy / len;
  }

  function mouse(e) {
    if (!(e.buttons & 2)) aim.right = false;
    else if (e.button === 2 && e.target === canvas) {
      aim.right = true;
      aim.x = e.clientX;
      aim.y = e.clientY;
      aim.moved = performance.now();
      press('secondary');
    }
    const down = (e.buttons & 1) === 1;
    // A left press while another button is held arrives as pointermove, not pointerdown.
    if (down && !mouseHeld && e.button === 0 && e.target === canvas) {
      mouseHeld = true;
      startAttack();
    } else if (!down && mouseHeld) {
      mouseHeld = false;
      endAttack();
    }
  }

  function onPointerDown(e) {
    if (e.pointerType === 'mouse') return mouse(e);
    if (!api.touch) {
      api.touch = true;
      document.documentElement.classList.add('touch');
    }
    const el = e.target.closest?.('.pad');
    if (el) {
      e.preventDefault();
      const { act } = el.dataset;
      fingers.set(e.pointerId, { act, el, x: e.clientX, y: e.clientY });
      el.classList.add('down');
      if (act === 'attack') startAttack();
      else press(act);
      if (act === 'roll') dodgeSince = performance.now();
    } else if (e.target === canvas && !stick && e.clientX < window.innerWidth / 2) {
      e.preventDefault();
      stick = { id: e.pointerId, bx: e.clientX, by: e.clientY, x: 0, z: 0, kx: 0, ky: 0 };
      stickEl.hidden = false;
      drawStick();
    }
  }

  function onPointerMove(e) {
    if (e.pointerType === 'mouse') {
      aim.x = e.clientX;
      aim.y = e.clientY;
      aim.moved = performance.now();
      return mouse(e);
    }
    if (stick?.id === e.pointerId) return moveStick(e.clientX, e.clientY);
    const finger = fingers.get(e.pointerId);
    if (finger?.act === 'attack') moveAttack(finger, e.clientX, e.clientY);
  }

  function lift(id) {
    if (stick?.id === id) {
      stick = null;
      stickEl.hidden = true;
      updateMove();
      return;
    }
    const finger = fingers.get(id);
    if (!finger) return;
    fingers.delete(id);
    finger.el.classList.remove('down');
    if (finger.act === 'attack') endAttack();
    if (finger.act === 'roll') dodgeSince = 0;
  }

  const onPointerUp = (e) => (e.pointerType === 'mouse' ? mouse(e) : lift(e.pointerId));

  function onKeyDown(e) {
    // Toggle only on a solitary Ctrl tap. Keep browser shortcuts and chat editing intact.
    if (!e.repeat) ctrlTap = e.key === 'Control' && !e.altKey && !e.metaKey && !e.target.closest?.(FIELDS);
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.(FIELDS)) return;
    const dir = MOVE_KEYS[e.code];
    const action = ACTION_KEYS[e.code];
    if (!dir && !action && !e.code.startsWith('Shift')) return;
    e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    if (action) press(action);
    if (dir) updateMove();
  }

  function onKeyUp(e) {
    if (e.key === 'Control' && ctrlTap) {
      ctrlTap = false;
      if (!e.target.closest?.(FIELDS)) press('sneak');
    }
    // macOS swallows keyup for keys held together with Command.
    if (e.key === 'Meta') return releaseAll();
    if (keys.delete(e.code)) updateMove();
  }

  const listeners = new AbortController();
  const on = (target, type, fn) => target.addEventListener(type, fn, { signal: listeners.signal, passive: false });
  // Stops scrolling, selection, menus, double-tap zoom and callouts everywhere but in text fields.
  const block = (e) => { if (!e.target.closest?.(TEXT_FIELDS)) e.preventDefault(); };

  on(window, 'keydown', onKeyDown);
  on(window, 'keyup', onKeyUp);
  on(window, 'pointerdown', onPointerDown);
  on(window, 'pointermove', onPointerMove);
  on(window, 'pointerup', onPointerUp);
  on(window, 'pointercancel', releaseAll);
  on(window, 'blur', releaseAll);
  on(document, 'visibilitychange', releaseAll);
  for (const type of ['contextmenu', 'selectstart', 'dblclick', 'gesturestart', 'touchmove']) on(document, type, block);
  on(canvas, 'wheel', block);
  on(canvas, 'mousedown', block); // no middle-click autoscroll or drag selection

  const api = {
    move,
    aim,
    attack,
    touch: false,
    releaseAll,
    get useHeld() {
      if (keys.has('KeyF')) return true;
      for (const finger of fingers.values()) if (finger.act === 'use') return true;
      return false;
    },
    get run() {
      return keys.has('ShiftLeft') || keys.has('ShiftRight') || (dodgeSince > 0 && performance.now() - dodgeSince > RUN_HOLD_MS);
    },
    take(name) {
      const at = pressed.get(name);
      pressed.delete(name);
      // Actions polled every frame should survive a slow frame.
      if (name === 'whistle' || name === 'toss' || name === 'bag' || name === 'sneak' || name === 'secondary' || name === 'roll' || name === 'use') return at !== undefined;
      const windowMs = name === 'switchMount' ? 450 : BUFFER_MS;
      return at !== undefined && performance.now() - at <= windowMs;
    },
    setJump(active) {
      const el = buttons.roll;
      if (el.classList.contains('jump') === active) return;
      el.classList.toggle('jump', active);
      el.innerHTML = active ? GLYPHS.jump : GLYPHS.roll;
      el.setAttribute('aria-label', active ? 'Прыжок в седле' : LABELS.roll);
    },
    setSneak(active, enabled) {
      const button = buttons.sneak;
      if (button.hidden === enabled) button.hidden = !enabled;
      const pressed = String(active);
      if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
    },
    setUse(label) {
      const el = buttons.use;
      if (!label) {
        if (!el.hidden) el.hidden = useKey.hidden = true;
        return;
      }
      if (el.textContent !== label) {
        el.textContent = useWord.textContent = label;
        useKey.classList.toggle('brief', label === 'Спешиться'); // true for the whole ride, so it is said once and goes
      }
      if (el.hidden) el.hidden = useKey.hidden = false;
    },
    show({ combat }) {
      layer.classList.toggle('no-combat', !combat);
      if (combat) return;
      // Drop fingers resting on buttons that are about to vanish, without firing 'release'.
      for (const [id, { act, el }] of fingers) {
        if (!COMBAT.includes(act)) continue;
        el.classList.remove('down');
        fingers.delete(id);
        if (act === 'attack') attack.held = attack.dragging = false;
      }
    },
    dispose() {
      listeners.abort();
      releaseAll();
      layer.remove();
      useKey.remove();
    },
  };
  return api;
}
