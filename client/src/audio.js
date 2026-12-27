// All sound of the game, synthesised with Web Audio: no files, no libraries.
// One-shots are pre-rendered into AudioBuffers (sounds.js), the score is live
// (music.js); this file is the engine and the game-facing API.

import { SR, SOUNDS, rand, samples, noise, shape, mix, filter, burst, thump, ring, clink, throat, formants, creak, finish } from './sounds.js';
import { INSTRUMENTS, createScore } from './music.js';

const MAX_VOICES = 24;       // simultaneous one-shots, the quietest is dropped
const MUSIC_LEVEL = 0.38;    // the score stays well under the effects
const OPEN = 16000;          // world lowpass when the hero is healthy

const clamp = (v, fallback = 0) => (v === undefined ? fallback : v > 0 ? Math.min(v, 1) : 0);

// Weight of each blade in a swing and in the blow it lands.
const WEIGHT = {
  knife: { swing: 0.28, hit: 0.55, rate: 1.22 },
  sabre: { swing: 0.36, hit: 0.7, rate: 1.05 },
  axe: { swing: 0.78, hit: 0.85, rate: 0.9 },
  greatsword: { swing: 0.95, hit: 1, rate: 0.78 },
};
const SHOTS = { revolver: 0.8, pistols: 0.62, sawnoff: 0.82, musket: 1.4 };
const FOE_GAIN = { wake: 0.45, light: 0.55, heavy: 0.72, hurt: 0.45, stagger: 0.5, die: 0.6 };
const FOE_SIZE = { coyote: 0.85, gunman: 0.85, cutter: 0.9, dead: 1.35, brute: 1.25 };
const IMPACT_GAIN = { flesh: 1, bone: 0.95, hide: 0.95, wood: 0.8 };
const REACTION_GAIN = { explosion: 1.1, spread: 0.6, cauterize: 0.45, collapse: 0.8, wither: 0.5, rupture: 0.75 };
const MARK_GAIN = { fire: 0.07, rot: 0.08, storm: 0.06, blood: 0.09 };

// ---------------------------------------------------------------- the Hangman
// Seven metres of tired executioner. Everything of his is heavy, dry and close,
// with its body at 150-400 Hz so that it survives a phone speaker.

const TAU = Math.PI * 2;
// A knock on timber and a scatter of grains, as in sounds.js.
function knock(out, at, base, amp, tau) {
  for (const [r, a] of [[1, 1], [2.45, 0.6], [4.1, 0.35], [6.7, 0.18]]) ring(out, at, base * r * rand(0.95, 1.05), amp * a, tau / Math.sqrt(r));
  return mix(out, burst(0.03, 'bp', base * 8, 1, 0.0005, 0.004), at, amp * 1.5);
}
function grains(out, from, to, count, lo, hi, amp, tau = 0.003) {
  for (let k = 0; k < count; k++) {
    const p = Math.random();
    mix(out, burst(tau * 6, 'bp', rand(lo, hi), 2, 0.0005, tau), from + (to - from) * p * p, amp * rand(0.3, 1) * (1 - p * 0.7));
  }
  return out;
}

// Piecewise-linear envelope through [time, value] points.
const line = (...points) => (t) => {
  let i = 1;
  while (i < points.length - 1 && t > points[i][0]) i++;
  const [a, x] = points[i - 1], [b, y] = points[i];
  return x + (y - x) * Math.max(0, Math.min(1, (t - a) / (b - a)));
};
const drive = (x, k) => x.map((v) => Math.tanh(v * k));

// His throat: far too low, and behind a sack. `pitch`, `env` and `growl` are functions of seconds.
function vox(dur, pitch, env, { mouth = [[250, 3, 1.3], [560, 4, 1], [1150, 5, 0.25]], breath = 0.5, rough = 0.12, growl = () => 24, depth = 0.45, sack = 1500 } = {}) {
  const k = rand(0.95, 1.05);
  const src = filter(throat(dur, (t) => pitch(t) * k, rough), 'lp', sack);
  mix(src, filter(noise(dur), 'lp', 2200), 0, breath);
  const out = formants(src, mouth);
  mix(out, filter(src, 'lp', 300), 0, 0.5);
  let ph = 0;
  const shaped = shape(out, (t) => {
    ph += TAU * growl(t) / SR;
    return env(t) * (1 - depth * (0.5 + 0.5 * Math.sin(ph)));
  });
  return finish(filter(drive(finish(shaped, 1), 2), 'lp', sack * 1.6), 0.9);
}

// Iron links knocking together, low ones: this is a chain for gallows, not for a dog.
function links(out, from, to, count, amp, lo = 420, hi = 1300) {
  for (let k = 0; k < count; k++) clink(out, rand(from, to), rand(lo, hi), amp * rand(0.35, 1), rand(0.03, 0.09));
  return out;
}
// Something dragged over something: grainy, uneven noise.
function scrape(dur, freq, q, env, grain = 45) {
  let a = 0, b = Math.random(), k = 0;
  return shape(filter(noise(dur), 'bp', freq, q), (t) => {
    while (t * grain >= k) { a = b; b = Math.random() ** 2; k++; }
    return env(t) * (a + (b - a) * (t * grain - k + 1));
  });
}
// Heavy timber complaining.
const timber = (out, at, dur, gain, freq = rand(210, 290)) => {
  mix(out, creak(dur, rand(22, 34), freq), at, gain * 7);
  return mix(out, creak(dur, rand(12, 18), freq * 2.3), at, gain * 3);
};
// Something enormous meets the ground.
function crash(out, at, gain, tau = 0.2) {
  mix(out, thump(tau * 6, rand(78, 92), 30, tau, 0.004), at, gain * 1.2);
  mix(out, thump(tau * 3, rand(210, 250), 105, tau * 0.35, 0.002), at, gain * 0.8);
  mix(out, burst(tau * 6, 'lp', (t) => 180 + 900 * Math.exp(-t / 0.05), 0.8, 0.003, tau), at, gain * 2.2);
  mix(out, burst(0.12, 'bp', rand(280, 380), 1.2, 0.001, 0.035), at, gain * 2);
  return out;
}
// Wood or bone giving way.
function snap(out, at, base, gain) {
  for (const [r, a, tau] of [[1, 1, 0.05], [2.3, 0.6, 0.028], [3.9, 0.35, 0.016]]) ring(out, at, base * r * rand(0.93, 1.07), gain * a * 0.5, tau);
  return mix(out, burst(0.04, 'bp', rand(1100, 2400), 1.2, 0.0004, 0.007), at, gain * 2.6);
}

