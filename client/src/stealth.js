import './stealth.css';

const WORDS = { safe: 'Скрыт', watch: 'Подозрение', search: 'Тебя ищут', seen: 'Обнаружен', moving: 'Тише…' };

/** How well one is hidden: an eye over the crosshair, and on a phone a word beside the button that hides. */
export function createStealthMeter(root, net, reticle) {
  const word = document.createElement('span');
  word.className = 'pad-name sneak-word';
  word.hidden = true;
  root.querySelector('.pad-sneak').append(word);
  let last;
  return (visible) => {
    if (word.hidden === visible) word.hidden = !visible;
    if (!visible) return reticle.eye(null);
    const value = net.alert, state = value === null ? 'moving' : value >= 100 ? 'seen' :
      net.searching ? 'search' : value > 0 ? 'watch' : 'safe';
    if (state !== last) {
      word.dataset.state = last = state;
      word.textContent = WORDS[state];
    }
    reticle.eye({ state, text: WORDS[state], open: .13 + .87 * Math.min(100, value ?? 0) / 100 });
  };
}
