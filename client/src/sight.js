import { Vector3 } from 'three';
import { GUNS } from '../../shared/arsenal.js';
import { canShoot } from '../../shared/charms.js';
import { lineOfFire, within } from '../../shared/hands.js';

export function createSight(eye, input) {
  const view = document.createElement('canvas'), ctx = view.getContext('2d');
  view.className = 'sight';
  view.style.cssText = 'position:absolute;inset:0;pointer-events:none';
  view.hidden = true;
  document.getElementById('ui').append(view);
  const point = new Vector3();
  return (f, me, targets, enabled) => {
    const thumb = input.touch && input.attack.held && input.attack.dragging;
    const on = !!(enabled && (input.aim.right || thumb) && f.hand === 'gun');
    if (view.hidden === on) view.hidden = !on;
    if (!on) return;
    if (view.width !== innerWidth || view.height !== innerHeight) {
      view.width = innerWidth;
      view.height = innerHeight;
    }
    ctx.clearRect(0, 0, view.width, view.height);
    eye.ground(input.aim.x, input.aim.y, point);
    const angle = thumb ? Math.atan2(input.attack.dx, input.attack.dy) : Math.atan2(point.x - me.x, point.z - me.z);
    const g = GUNS[f.build.gun.type];
    const { end, clear, struck } = lineOfFire(me, within(targets(), 'gun'), angle,
      { ...g, pierce: g.pierce || f.traits.rules.back });
    const project = (a, d) => eye.screen(point.set(me.x + Math.sin(a) * d, eye.focus.y, me.z + Math.cos(a) * d));
    const from = project(angle, .53), ready = canShoot(f);
    const color = !ready ? '#aaa49a' : struck.length ? '#ff795c' : '#ffe4a0';
    ctx.shadowColor = '#160c06';
    ctx.shadowBlur = 4;
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.lineWidth = 1.65;
    function trace(a, distance) {
      // Clip in world space before projecting beyond the camera.
      let lo = 0, hi = distance;
      if (!project(a, hi).seen) {
        for (let i = 0; i < 9; i++) {
          const d = (lo + hi) / 2;
          if (project(a, d).seen) lo = d; else hi = d;
        }
      }
      const to = project(a, hi);
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      return to;
    }
    ctx.setLineDash([6, 5]);
    const endpoint = trace(angle, g.cone ? clear : end);
    if (g.cone) {
      ctx.globalAlpha = .6;
      for (const sign of [-1, 1]) {
        const a = angle + sign * g.cone * Math.PI / 360;
        trace(a, lineOfFire(me, [], a, g).clear);
      }
      ctx.globalAlpha = 1;
    }
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(endpoint.x, endpoint.y, 3.5, 0, 2 * Math.PI);
    ctx.fill();
    if (!thumb) return; // the mouse carries its own crosshair, see reticle.js
    const { x, y } = project(angle, Math.min(3, end));
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, 2 * Math.PI);
    for (const sign of [-1, 1]) {
      ctx.moveTo(x + 5 * sign, y); ctx.lineTo(x + 15 * sign, y);
      ctx.moveTo(x, y + 5 * sign); ctx.lineTo(x, y + 15 * sign);
    }
    ctx.stroke();
    if (!ready) {
      ctx.font = 'bold 15px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Нет патронов', x, y + 34);
    }
  };
}