const boss = {
  wake: [1, () => {
    const out = samples(2.7);
    // A long breath dragged in through the sack, then let out with a voice in it.
    mix(out, shape(filter(noise(1), 'bp', (t) => 380 + 420 * t, 2), line([0, 0], [0.75, 1], [0.95, 0])), 0, 1.1);
    mix(out, vox(1.75, line([0, 44], [0.5, 62], [1.75, 40]), line([0, 0], [0.35, 0.9], [0.9, 1], [1.75, 0]), { breath: 1.1, depth: 0.55 }), 0.9, 0.85);
    mix(out, scrape(1.6, 850, 1.2, line([0, 0], [0.3, 1], [1.6, 0])), 0.7, 0.8);
    links(out, 0.75, 2.1, 22, 0.16);
    timber(out, 0.25, 0.9, 0.8);
    timber(out, 1.7, 0.7, 0.55);
    return finish(out, 0.85);
  }],
  breath: [3, () => {
    const out = samples(2.4);
    mix(out, shape(filter(noise(1), 'bp', (t) => 420 + 250 * t, 2.2), line([0, 0], [0.6, 0.6], [1, 0])), 0, 0.9);
    mix(out, vox(1.25, line([0, rand(46, 54)], [1.25, 38]), line([0, 0], [0.25, 1], [0.6, 0.55], [1.25, 0]), { breath: 2.2, depth: 0.3, rough: 0.2 }), 1.1, 0.8);
    if (Math.random() < 0.7) timber(out, rand(0.4, 1.4), 0.5, 0.18);
    return finish(out, 0.7);
  }],
  step: [4, () => {
    const out = samples(1.1);
    mix(out, thump(1, rand(66, 82), 29, rand(0.19, 0.24), 0.008), 0, 1.2);
    mix(out, thump(0.4, rand(190, 250), 100, 0.06, 0.003), 0, 0.8);
    mix(out, burst(0.6, 'lp', rand(300, 420), 0.8, 0.008, 0.1), 0, 2.4);
    grains(out, 0.01, rand(0.25, 0.45), 14, 500, 2400, 0.55, 0.005);
    links(out, rand(0.05, 0.1), rand(0.25, 0.4), 4 + Math.floor(Math.random() * 4), 0.07);
    return finish(drive(out, 1.3), 0.95);
  }],
  // Short effort as the axe goes up.
  light: [3, () => vox(0.42, line([0, rand(78, 90)], [0.42, 58]), line([0, 0], [0.04, 1], [0.2, 0.8], [0.42, 0]),
    { mouth: [[300, 3, 1.3], [700, 4, 1], [1300, 5, 0.3]], breath: 0.7, growl: () => 31 })],
  // The big one: a groan that climbs and tightens, then stops dead before the blow.
  heavy: [2, () => {
    const d = 1.12, out = samples(1.16);
    const rise = line([0, 40], [0.45, 55], [1.05, 112]);
    const env = line([0, 0], [0.12, 0.35], [0.95, 1], [1.04, 0.9], [d, 0]);
    mix(out, vox(d, rise, env, {
      mouth: [[(t) => 240 + 180 * t, 3, 1.3], [(t) => 500 + 420 * t, 4, 1.1], [(t) => 1000 + 500 * t, 5, 0.4]],
      growl: (t) => 14 + 22 * t, depth: 0.65, breath: 0.45, sack: 2000,
    }), 0, 1);
    // A second throat a fifth above, late: the strain.
    mix(out, vox(d, (t) => rise(t) * 1.5, (t) => env(t) * Math.min(1, t / 0.9) ** 2, { breath: 0.2, sack: 2200 }), 0, 0.45);
    mix(out, creak(1.05, 46, 360), 0, 3);
    links(out, 0.05, 0.9, 7, 0.07);
    return finish(out, 0.95);
  }],
  whoosh: [3, () => {
    const d = 0.95, out = samples(d), k = rand(0.9, 1.12), late = rand(0.19, 0.25);
    const arc = (t) => (t < late ? (t / late) ** 2 : Math.max(0, 1 - (t - late) / (d - late)) ** 2.2);
    mix(out, filter(noise(d), 'bp', (t) => k * (150 + 420 * arc(t)), 1.8), 0, 2.4);
    mix(out, filter(noise(d), 'bp', (t) => k * (450 + 800 * arc(t)), 2.5), 0, 0.6);
    mix(out, filter(noise(d), 'lp', 140), 0, 1.6);
    const air = shape(out, (t) => arc(t) * (0.78 + 0.22 * Math.sin(TAU * 9 * t)));
    return finish(drive(finish(air, 1), 1.5), 0.9);
  }],
  // Five metres of post: slower, duller, and it groans.
  post: [2, () => {
    const d = 1.25, out = samples(d), k = rand(0.9, 1.1), late = rand(0.3, 0.38);
    const arc = (t) => (t < late ? (t / late) ** 2 : Math.max(0, 1 - (t - late) / (d - late)) ** 2);
    mix(out, filter(noise(d), 'bp', (t) => k * (110 + 250 * arc(t)), 1.3), 0, 2.6);
    mix(out, filter(noise(d), 'bp', (t) => k * (320 + 420 * arc(t)), 2), 0, 0.8);
    const air = shape(out, (t) => arc(t) * (0.65 + 0.35 * Math.sin(TAU * 6 * t)));
    timber(air, 0.05, 0.6, 0.16);
    return finish(drive(finish(air, 1), 1.4), 0.9);
  }],
  slam: [2, () => {
    const out = samples(3.2);
    crash(out, 0, 1.3, 0.34);
    // Iron into stony earth, and the blade left ringing.
    mix(out, burst(0.06, 'bp', 2000, 0.9, 0.0004, 0.01), 0, 2);
    const f = rand(176, 198);
    for (const [r, a, tau] of [[1, 0.3, 0.75], [1.012, 0.2, 0.7], [2.32, 0.26, 0.55], [3.71, 0.16, 0.4], [5.4, 0.08, 0.22]]) ring(out, 0.004, f * r, a, tau);
    grains(out, 0.03, 1.5, 55, 350, 2800, 0.7, 0.006);
    mix(out, burst(1.6, 'lp', 260, 0.8, 0.05, 0.4), 0.03, 1.6);
    return finish(drive(out, 1.3), 0.95);
  }],
  stomp: [2, () => {
    const out = samples(1.7);
    crash(out, 0, 1.2, 0.24);
    grains(out, 0.02, 0.9, 30, 350, 2200, 0.7, 0.006);
    links(out, 0.06, 0.4, 8, 0.09);
    return finish(drive(out, 1.5), 0.95);
  }],
  kick: [2, () => {
    const out = samples(0.8);
    mix(out, shape(filter(noise(0.18), 'bp', (t) => 200 + 2400 * t, 1.5), line([0, 0], [0.11, 1], [0.18, 0])), 0, 0.9);
    crash(out, 0.11, 0.8, 0.1);
    mix(out, burst(0.2, 'bp', 650, 1.5, 0.002, 0.04), 0.11, 1.4);
    grains(out, 0.13, 0.45, 12, 600, 2400, 0.5);
    links(out, 0.14, 0.4, 4, 0.06);
    return finish(drive(out, 1.5), 0.95);
  }],
  // The whole of him goes over backwards.
  fall: [1, () => {
    const out = samples(2.8);
    mix(out, scrape(0.45, 600, 0.9, line([0, 0], [0.4, 1], [0.45, 0])), 0, 0.7);
    crash(out, 0.42, 1.3, 0.36);
    crash(out, 0.66, 0.7, 0.22);
    crash(out, 1.02, 0.3, 0.14);
    timber(out, 0.45, 0.6, 1);
    snap(out, 0.44, 260, 0.6);
    grains(out, 0.45, 1.9, 45, 350, 2400, 0.6, 0.006);
    links(out, 0.45, 1.5, 24, 0.13);
    mix(out, vox(0.7, line([0, 70], [0.7, 42]), line([0, 0], [0.03, 1], [0.7, 0]), { breath: 1.4 }), 0.46, 0.45);
    return finish(drive(out, 1.2), 0.97);
  }],
  kneel: [1, () => {
    const out = samples(2.2);
    crash(out, 0.12, 0.95, 0.2);
    links(out, 0.18, 0.7, 10, 0.11);
    timber(out, 0.35, 0.8, 0.7);
    mix(out, vox(1.3, line([0, 62], [1.3, 40]), line([0, 0], [0.15, 1], [1.3, 0]), { breath: 1.2 }), 0.3, 0.65);
    crash(out, 0.78, 0.55, 0.14);
    grains(out, 0.15, 1, 18, 500, 2000, 0.4);
    return finish(out, 0.95);
  }],
  // He tugs at the axe; the ground does not let go.
  stuck: [3, () => {
    const out = samples(1.15);
    mix(out, vox(0.8, line([0, 52], [0.55, 82], [0.8, 60]), line([0, 0], [0.1, 0.6], [0.55, 1], [0.8, 0]), { growl: () => 28, depth: 0.6 }), 0.1, 0.75);
    timber(out, 0, 0.75, 0.9, rand(260, 340));
    mix(out, scrape(0.7, rand(1000, 1300), 3, line([0, 0], [0.3, 1], [0.7, 0]), 70), 0.2, 0.7);
    mix(out, burst(0.4, 'lp', 350, 0.8, 0.05, 0.1), 0.35, 1.2);
    grains(out, 0.3, 0.9, 8, 500, 1800, 0.35);
    return finish(out, 0.85);
  }],
  // A part of him gives way, and he says so.
  break: [2, () => {
    const out = samples(2);
    for (const [at, f, g] of [[0, 330, 1.3], [0.035, 520, 0.9], [0.09, 240, 1], [0.17, 700, 0.5]]) snap(out, at, f * rand(0.9, 1.1), g);
    mix(out, thump(0.5, 160, 45, 0.09, 0.001), 0, 1.2);
    grains(out, 0.03, 0.5, 20, 700, 2800, 0.8, 0.005);
    mix(out, vox(1.75, line([0, 80], [0.18, 128], [0.8, 92], [1.75, 45]), line([0, 0], [0.09, 1], [0.8, 0.8], [1.75, 0]), {
      mouth: [[(t) => 620 - 200 * t, 3, 1.2], [(t) => 1050 - 250 * t, 4, 0.9], [2100, 5, 0.25]], growl: () => 33, rough: 0.18, sack: 2300,
    }), 0.13, 1.25);
    return finish(drive(out, 1.2), 0.97);
  }],
  // His gallows splinters and comes down.
  gallows: [1, () => {
    const out = samples(3.1);
    timber(out, 0, 0.55, 1.2, 320);
    for (const [at, f, g] of [[0.3, 290, 1], [0.42, 430, 0.7], [0.56, 210, 1.2], [0.64, 610, 0.5]]) snap(out, at, f, g);
    grains(out, 0.32, 1.3, 55, 600, 3200, 0.85, 0.004);
    for (const [at, g, f] of [[1.22, 1.1, 150], [1.55, 0.7, 190], [1.98, 0.4, 230]]) {
      crash(out, at, g * 0.75, 0.17);
      knock(out, at, f, g * 0.8, 0.14);
    }
    grains(out, 1.25, 2.7, 35, 400, 2200, 0.5, 0.005);
    return finish(drive(out, 1.3), 0.97);
  }],
  // Phase three: the chains go one by one, then the roar.
  tear: [1, () => {
    const out = samples(3.3);
    timber(out, 0, 1.2, 0.9);
    mix(out, vox(1.25, line([0, 48], [1.2, 95]), line([0, 0], [0.3, 0.5], [1.15, 1], [1.25, 0]), { growl: () => 27, depth: 0.6 }), 0.05, 0.6);
    for (const [at, g] of [[0.34, 0.75], [0.74, 0.85], [1.06, 0.95], [1.32, 1.15]]) {
      clink(out, at, rand(430, 620), g, 0.14);
      snap(out, at, rand(300, 460), g * 0.7);
      links(out, at + 0.02, at + 0.35, 9, 0.1 * g);
      mix(out, scrape(0.3, 1100, 2, line([0, 0], [0.26, 1], [0.3, 0])), at - 0.3, g * 0.45);
    }
    mix(out, vox(1.9, line([0, 70], [0.25, 125], [1.1, 105], [1.9, 55]), line([0, 0], [0.14, 1], [1.2, 0.9], [1.9, 0]), {
      mouth: [[(t) => 380 + 260 * Math.sin(Math.PI * t / 1.9), 3, 1.3], [(t) => 800 + 350 * Math.sin(Math.PI * t / 1.9), 4, 1], [2200, 5, 0.25]],
      growl: (t) => 34 - 6 * t, depth: 0.5, rough: 0.17, breath: 0.6, sack: 2400,
    }), 1.35, 1.5);
    crash(out, 1.45, 0.45, 0.2);
    return finish(drive(out, 1.2), 0.97);
  }],
  die: [1, () => {
    const out = samples(5.4);
    mix(out, vox(2.7, line([0, 92], [0.4, 104], [1.6, 62], [2.7, 32]), line([0, 0], [0.12, 1], [1.5, 0.7], [2.2, 0.45], [2.7, 0]), {
      mouth: [[(t) => 520 - 110 * t, 3, 1.3], [(t) => 960 - 170 * t, 4, 0.9], [1900, 5, 0.2]], growl: (t) => 31 - 7 * t, breath: 0.8, depth: 0.55,
    }), 0, 1.25);
    // One knee, the other, then all of him.
    crash(out, 1.6, 0.7, 0.18);
    links(out, 1.62, 2.1, 8, 0.1);
    crash(out, 2.15, 0.6, 0.16);
    timber(out, 2.35, 0.7, 0.9);
    crash(out, 3.05, 1.25, 0.34);
    crash(out, 3.3, 0.45, 0.2);
    grains(out, 3.05, 4.4, 35, 350, 2000, 0.45, 0.006);
    mix(out, vox(0.9, line([0, 44], [0.9, 30]), line([0, 0], [0.1, 1], [0.9, 0]), { breath: 2.6, rough: 0.25 }), 3.15, 0.3);
    links(out, 3.1, 3.9, 20, 0.13);
    // The chains find their places.
    for (const [at, g] of [[4, 0.1], [4.25, 0.08], [4.6, 0.065], [5, 0.04]]) links(out, at, at + 0.12, 3, g);
    return finish(out, 0.97);
  }],
};

