import { placeAt } from '../../shared/world.js';
import './roster.css';

export function createRoster(root, net, player, blocked) {
  const button = document.createElement('button'), panel = document.createElement('section');
  button.className = 'roster-open';
  button.title = 'Игроки на сервере (Tab)';
  panel.className = 'roster';
  panel.innerHTML = `<header>Игроки в округе <strong></strong><button aria-label="Закрыть">×</button></header>
    <div class="columns"><span>Имя</span><span>Место</span><span>Статус</span><span>До тебя</span></div>
    <div class="rows"></div>`;
  panel.hidden = button.hidden = true;
  root.append(button, panel);
  const rows = panel.querySelector('.rows'), count = panel.querySelector('strong');
  let name = '', refresh = 0, size = 0;

  function draw() {
    const { me, riding, fighter } = player();
    const list = [[name, { ...me, riding, hp: fighter.hp }]];
    for (const other of net.others.values()) list.push([other.name, net.sample(other)]);
    const items = list.map(([nick, state], i) => {
      const row = document.createElement('div');
      if (!i) row.className = 'self';
      const distance = state && Math.round(Math.hypot(me.x - state.x, me.z - state.z));
      const status = !state ? 'Входит…' : state.hp <= 0 ? 'Пал' : state.riding ? 'В седле' : 'Пешком';
      for (const text of [i ? nick : nick + ' · ты', state ? placeAt(state.x, state.z) : '…',
        status, i && state ? distance + ' м' : '—']) {
        const cell = document.createElement('span');
        cell.textContent = text;
        row.append(cell);
      }
      return row;
    });
    rows.replaceChildren(...items);
    count.textContent = list.length;
    refresh = performance.now() + 450;
  }

  function close() { panel.hidden = true; }
  function show() {
    if (!net.online || !player() || blocked()) return;
    panel.hidden = false;
    draw();
  }
  button.onclick = () => { button.blur(); if (panel.hidden) show(); else close(); };
  panel.querySelector('button').onclick = close;
  rows.addEventListener('touchmove', (e) => e.stopPropagation());
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') close();
    if (e.code !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey || blocked() || !player() ||
        e.target.closest?.('input,textarea,select,[contenteditable]')) return;
    e.preventDefault();
    if (!e.repeat) show();
  });
  window.addEventListener('keyup', (e) => { if (e.code === 'Tab') close(); }, true);
  window.addEventListener('blur', close);
  return {
    join(nick) { name = nick; refresh = 0; },
    update() {
      const hidden = !net.online || blocked();
      if (button.hidden !== hidden) button.hidden = hidden;
      if (button.hidden) return close();
      if (net.others.size + 1 !== size) {
        size = net.others.size + 1;
        button.textContent = 'Игроки · ' + size;
        refresh = 0;
      }
      if (!panel.hidden && performance.now() >= refresh) draw();
    },
  };
}
