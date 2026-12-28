// Everything drawn over the game picture, apart from the touch controls.
import '@fontsource/old-standard-tt/400.css';
import '@fontsource/pt-sans-narrow/400.css';
import '@fontsource/pt-sans-narrow/700.css';

const PLACE_MS = 3500;
const FADE_MS = 1200;
const DEFAULT_NAME = 'Бродяга'; // same fallback as the server
const SVG = 'http://www.w3.org/2000/svg';
const SAY_MS = 3000;
const GOODS_MS = 3000;
const STING_MS = 450;
const DEATH_WAIT_MS = 1100; // keeps a held Space or a stray thumb from skipping the death screen

const icon = (body) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
// One line drawing per weapon type, for the attack button and the drum.
const WEAPONS = {
  knife: '<path d="M4 20l4.500-4.500M6.500 13.500l4 4M9.500 14.500C13 11 17 7 20 4c0 5-3 9.500-7.500 13"/>',
  sabre: '<path d="M4 20l3.500-3.500M5 14l5 5M8.500 15.500C15 12 19 8 20.500 3 15 6 10 10.500 7.500 14.500"/>',
  axe: '<path d="M5 21 17 7M14 4c4 0 7 3 7 7-3 0-5-1-6-2.500L12.500 7z"/>',
  greatsword: '<path d="M2.500 21.500l4-4M4.500 14.500l5 5M7 15 18 3.500l3-1-1 3L9 17M10.500 13.500l5-5"/>',
  revolver: '<path d="M3 8h18v3h-8l-1 3H9l-2 6H3l2.500-7L4 11zM9 8v3M12 14v1.500h-2"/>',
  pistols: '<path d="M2 5h13v3H8l-2 5H3l2-6zM9 14h13v3h-7l-2 5h-3l2-6z"/>',
  sawnoff: '<path d="M22 8H10L7 11l-5 7 3 2 5-6h4v-2h8zM10 10h12"/>',
  musket: '<path d="M22 4 9 14l-2-1-5 6 3 2 4-5 3-.500L12 14M11 12.500l2 2M18 7.500l1 1.500"/>',
};
const BANDAGE = icon('<path d="M4.500 15.500 15.500 4.500a2.800 2.800 0 0 1 4 4L8.500 19.500a2.800 2.800 0 0 1-4-4zM9 11l4 4M11 9l4 4"/>');
const GOODS = [['ash', 'Пепел'], ['hide', 'Шкуры'], ['bone', 'Кости'], ['brand', 'Клеймо']];

// The cut noose: a wrapped knot and a loop severed on one side, strands frayed.
const NOOSE = `
<svg class="noose" viewBox="0 0 100 170" aria-hidden="true">
  <path d="M50 0V6M44 6h12l-1 34H45zM43.500 13l13 5M43.500 20l13 5M44 27l12 5M44 34l11 4.500"/>
  <path d="M46 40C22 58 8 100 17 135c6 24 30 34 48 22 9-6 15-15 17-25M82 132l5-5v-6M82 132v-8l3-5M82 132l-3-7"/>
  <path d="M54 40c14 13 24 28 28 47M82 87l2 7-1 6M82 87l6 5 1 5M82 87l-2 8"/>
</svg>`;

const TITLE = `
<div class="hero">
  <div class="rope">${NOOSE}</div>
  <h1>ПЕТЛЯ</h1>
</div>
<p class="motto">Тебя уже повесили. Не помогло.</p>
<form autocomplete="off">
  <label class="name">
    <span>Имя</span>
    <input name="name" maxlength="16" spellcheck="false" enterkeyhint="go">
  </label>
  <fieldset>
    <legend>Кто ты</legend>
    <label><input type="radio" name="body" value="m"><span>Мужчина</span></label>
    <label><input type="radio" name="body" value="f"><span>Женщина</span></label>
  </fieldset>
  <button type="submit" disabled>Очнуться</button>
</form>
<div class="loading" role="progressbar" aria-label="Загрузка" aria-valuemin="0" aria-valuemax="100"><i></i></div>`;

