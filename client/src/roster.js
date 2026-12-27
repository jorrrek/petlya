import { TEAM_RANGE } from '../../shared/team.js';
import './roster.css';

export function createRoster(root, net, player, blocked, map, ui) {
  const button = document.createElement('button'), panel = document.createElement('section');
  button.className = 'roster-open';
  button.title = 'Игроки на сервере (Tab)';
  panel.className = 'roster';
  panel.innerHTML = `<header>Игроки в округе <strong></strong><button aria-label="Закрыть">×</button></header>
    <div class="rows"></div>
    <footer><button>Карта</button><button hidden>Выйти из отряда</button></footer>`;
  const prompt = document.createElement('div');
  prompt.className = 'team-invite';
  prompt.hidden = panel.hidden = button.hidden = true;
  root.append(button, panel, prompt);
  const rows = panel.querySelector('.rows'), count = panel.querySelector('strong');
  const [openMap, leave] = panel.querySelectorAll('footer button');
  openMap.onclick = () => { close(); map.open(); };
  leave.onclick = () => net.send({ t: 'team', action: 'leave' });
  const empty = { allies: [], grouped: [], busy: [] };
  let team = empty, name = '', refresh = 0, size = 0, lastPrompt = '';

  function draw() {
    const list = [name, ...Array.from(net.others.values(), o => o.name)];
    const items = list.map((nick, i) => {
      const row = document.createElement('div');
      if (!i) row.className = 'self';
      row.textContent = i ? nick : nick + ' · ты';
      return row;
    });
    leave.hidden = !team.allies.length;
    rows.replaceChildren(...items);
    count.textContent = list.length;
    refresh = performance.now() + 450;
  }

  const candidates = [];
  let selected;
  function nearest() {
    candidates.length = 0;
    const { me, fighter } = player();
    if (fighter.hp <= 0) return;
    let best, range = TEAM_RANGE;
    for (const other of net.others.values()) {
      if (team.busy.includes(other.id) || (team.allies.length && team.grouped.includes(other.id))) continue;
      const state = other.track.at(-1)?.s;
      if (!state || state[11] <= 0) continue;
      const d = Math.hypot(me.x - state[0], me.z - state[1]);
      if (d <= TEAM_RANGE) candidates.push(other.id);
      if (d <= range) { best = other.id; range = d; }
    }
    if (!candidates.includes(selected)) selected = undefined;
    return selected ?? best;
  }

  function suggest(visible) {
    const id = visible && (team.from || team.to || nearest());
    const other = net.others.get(id);
    const mode = team.from ? 'accept' : team.to ? 'wait' : 'invite';
    const key = other ? mode + id + '/' + candidates.length : '';
    if (lastPrompt === key) return;
    lastPrompt = key;
    prompt.hidden = !other;
    prompt.replaceChildren();
    if (!other) return;
    prompt.classList.toggle('incoming', mode === 'accept');
    const label = document.createElement('span');
    label.textContent = mode === 'accept' ? other.name + ' зовёт в отряд' :
      mode === 'wait' ? 'Ждём ответа · ' + other.name : other.name;
    prompt.append(label);
    function action(text, action) {
      const el = document.createElement('button');
      el.textContent = text;
      el.onclick = () => { el.blur(); net.send({ t: 'team', action, id }); };
      prompt.append(el);
    }
    if (mode === 'invite') {
      if (candidates.length > 1) {
        const next = document.createElement('button');
        next.textContent = '›';
        next.setAttribute('aria-label', 'Следующий игрок рядом');
        next.onclick = () => { selected = candidates[(candidates.indexOf(id) + 1) % candidates.length]; };
        prompt.append(next);
      }
      action('Объединиться', 'invite');
    }
    if (mode === 'accept') action('Принять', 'accept');
    if (mode !== 'invite') action(mode === 'wait' ? 'Отменить' : 'Отклонить', 'cancel');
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
    join(nick) { name = nick; team = empty; refresh = 0; },
    team(next) {
      if (next.allies.length > team.allies.length) ui.say('Вы в отряде. Союзники отмечены на карте.');
      if (next.allies.length < team.allies.length) ui.say(next.allies.length ? 'Игрок покинул отряд.' : 'Вы больше не в отряде.');
      team = next;
      refresh = 0;
    },
    friends() {
      const friends = [];
      for (const id of team.allies) {
        const other = net.others.get(id), pos = other && net.sample(other);
        if (pos) friends.push({ name: other.name, x: pos.x, z: pos.z });
      }
      return friends;
    },
    update() {
      const hidden = !net.online || blocked();
      if (button.hidden !== hidden) button.hidden = hidden;
      suggest(!hidden && panel.hidden && player());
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
