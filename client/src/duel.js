import { CURSED_Z } from '../../shared/world.js';

export function createDuel(root, net, ui, player, crowd, audio) {
  const panel = document.createElement('section');
  panel.className = 'duel';
  panel.hidden = true;
  panel.innerHTML = `<strong></strong><div class="duel-bars"><span><i></i></span><span><i></i></span></div>
    <button>Принять</button><button>Отказаться</button>`;
  root.append(panel);
  const title = panel.querySelector('strong'), bars = panel.querySelector('div');
  const [mine, theirs] = panel.querySelectorAll('i'), [yes, no] = panel.querySelectorAll('button');
  let duel, start, enabled = false, previous;
  const say = (action, data) => net.send({ t: 'duel', id: duel?.id, action, ...data });
  yes.onclick = () => { yes.blur(); say('accept'); };
  no.onclick = () => { no.blur(); say('cancel'); };
  return {
    enable(on) { enabled = !!on; },
    canInvite(other) {
      if (!enabled || duel) return false;
      const { me, fighter } = player(), s = net.sample(other);
      return !!s && s.hp > 0 && fighter.hp > 0 && s.z >= CURSED_Z && me.z >= CURSED_Z &&
        Math.hypot(s.x - me.x, s.z - me.z) <= 30;
    },
    invite(other) { say('invite', { other }); },
    clear() { duel = null; panel.hidden = true; },
    hear(m) {
      if (m.state === 'end') { this.clear(); ui.say(m.text); return; }
      duel = m;
      start = performance.now() + m.delay;
      previous = null;
      panel.hidden = false;
      panel.dataset.state = m.state;
      yes.hidden = m.state !== 'invite';
      no.textContent = m.state === 'invite' ? 'Отказаться' : m.state === 'fight' ? 'Сдаться' : 'Отменить';
      bars.hidden = m.state !== 'fight';
      mine.style.transform = `scaleX(${m.hp / 100})`;
      theirs.style.transform = `scaleX(${m.rival / 100})`;
      if (m.hit) {
        const { victim, dx, dz } = m.hit;
        const hero = victim === net.id ? player().hero : crowd.all.get(victim)?.hero;
        hero?.shove(dx, dz, 5);
        if (victim === net.id) ui.sting({ dx, dz, power: .45 });
        audio.hit({ type: 'sabre', heavy: 0, on: 'flesh' });
      }
      this.update();
    },
    update() {
      if (!duel) return;
      const seconds = Math.max(0, Math.ceil((start - performance.now()) / 1000));
      if (seconds === previous) return;
      previous = seconds;
      const { state, name, hp, rival } = duel;
      title.textContent = state === 'fight' ? seconds ? 'До дуэли · ' + seconds : 'Ты ' + hp + '  /  ' + name + ' ' + rival :
        (state === 'invite' ? name + ' вызывает на дуэль' : 'Вызов отправлен · ' + name) + ' · ' + seconds + ' с';
    },
    targets(list) {
      if (duel?.state !== 'fight' || performance.now() < start) return list;
      const other = net.others.get(duel.other), s = other && net.sample(other);
      if (s && s.hp > 0 && s.z >= CURSED_Z && player().me.z >= CURSED_Z) list.push({ id: -duel.other, duel: duel.id, x: s.x, z: s.z, face: s.face, r: .44,
        act: 0, hp: duel.rival / 100, max: 1 });
      return list;
    },
    strike(e) {
      if (e.foe.duel === duel?.id && !e.hit.skill && e.hit.by !== 'charm') say('hit', { weapon: e.hit.by });
    },
  };
}
