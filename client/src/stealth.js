import './stealth.css';

export function createStealthMeter(root, net) {
  const meter = document.createElement('div');
  meter.className = 'stealth-meter';
  meter.hidden = true;
  meter.innerHTML = `<svg viewBox="0 0 146 40" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
    <path d="M1 20h31m82 0h31M32 20l5-3 5 3-5 3zM104 20l5-3 5 3-5 3z"/>
    <g><path d="M42 20Q73 -12 104 20Q73 52 42 20Z" fill="#14120f"/>
    <circle cx="73" cy="20" r="10"/><path d="M73 13l4 7-4 7-4-7z" fill="currentColor"/></g>
  </svg><span></span>`;
  root.append(meter);
  const iris = meter.querySelector('g'), label = meter.querySelector('span');
  let last;
  return (visible) => {
    if (meter.hidden === visible) meter.hidden = !visible;
    if (!visible) return;
    const value = net.alert, state = value === null ? 'moving' : value >= 100 ? 'seen' :
      net.searching ? 'search' : value > 0 ? 'watch' : 'safe';
    if (state !== last) {
      meter.dataset.state = last = state;
      label.textContent = { safe: 'Скрыт', watch: 'Подозрение', search: 'Тебя ищут', seen: 'Обнаружен', moving: 'Тише…' }[state];
    }
    const scale = .11 + .89 * (value ?? 0) / 100;
    iris.style.transform = 'scaleY(' + scale + ')';
  };
}