// His rope.
const noose = {
  // One turn over his head; calls overlap into a steady whirl.
  spin: [3, () => {
    const d = 0.46, out = filter(noise(d), 'bp', (t) => 260 + 520 * Math.sin(Math.PI * t / d) ** 2, 2.6);
    mix(out, filter(noise(d), 'lp', 240), 0, 0.6);
    const air = shape(out, (t) => Math.sin(Math.PI * t / d) ** 2.5);
    mix(air, creak(d, 34, rand(330, 420)), 0, 1.1);
    return finish(air, 0.8);
  }],
  throw: [2, () => {
    const d = 0.52, out = filter(noise(d), 'bp', (t) => 240 + 2000 * (t / d) ** 2, 2.8);
    mix(out, filter(noise(d), 'bp', 300, 1), 0, 0.7);
    return finish(shape(out, line([0, 0], [0.34, 1], [0.42, 0.6], [0.52, 0])), 0.85);
  }],
  catch: [2, () => {
    const out = samples(1.15);
    snap(out, 0, rand(330, 400), 1.2);
    mix(out, thump(0.3, 210, 85, 0.05, 0.001), 0, 1.1);
    mix(out, creak(0.85, 70, rand(380, 460)), 0.04, 9);
    mix(out, creak(0.6, 40, 230), 0.1, 6);
    // Air that cannot get past the rope.
    const choke = formants(mix(throat(0.55, (t) => 105 - 40 * t, 0.22), noise(0.55), 0, 1.3), [[480, 5, 1], [1150, 6, 0.6]]);
    mix(out, shape(choke, (t) => Math.max(0, Math.sin(Math.PI * t / 0.55)) * (0.55 + 0.45 * Math.sin(TAU * 13 * t))), 0.09, 0.8);
    return finish(out, 0.9);
  }],
  creak: [3, () => {
    const out = samples(0.75);
    mix(out, creak(0.55, rand(30, 55), rand(240, 330)), 0.02, 8);
    mix(out, creak(0.35, rand(55, 80), rand(500, 700)), rand(0.15, 0.35), 3);
    return finish(out, 0.75);
  }],
  struggle: [3, () => {
    const out = samples(0.7);
    for (const at of [rand(0, 0.05), rand(0.2, 0.34)]) {
      mix(out, thump(0.2, rand(170, 230), 80, 0.035, 0.003), at, 0.8);
      mix(out, burst(0.18, 'bp', rand(500, 900), 1, 0.012, 0.04), at, 1.7);
    }
    mix(out, creak(0.55, 60, rand(320, 420)), 0.05, 6);
    return finish(out, 0.8);
  }],
  cut: [2, () => {
    const out = samples(1.1);
    mix(out, burst(0.05, 'hp', 1500, 0.7, 0.0003, 0.008), 0, 1.6);
    snap(out, 0.002, rand(460, 560), 1);
    // The beam springs back.
    let ph = 0;
    mix(out, samples(0.8).map((_, i) => {
      const t = i / SR;
      ph += TAU * (172 + 45 * Math.exp(-t / 0.12) * Math.sin(TAU * 11 * t)) / SR;
      return (Math.sin(ph) + 0.4 * Math.sin(ph * 2.42)) * Math.exp(-t / 0.18);
    }), 0.01, 0.55);
    mix(out, creak(0.6, 26, 290), 0.15, 5);
    return finish(out, 0.9);
  }],
  miss: [2, () => {
    const out = samples(0.6);
    mix(out, burst(0.1, 'bp', rand(1100, 1500), 0.9, 0.001, 0.018), 0, 2);
    mix(out, thump(0.2, rand(180, 230), 80, 0.035, 0.002), 0, 0.9);
    mix(out, burst(0.35, 'lp', 700, 0.8, 0.004, 0.06), 0.005, 1.5);
    mix(out, burst(0.1, 'bp', 900, 1, 0.001, 0.02), rand(0.07, 0.11), 0.9);
    grains(out, 0.03, 0.3, 10, 700, 2400, 0.45);
    return finish(out, 0.85);
  }],
};

