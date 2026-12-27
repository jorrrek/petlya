import { CHAT_LIMIT, CHAT_RADIUS } from '../../shared/chat.js';
import './chat.css';

export function createChat(parent, net, input, canOpen) {
  const root = document.createElement('section');
  root.className = 'chat';
  root.hidden = true;
  root.setAttribute('aria-label', 'Чат');
  root.innerHTML = `
    <button class="chat-open" title="Открыть чат (Enter)">Чат</button>
    <div class="chat-panel" hidden>
      <header>
        <button data-channel="local">Рядом · ${CHAT_RADIUS} м</button>
        <button data-channel="global">Глобальный</button>
        <button class="chat-close" aria-label="Закрыть чат">×</button>
      </header>
      <div class="chat-log" role="log" aria-label="Сообщения"></div>
      <div class="chat-note" role="status"></div>
      <form autocomplete="off">
        <input aria-label="Сообщение" maxlength="${CHAT_LIMIT}" enterkeyhint="send">
        <button type="submit">Отправить</button>
      </form>
    </div>`;
  parent.append(root);
  const find = (selector) => root.querySelector(selector);
  const toggle = find('.chat-open'), panel = find('.chat-panel'), log = find('.chat-log');
  const field = find('input'), note = find('.chat-note');
  const channels = new Map();
  let active, lastSent = -Infinity;
  for (const tab of root.querySelectorAll('[data-channel]')) {
    const channel = tab.dataset.channel;
    channels.set(channel, { tab, label: tab.textContent, rows: [], unread: 0, draft: '' });
    tab.onclick = () => open(channel);
  }

  function update() {
    let count = 0;
    for (const [channel, c] of channels) {
      count += c.unread;
      c.tab.textContent = c.label + (c.unread ? ' · ' + c.unread : '');
      c.tab.setAttribute('aria-pressed', String(channel === active));
    }
    toggle.textContent = count ? 'Чат · ' + count : 'Чат';
    toggle.classList.toggle('unread', count > 0);
  }

  function open(channel) {
    if (!canOpen()) return;
    input.releaseAll();
    if (active) channels.get(active).draft = field.value;
    active = channel;
    const c = channels.get(active);
    c.unread = 0;
    update();
    toggle.hidden = true;
    panel.hidden = false;
    note.textContent = '';
    log.replaceChildren(...c.rows);
    log.scrollTop = log.scrollHeight;
    field.placeholder = active === 'local' ? 'Написать тем, кто рядом' : 'Написать всем на сервере';
    field.value = c.draft;
    field.focus();
  }

  function close() {
    panel.hidden = true;
    toggle.hidden = false;
    field.blur();
  }

  toggle.onclick = () => open(active ?? 'local');
  find('.chat-close').onclick = close;
  window.addEventListener('pointerdown', (e) => {
    if (!panel.hidden && !root.contains(e.target)) close();
  });
  window.addEventListener('keydown', (e) => {
    if (!panel.hidden || root.hidden || e.repeat || e.isComposing || e.key !== 'Enter' ||
        e.target.closest?.('button, input, textarea, select, [contenteditable]') || !canOpen()) return;
    e.preventDefault();
    open(active ?? 'local');
  });
  panel.onkeydown = (e) => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Escape') close();
    if (e.key === 'Enter' && e.repeat) e.preventDefault();
  };
  // Keep the keyboard in the chat when clicking the history or the panel border.
  panel.addEventListener('mousedown', (e) => {
    if (!e.target.closest('button, input')) e.preventDefault();
  });
  log.addEventListener('touchmove', (e) => e.stopPropagation());
  find('form').onsubmit = (e) => {
    e.preventDefault();
    field.focus();
    const text = field.value.trim();
    if (!text) return;
    if (!net.online) { note.textContent = 'Нет связи с сервером'; return; }
    if (performance.now() - lastSent < 1000) { slow(); return; }
    net.send({ t: 'chat', channel: active, text });
    lastSent = performance.now();
    field.value = '';
    note.textContent = '';
  };

  function slow() {
    note.textContent = 'Подожди секунду перед отправкой';
  }

  return {
    show() { root.hidden = false; },
    receive(m) {
      if (m.t === 'chatSlow') return slow();
      const c = channels.get(m.channel);
      if (!c) return;
      const row = document.createElement('div'), name = document.createElement('b');
      name.textContent = m.id === net.id ? 'Вы' : m.name;
      row.append(name, ' · ', m.text);
      c.rows.push(row);
      if (c.rows.length > 80) c.rows.shift().remove();
      if (panel.hidden || active !== m.channel) {
        c.unread = Math.min(80, c.unread + 1);
        update();
      } else {
        const atEnd = log.scrollHeight - log.clientHeight - log.scrollTop < 10;
        log.append(row);
        if (atEnd || m.id === net.id) log.scrollTop = log.scrollHeight;
      }
    },
  };
}
