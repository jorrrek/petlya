import * as THREE from 'three';
import { DEN, GRAB_RADIUS, PAY_MS, PRICE_RACCOON, PURSE } from '../../shared/market.js';
import { raccoon } from './raccoon.js';
import './market.css';

export function createMarket({ root, scene, height, ui, audio, net, send, input, eye, player, horse, ambient, access }) {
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
      <svg class="purse-hide" viewBox="0 0 96 78" aria-hidden="true">
        <defs>
          <linearGradient id="hide" x2="0.22" y2="1">
            <stop stop-color="#b07c48"/><stop offset=".46" stop-color="#6c3e22"/><stop offset="1" stop-color="#2a180f"/>
          </linearGradient>
          <linearGradient id="brass">
            <stop stop-color="#884918"/><stop offset=".35" stop-color="#ffdc8c"/>
            <stop offset=".74" stop-color="#bd7834"/><stop offset="1" stop-color="#61300e"/>
          </linearGradient>
        </defs>
        <path d="M17 17 Q9 7 28 9 L38 5 48 9 59 5 72 9 Q87 8 79 19 C95 43 90 68 70 72 Q48 78 26 72 C6 68 1 43 17 17Z" fill="url(#hide)" stroke="#21150f" stroke-width="2"/>
        <path d="M17 22 Q1 65 34 71 M79 22 Q95 65 62 71" fill="none" stroke="#be8754" stroke-dasharray="3 3"/>
        <path d="M21 15 Q48 6 75 15 C90 55 70 57 48 57 S6 55 21 15" fill="#1e130d" stroke="#442613" stroke-width="4"/>
        <path d="M15 19 Q46 5 81 19 M18 51 Q48 63 78 51" fill="none" stroke="url(#brass)" stroke-width="3"/>
        <path d="M16 20 Q0 25 6 41 L3 47 M80 20 Q94 25 90 40 L93 45" stroke="#bc864c" stroke-width="2" fill="none"/>
        <path d="M48 51 l7 6 -7 7 -7 -7Z" fill="url(#brass)" stroke="#462512"/>
      </svg>
      <span class="purse-leather" aria-hidden="true">${'<i></i>'.repeat(PURSE)}</span>
      <span class="purse-count"></span>
    </button>
    <div class="den-sign">
      <strong>Полоскун · ездовой енот</strong>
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
  // Stagger the four rows so that the purse fills from the bottom up.
  const positions = [[22,36,50,64], [16,29,42,55,68], [15,27,39,51,63,75], [20,33,46,59,72]];
  let slot = 0;
  positions.forEach((xs, row) => xs.forEach((x, col) => {
    const node = held.children[slot++];
    node.style.left = (x - 4) + 'px';
    node.style.top = (39 - row * 9 + (col % 2) * 2) + 'px';
    node.style.rotate = ((slot * 23) % 46 - 13) + 'deg';
    node.style.zIndex = 5 - row;
  }));
  let own, paid = 0, paying = false, next = 0, ready = 0, pulse = 0;

  function display() {
    const n = Math.max(0, own.coins - paid);
    label.textContent = n + ' / ' + PURSE;
    purse.classList.toggle('has-gold', n > 0);
    purse.setAttribute('aria-label', `Монеты: ${n} из ${PURSE}. Бросить монету`);
    for (let i = 0; i < PURSE; i++) held.children[i].classList.toggle('filled', i < n);
    for (let i = 0; i < PRICE_RACCOON; i++) dots.children[i].classList.toggle('filled', i < paid);
    hint.textContent = own.coins < PRICE_RACCOON ? 'Не хватает монет: ' + (PRICE_RACCOON - own.coins) :
      input.touch ? 'Удерживай кнопку покупки' : 'Удерживай F · купить';
  }

  function fly(from, to) {
    const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
    const coin = document.createElement('i');
    coin.className = 'flying-gold';
    hud.append(coin);
    const x = b.left + b.width / 2 - a.left - a.width / 2, y = b.top + b.height / 2 - a.top - a.height / 2;
    coin.style.left = a.left + a.width / 2 - 7 + 'px';
    coin.style.top = a.top + a.height / 2 - 7 + 'px';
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
  const setAccess = developerTools(hud, button, send, player, ui, ambient);
  setAccess(access);

  return {
    access: setAccess, hold, paid: payment, grab: useGrab,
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

function developerTools(hud, button, send, player, ui, ambient) {
  const toggle = document.createElement('button'), panel = document.createElement('div');
  toggle.className = 'dev-open';
  toggle.textContent = 'Отладка';
  toggle.title = 'Отладка (F8)';
  panel.className = 'dev-tools';
  panel.hidden = true;
  panel.innerHTML = '<strong></strong><small></small>';
  let sandbox;
  hud.append(toggle, panel);
  panel.addEventListener('touchmove', (e) => e.stopPropagation());
  button(toggle, () => { panel.hidden = !panel.hidden; });
  for (const [action, title] of Object.entries({
    coins: 'Бросить 8 монет', cache: 'Ресурсы', sword: 'Редкий клинок',
    heal: 'Вылечить героя', ready: 'Восстановить Хватку', test: 'Сбросить покупку и монеты',
  })) {
    const node = document.createElement('button');
    if (action === 'test') node.className = 'reset';
    node.textContent = title;
    panel.append(node);
    button(node, () => {
      if (action === 'heal') return player().heal(100);
      if (action === 'test') {
        if (player().riding) return ui.say('Сначала спешься.');
        if (!sandbox && !confirm('Убрать енота и обнулить монеты в твоём сохранении на сервере?')) return;
      }
      send('debug', { action });
    });
  }
  const heading = document.createElement('small');
  heading.textContent = 'События · только на твоём экране';
  const events = document.createElement('div');
  events.className = 'dev-events';
  panel.append(heading, events);
  for (const [kind, label] of Object.entries({ crows: 'Вороны', gust: 'Вихрь', lights: 'Огоньки' })) {
    const node = document.createElement('button');
    node.textContent = label;
    events.append(node);
    button(node, () => {
      panel.hidden = true;
      ambient.start(kind, player().me);
    });
  }
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') panel.hidden = true;
    if (e.code === 'F8' && !toggle.hidden && !e.repeat && !e.target.closest?.('input,textarea')) {
      e.preventDefault();
      toggle.click();
    }
  });
  return (access) => {
    toggle.hidden = !access.debug;
    panel.hidden = true;
    sandbox = access.sandbox ?? access.debug; // older servers only enabled debug in the sandbox
    panel.querySelector('strong').textContent = sandbox ? 'Полигон' : 'Общий сервер';
    panel.querySelector('small').textContent = sandbox ? 'Отдельное сохранение' : 'Добычу видят все. Вещи и монеты сохраняются.';
  };
}