// The old bell on his hill: one stroke, cracked right through.
function knell() {
  const out = samples(7), f = 112;
  for (const [r, a, tau] of [[0.5, 0.35, 3], [1, 0.75, 2.4], [1.19, 0.7, 2], [1.5, 0.45, 1.5], [2, 1, 1.7], [2.67, 0.55, 1.1], [3.36, 0.4, 0.8], [4.4, 0.22, 0.5], [6.1, 0.1, 0.25]]) {
    ring(out, 0, f * r, a * 0.34, tau);
    ring(out, 0, f * r * rand(1.014, 1.022), a * 0.26, tau * 0.8);
  }
  // The crack: the two lips of it chatter against each other.
  mix(out, shape(filter(noise(3), 'bp', 420, 9), (t) => Math.exp(-t / 0.7) * Math.max(0, Math.sin(TAU * (38 - 4 * t) * t)) ** 3), 0, 2.2);
  const dirty = drive(out, 1.8);
  mix(dirty, burst(0.12, 'bp', 1300, 0.9, 0.0008, 0.02), 0, 1.8);
  mix(dirty, thump(0.5, 190, 90, 0.08, 0.002), 0, 0.7);
  // The hill answers, duller.
  const far = filter(dirty.slice(0, Math.floor(2.5 * SR)), 'lp', 600);
  for (const [at, g] of [[0.53, 0.16], [1.31, 0.08]]) mix(dirty, far, at, g);
  return finish(dirty, 0.92);
}

const HIS = {
  ...Object.fromEntries(Object.entries(boss).map(([name, recipe]) => [`boss.${name}`, recipe])),
  ...Object.fromEntries(Object.entries(noose).map(([name, recipe]) => [`noose.${name}`, recipe])),
  knell: [1, knell],
};
// Level, room and pitch freedom of each.
const BOSS_MIX = {
  wake: [0.8, 0.35, 0.02], breath: [0.2, 0.15, 0.05], step: [0.72, 0.22, 0.07], light: [0.55, 0.18, 0.05], heavy: [0.85, 0.22, 0.025],
  whoosh: [1.05, 0.15, 0.07], post: [1.08, 0.18, 0.06], slam: [1.15, 0.35, 0.04], stomp: [1, 0.3, 0.05], kick: [0.75, 0.2, 0.06],
  fall: [1.15, 0.35, 0.02], kneel: [0.95, 0.3, 0.03], stuck: [0.55, 0.18, 0.06], break: [1, 0.3, 0.04], gallows: [0.95, 0.35, 0.02],
  tear: [1.05, 0.35, 0.015], die: [1.05, 0.4, 0.01],
};
const NOOSE_MIX = { spin: [0.42, 0.1], throw: [0.65, 0.12], catch: [1.05, 0.18], creak: [0.42, 0.15], struggle: [0.52, 0.12], cut: [0.95, 0.22], miss: [0.75, 0.15] };
// He has one throat: a new cry takes it over.
const THROAT = new Set(['wake', 'breath', 'light', 'heavy', 'stuck']);
const CRIES = new Set([...THROAT, 'break', 'tear', 'die']);

// ---------------------------------------------------------------- the boss piece
// Same key and same instruments as the score in music.js, heavier. Built when he
// is met, driven by score() calls, taken apart once its last chord has died.

// D3 Eb3 F3 A3 Bb3 C4 D4 Eb4 F4
const TUNE = { D: 146.83, Eb: 155.56, F: 174.61, A: 220, Bb: 233.08, C: 261.63, d: 293.66, eb: 311.13, f: 349.23 };
// pluck variants of music.js: D2 A2 D3 Eb3 F3 G3 A3 Bb3 C4 D4
const PHASES = {
  1: { beat: 60 / 56, roots: [73.42, 73.42, 77.78, 77.78, 73.42, 73.42, 65.41, 69.3] },
  2: { beat: 60 / 70, roots: [73.42, 77.78, 73.42, 65.41, 73.42, 87.31, 77.78, 55] },
  3: { beat: 60 / 60, roots: [73.42] },
};
const STABS = [[146.83, 174.61, 220], [155.56, 196, 233.08], [146.83, 174.61, 220], [130.81, 155.56, 196]];
// Phase three, one tune that keeps breaking off: [beat of eight, note, length in beats].
const LAMENT = [[0, 'd', 1.5], [1.5, 'f', 0.5], [2, 'eb', 2.5], [5, 'd', 0.7], [6, 'C', 0.5], [6.5, 'A', 2]];

