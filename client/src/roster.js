import { TEAM_RANGE } from '../../shared/team.js';
import { button, el, menuHead, opened, register } from './menu.js';
import './roster.css';

export function createRoster(root, net, duel, player, blocked, map, ui) {
  const panel = el('section', 'menu roster'), prompt = el('div', 'team-invite', root);
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Отряд');
  prompt.hidden = panel.hidden = true;
  const head = menuHead(panel, 'team', () => close());
  const body = el('div', 'menu-body roster-body', panel);
  el('p', 'roster-how', body, `Отряд виден на карте, и союзники могут поднять тебя с земли. Позвать можно того, кто стоит в ${TEAM_RANGE} м от тебя. Дружеская дуэль доступна в пределах 30 м вне Проклятых земель.`);
  const rows = el('div', 'rows', body);
  root.append(panel);
  const leave = button('act danger', el('footer', '', body), 'Выйти из отряда', () => net.send({ t: 'team', action: 'leave' }));
  const empty = { allies: [], grouped: [], busy: [] };
  let team = empty, name = '', refresh = 0, lastPrompt = '', drawn = '';

  // Who can be asked right now, and how far the others are.
  function reach(other) {
    const { me, fighter } = player();
    const state = other.track.at(-1)?.s;
    if (!state) return { note: 'где-то в округе' };
    const d = Math.hypot(me.x - state[0], me.z - state[1]);
    if (state[11] <= 0) return { note: 'лежит' };
    if (team.allies.includes(other.id)) return { note: `в отряде · ${Math.round(d)} м`, ally: true };
    if (team.from === other.id) return { note: 'зовёт тебя в отряд', ask: 'accept' };
    if (team.to === other.id) return { note: 'ждём ответа', ask: 'cancel' };
    if (team.busy.includes(other.id) || (team.allies.length && team.grouped.includes(other.id))) return { note: 'занят' };
    if (d > TEAM_RANGE || fighter.hp <= 0) return { note: `далеко: ${Math.round(d)} м` };
    return { note: 'рядом', ask: 'invite' };
  }
  const ASKS = { invite: 'Позвать', accept: 'Принять', cancel: 'Отменить' };

  function draw() {
    const list = Array.from(net.others.values(), (o) => ({ id: o.id, name: o.name, challenge: duel.canInvite(o), ...reach(o) }));
    refresh = performance.now() + 450;
    const key = JSON.stringify([list, team.allies.length, name]);
    if (key === drawn) return;
    drawn = key;
    leave.parentNode.hidden = !team.allies.length;
    head.info.replaceChildren('Игроков в округе', el('b', '', null, list.length + 1));
    rows.replaceChildren();
    const row = (nick, note, className) => {
      const node = el('div', className, rows);
      el('span', 'nick', node, nick);
      el('span', 'note', node, note);
      return node;
    };
    row(name, 'это ты', 'self');
    for (const other of list) {
      const node = row(other.name, other.note, other.ally ? 'ally' : '');
      if (other.challenge) button('act', node, 'Дуэль', () => { close(); duel.invite(other.id); });
      if (other.ask) button('act', node, ASKS[other.ask], () => net.send({ t: 'team', action: other.ask, id: other.id }));
    }
    if (!list.length) el('p', 'roster-empty', rows, 'Кроме тебя здесь никого. Позови друга открыть игру, и он появится в этом списке.');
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
    el('span', '', prompt, mode === 'accept' ? `${other.name} зовёт в отряд` : mode === 'wait' ? `Ждём ответа: ${other.name}` : `Рядом ${other.name}`);
    const action = (text, kind) => button('', prompt, text, () => net.send({ t: 'team', action: kind, id }));
    if (mode === 'invite') {
      if (candidates.length > 1) {
        button('', prompt, '›', () => { selected = candidates[(candidates.indexOf(id) + 1) % candidates.length]; }).setAttribute('aria-label', 'Следующий игрок рядом');
      }
      action('Позвать в отряд', 'invite');
    }
    if (mode === 'accept') action('Принять', 'accept');
    if (mode !== 'invite') action(mode === 'wait' ? 'Отменить' : 'Отклонить', 'cancel');
  }

  function close() { panel.hidden = true; }
  function show() {
    if (!net.online || !player() || blocked()) return;
    opened('team');
    panel.hidden = false;
    drawn = '';
    draw();
  }
  rows.addEventListener('touchmove', (e) => e.stopPropagation());
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') close();
    if (e.code !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey || !player() ||
        e.target.closest?.('input,textarea,select,[contenteditable]')) return;
    e.preventDefault();
    if (!e.repeat) show();
  });
  register('team', { isOpen: () => !panel.hidden, close });
  return {
    join(nick) { name = nick; team = empty; refresh = 0; },
    team(next) {
      if (next.allies.length > team.allies.length) ui.say('Вы в отряде. Союзники отмечены на карте.');
      if (next.allies.length < team.allies.length) ui.say(next.allies.length ? 'Игрок покинул отряд.' : 'Вы больше не в отряде.');
      team = next;
      refresh = 0;
    },
    allied: (id) => team.allies.includes(id),
    friends() {
      const friends = [];
      for (const id of team.allies) {
        const other = net.others.get(id), pos = other && net.sample(other);
        if (pos) friends.push({ id, name: other.name, x: pos.x, z: pos.z, hp: pos.hp / 100, scar: pos.scar / 100, down: pos.stance === 1 || pos.hp <= 0 });
      }
      return friends;
    },
    update() {
      suggest(net.online && !blocked() && panel.hidden && player());
      if (!net.online) return close();
      if (!panel.hidden && performance.now() >= refresh) draw();
    },
  };
}