function el(tag, className, parent) {
  const node = document.createElement(tag);
  node.className = className;
  parent?.append(node);
  return node;
}

function svg(tag, attrs, parent) {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  parent.append(node);
  return node;
}

function setText(node, text) {
  const value = text ?? '';
  node.hidden = !value;
  if (node.textContent !== value) node.textContent = value;
}

const unit = (value) => Math.min(1, Math.max(0, value));
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Runs `write` only when `key` differs from the last one seen for this node.
function changed(node, key, write) {
  if (node.shown === key) return;
  node.shown = key;
  write();
}

// A health line with a pale ghost behind it that catches up after damage.
function ghostBar(className, parent) {
  const bar = el('div', `bar ${className}`, parent);
  const ghost = el('i', 'ghost', bar);
  const fill = el('i', 'fill', bar);
  bar.set = (value) => changed(bar, value.toFixed(3), () => {
    ghost.style.transform = fill.style.transform = `scaleX(${value})`;
  });
  return bar;
}

// Every gun shows its rounds the way it keeps them. A hot round glows with the element of the gun.
function round(root, at, r, kind, el) {
  svg('circle', { ...at, r, class: 'chamber' }, root);
  if (!kind) return;
  svg('circle', { ...at, r: r - 1.5, class: `round ${kind} ${el}` }, root);
  svg('circle', { ...at, r: r * 0.3, class: 'primer' }, root);
}
const MAGAZINES = {
  // A cylinder seen from behind: chamber 0 sits at the top, the rest follow clockwise.
  revolver(root, rounds, el) {
    const n = rounds.length, orbit = 27, radius = Math.min(10, orbit * Math.sin(Math.PI / n) - 2);
    svg('circle', { class: 'drum', r: orbit + radius + 3 }, root);
    svg('circle', { class: 'pin', r: 5 }, root);
    rounds.forEach((kind, i) => {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      round(root, { cx: (Math.cos(a) * orbit).toFixed(2), cy: (Math.sin(a) * orbit).toFixed(2) }, radius, kind, el);
    });
  },
  // Two clips; the next round is on top, and the hands take turns.
  pistols(root, rounds, el) {
    const rows = Math.ceil(rounds.length / 2), step = Math.min(11, 66 / rows);
    for (const side of [-1, 1]) svg('path', { class: 'drum', d: `M${side * 15 - 10} -36h20v72h-20z` }, root);
    rounds.forEach((kind, i) => {
      const x = (i % 2 ? 1 : -1) * 15 - 7.5, y = -33 + Math.floor(i / 2) * step;
      svg('rect', { x, y, width: 15, height: step - 2, rx: 2.5, class: kind ? `round ${kind} ${el}` : 'chamber' }, root);
    });
  },
  // Two barrels broken open. More than two shells wait on the belt below.
  sawnoff(root, rounds, el) {
    svg('path', { class: 'drum', d: 'M-38 -20a19 19 0 0 1 38 0a19 19 0 0 1 38 0v14a19 19 0 0 1 -38 0a19 19 0 0 1 -38 0z' }, root);
    rounds.forEach((kind, i) => {
      if (i < 2) round(root, { cx: i ? 19 : -19, cy: -13 }, 15, kind, el);
      else svg('rect', { x: -36 + (i - 2) * 16, y: 16, width: 11, height: 20, rx: 2, class: kind ? `round ${kind} ${el}` : 'chamber' }, root);
    });
  },
  // One ball down a long barrel.
  musket(root, rounds, el) {
    svg('path', { class: 'drum', d: 'M-14 -38h28v62a14 14 0 0 1 -28 0z' }, root);
    round(root, { cx: 0, cy: 22 }, 11.5, rounds[0], el);
    for (let i = 1; i < rounds.length; i++) round(root, { cx: 27, cy: 22 - (i - 1) * 19 }, 7, rounds[i], el);
  },
};
const arc = (from, to, r) => {
  const at = (u) => { const a = u * Math.PI * 2 - Math.PI / 2; return `${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`; };
  return `M${at(from)}A${r} ${r} 0 ${to - from > 0.5 ? 1 : 0} 1 ${at(to)}`;
};