function createBossPiece({ ctx, node, play, bus, send }) {
  const oscs = [], nodes = [];
  const make = (type, props, out) => { const n = node(type, props, out); nodes.push(n); return n; };
  const osc = (type, frequency, out, detune = 0) => {
    const o = make('Oscillator', { type, frequency, detune }, out);
    o.start();
    oscs.push(o);
    return o;
  };
  const out = make('Gain', { gain: 1 }, bus);
  const echo = make('Gain', { gain: 0.5 }, send);
  out.connect(echo);
  const layer = () => make('Gain', { gain: 0 }, out);
  const to = (param, value, at, tc) => param.setTargetAtTime(value, at, tc);
  const vibrato = (rate, depth, targets) => {
    const g = make('Gain', { gain: depth });
    osc('sine', rate, g);
    for (const o of targets) g.connect(o.detune);
  };

  // Low bowed tone: two strings and the octave under them.
  const low = layer();
  const lowBody = make('BiquadFilter', { type: 'lowpass', frequency: 420, Q: 2.5 }, low);
  const lowOsc = [osc('sawtooth', 73.42, lowBody, -7), osc('sawtooth', 73.42, lowBody, 8), osc('sawtooth', 146.83, make('Gain', { gain: 0.35 }, lowBody), 3)];
  vibrato(4.3, 9, lowOsc);
  // Harmonium.
  const pad = layer();
  const reed = make('BiquadFilter', { type: 'lowpass', frequency: 900, Q: 0.8 }, pad);
  const padOsc = STABS[0].flatMap((f) => [osc('square', f, make('Gain', { gain: 0.16 }, reed), -8), osc('sawtooth', f, make('Gain', { gain: 0.22 }, reed), 7)]);
  // A thin, worn fiddle for the broken tune.
  const fiddle = layer();
  const wood = make('BiquadFilter', { type: 'bandpass', frequency: 620, Q: 0.9 }, fiddle);
  const fiddleOsc = [osc('sawtooth', TUNE.d, wood, -5), osc('sawtooth', TUNE.d, wood, 9)];
  vibrato(5.4, 22, fiddleOsc);
  // The rubbing second on top of phase two.
  const tense = layer();
  const nasal = make('BiquadFilter', { type: 'bandpass', frequency: 900, Q: 1.4 }, tense);
  osc('sawtooth', 293.66, nasal, -4);
  osc('sawtooth', 311.13, nasal, 6);

  let phase = 0, wanted = 1, next = 0, step = 0, bar = 0, ended = false;

  const hit = (name, at, gain, more) => play(name, { at, gain, send: 0.4, vary: 0.02, out, ...more });
  const pluck = (variant, at, gain) => play('pluck', { variant, at, gain, send: 0.6, vary: 0.003, out });
  const drum = (at, gain, rate = 0.82) => hit('tom', at, gain, { rate });
  const bowTo = (f, at, glide) => {
    to(lowOsc[0].frequency, f, at, glide);
    to(lowOsc[1].frequency, f, at, glide);
    to(lowOsc[2].frequency, f * 2, at, glide);
  };

  // Everything sustained is set here: the phase turns only on a bar line.
  function newBar(t, at) {
    if (wanted !== phase) {
      phase = wanted;
      bar = 0;
      drum(at, 0.75, 0.7);
      hit('iron', at, 0.2, { rate: 0.7, send: 0.7 });
    }
    const { beat, roots } = PHASES[phase], len = beat * 4;
    bowTo(roots[bar % roots.length], t, 0.09);
    // The bow bites, then leans back: a gap for the blows.
    to(low.gain, [0.075, 0.07, 0.062][phase - 1], t, 0.18);
    to(low.gain, [0.035, 0.05, 0.032][phase - 1], t + len * 0.55, len * 0.15);
    to(lowBody.frequency, [400, 620, 680][phase - 1], t, 0.8);
    if (phase !== 2) to(pad.gain, phase === 1 && bar % 4 >= 2 ? 0.022 : 0, t, 0.7);
    else STABS[bar % 4].forEach((f, i) => { to(padOsc[i * 2].frequency, f, t, 0.03); to(padOsc[i * 2 + 1].frequency, f, t, 0.03); });
    to(tense.gain, phase === 2 && bar % 4 >= 2 ? 0.017 : 0, t, 0.5);
    if (phase !== 3) to(fiddle.gain, 0, t, 0.3);
    if (phase === 1 && bar % 4 === 0) hit('toll', at, 0.24, { send: 0.7 });
    if (phase === 2 && bar % 8 === 4) hit('toll', at, 0.18, { send: 0.6 });
    bar++;
  }

  // Eight steps to the bar.
  function tick(t, at) {
    if (step === 0) newBar(t, at);
    const half = PHASES[phase].beat / 2, b = bar - 1;
    if (phase === 1) {
      // A slow walk: one heavy foot, one lighter, and air around them.
      if (step === 0) { drum(at, 0.62, 0.76); pluck(0, at, 0.3); }
      if (step === 4) drum(at, 0.4, 0.92);
      if (step === 7 && b % 2) drum(at, 0.2, 0.92);
      if (step === 5 && b % 2) hit('links', at, 0.17, { near: 0.65 });
      // A question left unanswered, every fourth bar.
      const n = { 2: 6, 3: 4, 4: 3, 6: 2 }[step];
      if (b % 4 === 2 && n !== undefined) pluck(step === 2 && b % 8 === 6 ? 9 : n, at, 0.22);
    } else if (phase === 2) {
      // Three, three and two: it leans forward and never sits.
      const accent = b % 4 === 3 ? [0, 2, 5, 6, 7] : [0, 3, 6];
      if (accent.includes(step)) {
        drum(at, step === 0 ? 0.68 : 0.5, step === 0 ? 0.76 : 0.95);
        to(pad.gain, 0.058, t, 0.02);
        to(pad.gain, 0.012, t + half * 0.9, 0.16);
      } else if (step % 2 === 0 || Math.random() < 0.35) drum(at, 0.14, 1.18);
      if (step === 4) hit('links', at, 0.2, { near: 0.7 });
      pluck([0, 0, 3, 0, 0, 1, 3, 2][step], at, accent.includes(step) ? 0.26 : 0.13);
    } else {
      // A heart under the floor, and what is left of a tune.
      if (step === 0) drum(at, 0.68, 0.72);
      if (step === 1) drum(at, 0.4, 0.72);
      if (step === 4 && b % 4 === 3) drum(at, 0.5, 0.9);
      const at8 = (b % 4) * 8 + step;
      // Four bars: the tune over two, then silence, then a shorter try.
      for (const [beat, name, length] of LAMENT) {
        const slot = Math.round(beat * 2);
        const second = at8 >= 16 && at8 - 16 === slot && beat < 3;
        if (at8 !== slot && !second) continue;
        const f = TUNE[name] * (second && beat === 2 ? 0.944 : 1);
        for (const o of fiddleOsc) to(o.frequency, f, t, 0.035);
        to(fiddle.gain, 0.072 * rand(0.8, 1.1), t, 0.09);
        to(fiddle.gain, 0, t + length * half * 2 * 0.8, 0.14);
      }
    }
    step = (step + 1) % 8;
  }

  return {
    run(asked) {
      if (ended) return;
      wanted = PHASES[asked] ? asked : wanted;
      const now = ctx.currentTime;
      if (!next) {
        // He is here.
        drum(0, 0.7, 0.68);
        hit('iron', 0, 0.26, { rate: 0.6, send: 0.7 });
        pluck(0, 0, 0.3);
        next = now + 0.9;
      }
      if (next < now - 0.5) { next = now + 0.05; step = 0; }
      while (next < now + 0.3) {
        tick(next, Math.max(0, next - now));
        next += PHASES[phase || wanted].beat / 2;
      }
    },
    // The last chord: D minor, struck once and left to die. `quick` when something else needs the room.
    end(quick) {
      if (ended) return;
      ended = true;
      const now = ctx.currentTime;
      for (const g of [low, pad, fiddle, tense]) g.gain.cancelScheduledValues(now);
      for (const g of [fiddle, tense]) to(g.gain, 0, now, 0.15);
      let life = 2.5;
      if (quick) {
        to(out.gain, 0, now, 0.35);
      } else {
        life = 11;
        bowTo(73.42, now, 0.15);
        STABS[0].forEach((f, i) => { to(padOsc[i * 2].frequency, f, now, 0.05); to(padOsc[i * 2 + 1].frequency, f, now, 0.05); });
        to(low.gain, 0.07, now, 0.1);
        to(pad.gain, 0.05, now, 0.25);
        for (const g of [low, pad]) g.gain.setTargetAtTime(0, now + 2, 1.7);
        drum(0, 0.7, 0.68);
        hit('toll', 0, 0.22, { send: 0.8 });
        hit('last', 0.05, 0.3, { send: 0.8, vary: 0 });
        pluck(0, 0.02, 0.26);
        pluck(6, 0.09, 0.18);
      }
      // A silent source as a timer on the audio clock: it survives a hidden tab.
      const timer = make('ConstantSource', { offset: 0 }, out);
      timer.onended = () => {
        for (const o of oscs) o.stop();
        for (const n of nodes) n.disconnect();
      };
      timer.start();
      timer.stop(now + life);
    },
  };
}

