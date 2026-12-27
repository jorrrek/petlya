import { CHAT_LIMIT, CHAT_RADIUS } from '../../shared/chat.js';
import './chat.css';

const channels = { local: 'Рядом', global: 'Всем' };
const SPEECH_MS = 6500;

export function createChat(parent, net, input, canOpen, speaker) {
  const root = document.createElement('section');
  root.className = 'chat';
  root.hidden = true;
  root.setAttribute('aria-label', 'Чат');
  root.innerHTML = `
    <button class="chat-open" aria-label="Открыть чат">Чат</button>
    <div class="chat-feed" aria-live="polite"></div>
    <div class="chat-panel" hidden>
      <div class="chat-log" role="log" aria-label="Сообщения"></div>
      <div class="chat-note" role="status"></div>
      <form autocomplete="off">
        <button type="button" class="chat-channel" title="Сменить канал (Tab)"></button>
        <input aria-label="Сообщение" maxlength="${CHAT_LIMIT}" enterkeyhint="send">
        <button type="submit" aria-label="Отправить">↵</button>
        <button type="button" class="chat-close" aria-label="Закрыть чат">×</button>
      </form>
    </div>`;
  parent.append(root);
  const find = (selector) => root.querySelector(selector);
  const toggle = find('.chat-open'), panel = find('.chat-panel'), log = find('.chat-log');
  const field = find('input'), note = find('.chat-note'), feed = find('.chat-feed');
  const channelButton = find('.chat-channel');
  const history = { local: [], global: [] }, drafts = { local: '', global: '' };
  const bubbles = new Map();
  function speak(m) {
    bubbles.get(m.id)?.node.remove();
    const node = document.createElement('div');
    node.className = 'speech';
    node.dataset.channel = m.channel;
    node.textContent = m.text;
    node.hidden = true;
    node.setAttribute('aria-hidden', 'true');
    parent.append(node);
    bubbles.set(m.id, { node, until: performance.now() + SPEECH_MS });
  }
  let active = 'local', lastSent = -Infinity;

  function open(channel) {
    if (!canOpen()) return;
    input.releaseAll();
    drafts[active] = field.value;
    active = channel;
    channelButton.dataset.channel = channel;
    channelButton.textContent = channels[channel] + ' ▾';
    field.placeholder = channel === 'local' ? `Игрокам в радиусе ${CHAT_RADIUS} м` : 'Всем на сервере';
    field.value = drafts[channel];
    feed.hidden = true;
    toggle.hidden = true;
    panel.hidden = false;
    note.textContent = '';
    log.scrollTop = log.scrollHeight;
    field.focus({ preventScroll: true });
  }

  function close() {
    panel.hidden = true;
    feed.hidden = false;
    toggle.hidden = false;
    field.blur();
  }

  toggle.onclick = () => open(active);
  channelButton.onclick = () => open(active === 'local' ? 'global' : 'local');
  find('.chat-close').onclick = close;
  window.addEventListener('pointerdown', (e) => {
    if (!panel.hidden && !root.contains(e.target)) close();
  });
  window.addEventListener('keydown', (e) => {
    if (root.hidden || !panel.hidden || e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey ||
        e.code !== 'KeyT' || e.target.closest?.('button, input, textarea, select, [contenteditable]') || !canOpen()) return;
    e.preventDefault();
    open(e.shiftKey ? 'global' : 'local');
  });
  panel.onkeydown = (e) => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Escape') close();
    if (e.key === 'Tab') {
      e.preventDefault();
      if (!e.repeat) channelButton.click();
    }
    if (e.key === 'Enter' && e.repeat) e.preventDefault();
  };
  panel.addEventListener('mousedown', (e) => {
    if (!e.target.closest('button, input')) e.preventDefault();
  });
  log.addEventListener('touchmove', (e) => e.stopPropagation());
  find('form').onsubmit = (e) => {
    e.preventDefault();
    field.focus();
    const text = field.value.trim();
    if (!text) return close();
    if (!net.online) { note.textContent = 'Нет связи с сервером'; return; }
    if (performance.now() - lastSent < 1000) { slow(); return; }
    net.send({ t: 'chat', channel: active, text });
    lastSent = performance.now();
    field.value = '';
    close();
  };

  function preview(row) {
    feed.append(row);
    if (feed.childElementCount > 5) feed.firstElementChild.remove();
    if (row.classList.contains('chat-note')) setTimeout(() => row.remove(), 2200);
  }

  function slow() {
    note.textContent = 'Подожди секунду перед отправкой';
    if (panel.hidden) preview(note.cloneNode(true));
  }

  return {
    show() { root.hidden = false; },
    clearSpeech() {
      for (const { node } of bubbles.values()) node.remove();
      bubbles.clear();
    },
    update() {
      const now = performance.now();
      for (const [id, { node, until }] of bubbles) {
        const at = speaker(id);
        if (!at || now >= until) {
          bubbles.delete(id);
          node.remove();
          continue;
        }
        node.hidden = !at.seen;
        if (!at.seen) continue;
        node.style.left = Math.round(at.x) + 'px';
        node.style.top = Math.round(at.y) + 'px';
        node.style.opacity = Math.min(1, (until - now) / 400);
      }
    },
    receive(m) {
      if (m.t === 'chatSlow') return slow();
      if (!Object.hasOwn(channels, m.channel)) return;
      const row = document.createElement('div'), label = document.createElement('span'), name = document.createElement('b');
      row.dataset.channel = m.channel;
      label.textContent = '[' + channels[m.channel] + ']';
      name.textContent = m.id === net.id ? 'Вы' : m.name;
      row.append(label, ' ', name, ': ', m.text);

      const atEnd = log.scrollHeight - log.clientHeight - log.scrollTop < 10;
      const rows = history[m.channel];
      rows.push(row);
      if (rows.length > 80) rows.shift().remove();
      log.append(row);
      preview(row.cloneNode(true));
      speak(m);
      if (!panel.hidden && (atEnd || m.id === net.id)) log.scrollTop = log.scrollHeight;
    },
  };
}
