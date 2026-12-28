import { DEN, GRAB_MS, GRAB_RADIUS, PAY_MS, PURSE, nearestStall } from '../shared/market.js';

const distance = (p, spot) => Math.hypot(p.s[0] - spot.x, p.s[1] - spot.z);
const onFoot = (p) => p.s[8] === 0 && p.s[11] > 0 && p.s[3] !== 4;
const atDen = (p, stall) => onFoot(p) && distance(p, stall) <= stall.reach + 0.4;

export function scatter(loot, at, n, spread = 1.4) {
  for (let i = 0; i < n; i++) loot.lay({ coin: true }, at, spread);
}

// Paid slots reserve coins in the wallet until the final slot or cancellation.
// Disconnecting halfway releases the reservation without duplicating loose coins.
export class Market {
  constructor(loot) { this.loot = loot; }

  cancel(p) {
    if (!p.paid) return;
    p.own.coins -= p.paid;
    scatter(this.loot, p.stall ?? DEN, p.paid, 2.4);
    p.paid = 0;
    this.loot.tell(p);
  }

  mount(p, kind) {
    p.own.mount = kind;
    this.loot.all({ t: 'mountKind', id: p.id, kind });
    this.loot.tell(p, kind === 'panther' ? 'Пантера с тобой. Нажми C или кнопку с глазом, чтобы красться в седле.' : kind === 'raccoon' ? 'Полоскун твой. «Хватка» собирает монеты и ресурсы вокруг.' : 'Конь снова с тобой.');
  }

  hear(p, m, now = Date.now()) {
    const { loot } = this, own = p.own, stall = nearestStall(p.s[0], p.s[1]);
    switch (m.t) {
      case 'pay':
        if (own[stall.kind] || !atDen(p, stall) || now < p.nextPay || (p.paid && p.stall !== stall)) break;
        p.stall = stall;
        p.nextPay = now + PAY_MS - 35;
        if (own.coins < stall.price && !p.paid) {
          loot.send(p, { t: 'note', text: `Не хватает монет: ${stall.price - own.coins}` });
          break;
        }
        p.paid = (p.paid ?? 0) + 1;
        if (p.paid === stall.price) {
          own.coins -= stall.price;
          p.paid = 0;
          own[stall.kind] = true;
          this.mount(p, stall.kind);
        } else loot.send(p, { t: 'paid', n: p.paid });
        break;
      case 'cancelPay': this.cancel(p); break;
      case 'switchMount':
        if (own[stall.kind] && !p.paid && atDen(p, stall) && !(now < p.nextSwitch)) {
          p.nextSwitch = now + 800;
          this.mount(p, own.mount === stall.kind ? 'horse' : stall.kind);
        }
        break;
      case 'toss':
        if (!p.paid && own.coins > 0 && p.s[11] > 0 && !(now < p.nextToss)) {
          p.nextToss = now + 350;
          own.coins--;
          const { x, z } = loot.at(p);
          loot.lay({ coin: true }, { x: x + Math.sin(p.s[2]) * 3, z: z + Math.cos(p.s[2]) * 3 }, 0.2);
          loot.tell(p);
        }
        break;
      case 'grab': {
        if (own.mount !== 'raccoon' || p.s[8] !== 1 || p.s[11] <= 0 || now < own.grabReady) break;
        own.grabReady = now + GRAB_MS;
        let count = 0;
        for (const d of loot.drops.values()) {
          if (d.item || distance(p, d) > GRAB_RADIUS || (d.coin && own.coins >= PURSE)) continue;
          if (d.coin) own.coins++;
          else loot.give(p, d.goods);
          loot.drops.delete(d.id);
          loot.all({ t: 'taken', id: d.id, by: p.id });
          count++;
        }
        loot.tell(p, count ? `Хватка · собрано находок: ${count}` : 'Поблизости нет монет и ресурсов.');
        break;
      }
      default: return false;
    }
    return true;
  }

  tick(p, now) {
    if (p.paid && (!atDen(p, p.stall) || now > p.nextPay + 1500)) this.cancel(p);
  }
}