const RECIPES = { ...SOUNDS, ...INSTRUMENTS, ...HIS };
// Long sounds of quiet moments, and all of the Hangman's: rendered on first use, not at load.
const ON_DEMAND = new Set(['bell', 'moan', 'grave', 'forge', 'neigh', ...Object.keys(HIS)]);

// Seamless noise loop for the wind.
function noiseLoop(dur) {
  const fade = SR / 4, x = noise(dur + 0.25), out = x.slice(0, x.length - fade);
  for (let i = 0; i < fade; i++) out[i] = x[i] * Math.sqrt(i / fade) + x[out.length + i] * Math.sqrt(1 - i / fade);
  return out;
}

// Dark reverb impulse: decaying noise that loses its highs over time.
function impulse(rate) {
  const x = new Float32Array(Math.floor(2.2 * rate));
  let low = 0;
  for (let i = 0; i < x.length; i++) {
    const p = i / x.length;
    low += (0.5 - 0.42 * p) * (Math.random() * 2 - 1 - low);
    x[i] = low * (1 - p) ** 3 * Math.min(1, i / (0.012 * rate));
  }
  return x;
}

// Transparent below 0.78, then bends so that nothing ever passes -1 dBFS.
function ceiling() {
  return Float32Array.from({ length: 2049 }, (_, i) => {
    const x = i / 1024 - 1, a = Math.abs(x);
    return a < 0.78 ? x : Math.sign(x) * (0.78 + 0.11 * Math.tanh((a - 0.78) / 0.11));
  });
}

