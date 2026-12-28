// The notice board: three sheets of the day, the one you carry, and where to go with it.
import './board.css';
import { BOARD, jobOf, jobsOf } from '../../shared/jobs.js';
import { button, el, menuHead, opened, register } from './menu.js';

const coins = (n) => `${n} ${n === 1 ? 'монета' : n < 5 ? 'монеты' : 'монет'}`;

/** send(t, more) to the server; ui.job(line or null) draws the reminder under the health. */
export function createBoard({ root, send, ui, audio }) {
  let page = null, held = null; // { day, done } of the board; the sheet in the pocket
  const panel = el('section', 'menu board');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Доска заказов');
  const head = menuHead(panel, null, () => api.close());
  head.title('Доска заказов');
  const body = el('div', 'menu-body board-body', panel), sheets = el('div', 'board-sheets', body);
  const onKey = (e) => { if (e.code === 'Escape') { e.preventDefault(); api.close(); } };

  function sheet(job, mine, paid) {
    const node = el('article', `sheet${mine ? ' mine' : ''}${paid ? ' paid' : ''}`, sheets);
    el('h3', '', node, job.title);
    el('p', 'told', node, job.text);
    const facts = el('dl', '', node);
    for (const [name, text] of [['Убить', `${job.name}: ${job.need}`], ['Где видели', job.place], ['Когда', job.when], ['Награда', `${coins(job.pay)}, ${job.xp} опыта`]]) {
      const row = el('div', '', facts);
      el('dt', '', row, name);
      el('dd', '', row, text);
    }
    const act = el('div', 'sheet-act', node);
    if (paid) el('p', 'sealed', act, 'Выполнено');
    else if (mine && held.ready) button('act main', act, 'Получить награду', () => { audio.coin({ near: 1 }); send('payJob'); });
    else if (mine) {
      const b = button('act danger', act, 'Отказаться', () => send('leaveJob'));
      el('small', '', b, `сделано ${held.done} из ${held.need}`);
    } else {
      const b = button('act main', act, 'Взять', () => { audio.cloth({ near: 1 }); send('takeJob', { i: job.i, day: page.day }); });
      b.disabled = !!held;
      if (held) el('small', '', b, 'сначала закончи свой заказ');
    }
  }
  function build() {
    if (!page || !panel.isConnected) return;
    head.info.replaceChildren('Любой из них идёт в счёт, где бы он ни упал');
    sheets.replaceChildren();
    // A sheet of an earlier day is still good, but it no longer hangs on the board.
    if (held && held.day !== page.day) sheet(held, true, false);
    for (const job of jobsOf(page.day)) sheet(job, held?.day === page.day && held.i === job.i, page.done.includes(job.i));
  }
  function remind() {
    ui.job(!held ? null : held.ready ? { text: 'Заказ выполнен. Награда у доски в городе', ready: true } : { text: `${held.name} ${held.done} из ${held.need}`, small: `${held.when.toLowerCase()}, ${held.place}` });
  }

  const api = {
    get isOpen() { return panel.isConnected; },
    get held() { return held; },
    /** Where the sheet leads: to the quarry, and then back for the pay. */
    get mark() { return !held ? null : held.ready ? { x: BOARD.x, z: BOARD.z, name: 'Награда' } : { x: held.x, z: held.z, name: held.name }; },
    near: (me) => Math.hypot(BOARD.x - me.x, BOARD.z - me.z) < BOARD.r,
    ask() { audio.cloth({ near: 1 }); send('board'); },
    board({ day, done }) {
      page = { day, done };
      if (!panel.isConnected) { opened('board'); root.append(panel); addEventListener('keydown', onKey); }
      build();
    },
    job(m) {
      held = jobOf(m.job);
      remind();
      build();
      if (m.paid) ui.say(`Награда: ${coins(m.paid)}.`);
      else if (m.add && held?.ready) { audio.sharp(); ui.say('Заказ выполнен. Возвращайся к доске.'); }
    },
    close() { panel.remove(); removeEventListener('keydown', onKey); },
  };
  register('board', { isOpen: () => api.isOpen, close: () => api.close(), fixed: () => true });
  return api;
}
