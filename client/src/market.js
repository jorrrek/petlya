import * as THREE from 'three';
import { DEN, GRAB_RADIUS, PAY_MS, PRICE_RACCOON, PURSE } from '../../shared/market.js';
import { raccoon } from './raccoon.js';
import './market.css';

export function createMarket({ root, scene, height, ui, audio, net, send, input, eye, player, horse, debug }) {
  const den = raccoon(), pos = new THREE.Vector3(DEN.x, height(DEN.x, DEN.z), DEN.z);
  den.group.position.copy(pos);
  den.group.rotation.y = .64;
  den.group.visible = false;
  scene.add(den.group);
  const marker = pos.clone();
  marker.y += 2.15;
  const wave = new THREE.Mesh(new THREE.RingGeometry(.976, 1, 64),
    new THREE.MeshBasicMaterial({ color: 0xffcb71, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  wave.rotation.x = -Math.PI / 2;
  wave.visible = false;
  scene.add(wave);

  const hud = document.createElement('div');
  hud.className = 'market';
  hud.hidden = true;
  hud.innerHTML = `
    <button class="purse" title="Бросить монету (G)" aria-label="Бросить монету">
      <span class="purse-leather">${'<i></i>'.repeat(PURSE)}</span>
      <span class="purse-count"></span>
    </button>
    <div class="den-sign">
      <strong>Полоскун</strong>
      <div class="den-price">${'<i></i>'.repeat(PRICE_RACCOON)}</div>
      <span></span>
    </div>
    <button class="change-mount"></button>
    <button class="grab"></button>`;
  root.append(hud);
  const find = (selector) => hud.querySelector(selector);
  const purse = find('.purse'), label = find('.purse-count'), sign = find('.den-sign');
  const change = find('.change-mount'), grab = find('.grab'), dots = find('.den-price');
  const held = find('.purse-leather'), hint = sign.querySelector('span');
  let own, paid = 0, paying = false, next = 0, ready = 0, pulse = 0;

  function display() {
    const n = Math.max(0, own.coins - paid);
    label.textContent = n + ' / ' + PURSE;
    for (let i = 0; i < PURSE; i++) held.children[i].classList.toggle('filled', i < n);
    for (let i = 0; i < PRICE_RACCOON; i++) dots.children[i].classList.toggle('filled', i < paid);
    hint.textContent = own.coins < PRICE_RACCOON ? 'Не хватает: ' + (PRICE_RACCOON - own.coins) + ' мон.' :
      input.touch ? 'Удерживай кнопку покупки' : 'Удерживай F · купить';
  }

  function fly(from, to) {
    const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
    const coin = document.createElement('i');
    coin.className = 'flying-gold';
    hud.append(coin);
    const x = b.left - a.left, y = b.top - a.top;
    coin.style.left = a.left + 'px';
    coin.style.top = a.top + 'px';
    const animation = coin.animate([{ transform: 'translate(0,0)' },
      { transform: `translate(${x * .52}px,${y * .5 - 40}px) scale(1.35)` },
      { transform: `translate(${x}px,${y}px)` }], { duration: 230, easing: 'ease-out' });
    animation.onfinish = () => coin.remove();
  }

  function payment(n) {
    if (n > paid && n <= PRICE_RACCOON && own.coins >= n) {
      fly(held.children[own.coins - n], dots.children[n - 1]);
      audio.coin({ near: 1 });
    }
    paid = n;
    display();
  }

  function hold(down) {
    if (!down) {
      if (paying) send('cancelPay');
      paying = false;
      return;
    }
    if (!own || own.raccoon || !net.online || own.coins < PRICE_RACCOON) return;
    const now = performance.now();
    if (!paying || now >= next) {
      send('pay');
      next = now + PAY_MS;
      paying = true;
    }
  }

  function useGrab() {
    if (performance.now() >= ready && player().riding && own.mount === 'raccoon') send('grab');
  }
  function button(node, run) {
    node.onclick = () => { node.blur(); run(); };
  }
  button(purse, () => send('toss'));
  button(change, () => send('switchMount'));
  button(grab, useGrab);
  if (debug) developerTools(hud, button, send, player, ui);

  return {
    hold, paid: payment, grab: useGrab,
    canBuy: (me) => own?.mount && !own.raccoon && Math.hypot(DEN.x - me.x, DEN.z - me.z) <= DEN.reach,
    sync(m, old) {
      if (old && !old.raccoon && m.raccoon) {
        payment(PRICE_RACCOON);
        paying = false;
      }
      if (old && old.mount !== m.mount) {
        player().meetMount(DEN, !old.raccoon && m.raccoon);
      }
      if (old && m.coins > old.coins) purse.animate([{ transform: 'scale(1.13)' }, { transform: 'scale(1)' }], 240);
      if (old && m.grabWait > 0 && ready < performance.now()) {
        pulse = .65;
        audio.whistle({ near: 1 });
      }
      ready = performance.now() + m.grabWait;
      own = m;
      horse.select(m.mount);
      paid = m.paid;
      display();
      hud.hidden = !m.mount;
    },
    update(dt) {
      if (!own?.mount) return;
      const { me, riding, fighter } = player();
      const distance = Math.hypot(DEN.x - me.x, DEN.z - me.z);
      den.group.visible = !own.raccoon && distance < 52;
      if (den.group.visible) den.animate(dt, 0);
      const screen = eye.screen(marker);
      sign.hidden = !den.group.visible || !screen.seen || distance > 12 || riding;
      if (!sign.hidden) {
        sign.style.left = screen.x + 'px';
        sign.style.top = screen.y + 'px';
        hint.hidden = distance > DEN.reach;
      }
      const near = distance <= DEN.reach && !riding && fighter.hp > 0;
      if (!near || !input.useHeld || !net.online) hold(false);
      if (input.take('toss')) send('toss');
      change.hidden = !own.raccoon || !near;
      if (!change.hidden) {
        const text = (input.touch ? '' : 'V · ') + (own.mount === 'horse' ? 'Позвать енота' : 'Вернуть коня');
        if (change.textContent !== text) change.textContent = text;
        if (input.take('switchMount')) send('switchMount');
      }
      grab.hidden = own.mount !== 'raccoon' || !riding;
      if (!grab.hidden) {
        const seconds = Math.ceil((ready - performance.now()) / 1000);
        const text = (input.touch ? '' : 'H · ') + 'Хватка' + (seconds > 0 ? ' · ' + seconds + ' с' : '');
        if (grab.textContent !== text) grab.textContent = text;
        grab.disabled = seconds > 0;
      }
      wave.visible = pulse > 0;
      if (pulse > 0) {
        pulse = Math.max(0, pulse - dt);
        wave.position.set(me.x, height(me.x, me.z) + .13, me.z);
        wave.scale.setScalar(GRAB_RADIUS * pulse / .65);
        wave.material.opacity = Math.sin(Math.PI * pulse / .65);
      }
    },
  };
}

function developerTools(hud, button, send, player, ui) {
  const toggle = document.createElement('button'), panel = document.createElement('div');
  toggle.className = 'dev-open';
  toggle.textContent = 'F8 · Отладка';
  panel.className = 'dev-tools';
  panel.hidden = true;
  panel.innerHTML = '<strong>Полигон</strong><small>Отдельное сохранение</small>';
  hud.append(toggle, panel);
  panel.addEventListener('touchmove', (e) => e.stopPropagation());
  button(toggle, () => { panel.hidden = !panel.hidden; });
  for (const [action, title] of Object.entries({
    coins: 'Бросить 8 монет', cache: 'Ресурсы', sword: 'Редкий клинок',
    heal: 'Вылечить героя', ready: 'Восстановить Хватку', test: 'Сбросить покупку и монеты',
  })) {
    const node = document.createElement('button');
    node.textContent = title;
    panel.append(node);
    button(node, () => {
      if (action === 'heal') return player().heal(100);
      if (action === 'test' && player().riding) return ui.say('Сначала спешься.');
      send('debug', { action });
    });
  }
  window.addEventListener('keydown', (e) => {
    if (e.code === 'F8' && !e.repeat && !e.target.closest?.('input')) { e.preventDefault(); toggle.click(); }
  });
}