export function createUI() {
  const root = document.getElementById('ui');
  const lowVeil = el('div', 'low', root);
  el('i', '', lowVeil);
  const stings = [0, 1, 2].map(() => el('div', 'sting', root));
  const hud = el('div', 'hud', root);
  const tags = el('div', 'tags', hud);
  const place = el('div', 'place', hud);
  const hint = el('div', 'hint', hud);

  const health = el('div', 'health', hud);
  health.setAttribute('role', 'meter');
  health.setAttribute('aria-label', 'Здоровье');
  const hpBar = el('i', 'hp', health);
  const scarBar = el('i', 'scar', health);
  const healBox = el('span', 'heals', health);
  const healMarks = [0, 1, 2].map(() => {
    const mark = el('span', '', healBox);
    mark.innerHTML = BANDAGE;
    return mark;
  });

  const gunBox = el('div', 'gun', hud);
  const drum = svg('svg', { viewBox: '-52 -52 104 104', 'aria-hidden': 'true' }, gunBox);
  const rounds = svg('g', {}, drum), clock = svg('g', { class: 'reload' }, drum);
  svg('circle', { r: 47, class: 'reload-way' }, clock);
  const luckyArc = svg('path', { class: 'reload-luck' }, clock), handArc = svg('path', { class: 'reload-hand' }, clock);
  const gunLine = el('div', 'gun-line', gunBox);
  const heldIcon = el('span', 'held', gunLine);
  const gunCount = el('b', 'gun-count', gunLine);
  const gunName = el('span', 'gun-name', gunLine);
  const gunCall = el('div', 'gun-call', gunBox);
  const skillBox = el('div', 'skills', gunBox);
  const skillMarks = ['E', 'R'].map((key) => {
    const node = el('div', 'skill', skillBox);
    const name = el('span', '', node);
    el('b', '', node).textContent = key;
    node.hidden = true;
    return { node, name };
  });

  const crown = el('div', 'crown', hud);
  const bossBox = el('div', 'boss', crown);
  const bossName = el('div', 'boss-name', bossBox);
  const bossBar = ghostBar('boss-bar', bossBox);
  const bossParts = el('ul', 'boss-parts', bossBox);
  const poolBox = el('div', 'pool', crown);

  const partyBox = el('div', 'party', hud);
  const partyList = el('ul', '', partyBox);

  const goodsBox = el('dl', 'goods', hud);
  const goodsCells = GOODS.map(([key, label]) => {
    const cell = el('div', '', goodsBox);
    el('dt', '', cell).textContent = label;
    return { key, cell, count: el('dd', '', cell), delta: el('i', '', cell) };
  });
  let goodsSeen = null;
  let goodsTimer = 0;

  const sayBox = el('div', 'say', hud);
  sayBox.setAttribute('role', 'status');
  const sayQueue = []; // the first one is on screen

  const downBox = el('div', 'downed', hud);
  el('strong', '', downBox).textContent = 'Держись';
  const downNote = el('span', '', downBox);
  const downLine = el('i', '', el('div', 'downed-time', downBox));
  const downLeft = el('b', '', downBox);

  const raiseBox = el('div', 'raise', hud);
  const raiseRing = svg('svg', { viewBox: '0 0 44 44', 'aria-hidden': 'true' }, raiseBox);
  svg('circle', { r: 19, cx: 22, cy: 22 }, raiseRing);
  const raiseArc = svg('circle', { r: 19, cx: 22, cy: 22, pathLength: 100 }, raiseRing);
  el('span', '', raiseBox).textContent = 'Подъём';

  const veil = el('div', 'veil', root);
  const status = el('div', 'status', root);
  status.setAttribute('role', 'status');
  el('div', 'rotate', root).textContent = 'Поверни телефон';
  for (const node of [hint, health, gunBox, status, lowVeil, bossBox, poolBox, partyBox, goodsBox, sayBox, downBox, raiseBox]) node.hidden = true;

  const labels = new Map(); // id -> { node, name, x, y, visible }
  const foes = new Map(); // id -> bar over an enemy
  const pads = {}; // touch buttons, made by input.js after this
  let closeDeath = null;
  let stingAt = 0;

  // The touch button for an action, with a child of ours added to it on first use.
  function pad(act, className) {
    if (!pads[act]?.isConnected) {
      const node = root.querySelector(`.pad-${act}`);
      if (!node) return null;
      pads[act] = node;
      if (className) node.extra = el('span', className, node);
    }
    return pads[act];
  }

  function nextSay() {
    sayBox.hidden = sayQueue.length === 0;
    if (!sayQueue.length) return;
    sayBox.textContent = sayQueue[0];
    void sayBox.offsetWidth; // restart the animation
    sayBox.style.animationDuration = `${SAY_MS}ms`;
    setTimeout(() => {
      sayQueue.shift();
      sayBox.hidden = true;
      nextSay();
    }, SAY_MS);
  }
  let title = null;
  let progress = 0;
  let lastPlace = null;
  let shownHealth = '';
  let shownRounds = '';
  let dark = false;

  function showProgress() {
    if (!title) return;
    const percent = Math.round(progress * 100);
    title.querySelector('button').disabled = progress < 1;
    const bar = title.querySelector('.loading');
    bar.setAttribute('aria-valuenow', percent);
    bar.classList.toggle('done', progress >= 1);
    bar.firstChild.style.transform = `scaleX(${progress})`;
  }

  return {
    start({ name = '', body = 'm' } = {}) {
      title?.remove();
      title = el('section', 'title', root);
      title.innerHTML = TITLE;
      const form = title.querySelector('form');
      form.elements.name.value = String(name).slice(0, 16);
      form.elements.body.value = body === 'f' ? 'f' : 'm';
      showProgress();

      return new Promise((resolve) => {
        // Runs inside the click or Enter handler, so the caller may unlock audio right away.
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          if (progress < 1) return;
          const choice = { name: form.elements.name.value.trim() || DEFAULT_NAME, body: form.elements.body.value };
          const screen = title;
          title = null;
          document.activeElement?.blur();
          screen.inert = true;
          screen.classList.add('leaving');
          setTimeout(() => screen.remove(), 900);
          resolve(choice);
        });
      });
    },

    loading(value) {
      progress = Math.min(1, Math.max(0, value));
      showProgress();
    },

    place(name) {
      if (name === lastPlace) return;
      lastPlace = name;
      place.textContent = name ?? '';
      place.classList.remove('shown');
      if (!name) return;
      void place.offsetWidth; // restart the animation
      place.style.animationDuration = `${PLACE_MS}ms`;
      place.classList.add('shown');
    },

    status(text) {
      setText(status, text);
    },

    hint(text) {
      // A list of keys is told apart by its wide gaps and laid out one key to a plate.
      const keys = text?.split(/\s{3,}/) ?? [];
      hint.classList.toggle('keys', keys.length > 3);
      if (keys.length <= 3) return setText(hint, text);
      hint.hidden = false;
      hint.replaceChildren(...keys.map((part) => {
        const node = document.createElement('span');
        node.textContent = part;
        return node;
      }));
    },

    label(id, name, x, y, visible) {
      let tag = labels.get(id);
      if (!tag) {
        tag = { node: el('div', 'tag', tags) };
        tag.node.hidden = true;
        labels.set(id, tag);
      }
      if (tag.visible !== visible) {
        tag.visible = visible;
        tag.node.hidden = !visible;
      }
      if (!visible) return;
      if (tag.name !== name) {
        tag.name = name;
        tag.node.textContent = name;
      }
      const px = Math.round(x * 2) / 2;
      const py = Math.round(y * 2) / 2;
      if (tag.x !== px || tag.y !== py) {
        tag.x = px;
        tag.y = py;
        tag.node.style.transform = `translate3d(${px}px, ${py}px, 0) translate(-50%, -100%)`;
      }
    },

    dropLabel(id) {
      labels.get(id)?.node.remove();
      labels.delete(id);
    },

    health({ hp, max = 1, scar = 0 }) {
      const dead = Math.min(1, Math.max(0, scar));
      const alive = Math.min(1 - dead, Math.max(0, hp));
      const key = `${alive.toFixed(3)} ${dead.toFixed(3)} ${max}`;
      if (key === shownHealth) return;
      shownHealth = key;
      health.hidden = false;
      // max widens the bar when it is given in hit points; fractions keep the standard width.
      health.style.setProperty('--grow', max > 1 ? Math.min(1.5, max / 100) : 1);
      health.setAttribute('aria-valuenow', Math.round(alive * 100));
      hpBar.style.transform = `scaleX(${alive})`;
      scarBar.style.transform = `scaleX(${dead})`;
    },

    /** What the gun holds: { type, rounds: 'hot' | 'cold' | null for every place, el, name }. */
    magazine({ type, rounds: list, el: element, name }) {
      const key = JSON.stringify([type, list, element, name]);
      if (key === shownRounds) return;
      shownRounds = key;
      gunBox.hidden = false;
      rounds.replaceChildren();
      MAGAZINES[type](rounds, list, element ?? 'plain');
      const left = list.filter(Boolean).length;
      gunCount.textContent = `${left}/${list.length}`;
      gunCount.classList.toggle('empty', left === 0);
      setText(gunName, name);
    },
    /** The way of a reload, 0 to 1, with the moment worth pressing; null when nothing is being loaded. */
    reload(u, [from, to] = [0, 0], tried = false) {
      const at = u === null ? null : Math.round(unit(u) * 100) / 100;
      changed(clock, at === null ? '' : `${at}|${tried}`, () => {
        gunBox.classList.toggle('loading-gun', at !== null);
        const now = at !== null && !tried && at >= from && at <= to;
        gunCall.textContent = at === null ? '' : now ? 'Жми удар!' : 'Перезарядка';
        gunCall.classList.toggle('now', now);
        if (at === null) return;
        clock.classList.toggle('missed', tried);
        clock.classList.toggle('now', now);
        luckyArc.setAttribute('d', arc(from, to, 47));
        handArc.setAttribute('d', arc(0, Math.min(0.999, Math.max(0.01, at)), 47));
      });
    },

    fade(on) {
      if (dark === on) return Promise.resolve();
      dark = on;
      veil.classList.toggle('on', on);
      const ms = reducedMotion() ? 0 : FADE_MS;
      veil.style.transitionDuration = `${ms}ms`;
      return new Promise((resolve) => setTimeout(resolve, ms));
    },

    heals(n) {
      const left = Math.min(3, Math.max(0, Math.round(n)));
      changed(healBox, left, () => healMarks.forEach((mark, i) => mark.classList.toggle('spent', i >= left)));
      const button = pad('heal', 'pad-count');
      if (!button) return;
      changed(button, left, () => {
        button.extra.textContent = left;
        button.classList.toggle('empty', left === 0);
      });
    },

    skills(list) {
      skillMarks.forEach(({ node, name }, i) => {
        const skill = list?.[i];
        const act = `skill${i + 1}`;
        const cool = skill ? Math.ceil(unit(skill.cool) * 64) / 64 : 0; // a step the eye cannot see
        const ready = Boolean(skill?.ready);
        const key = `${skill?.name}|${cool}|${ready}`;
        const show = (target) => {
          target.style.setProperty('--cool', cool);
          target.classList.toggle('ready', ready && cool === 0);
          target.classList.toggle('blocked', !ready && cool === 0);
        };
        changed(node, key, () => {
          node.hidden = !skill;
          name.textContent = skill?.name ?? '';
          show(node);
        });
        const button = pad(act, 'pad-wipe');
        if (!button || !skill) return;
        changed(button, key, () => {
          button.setAttribute('aria-label', skill.name);
          show(button);
        });
      });
    },

    hand(which, weapons) {
      const held = weapons?.[which];
      const type = held?.type ?? held;
      const drawing = WEAPONS[type] ?? WEAPONS[which === 'gun' ? 'revolver' : 'sabre'];
      const key = `${which}|${type}`;
      changed(gunBox, key, () => {
        gunBox.classList.toggle('stowed', which !== 'gun');
        heldIcon.innerHTML = icon(drawing);
      });
      const button = pad('attack');
      if (button) changed(button, key, () => { button.querySelector('svg').innerHTML = drawing; });
    },

    sting({ dx = 0, dz = 0, power = 0.5 }) {
      const node = stings[stingAt++ % stings.length];
      const heavy = unit(power);
      // The blow travelled along (dx, dz), so it came from the opposite side of the screen.
      const reach = 50 / (Math.max(Math.abs(dx), Math.abs(dz)) || 1);
      node.style.setProperty('--x', `${50 - dx * reach}%`);
      node.style.setProperty('--y', `${50 - dz * reach}%`);
      node.style.setProperty('--spread', `${22 + 22 * heavy}%`);
      const peak = 0.6 + 0.4 * heavy;
      node.getAnimations().forEach((a) => a.cancel());
      node.animate([{ opacity: 0 }, { opacity: peak, offset: 0.12 }, { opacity: peak * 0.7, offset: 0.45 }, { opacity: 0 }],
        { duration: STING_MS, easing: 'ease-out' });
    },

    low(k) {
      const depth = Math.round(unit(k) * 50) / 50;
      changed(lowVeil, depth, () => {
        lowVeil.hidden = depth === 0;
        lowVeil.style.opacity = depth;
      });
    },

    boss(state) {
      changed(bossBox, state?.name ?? '', () => {
        bossBox.hidden = !state;
        root.classList.toggle('has-boss', Boolean(state));
        if (!state) return;
        bossName.textContent = state.name;
        // A new boss starts full or wherever he is, without the ghost sliding in.
        bossBar.classList.add('fresh');
        requestAnimationFrame(() => requestAnimationFrame(() => bossBar.classList.remove('fresh')));
      });
      if (!state) return;
      bossBar.set(unit(state.hp));
      const parts = state.parts ?? [];
      changed(bossParts, parts.map((p) => `${p.id}:${p.name}`).join(), () => {
        bossParts.replaceChildren(...parts.map((part) => {
          const item = document.createElement('li');
          el('span', '', item).textContent = part.name;
          el('i', '', el('b', '', item));
          return item;
        }));
      });
      parts.forEach((part, i) => {
        const item = bossParts.children[i];
        const left = part.broken ? 0 : unit(part.hp);
        changed(item, `${left.toFixed(2)}|${Boolean(part.broken)}`, () => {
          item.classList.toggle('hurt', left < 0.66);
          item.classList.toggle('broken', Boolean(part.broken));
          item.querySelector('i').style.transform = `scaleX(${left})`;
        });
      });
    },

    foe(id, { x, y, hp, w = 46, visible = true }) {
      let bar = foes.get(id);
      if (!bar) {
        bar = ghostBar('foe', tags);
        bar.hidden = true;
        foes.set(id, bar);
      }
      const show = visible && hp > 0 && hp < 1;
      if (bar.visible !== show) {
        bar.visible = show;
        bar.hidden = !show;
      }
      // Fed even while hidden, so the first blow leaves its ghost.
      bar.set(unit(hp));
      if (!show) return;
      const px = Math.round(x * 2) / 2;
      const py = Math.round(y * 2) / 2;
      const key = `${px} ${py} ${w}`;
      if (bar.at === key) return;
      bar.at = key;
      bar.style.width = `${w}px`;
      bar.style.transform = `translate3d(${px}px, ${py}px, 0) translate(-50%, -100%)`;
    },

    dropFoe(id) {
      foes.get(id)?.remove();
      foes.delete(id);
    },

    down(state) {
      changed(downBox, state ? `${Math.ceil(state.left)}|${state.total}|${state.solo}` : '', () => {
        downBox.hidden = !state;
        root.classList.toggle('is-down', Boolean(state));
        if (!state) return;
        downNote.textContent = state.solo ? 'Рядом никого' : 'Свои могут поднять';
        downLeft.textContent = Math.max(0, Math.ceil(state.left));
      });
      if (!state) return;
      const left = unit(state.left / (state.total || 1));
      changed(downLine, left.toFixed(3), () => { downLine.style.transform = `scaleX(${left})`; });
    },

    raise(k) {
      const done = k === null || k === undefined ? null : Math.round(unit(k) * 100);
      changed(raiseBox, done, () => {
        raiseBox.hidden = done === null;
        if (done !== null) raiseArc.style.strokeDashoffset = 100 - done;
      });
    },

    death({ title: heading, lines = [], button = 'Очнуться' }) {
      closeDeath?.();
      const screen = el('section', 'death', root);
      screen.setAttribute('role', 'alertdialog');
      screen.innerHTML = NOOSE;
      el('h2', '', screen).textContent = heading;
      const list = el('ul', '', screen);
      lines.forEach((line, i) => {
        const item = el('li', '', list);
        item.textContent = line;
        item.style.animationDelay = `${0.4 + i * 0.18}s`;
      });
      const press = el('button', '', screen);
      press.type = 'button';
      press.textContent = button;
      press.disabled = true;
      setTimeout(() => {
        press.disabled = false;
        if (screen.isConnected) press.focus({ preventScroll: true });
      }, DEATH_WAIT_MS);
      return new Promise((resolve) => {
        closeDeath = () => {
          closeDeath = null;
          screen.remove();
          resolve();
        };
        press.addEventListener('click', () => closeDeath?.());
      });
    },

    pool(n) {
      changed(poolBox, n ?? '', () => {
        poolBox.hidden = n === null || n === undefined;
        if (poolBox.hidden) return;
        poolBox.classList.toggle('spent', n <= 0);
        poolBox.textContent = n > 0 ? 'Подъёмы' : 'Подъёмов не осталось';
        for (let i = 0; i < n; i++) el('i', '', poolBox);
      });
    },

    party(state) {
      changed(partyBox, state ? 'on' : '', () => {
        partyBox.hidden = !state;
        root.classList.toggle('has-party', Boolean(state));
      });
      if (!state) return;
      const members = state.members ?? [];
      changed(partyList, members.map((m) => m.name).join('\n'), () => {
        partyList.replaceChildren(...members.map((member) => {
          const item = document.createElement('li');
          el('span', '', item).textContent = member.name;
          const bar = el('div', 'bar', item);
          el('i', 'fill', bar);
          el('i', 'dead', bar);
          return item;
        }));
      });
      members.forEach((member, i) => {
        const item = partyList.children[i];
        const dead = unit(member.scar ?? 0);
        const alive = Math.min(1 - dead, unit(member.hp));
        changed(item, `${alive.toFixed(2)}|${dead.toFixed(2)}|${Boolean(member.down)}`, () => {
          item.classList.toggle('down', Boolean(member.down));
          item.querySelector('.fill').style.transform = `scaleX(${alive})`;
          item.querySelector('.dead').style.transform = `scaleX(${dead})`;
        });
      });
    },

    goods(counts) {
      const now = GOODS.map(([key]) => counts[key] ?? 0);
      const before = goodsSeen;
      if (before?.every((n, i) => n === now[i])) return;
      goodsSeen = now;
      goodsCells.forEach(({ cell, count, delta }, i) => {
        const by = before ? now[i] - before[i] : 0;
        count.textContent = now[i];
        delta.textContent = by > 0 ? `+${by}` : by < 0 ? `−${-by}` : '';
        cell.className = by ? 'moved' : '';
      });
      if (!before) return; // the first call only says what there is
      goodsBox.hidden = false;
      clearTimeout(goodsTimer);
      goodsTimer = setTimeout(() => { goodsBox.hidden = true; }, GOODS_MS);
    },

    say(text) {
      if (!text || sayQueue.at(-1) === text) return;
      sayQueue.push(text);
      if (sayQueue.length > 3) sayQueue.splice(1, 1); // the oldest one still waiting
      if (sayQueue.length === 1) nextSay();
    },
  };
}
