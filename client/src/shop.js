// The counter of a merchant: his goods and your bag on the left, the chosen thing on the right.
import { ASK, BARTER, GIVES } from '../../shared/trade.js';
import { handOf } from '../../shared/forge.js';
import { PURSE } from '../../shared/market.js';
import { button, el, menuHead, opened, register } from './menu.js';
import { compare, words } from './bag.js';

const TITLES = { trader: 'Лавка', roamer: 'Бродячий торговец' };
const WHAT = { hide: 'шкуры', bone: 'кости' };

// 1 монета, 3 монеты, 5 монет.
const coins = (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'монета' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'монеты' : 'монет'}`;

/** on: { buy(id), sell(id), barter(what), close() } */
export function createShop({ root, portraits, describe, on }) {
  let state = null, picked = null, shown = '';
  const panel = el('section', 'menu bag shop');
  panel.setAttribute('role', 'dialog');
  const head = menuHead(panel, null, () => on.close());
  const body = el('div', 'menu-body bag-body', panel);
  const side = el('div', 'bag-side shop-side', body), card = el('div', 'bag-card', body);
  const onKey = (e) => { if (e.code === 'Escape') { e.preventDefault(); on.close(); } };

  function picture(item, parent, width) {
    const canvas = el('canvas', '', parent);
    canvas.width = width;
    canvas.height = width / 2;
    portraits.draw(item, canvas);
  }
  function tile(item, parent, price, mine) {
    const node = button(`bag-tile ${item.el ?? ''}`, parent, undefined, () => { picked = item.id; build(); });
    node.setAttribute('aria-label', describe(item).name);
    node.setAttribute('aria-pressed', item.id === picked);
    picture(item, node, 320);
    el('b', '', node, describe(item).name);
    el('span', `price${mine ? ' gives' : price > state.own.coins ? ' short' : ''}`, node, mine ? `дадут ${price}` : coins(price));
  }
  function build() {
    const { who, wares, own, hint } = state, things = [...wares.map((w) => w.item), ...own.bag], scroll = side.scrollTop;
    if (!things.some((i) => i.id === picked)) picked = things[0]?.id ?? null;
    head.title(TITLES[who]);
    head.info.replaceChildren('В кошельке', el('b', '', null, `${own.coins} из ${PURSE}`));
    side.replaceChildren();
    el('h4', '', side, 'На прилавке · нажми, чтобы рассмотреть');
    const shelf = el('div', 'bag-grid', side);
    for (const { item, price } of wares) tile(item, shelf, price);
    if (!wares.length) el('p', 'kind', shelf, 'Всё раскуплено. Загляни позже.');
    el('h4', '', side, 'Твоя сумка · можно продать');
    const bag = el('div', 'bag-grid', side);
    for (const item of own.bag) tile(item, bag, GIVES[item.rank], true);
    if (!own.bag.length) el('p', 'kind', bag, 'Продавать нечего: сумка пуста.');
    el('h4', '', side, 'Сдать добычу за монеты');
    const row = el('div', 'bag-accept', side);
    for (const [what, n] of Object.entries(BARTER)) {
      const b = button('act', row, `Сдать ${WHAT[what]}`, () => on.barter(what));
      el('small', '', b, own.coins >= PURSE ? 'кошелёк полон' : `${n} за монету, у тебя ${own.goods[what]}`);
      b.disabled = own.goods[what] < n || own.coins >= PURSE;
    }
    if (hint) el('p', 'story', side, hint);
    side.scrollTop = scroll;

    card.replaceChildren();
    const item = things.find((i) => i.id === picked);
    if (!item) return;
    const ware = wares.find((w) => w.item.id === item.id), text = el('div', 'bag-text', card), says = describe(item);
    picture(item, text, 960);
    el('h3', '', text, says.name);
    el('div', 'kind', text, `${says.kind} · ${ware ? 'у торговца' : 'твоё'}`);
    const held = own[handOf(item)];
    if (held) compare(item, held, describe, text);
    words(says, text);
    const act = el('div', 'bag-actions', card);
    if (ware) {
      const b = button('act main', act, 'Купить', () => on.buy(item.id));
      el('small', '', b, own.coins < ware.price ? `${coins(ware.price)}, не хватает ${ware.price - own.coins}` : `за ${coins(ware.price)}, останется ${own.coins - ware.price}`);
      b.disabled = own.coins < ware.price;
    } else {
      const b = button('act main', act, 'Продать', () => on.sell(item.id));
      el('small', '', b, own.coins >= PURSE ? 'кошелёк полон' : `получишь ${coins(GIVES[item.rank])}, выкупить назад за ${ASK[item.rank]}`);
      b.disabled = own.coins >= PURSE;
    }
  }
  const api = {
    get isOpen() { return panel.isConnected; },
    get who() { return state?.who ?? null; },
    show(next) {
      const key = JSON.stringify(next);
      if (panel.isConnected && key === shown) return;
      shown = key;
      state = next;
      if (!panel.isConnected) { opened('shop'); root.append(panel); addEventListener('keydown', onKey); }
      build();
    },
    close() { panel.remove(); removeEventListener('keydown', onKey); state = null; picked = null; },
  };
  register('shop', { isOpen: () => api.isOpen, close: () => on.close(), fixed: () => true });
  return api;
}