export function createAudio() {
  let ctx = null, master, world, dry, wet, music, score = null, amb = null, strain = null, volume = 0.8;
  let scored = -10, nextHeart = 0, charged = -1, full = false;
  const bank = new Map(), voices = [], targets = new WeakMap(), last = new Map(), marked = new Map();
  // The boss piece and what it silences: the everyday score gets a bus of its own.
  let calm, calmSend, piece = null, held = false, holdUntil = 0, piecePhase = 1, primed = false, cry = null;

  const node = (type, props = {}, out) => {
    const n = ctx[`create${type}`]();
    for (const [k, v] of Object.entries(props)) {
      if (n[k] && n[k].setValueAtTime) n[k].value = v;
      else n[k] = v;
    }
    if (out) n.connect(out);
    return n;
  };
  const toBuffer = (data, rate = SR) => {
    const b = ctx.createBuffer(1, data.length, rate);
    b.getChannelData(0).set(data);
    return b;
  };
  const buffer = (name, i) => {
    const key = `${name}#${i}`;
    if (!bank.has(key)) bank.set(key, toBuffer(RECIPES[name][1](i)));
    return bank.get(key);
  };
  // Smoothed parameter change, skipped while the target has not really moved.
  const ease = (param, value, tc = 0.3) => {
    const before = targets.get(param);
    if (before !== undefined && Math.abs(value - before) <= Math.abs(before) * 0.02 + 1e-4) return;
    targets.set(param, value);
    param.setTargetAtTime(value, ctx.currentTime, tc);
  };
  // Follow a value that is sent every frame, and fall back to `rest` once the calls stop.
  const follow = (param, value, rest, after, rise, fall) => {
    const now = ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(value, now, rise);
    param.setTargetAtTime(rest, now + after, fall);
  };

  const running = () => ctx !== null && ctx.state === 'running';

  // Never the same variant twice in a row.
  function choose(name) {
    const count = RECIPES[name][0], before = last.get(name);
    let i = Math.floor(Math.random() * (before === undefined ? count : count - 1));
    if (before !== undefined && i >= before && count > 1) i++;
    last.set(name, i);
    return i;
  }

  function play(name, { gain = 0.5, rate = 1, near = 1, pan = 0, send: room = 0.12, at = 0, variant, vary = 0.06, out = dry } = {}) {
    if (!running()) return;
    const close = clamp(near, 1);
    const level = gain * (0.1 + 0.9 * close ** 1.5) * rand(1 - vary * 2, 1 + vary);
    if (voices.length >= MAX_VOICES) {
      let quietest = voices[0];
      for (const v of voices) if (v.level < quietest.level) quietest = v;
      if (quietest.level >= level) return;
      voices.splice(voices.indexOf(quietest), 1);
      quietest.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.008);
      quietest.src.stop(ctx.currentTime + 0.05);
    }
    const src = node('BufferSource', { buffer: buffer(name, variant ?? choose(name)), playbackRate: rate * rand(1 - vary, 1 + vary) });
    const tone = node('BiquadFilter', { type: 'lowpass', frequency: (600 + 13000 * close * close) * rand(0.85, 1.15), Q: 0.5 });
    const side = node('StereoPanner', { pan: Math.max(-1, Math.min(1, pan || 0)) });
    const g = node('Gain', { gain: level }, out);
    const s = node('Gain', { gain: Math.min(1, room + (1 - close) * 0.45) }, wet);
    src.connect(tone);
    tone.connect(side);
    side.connect(g);
    g.connect(s);
    const voice = { src, gain: g, level };
    voices.push(voice);
    src.onended = () => {
      for (const n of [src, tone, side, g, s]) n.disconnect();
      const k = voices.indexOf(voice);
      if (k >= 0) voices.splice(k, 1);
    };
    src.start(ctx.currentTime + at);
    return voice;
  }

  // The Hangman's sounds are rendered when he is first heard of, one per slice.
  function prime() {
    if (primed || !running()) return;
    primed = true;
    const jobs = Object.entries(HIS).flatMap(([name, [count]]) => Array.from({ length: count }, (_, i) => () => buffer(name, i)));
    const work = () => {
      try { jobs.shift()(); } catch (e) { console.warn('audio render', e); }
      if (jobs.length) setTimeout(work, 30);
    };
    setTimeout(work, 30);
  }

  // Which music plays: the boss piece over a silenced score, or the score alone.
  function direct(state = {}) {
    const now = ctx.currentTime;
    if (state.state === 'boss') {
      prime();
      if (!piece) {
        piece = createBossPiece({ ctx, node, play, bus: music, send: wet });
        // Park the score in a quiet mood; whatever it tries to strike meanwhile is swallowed.
        held = true;
        score.score({ state: 'ride' });
        calm.gain.setTargetAtTime(0, now, 0.35);
        calmSend.gain.setTargetAtTime(0, now, 0.35);
      }
      piecePhase = Math.round(state.phase) || piecePhase;
      piece.run(piecePhase);
      return;
    }
    if (piece) {
      // Death of the hero or a new fight cannot wait; otherwise the last chord rings.
      const urgent = state.state === 'dead' || state.state === 'fight';
      piece.end(state.state === 'dead');
      piece = null;
      piecePhase = 1;
      holdUntil = urgent ? now : now + 8;
    }
    if (held) {
      if (now < holdUntil && state.state !== 'dead' && state.state !== 'fight') return;
      held = false;
      calm.gain.setTargetAtTime(1, now, 0.2);
      calmSend.gain.setTargetAtTime(1, now, 0.2);
    }
    score.score(state);
  }

  function buildAmbience() {
    const loop = toBuffer(noiseLoop(4));
    const layer = (freq, q, rate) => {
      const gain = node('Gain', { gain: 0 }, dry);
      const band = node('BiquadFilter', { type: 'bandpass', frequency: freq, Q: q }, gain);
      node('BufferSource', { buffer: loop, loop: true, playbackRate: rate }, band).start(0, rand(0, 3));
      return { gain, band };
    };
    amb = {
      low: layer(260, 0.8, 0.7), high: layer(750, 2.5, 1.13), rush: layer(900, 0.6, 1.4),
      gust: 0, gustA: 0.5, gustB: 0.5, event: rand(8, 20),
    };
  }

  function ambience(dt, { night, speed = 0, riding, danger }) {
    const n = clamp(night), d = clamp(danger), a = amb;
    a.gust -= dt;
    if (a.gust <= 0) {
      a.gust = rand(1.5, 5);
      a.gustA = rand(0.25, 1);
      a.gustB = Math.random() ** 2;
    }
    const wind = 0.6 + 0.5 * n, pitch = 1 - 0.3 * n;
    ease(a.low.gain.gain, 0.16 * wind * a.gustA, 1.2);
    ease(a.low.band.frequency, (180 + 220 * a.gustA) * pitch, 1.5);
    ease(a.high.gain.gain, 0.07 * wind * a.gustB, 0.9);
    ease(a.high.band.frequency, (550 + 500 * a.gustB) * pitch, 1.2);
    const air = riding ? clamp((speed - 2) / 12) : 0;
    ease(a.rush.gain.gain, 0.15 * air ** 1.5, 0.35);
    ease(a.rush.band.frequency, 480 + 540 * air, 0.35);

    a.event -= dt;
    if (a.event <= 0) {
      const dark = n > 0.5;
      a.event = dark ? rand(10, 26) : rand(35, 90);
      const name = !dark ? 'crow' : Math.random() < 0.5 ? 'moan' : 'cricket';
      play(name, { gain: 0.22 * (1 - 0.6 * d), near: rand(0.2, 0.45), pan: rand(-0.7, 0.7), send: 0.6 });
    }
  }

  function build() {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    // Limiter, then a soft ceiling for whatever its attack lets through.
    const clip = node('WaveShaper', { curve: ceiling() }, ctx.destination);
    const limiter = node('DynamicsCompressor', { threshold: -9, knee: 4, ratio: 20, attack: 0.002, release: 0.2 }, clip);
    master = node('Gain', { gain: volume }, node('Gain', { gain: 0.75 }, limiter));
    // Everything outside the hero's own body goes through `world`, which closes when he is nearly dead.
    world = node('BiquadFilter', { type: 'lowpass', frequency: OPEN, Q: 0.5 }, master);
    dry = node('Gain', {}, world);
    const room = node('Convolver', {}, node('Gain', { gain: 0.8 }, world));
    wet = node('Gain', {}, room);
    music = node('Gain', { gain: MUSIC_LEVEL }, world);
    buildAmbience();
    calm = node('Gain', {}, music);
    calmSend = node('Gain', {}, wet);
    score = createScore({ ctx, node, bus: calm, send: calmSend, play: (name, options) => { if (!held) play(name, { ...options, out: calm }); } });

    // Render the rest in small slices so a phone never stalls: what a fight needs first.
    const jobs = [() => {
      const rate = ctx.sampleRate, ir = ctx.createBuffer(2, Math.floor(2.2 * rate), rate);
      for (let c = 0; c < 2; c++) ir.getChannelData(c).set(impulse(rate));
      room.buffer = ir;
    }, () => {
      const gain = node('Gain', { gain: 0 }, dry);
      const band = node('BiquadFilter', { type: 'bandpass', frequency: 600, Q: 0.8 }, gain);
      const src = node('BufferSource', { buffer: buffer('strain', 0), loop: true }, band);
      src.start();
      strain = { gain: gain.gain, rate: src.playbackRate, tone: band.frequency };
    }];
    const urgent = (name) => (name.includes('.') ? 0 : 1);
    for (const [name, [count]] of Object.entries(RECIPES).sort((a, b) => urgent(a[0]) - urgent(b[0]))) {
      if (ON_DEMAND.has(name)) continue;
      for (let i = 0; i < count; i++) jobs.push(() => buffer(name, i));
    }
    let next = 0;
    const work = () => {
      const until = performance.now() + 6;
      do {
        try { jobs[next++](); } catch (e) { console.warn('audio render', e); }
      } while (next < jobs.length && performance.now() < until);
      if (next < jobs.length) setTimeout(work, 8);
    };
    setTimeout(work, 0);

    globalThis.document?.addEventListener('visibilitychange', () => {
      (document.hidden ? ctx.suspend() : ctx.resume())?.catch(() => {});
    });
  }

  const api = {
    unlock() {
      if (!ctx) build();
      if (!ctx) return;
      if (ctx.state !== 'running') ctx.resume()?.catch(() => {});
      // Older iOS only opens the output once something is started inside a gesture.
      const src = node('BufferSource', { buffer: ctx.createBuffer(1, 1, ctx.sampleRate) }, ctx.destination);
      src.onended = () => src.disconnect();
      src.start();
    },
    setVolume(v) {
      volume = clamp(v);
      if (ctx) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.05);
    },
    update(dt, state = {}) {
      if (!running() || !amb) return;
      ambience(dt > 0 ? Math.min(dt, 0.25) : 0, state);
      // Until the game calls score() itself, derive the mood from what it tells here.
      if (ctx.currentTime - scored > 1) {
        const danger = clamp(state.danger);
        // Once the boss piece has started only score() may end it.
        direct(piece ? { state: 'boss' } : { state: danger > 0.05 ? 'fight' : state.riding ? 'ride' : 'lurk', tension: danger, night: clamp(state.night) });
      }
    },
    score(state) {
      if (!running() || !score) return;
      scored = ctx.currentTime;
      direct(state);
    },

    // ---- the Hangman
    boss(what, { near, pan, power } = {}) {
      if (!running() || !Object.hasOwn(BOSS_MIX, what)) return;
      prime();
      const [gain, send, vary] = BOSS_MIX[what], p = clamp(power, 0.7);
      if (CRIES.has(what) && cry) {
        cry.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
        cry = null;
      }
      const voice = play(`boss.${what}`, { near, pan, gain: gain * (0.72 + 0.4 * p), rate: 1.07 - 0.1 * p, send, vary });
      if (THROAT.has(what)) cry = voice;
    },
    noose(what, { near, pan } = {}) {
      if (!running() || !Object.hasOwn(NOOSE_MIX, what)) return;
      prime();
      const [gain, send] = NOOSE_MIX[what];
      play(`noose.${what}`, { near, pan, gain, send });
    },
    knell({ near } = {}) {
      if (!running()) return;
      prime();
      play('knell', { near: near ?? 0.85, gain: 0.8, vary: 0.006, send: 0.75 });
    },

    // ---- the hero and his horse
    hoof({ near, pan, hard, paw, accent = 1 } = {}) {
      const h = clamp(hard, .5);
      play(paw ? 'paw' : 'hoof', {
        near, pan, gain: (paw ? .14 + .09 * h : .17 + .13 * h) * accent,
        rate: .95 + .065 * h, vary: .05, send: .055,
      });
    },
    step({ near, pan } = {}) { play('step', { near, pan, gain: 0.2, send: 0.06 }); },
    roll({ near, pan } = {}) { play('roll', { near, pan, gain: 0.4 }); },
    cloth({ near, pan } = {}) { play('cloth', { near, pan, gain: 0.18, send: 0.05 }); },
    whistle({ near, pan } = {}) { play('whistle', { near, pan, gain: 0.35, vary: 0.02, send: 0.55 }); },
    neigh({ near, pan } = {}) { play('neigh', { near, pan, gain: 0.38, send: 0.3 }); },
    snort({ near, pan } = {}) { play('snort', { near, pan, gain: 0.28 }); },
    saddle({ near, pan } = {}) { play('saddle', { near, pan, gain: 0.3 }); },
    hurt({ near, pan, heavy } = {}) {
      const h = clamp(heavy, 0.5);
      play('hurt', { near, pan, gain: 0.4 + 0.35 * h, rate: 1.08 - 0.18 * h });
    },
    down({ near, pan } = {}) { play('down', { near, pan, gain: 0.75, vary: 0.03, send: 0.3 }); },
    breath() { play('breath', { gain: 0.34, send: 0.05 }); },
    sharp() { play('sharp', { gain: 0.4, vary: 0.004, send: 0.5 }); },
    heal({ near, pan } = {}) { play('heal', { near, pan, gain: 0.34, send: 0.08 }); },
    heart(k) {
      const h = clamp(k);
      if (!running() || h < 0.05) return;
      follow(world.frequency, OPEN * (900 / OPEN) ** h, OPEN, 0.4, 0.15, 0.4);
      const now = ctx.currentTime;
      if (now < nextHeart - 0.05) return;
      nextHeart = now + 1.15 - 0.55 * h;
      // Inside the chest: not muffled with the world.
      play('heart', { gain: 0.25 + 0.55 * h, send: 0, vary: 0.02, out: master });
    },

    // ---- blades
    swing({ type, heavy, near, pan } = {}) {
      const name = Object.hasOwn(WEIGHT, type) ? type : 'sabre', w = WEIGHT[name], h = clamp(heavy);
      play(name, { near, pan, gain: w.swing * (1 + 0.45 * h), rate: 1.04 - 0.16 * h });
    },
    charge(k) {
      const h = clamp(k);
      if (!running() || !strain) return;
      const now = ctx.currentTime;
      if (now - charged > 0.08) full = false;
      charged = now;
      follow(strain.gain, h > 0 ? 0.05 + 0.3 * h * h : 0, 0, 0.08, 0.03, 0.012);
      follow(strain.rate, 0.65 + 0.85 * h, 0.65, 0.3, 0.03, 0.05);
      follow(strain.tone, 420 + 900 * h, 420, 0.3, 0.03, 0.05);
      if (h >= 1 && !full) play('click', { gain: 0.42, vary: 0.02, send: 0.05 });
      full = h >= 1;
    },
    hit({ type, heavy, on = 'flesh', kill, wet: blood, near, pan } = {}) {
      const w = WEIGHT[type] ?? WEIGHT.sabre, h = clamp(heavy), name = Object.hasOwn(IMPACT_GAIN, on) ? on : 'flesh';
      const rate = w.rate * (1 - 0.12 * h) * (kill ? 0.86 : 1), gain = w.hit * IMPACT_GAIN[name] * (1 + 0.3 * h);
      play(name, { near, pan, gain, rate, vary: 0.1 });
      if (h > 0.5 && name !== 'wood') play('crack', { near, pan, gain: gain * 0.55, rate: rand(0.85, 1.1), at: 0.008, vary: 0.1 });
      if (kill) play('gore', { near, pan, gain: gain * 0.85, rate: 0.7 + 0.3 * w.rate, at: 0.02, send: 0.25, vary: 0.09 });
      const wetness = name === 'flesh' ? clamp(blood, 0.45 + 0.4 * h) : 0;
      if (wetness > 0) play('wet', { near, pan, gain: 0.35 * wetness, rate: 1.15 - 0.3 * h, at: 0.012, vary: 0.12 });
    },

    // ---- guns
    shot({ type, kind, aimed, drawn, near, pan } = {}) {
      const name = [type, kind].find((k) => Object.hasOwn(SHOTS, k)) ?? 'revolver';
      play(name, { near, pan, gain: SHOTS[name] * (aimed ? 1.15 : 1), rate: aimed ? 0.93 : 1, vary: 0.04, send: 0.35 });
      // An aimed shot hits the chest harder; a shot fresh out of the holster whips.
      if (aimed) play('slam', { near, pan, gain: 0.22, rate: 1.5 });
      if (drawn) play('draw', { near, pan, gain: 0.2, rate: 1.35 });
    },
    load({ near, pan } = {}) { play('load', { near, pan, gain: 0.3 }); },
    empty({ near, pan } = {}) { play('empty', { near, pan, gain: 0.3 }); },
    draw({ near, pan } = {}) { play('draw', { near, pan, gain: 0.3 }); },
    sheathe({ near, pan } = {}) { play('sheathe', { near, pan, gain: 0.26 }); },
    steady() { play('steady', { gain: 0.18, vary: 0.02, send: 0.03 }); },
    ricochet({ near, pan } = {}) { play('ricochet', { near, pan, gain: 0.4, vary: 0.1, send: 0.35 }); },
    thud({ near, pan } = {}) { play('thud', { near, pan, gain: 0.45, vary: 0.1 }); },
    whizz({ near, pan } = {}) { play('whizz', { near, pan, gain: 0.5, vary: 0.1 }); },

    // ---- enemies and the world
    foe(kind, what, { near, pan, variant } = {}) {
      const name = `${kind}.${what}`;
      if (!Object.hasOwn(SOUNDS, name)) return;
      // `variant` tells individuals apart: its own take and its own pitch.
      const v = variant === undefined ? undefined : Math.abs(Math.trunc(variant)) || 0;
      play(name, {
        near, pan, gain: FOE_GAIN[what] * FOE_SIZE[kind],
        variant: v === undefined ? undefined : v % SOUNDS[name][0],
        rate: v === undefined ? 1 : 1 + ((v % 5) - 2) * 0.035,
        vary: 0.035, send: kind === 'brute' ? 0.25 : 0.12,
      });
    },
    reaction(kind, { near, pan } = {}) {
      if (Object.hasOwn(REACTION_GAIN, kind)) play(kind, { near, pan, gain: REACTION_GAIN[kind], send: 0.25 });
    },
    mark(element, { near, pan } = {}) {
      if (!running() || !Object.hasOwn(MARK_GAIN, element) || ctx.currentTime - (marked.get(element) ?? -1) < 0.15) return;
      marked.set(element, ctx.currentTime);
      play(element, { near, pan, gain: MARK_GAIN[element], vary: 0.12, send: 0.05 });
    },
    slam({ near, pan, power } = {}) {
      const p = clamp(power, 0.7);
      play('slam', { near, pan, gain: 0.55 + 0.65 * p, rate: 1.2 - 0.3 * p, send: 0.3 });
    },
    heavyStep({ near, pan } = {}) { play('heavyStep', { near, pan, gain: 0.85, send: 0.25 }); },
    chain({ near, pan } = {}) { play('chain', { near, pan, gain: 0.35, send: 0.2 }); },
    rope({ near, pan } = {}) { play('rope', { near, pan, gain: 0.35 }); },
    crow({ near, pan } = {}) { play('crow', { near: near ?? rand(0.25, 0.4), pan: pan ?? rand(-0.6, 0.6), gain: 0.35, send: 0.6 }); },
    bell({ near, pan } = {}) { play('bell', { near: near ?? 0.75, pan, gain: 0.5, vary: 0.008, send: 0.8 }); },
    coin({ near, pan } = {}) { play('coin', { near, pan, gain: 0.24 }); },
    pickup({ near, pan } = {}) { play('pickup', { near, pan, gain: 0.28 }); },
    grave({ near, pan } = {}) { play('grave', { near, pan, gain: 0.55, send: 0.25 }); },
    forge({ near, pan } = {}) { play('forge', { near, pan, gain: 0.45, vary: 0.02, send: 0.3 }); },
  };

  // Sound must never break the game: any failure just stays silent.
  return Object.fromEntries(Object.entries(api).map(([name, fn]) => [name, (...args) => {
    try { fn(...args); } catch (e) { console.warn(`audio.${name}`, e); }
  }]));
}
