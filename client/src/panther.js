import * as THREE from 'three';
import { piece } from './raccoon.js';

const coat = 0x262634, shade = 0x181823, slate = 0x41404a, gold = 0xe7ab54;
export function panther() {
  const group = new THREE.Group();
  const body = piece(group, 'panther', 0, .92, 0, oval => {
    oval(coat, 0, 0, 0, .43, .43, 1.15);
    oval(shade, 0, .04, -.77, .46, .42, .53);
    oval(coat, 0, .06, .63, .49, .49, .62);
    oval(slate, 0, .15, .95, .38, .39, .48, -.35);
    oval(0x24494d, 0, .26, -.05, .49, .25, .6);
    oval(0x563423, 0, .42, -.05, .41, .15, .45);
    for (const s of [-1, 1]) {
      oval(0x193438, s * .42, -.02, -.08, .08, .32, .42);
      oval(gold, s * .492, -.03, -.08, .026, .105, .105);
      oval(coat, s * .3, -.01, .63, .21, .46, .38);
    }
  });
  const head = piece(body, 'panther-face', 0, .21, 1.16, oval => {
    oval(coat, 0, 0, 0, .41, .36, .44);
    for (const s of [-1, 1]) {
      oval(shade, s * .29, .28, -.1, .143, .16, .08, 0, -.45 * s);
      oval(0x84615e, s * .29, .29, -.044, .079, .095, .028);
      oval(shade, s * .21, .06, .32, .155, .095, .073);
      oval(0xf4de70, s * .193, .05, .38, .071, .038, .034, 0, .2 * s);
      oval(shade, s * .193, .05, .41, .012, .033, .013);
      oval(slate, s * .102, -.1, .389, .139, .116, .14);
      oval(0xffebc8, s * .152, -.214, .42, .034, .085, .033);
    }
    oval(0x100e13, 0, -.04, .496, .095, .062, .046);
    oval(0x22565b, 0, -.13, -.245, .428, .38, .13);
    oval(gold, 0, -.391, -.125, .075, .116, .068);
  });
  const legs = [];
  for (const s of [-1, 1]) for (const end of [-1, 1]) {
    const leg = piece(group, 'panther-leg' + end, s * .319, .85, end * .735, oval => {
      oval(coat, 0, -.12, .055, .18, .38, .218);
      oval(shade, 0, -.493, -.04, .114, .31, .12, -.18 * end);
      oval(0x14141b, 0, -.746, .055, .154, .116, .201);
    });
    legs.push({ s, end, leg });
  }
  let parent = body, phase = 0, time = 0;
  const tail = Array.from({ length: 10 }, (_, i) => {
    parent = piece(parent, 'panther-tail', 0, i ? 0 : .15, i ? -.19 : -1.05, oval =>
      oval(shade, 0, 0, -.09, .078, .078, .172));
    return parent;
  });
  return {
    group,
    seat(out) { return body.localToWorld(out.set(0, .27, -.07)); },
    animate(dt, v, air = 0) {
      time += dt;
      const run = Math.min(1, v / 5), before = phase, leap = 4 * air * (1 - air);
      phase += dt * Math.min(16, 2.4 * v);
      body.position.y = .92 + .023 * Math.sin(time * 2.5) + .086 * run * Math.cos(phase * 2);
      body.rotation.x = .093 * run * Math.sin(phase);
      head.rotation.x = .08 + .04 * Math.sin(time * 3);
      head.rotation.y = .2 * Math.sin(time * 1.8) * (1 - run);
      tail.forEach((joint, i) => {
        joint.rotation.y = (.29 - run * .21) * Math.sin(time * 2.5 - i * .38);
        joint.rotation.x = i ? .126 + .06 * Math.sin(time * 3 + i) : -.6 + .37 * run;
      });
      for (const { s, end, leg } of legs) {
        const a = phase + (s === end ? 0 : Math.PI) + end * run * .63;
        leg.rotation.x = (.3 + .58 * run) * Math.min(1, v) * Math.sin(a) * (1 - leap) - leap * end * .85;
        leg.position.y = .85 + Math.min(1, v) * (.135 * Math.max(0, Math.cos(a)) - .21 * run * Math.sin(a) ** 2);
      }
      return Math.floor(phase / Math.PI) !== Math.floor(before / Math.PI) ? .58 : 0;
    },
  };
}
