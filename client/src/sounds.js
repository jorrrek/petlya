// Recipes of every one-shot, rendered in plain JavaScript into mono sample arrays.
// A recipe table is { name: [variants, render(variant)] }.

export const SR = 24000;     // sample rate of the generated buffers: enough for a dark mix, quick to render
const TAU = Math.PI * 2;

export const rand = (a, b) => a + Math.random() * (b - a);

// ---------------------------------------------------------------- sample kit

export const samples = (dur) => new Float32Array(Math.ceil(dur * SR));
// White noise is cut from one prepared reel: far cheaper than a random call per sample.
const REEL = Float32Array.from({ length: 1 << 17 }, () => Math.random() * 2 - 1);
export function noise(dur) {
  const out = samples(dur);
  for (let i = 0; i < out.length; ) {
    const from = Math.floor(Math.random() * (REEL.length - 4096)), n = Math.min(REEL.length - from, out.length - i);
    out.set(REEL.subarray(from, from + n), i);
    i += n;
  }
  return out;
}
const decay = (t, attack, tau) => (t < attack ? t / attack : Math.exp(-(t - attack) / tau));
// The same envelope in place, by multiplication instead of an exp per sample.
function fade(x, attack, tau) {
  const a = Math.min(x.length, Math.floor(attack * SR)), k = Math.exp(-1 / (tau * SR));
  for (let i = 0; i < a; i++) x[i] *= i / a;
  for (let i = a, g = 1; i < x.length; i++, g *= k) x[i] *= g;
  return x;
}
// Attack, hold, release inside a fixed duration.
const hold = (t, dur, attack, release) => Math.max(0, Math.min(1, t / attack, (dur - t) / release));
export function shape(x, fn) {
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = x[i] * fn(i / SR);
  return out;
}
// How long a decaying sound stays audible.
const audible = (dur, attack, tau) => Math.min(dur, attack + tau * 7);
function drive(x, k) {
  for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * k);
  return x;
}

export function mix(out, x, at = 0, gain = 1) {
  const o = Math.floor(at * SR);
  for (let i = 0, n = Math.min(x.length, out.length - o); i < n; i++) out[i + o] += x[i] * gain;
  return out;
}

// RBJ biquad, in place. `freq` may be a function of time (sweeps).
export function filter(x, type, freq, q = 0.707) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  const sweep = typeof freq === 'function', step = sweep ? 64 : x.length;
  for (let from = 0; from < x.length; from += step) {
    const w = TAU * (sweep ? freq(from / SR) : freq) / SR;
    const c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al, a1 = -2 * c / a0, a2 = (1 - al) / a0;
    const b0 = (type === 'lp' ? (1 - c) / 2 : type === 'hp' ? (1 + c) / 2 : al) / a0;
    const b1 = type === 'lp' ? b0 * 2 : type === 'hp' ? -b0 * 2 : 0, b2 = type === 'bp' ? -b0 : b0;
    for (let i = from, end = Math.min(x.length, from + step); i < end; i++) {
      const v = x[i], y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = v; y2 = y1; y1 = y;
      x[i] = y;
    }
  }
  return x;
}

// Filtered noise with a percussive envelope.
export const burst = (dur, type, freq, q, attack, tau) =>
  fade(filter(noise(audible(dur, attack, tau)), type, freq, q), attack, tau);

// Sine dropping from f0 to f1: the weight of every impact.
export function thump(dur, f0, f1, tau, attack = 0.003) {
  const out = samples(audible(dur, attack, tau));
  const k = Math.exp(-1 / (tau * 0.4 * SR));
  for (let i = 0, ph = 0, drop = f0 - f1; i < out.length; i++, drop *= k) {
    ph += TAU * (f1 + drop) / SR;
    out[i] = Math.sin(ph);
  }
  return fade(out, attack, tau);
}

// Decaying sine added into `out` (rotating phasor, cheap): metal, wood and bells.
export function ring(out, at, freq, amp, tau) {
  const w = TAU * freq / SR, k = Math.exp(-1 / (tau * SR));
  const c = Math.cos(w) * k, s = Math.sin(w) * k;
  let re = amp, im = 0;
  for (let i = Math.floor(at * SR), end = Math.min(out.length, i + Math.ceil(tau * 7 * SR)); i < end; i++) {
    out[i] += im;
    const r = re * c - im * s;
    im = re * s + im * c;
    re = r;
  }
  return out;
}

export function clink(out, at, base, amp, tau) {
  for (const r of [1, 1.59, 2.33, 3.41]) ring(out, at, base * r * rand(0.97, 1.03), amp / r, tau / r);
  return mix(out, burst(0.02, 'hp', 2500, 0.7, 0.0005, 0.003), at, amp);
}

// A knock on a board: a few short, inharmonic modes.
function knock(out, at, base, amp, tau) {
  for (const [r, a] of [[1, 1], [2.45, 0.6], [4.1, 0.35], [6.7, 0.18]]) ring(out, at, base * r * rand(0.95, 1.05), amp * a, tau / Math.sqrt(r));
  return mix(out, burst(0.03, 'bp', base * 8, 1, 0.0005, 0.004), at, amp * 1.5);
}

// Short grains scattered over a span: splinters, earth, debris, fire.
function grains(out, from, to, count, lo, hi, amp, tau = 0.003) {
  for (let k = 0; k < count; k++) {
    const p = Math.random();
    mix(out, burst(tau * 6, 'bp', rand(lo, hi), 2, 0.0005, tau), from + (to - from) * p * p, amp * rand(0.3, 1) * (1 - p * 0.7));
  }
  return out;
}

// Slow random wobble between lo and 1, for air that is never steady.
function flutter(rate, lo) {
  let a = 1, b = 1, k = 0;
  return (t) => {
    while (t * rate >= k) { a = b; b = rand(lo, 1); k++; }
    return a + (b - a) * (t * rate - k + 1);
  };
}

// A buzzing throat: saw wave with pitch contour, used for voices before formants.
export function throat(dur, pitch, rough = 0) {
  const out = samples(dur);
  let ph = 0, step = 0;
  for (let i = 0; i < out.length; i++) {
    if (i % 80 === 0) step = pitch(i / SR) * (1 + rand(-rough, rough)) / SR;
    ph = (ph + step) % 1;
    out[i] = ph * 2 - 1;
  }
  return out;
}
// Parallel band-passes, the three resonances of a mouth.
export function formants(src, bands) {
  const out = new Float32Array(src.length);
  for (const [f, q, g] of bands) mix(out, filter(src.slice(), 'bp', f, q), 0, g);
  return out;
}

// Stick-slip friction: irregular pulses through a resonance (leather, rope, wood).
export function creak(dur, rate, freq, flat = false) {
  const x = samples(dur);
  for (let t = 0; t < dur - 0.02; t += rand(0.6, 1.4) / rate) x[Math.floor(t * SR)] = rand(0.4, 1) * (flat ? 1 : Math.sin(Math.PI * t / dur));
  return filter(x, 'bp', freq, 6);
}

// Remove clicks at both ends and set the peak.
export function finish(x, peak = 0.9) {
  const a = 24, b = Math.min(1600, x.length >> 2);
  for (let i = 0; i < a; i++) x[i] *= i / a;
  for (let i = 0; i < b; i++) x[x.length - 1 - i] *= i / b;
  let max = 1e-9;
  for (const v of x) max = Math.max(max, Math.abs(v));
  for (let i = 0; i < x.length; i++) x[i] *= peak / max;
  return x;
}

// ---------------------------------------------------------------- blades

// The air a blade pushes aside: the heavier the blade, the lower, longer and later it peaks.
const BLADE_AIR = {
  knife: { dur: 0.15, peak: 0.05, lo: 2400, hi: 6200, q: 2.6, low: 0 },
  sabre: { dur: 0.3, peak: 0.11, lo: 900, hi: 2900, q: 2.8, low: 0.25, sing: 3150 },
  axe: { dur: 0.46, peak: 0.19, lo: 280, hi: 1000, q: 2, low: 0.9, chop: 17 },
  greatsword: { dur: 0.72, peak: 0.3, lo: 120, hi: 560, q: 1.7, low: 1.6, chop: 11, sing: 1150 },
};

function blade({ dur, peak, lo, hi, q, low, sing, chop }) {
  const k = rand(0.86, 1.16), late = rand(0.85, 1.2) * peak;
  const arc = (t) => (t < late ? (t / late) ** 2 : Math.max(0, 1 - (t - late) / (dur - late)) ** 2.2);
  const out = filter(noise(dur), 'bp', (t) => k * (lo + (hi - lo) * arc(t)), q);
  mix(out, filter(noise(dur), 'lp', lo * 0.7), 0, low);
  const air = shape(out, (t) => arc(t) * (chop ? 0.75 + 0.25 * Math.sin(TAU * chop * t) : 1));
  if (sing) {
    const steel = ring(samples(dur), late * 0.6, sing * rand(0.94, 1.06), 1, dur * 0.22);
    mix(air, shape(steel, (t) => hold(t, dur, late, dur * 0.3)), 0, 0.05);
  }
  return finish(air, 0.85);
}

// ---------------------------------------------------------------- impacts

const IMPACTS = {
  flesh(out) {
    mix(out, thump(0.45, rand(130, 175), 46, 0.085, 0.001), 0, 1.3);
    mix(out, burst(0.3, 'bp', (t) => rand(900, 1300) * Math.exp(-t / 0.12) + 250, 1.4, 0.002, 0.05), 0.004, 2.4);
    mix(out, burst(0.03, 'hp', 2400, 0.7, 0.0005, 0.004), 0, 0.8);
    for (let k = 0; k < 5; k++) mix(out, thump(0.04, rand(260, 620), 130, 0.008), rand(0.02, 0.17), rand(0.05, 0.16));
  },
  bone(out) {
    mix(out, thump(0.3, rand(170, 210), 70, 0.05, 0.001), 0, 0.9);
    knock(out, 0, rand(380, 520), 0.55, 0.022);
    mix(out, burst(0.03, 'hp', 1800, 0.7, 0.0003, 0.005), 0, 1.5);
    grains(out, 0.008, 0.12, 9, 1500, 4200, 1.4);
  },
  hide(out) {
    mix(out, thump(0.4, rand(100, 120), 40, 0.09, 0.002), 0, 1.4);
    mix(out, burst(0.25, 'lp', rand(500, 700), 0.8, 0.003, 0.045), 0, 2.4);
    mix(out, burst(0.06, 'bp', rand(1100, 1500), 2.5, 0.001, 0.012), 0, 1.1);
    mix(out, creak(0.14, 110, rand(600, 800)), 0.02, 2);
  },
  wood(out) {
    mix(out, thump(0.2, 140, 75, 0.035, 0.001), 0, 0.8);
    knock(out, 0, rand(190, 250), 0.8, 0.06);
    grains(out, 0.012, 0.16, 8, 1200, 3600, 0.9);
  },
};

const impact = (name) => () => {
  const out = samples(0.45);
  IMPACTS[name](out);
  return finish(drive(out, 1.7), 0.95);
};

// The extra of a heavy blow: something inside gives way.
function crack() {
  const out = samples(0.3);
  for (const [at, g] of [[0, 1], [rand(0.012, 0.022), 0.7], [rand(0.03, 0.055), 0.4]]) {
    knock(out, at, rand(600, 950), 0.35 * g, 0.014);
    mix(out, burst(0.02, 'bp', rand(1700, 3000), 1.5, 0.0003, 0.004), at, 2.4 * g);
  }
  grains(out, 0.02, 0.2, 10, 900, 3000, 0.7);
  return finish(drive(out, 2), 0.9);
}

// The blow that ends it: longer and lower.
function gore() {
  const out = samples(1.1);
  mix(out, thump(1.1, rand(85, 100), 30, 0.24, 0.006), 0, 1.5);
  mix(out, burst(0.9, 'lp', (t) => 900 * Math.exp(-t / 0.2) + 120, 1, 0.012, 0.17), 0, 2);
  mix(out, burst(0.5, 'bp', (t) => 800 - 900 * t, 3, 0.03, 0.12), 0.05, 1.4);
  for (let k = 0; k < 8; k++) mix(out, thump(0.05, rand(200, 480), 90, 0.01), rand(0.1, 0.6), rand(0.04, 0.14));
  return finish(drive(out, 1.5), 0.95);
}

// ---------------------------------------------------------------- black powder

const GUNS = {
  revolver: { f0: 160, f1: 46, tau: 0.13, roar: 2800, crack: 1.3, len: 2.4, tail: 0.5, smoke: 0.5 },
  pistols: { f0: 185, f1: 62, tau: 0.09, roar: 3400, crack: 1.2, len: 1.9, tail: 0.38, smoke: 0.4 },
  sawnoff: { f0: 130, f1: 34, tau: 0.24, roar: 4200, crack: 0.9, len: 2.9, tail: 0.65, smoke: 0.8 },
  musket: { f0: 105, f1: 28, tau: 0.36, roar: 2400, crack: 1.5, len: 4.4, tail: 1.15, smoke: 0.9, thunder: true },
};

function gun({ f0, f1, tau, roar, crack: snap, len, tail, smoke, thunder }) {
  // The report: crack, body, the mouth of the barrel.
  const one = samples(1.4);
  mix(one, thump(1.4, f0 * rand(0.94, 1.06), f1, tau, 0.0015), 0, 1.5);
  mix(one, burst(1.2, 'lp', (t) => 160 + roar * Math.exp(-t / 0.035), 0.7, 0.001, tau * 0.75), 0, 2.3);
  mix(one, burst(0.08, 'hp', 1400, 0.7, 0.0003, 0.006), 0, snap * 1.6);
  const report = drive(one, 1.5);
  const out = samples(len);
  mix(out, report);
  // Open air: a long, dirty, uneven tail and the plain answering back.
  const gust = flutter(14, 0.25);
  mix(out, shape(filter(noise(len), 'lp', (t) => 250 + 1500 * Math.exp(-t / (tail * 0.7)), 0.8),
    (t) => decay(t, 0.05, tail) * gust(t)), 0, smoke);
  const far = filter(report.slice(), 'lp', 520);
  for (const [at, g] of [[0.31, 0.24], [0.68, 0.17], [1.18, 0.1], [1.9, 0.05]]) mix(out, far, at * rand(0.88, 1.12), g);
  if (thunder) {
    for (const [at, g] of [[0.11, 0.8], [0.46, 0.55], [0.95, 0.42], [1.55, 0.26]]) {
      mix(out, burst(1.4, 'lp', rand(150, 260), 0.9, 0.05, 0.3), at * rand(0.9, 1.15), g * 2.6);
    }
  }
  return finish(out, 0.95);
}

// ---------------------------------------------------------------- voices

// A throat with a mouth. Contours are functions of the progress p = 0..1.
function voice({ dur, pitch, mouth, breath = 0.3, rough = 0.06, growl = 0, depth = 0.6, attack = 0.015, release = 0.08, swell = 0, tilt = 3200 }) {
  const k = rand(0.94, 1.06), at = (v) => (typeof v === 'function' ? (t) => v(t / dur) * k : v * k);
  const src = filter(throat(dur, (t) => pitch(t / dur) * k, rough), 'lp', tilt);
  mix(src, noise(dur), 0, breath);
  const out = formants(src, mouth.map(([f, q, g]) => [at(f), q, g]));
  mix(out, filter(src, 'lp', 260), 0, 0.35);
  let ph = 0;
  const gate = typeof growl === 'function' ? growl : () => growl;
  return finish(drive(finish(shape(out, (t) => {
    ph += TAU * gate(t / dur) / SR;
    const rumble = growl ? 1 - depth * (0.5 + 0.5 * Math.sin(ph)) : 1;
    return hold(t, dur, attack, release) * rumble * (1 - swell + swell * (t / dur) ** 1.6);
  }), 1), 1.6), 0.9);
}

// Dry air through a dead chest, and the rope he still wears.
function rattle({ dur, rate, tone, rope = 0.5, attack = 0.02, release = 0.12, swell = 0 }) {
  const gate = samples(dur);
  for (let t = 0; t < dur; t += rand(0.75, 1.25) / rate(t / dur)) {
    const n = Math.floor(t * SR), w = Math.floor(rand(0.006, 0.014) * SR), a = rand(0.5, 1);
    for (let i = 0; i < w && n + i < gate.length; i++) gate[n + i] = a * (1 - i / w);
  }
  const air = noise(dur);
  for (let i = 0; i < air.length; i++) air[i] *= 0.12 + gate[i];
  const out = formants(air, [[(t) => tone(t / dur), 5, 1], [(t) => tone(t / dur) * 2.6, 7, 0.5], [420, 3, 0.35]]);
  mix(out, creak(dur, 30, rand(280, 380)), 0, rope * 3);
  return finish(shape(out, (t) => hold(t, dur, attack, release) * (1 - swell + swell * (t / dur) ** 1.4)), 0.85);
}

const slide = (a, b, curve = 1) => (p) => a + (b - a) * p ** curve;

// Men: strained breath and grunts, never words. `f` is the chest pitch.
const man = (f) => ({
  wake: () => voice({ dur: 0.42, pitch: slide(f * 1.35, f, 0.5), mouth: [[620, 4, 1], [1150, 5, 0.5], [2500, 6, 0.2]], breath: 0.9, attack: 0.03, release: 0.2 }),
  light: () => voice({ dur: 0.21, pitch: slide(f * 1.25, f * 0.85), mouth: [[430, 4, 1], [1000, 5, 0.55], [2300, 6, 0.2]], breath: 0.8, rough: 0.1, attack: 0.008, release: 0.09 }),
  heavy: () => voice({ dur: 0.84, pitch: slide(f * 0.8, f * 1.95, 1.4), mouth: [[slide(380, 760), 4, 1], [slide(900, 1350), 5, 0.6], [2500, 6, 0.25]], breath: 0.55, rough: 0.09, growl: 31, depth: 0.35, attack: 0.05, release: 0.07, swell: 0.75 }),
  hurt: () => voice({ dur: 0.3, pitch: slide(f * 1.9, f * 1.05, 0.5), mouth: [[720, 4, 1], [1200, 5, 0.6], [2600, 6, 0.25]], breath: 0.4, rough: 0.14, attack: 0.008, release: 0.14 }),
  stagger: () => voice({ dur: 0.75, pitch: (p) => f * (1.4 - 0.5 * p + 0.12 * Math.sin(p * 19)), mouth: [[slide(650, 420), 4, 1], [1000, 5, 0.5]], breath: 1.6, rough: 0.12, attack: 0.02, release: 0.35 }),
  die: () => voice({ dur: 1.35, pitch: slide(f * 1.5, f * 0.5, 0.6), mouth: [[slide(700, 330), 4, 1], [slide(1150, 800), 5, 0.5]], breath: 1.3, rough: 0.16, growl: 23, depth: 0.45, attack: 0.02, release: 0.9 }),
});

export const FOE_VOICES = {
  coyote: {
    wake: () => voice({ dur: 0.75, pitch: slide(115, 165), mouth: [[slide(520, 800), 4, 1], [1750, 5, 0.7], [3100, 6, 0.3]], breath: 0.8, rough: 0.18, growl: 27, depth: 0.8, attack: 0.09, release: 0.2, tilt: 4500 }),
    light: () => voice({ dur: 0.23, pitch: slide(230, 180), mouth: [[950, 4, 1], [2200, 5, 0.8], [3400, 6, 0.4]], breath: 0.9, rough: 0.2, growl: 42, depth: 0.7, attack: 0.008, release: 0.07, tilt: 5000 }),
    heavy: () => voice({ dur: 0.82, pitch: slide(78, 225, 1.5), mouth: [[slide(420, 1150), 4, 1], [slide(1200, 2300), 5, 0.7], [3200, 6, 0.3]], breath: 0.7, rough: 0.16, growl: slide(20, 40), depth: 0.8, attack: 0.04, release: 0.05, swell: 0.75, tilt: 4500 }),
    hurt: () => voice({ dur: 0.2, pitch: (p) => (p < 0.25 ? 750 + 1600 * p : 1150 - 750 * (p - 0.25)), mouth: [[1350, 3, 1], [2800, 5, 0.6]], breath: 0.25, attack: 0.006, release: 0.07, tilt: 6000 }),
    stagger: () => voice({ dur: 0.55, pitch: (p) => (820 - 330 * p) * (1 + 0.14 * Math.sin(p * 17)), mouth: [[1150, 4, 1], [2500, 5, 0.5]], breath: 0.45, growl: 7, depth: 0.85, release: 0.2, tilt: 5000 }),
    die: () => voice({ dur: 1.15, pitch: (p) => (780 - 540 * p ** 0.5) * (1 + 0.04 * Math.sin(p * 40)), mouth: [[slide(1300, 600), 4, 1], [slide(2600, 1500), 5, 0.45]], breath: 0.8, attack: 0.01, release: 0.8, tilt: 5000 }),
  },
  gunman: man(128),
  cutter: man(98),
  dead: {
    wake: () => rattle({ dur: 1.4, rate: slide(12, 26), tone: (p) => 700 + 500 * Math.sin(Math.PI * p), rope: 0.7, attack: 0.25, release: 0.5 }),
    light: () => rattle({ dur: 0.27, rate: () => 40, tone: slide(1500, 1100), rope: 0.3, attack: 0.006 }),
    heavy: () => rattle({ dur: 0.93, rate: slide(13, 55, 1.3), tone: slide(520, 1900, 1.4), rope: 1, attack: 0.05, release: 0.06, swell: 0.75 }),
    hurt: () => rattle({ dur: 0.3, rate: () => 55, tone: slide(1100, 600), rope: 0.2, attack: 0.005 }),
    stagger: () => rattle({ dur: 0.8, rate: slide(34, 14), tone: (p) => 900 - 250 * p + 150 * Math.sin(p * 15), rope: 1, release: 0.3 }),
    die: () => rattle({ dur: 1.8, rate: slide(32, 6, 0.6), tone: slide(1000, 330, 0.6), rope: 0.8, release: 1.1 }),
  },
  brute: {
    wake: () => voice({ dur: 1.5, pitch: (p) => 58 + 34 * Math.sin(Math.PI * p ** 0.7), mouth: [[(p) => 300 + 260 * Math.sin(Math.PI * p), 4, 1.2], [(p) => 650 + 300 * Math.sin(Math.PI * p), 5, 0.8], [2300, 6, 0.15]], breath: 0.45, rough: 0.12, growl: 29, depth: 0.55, attack: 0.18, release: 0.55, tilt: 2400 }),
    light: () => voice({ dur: 0.34, pitch: slide(88, 62), mouth: [[330, 4, 1.2], [720, 5, 0.8], [2200, 6, 0.12]], breath: 0.6, rough: 0.14, growl: 34, depth: 0.4, attack: 0.012, release: 0.14, tilt: 2200 }),
    heavy: () => voice({ dur: 1.12, pitch: slide(52, 122, 1.3), mouth: [[slide(260, 640), 4, 1.3], [slide(560, 1150), 5, 0.9], [2400, 6, 0.2]], breath: 0.4, rough: 0.13, growl: slide(22, 38), depth: 0.55, attack: 0.08, release: 0.08, swell: 0.7, tilt: 2600 }),
    hurt: () => voice({ dur: 0.45, pitch: slide(125, 72, 0.5), mouth: [[480, 4, 1.2], [920, 5, 0.7]], breath: 0.5, rough: 0.18, growl: 38, depth: 0.45, release: 0.22, tilt: 2400 }),
    stagger: () => voice({ dur: 1.05, pitch: (p) => 96 - 38 * p + 8 * Math.sin(p * 14), mouth: [[slide(520, 300), 4, 1.2], [slide(950, 600), 5, 0.6]], breath: 1.1, rough: 0.15, growl: 17, depth: 0.55, release: 0.45, tilt: 2200 }),
    die: () => voice({ dur: 2.4, pitch: slide(105, 36, 0.6), mouth: [[slide(560, 230), 4, 1.3], [slide(1000, 520), 5, 0.6]], breath: 0.9, rough: 0.2, growl: slide(30, 9), depth: 0.7, attack: 0.04, release: 1.6, tilt: 2000 }),
  },
};

// ---------------------------------------------------------------- the rest

const world = {
  // A short hollow contact followed by the weight settling into soft earth.
  hoof: [8, () => {
    const out = samples(.24), pitch = rand(.92, 1.08);
    mix(out, burst(.09, 'bp', 830 * pitch, 1.6, .002, .012), 0, .48);
    mix(out, burst(.15, 'bp', 320 * pitch, 2.4, .004, .021), .002, 1.6);
    mix(out, thump(.17, 162 * pitch, 78 * pitch, .023, .006), .005, .42);
    mix(out, burst(.2, 'lp', 440 * pitch, .85, .009, .032), .007, 1.6);
    grains(out, .012, .094, 7, 510, 2100, .19, .004);
    return finish(filter(out, 'lp', 2550), .84);
  }],
  // Two padded feet land close together, then drag a little grit.
  paw: [7, () => {
    const out = samples(.23);
    for (const [at, level] of [[0, 1], [rand(.024, .044), .52]]) {
      mix(out, burst(.16, 'lp', rand(420, 640), .8, .009, .022), at, level);
      mix(out, thump(.12, rand(145, 180), 90, .019, .008), at, .23 * level);
    }
    mix(out, burst(.17, 'bp', rand(810, 1290), .84, .017, .024), .012, .19);
    grains(out, .021, .1, 7, 650, 2000, .1, .003);
    return finish(filter(out, 'lp', 2200), .78);
  }],
  step: [4, () => {
    const out = samples(0.2);
    mix(out, thump(0.15, 100, 55, 0.03, 0.008), 0, 0.6);
    mix(out, burst(0.18, 'lp', rand(700, 1200), 0.8, 0.012, 0.035));
    grains(out, 0.01, 0.1, 5, 1500, 3500, 0.35, 0.002);
    return finish(out, 0.8);
  }],
  roll: [2, () => {
    const out = samples(0.75);
    mix(out, shape(filter(noise(0.75), 'lp', 900), (t) => Math.sin(Math.PI * t / 0.75) ** 2 * (0.7 + 0.3 * Math.sin(t * 40))));
    mix(out, thump(0.3, 110, 45, 0.07, 0.01), 0.14, 0.9);
    mix(out, thump(0.3, 90, 40, 0.06, 0.01), rand(0.36, 0.44), 0.6);
    return finish(out, 0.8);
  }],
  cloth: [2, () => {
    const rate = rand(16, 24);
    return finish(shape(filter(noise(0.32), 'bp', rand(600, 1100), 0.8),
      (t) => Math.sin(Math.PI * t / 0.32) * Math.max(0, Math.sin(TAU * rate * t)) ** 2), 0.7);
  }],
  whistle: [2, () => {
    // Two notes: a short rising call, then a high one falling away.
    const out = samples(2.4);
    const note = (at, dur, from, to) => {
      let ph = 0;
      const tone = samples(dur).map((_, i) => {
        const p = i / SR / dur;
        ph += TAU * (from + (to - from) * p ** 0.6) * (1 + 0.008 * Math.sin(p * dur * 38)) / SR;
        return Math.sin(ph);
      });
      mix(tone, filter(noise(dur), 'bp', (from + to) / 2, 5), 0, 0.5);
      mix(out, shape(tone, (t) => Math.min(1, t / 0.025, (dur - t) / 0.05)), at);
    };
    const k = rand(0.95, 1.05);
    note(0, 0.2, 1350 * k, 2250 * k);
    note(0.27, 0.42, 2550 * k, 1500 * k);
    const echo = filter(out.slice(0, samples(0.72).length), 'lp', 2400);
    for (const [at, g] of [[0.52, 0.28], [1.05, 0.13], [1.6, 0.05]]) mix(out, echo, at, g);
    return finish(out, 0.8);
  }],
  neigh: [2, () => {
    const d = rand(1.2, 1.5), k = rand(0.9, 1.1);
    const pitch = (t) => k * (t < 0.2 ? 700 + 2500 * t : 1200 - 850 * ((t - 0.2) / d) ** 0.8)
      * (1 + 0.14 * Math.min(1, t * 3) * Math.sin(TAU * 10.5 * t));
    const src = mix(throat(d, pitch, 0.02), noise(d), 0, 0.35);
    const out = formants(src, [[800, 2, 0.6], [1500, 4, 1], [2800, 5, 0.6]]);
    return finish(shape(out, (t) => hold(t, d, 0.06, 0.5)), 0.85);
  }],
  snort: [2, () => {
    const rate = rand(24, 34);
    return finish(shape(filter(noise(0.55), 'lp', 1100, 1),
      (t) => decay(t, 0.03, 0.14) * (0.35 + 0.65 * Math.max(0, Math.sin(TAU * rate * t)))), 0.8);
  }],
  saddle: [2, () => {
    const out = samples(0.9);
    mix(out, creak(0.45, 55, 520), 0, 6);
    mix(out, creak(0.3, 70, 800), 0.4, 4);
    mix(out, thump(0.25, 100, 50, 0.05, 0.01), 0.3, 0.7);
    clink(out, rand(0.12, 0.18), rand(1500, 1900), 0.25, 0.12);
    clink(out, rand(0.5, 0.6), rand(1900, 2300), 0.12, 0.09);
    return finish(out, 0.8);
  }],
  wet: [3, () => {
    const out = burst(0.4, 'bp', (t) => 1400 - 2200 * t, 2.5, 0.01, 0.09);
    for (let k = 0; k < 9; k++) mix(out, thump(0.04, rand(250, 700), 120, 0.009), rand(0.02, 0.26), rand(0.05, 0.14));
    return finish(out, 0.8);
  }],
  load: [3, () => {
    const out = samples(0.3);
    clink(out, 0.01, rand(2100, 2500), 0.4, 0.025);
    clink(out, rand(0.11, 0.14), rand(1300, 1600), 0.8, 0.045);
    mix(out, thump(0.06, 320, 180, 0.012), 0.125, 0.5);
    return finish(out, 0.7);
  }],
  empty: [2, () => {
    const out = samples(0.16);
    clink(out, 0.005, rand(1700, 2000), 0.6, 0.018);
    mix(out, thump(0.08, 260, 150, 0.012), 0.005, 0.8);
    return finish(out, 0.7);
  }],
  hurt: [3, () => {
    const out = samples(0.5), f = rand(105, 135);
    const grunt = formants(throat(0.3, (t) => f - 110 * t, 0.03), [[620, 4, 1], [1050, 5, 0.6], [200, 1, 0.5]]);
    mix(out, shape(grunt, (t) => decay(t, 0.02, 0.09)), 0.03, 2.5);
    mix(out, thump(0.3, 120, 50, 0.05), 0, 0.9);
    mix(out, burst(0.15, 'lp', 1200, 0.8, 0.002, 0.03), 0, 0.8);
    return finish(out, 0.9);
  }],
  down: [2, () => {
    const out = samples(1.7);
    const breath = formants(mix(throat(0.9, (t) => 110 - 55 * t, 0.05), noise(0.9), 0, 0.8), [[500, 4, 1], [900, 5, 0.5]]);
    mix(out, shape(breath, (t) => decay(t, 0.06, 0.25)), 0, 1.6);
    for (const [at, g] of [[0.55, 1], [0.82, 0.65]]) {
      mix(out, thump(0.6, 95, 34, 0.14, 0.006), at, g * 1.2);
      mix(out, burst(0.4, 'lp', 700, 0.8, 0.008, 0.08), at, g);
    }
    clink(out, rand(0.85, 0.95), rand(900, 1300), 0.15, 0.2);
    return finish(out, 0.95);
  }],
  heavyStep: [3, () => {
    const out = samples(1.3);
    mix(out, thump(1.3, rand(65, 80), 27, 0.28, 0.008), 0, 1.4);
    mix(out, burst(1.3, 'lp', 130, 0.8, 0.012, 0.3), 0, 2.5);
    mix(out, burst(0.3, 'lp', 900, 0.8, 0.004, 0.05), 0, 0.7);
    grains(out, 0.1, 0.7, 10, 500, 2000, 0.25, 0.004);
    return finish(out, 0.95);
  }],
  chain: [2, () => {
    const out = shape(filter(noise(0.9), 'bp', 1700, 1.5), (t) => 0.5 * Math.sin(Math.PI * t / 0.9) * (0.4 + Math.random()));
    for (let k = 0; k < 14; k++) clink(out, rand(0, 0.75), rand(700, 1900), rand(0.1, 0.35), 0.07);
    return finish(out, 0.8);
  }],
  rope: [2, () => {
    const out = samples(1.1);
    mix(out, creak(0.6, 38, rand(330, 460)), 0, 8);
    const whirl = filter(noise(1.1), 'bp', (t) => 450 + 350 * Math.sin(TAU * 2.6 * t) ** 2, 3);
    mix(out, shape(whirl, (t) => Math.sin(Math.PI * t / 1.1) * Math.sin(TAU * 2.6 * t) ** 2), 0, 1.4);
    return finish(out, 0.75);
  }],
  crow: [2, () => {
    const out = samples(1.4), f = rand(430, 540);
    for (let k = 0, n = Math.random() < 0.5 ? 2 : 3; k < n; k++) {
      const caw = formants(throat(0.28, (t) => f * (1.1 - t), 0.08), [[1200, 3, 1], [2100, 5, 0.6]]);
      mix(out, shape(caw, (t) => hold(t, 0.28, 0.02, 0.1)), k * rand(0.36, 0.42), 1 - k * 0.2);
    }
    return finish(out, 0.7);
  }],
  // A cracked bell: inharmonic partials in beating pairs, plus a rattle.
  bell: [1, () => {
    const out = samples(5);
    for (const [r, a, tau] of [[0.5, 0.5, 2], [1, 1, 1.6], [1.19, 0.7, 1.2], [1.5, 0.3, 0.9], [2, 0.6, 0.8], [2.74, 0.35, 0.5], [4.07, 0.2, 0.3]]) {
      ring(out, 0, 196 * r, a * 0.6, tau);
      ring(out, 0, 196 * r * 1.013, a * 0.4, tau * 0.8);
    }
    mix(out, burst(0.1, 'bp', 1800, 1, 0.001, 0.015), 0, 2);
    mix(out, shape(filter(noise(1.2), 'bp', 620, 14), (t) => decay(t, 0.01, 0.3) * Math.max(0, Math.sin(TAU * 47 * t))), 0, 2);
    return finish(out, 0.8);
  }],
  // Night: a distant throat that is not quite an animal.
  moan: [2, () => {
    const d = rand(2.6, 3.4), f = rand(95, 160);
    const src = throat(d, (t) => f * (1 + 0.35 * Math.sin(Math.PI * t / d) - 0.1 * t / d + 0.02 * Math.sin(t * 31)), 0.01);
    const out = formants(src, [[380, 5, 1], [760, 6, 0.5]]);
    return finish(shape(out, (t) => Math.sin(Math.PI * t / d) ** 2), 0.7);
  }],
  // Night: crickets gone wrong, stuttering and sagging in pitch.
  cricket: [2, () => {
    const out = samples(1.6), f = rand(3300, 4100);
    for (let t = 0, k = 0; t < 1.45; t += rand(0.05, 0.19), k++) {
      for (let p = 0; p < 3; p++) mix(out, thump(0.014, f * (1 - k * 0.022), f * (1 - k * 0.022), 0.005), t + p * 0.017, rand(0.4, 1));
    }
    return finish(out, 0.5);
  }],
};

const guns = {
  ...Object.fromEntries(Object.entries(GUNS).map(([kind, p]) => [kind, [2, () => gun(p)]])),
  // Steel leaving leather.
  draw: [2, () => {
    const out = samples(0.45);
    mix(out, shape(filter(noise(0.3), 'bp', (t) => 1700 + 11000 * t, 5), (t) => hold(t, 0.3, 0.12, 0.05)), 0, 1.6);
    mix(out, creak(0.2, 90, rand(550, 800)), 0, 3);
    clink(out, rand(0.25, 0.28), rand(2300, 2700), 0.3, 0.09);
    return finish(out, 0.75);
  }],
  sheathe: [2, () => {
    const out = samples(0.5);
    mix(out, shape(filter(noise(0.32), 'bp', (t) => 4200 - 8000 * t, 4), (t) => hold(t, 0.32, 0.05, 0.1)), 0, 1.4);
    knock(out, 0.31, rand(260, 320), 0.45, 0.03);
    clink(out, 0.32, rand(1100, 1400), 0.2, 0.05);
    return finish(out, 0.7);
  }],
  steady: [3, () => {
    const out = samples(0.09), f = rand(4600, 5100);
    ring(out, 0, f, 0.5, 0.012);
    ring(out, 0, f * 1.47, 0.25, 0.008);
    mix(out, burst(0.01, 'hp', 3500, 0.7, 0.0002, 0.0015), 0, 0.6);
    return finish(out, 0.6);
  }],
  // A ball glancing off stone and going away, singing and tumbling.
  ricochet: [3, () => {
    const d = rand(0.55, 0.8), f0 = rand(2900, 3800), f1 = rand(800, 1200), spin = rand(28, 45);
    const pitch = (t) => (f1 + (f0 - f1) * Math.exp(-t / 0.18)) * (1 + 0.05 * Math.sin(TAU * spin * t));
    let ph = 0;
    const whine = samples(d).map((_, i) => {
      const t = i / SR;
      ph += TAU * pitch(t) / SR;
      return (Math.sin(ph) + 0.3 * Math.sin(ph * 2.03)) * (0.6 + 0.4 * Math.sin(TAU * spin * t));
    });
    mix(whine, filter(noise(d), 'bp', pitch, 9), 0, 2.2);
    const out = shape(whine, (t) => decay(t, 0.012, 0.17) * hold(t, d, 0.001, 0.2));
    mix(out, burst(0.05, 'hp', 1800, 0.7, 0.0003, 0.006), 0, 3);
    return finish(out, 0.8);
  }],
  thud: [4, () => {
    const out = samples(0.35);
    mix(out, thump(0.3, rand(120, 170), 55, 0.04, 0.001), 0, 1.2);
    mix(out, burst(0.15, 'lp', rand(700, 1200), 0.9, 0.001, 0.025), 0, 1.8);
    knock(out, 0, rand(230, 330), 0.3, 0.025);
    grains(out, 0.02, 0.25, 9, 900, 2800, 0.6);
    return finish(out, 0.85);
  }],
  // An enemy bullet passing: the air closes behind it, falling in pitch.
  whizz: [3, () => {
    const d = rand(0.24, 0.32), mid = d * 0.45;
    const f = (t) => 900 + 2600 / (1 + Math.exp((t - mid) * 45));
    const out = filter(noise(d), 'bp', f, 7);
    mix(out, filter(noise(d), 'bp', (t) => f(t) * 0.5, 4), 0, 0.5);
    mix(out, burst(d, 'hp', 3000, 0.7, mid, 0.02), 0, 0.12);
    return finish(shape(out, (t) => Math.exp(-(((t - mid) / (d * 0.2)) ** 2))), 0.8);
  }],
};

const feel = {
  // A dodge at the last moment: a short breath in, then one high bowed harmonic.
  sharp: [2, () => {
    const out = samples(1.7);
    mix(out, shape(filter(noise(0.3), 'bp', (t) => 900 + 5200 * t, 1.6), (t) => (t / 0.3) ** 2 * hold(t, 0.3, 0.02, 0.04)), 0, 0.5);
    const bow = samples(1.45), f = 1174.66 * rand(0.997, 1.003);
    let ph = 0;
    for (let i = 0; i < bow.length; i++) {
      const t = i / SR;
      ph += TAU * f * (1 + 0.004 * Math.sin(TAU * 5.2 * t) * Math.min(1, t)) / SR;
      bow[i] = Math.sin(ph) + 0.35 * Math.sin(ph * 1.5 + 1) + 0.18 * Math.sin(ph * 2) + 0.07 * Math.sin(ph * 3);
    }
    mix(bow, filter(noise(1.45), 'bp', f * 2, 12), 0, 1.3);
    const grain = flutter(28, 0.7);
    mix(out, shape(bow, (t) => (t < 0.13 ? (t / 0.13) ** 1.5 : Math.exp(-(t - 0.13) / 0.42)) * grain(t)), 0.2, 0.3);
    return finish(out, 0.6);
  }],
  // Heavy tired gasp: a dragged breath in, a spent one out.
  breath: [2, () => {
    const out = samples(1.25);
    const air = (d, from, to, curve) => formants(mix(noise(d), throat(d, () => rand(95, 105), 0.3), 0, 0.12),
      [[(t) => from + (to - from) * (t / d), 2.5, 1], [(t) => 2.1 * (from + (to - from) * (t / d)), 3, 0.5], [3000, 2, 0.15]])
      .map((v, i) => v * Math.sin(Math.PI * (i / SR / d) ** curve) ** 1.5);
    mix(out, air(0.45, 520, 1050, 0.9));
    mix(out, air(0.68, 800, 420, 0.55), 0.52, 0.8);
    return finish(out, 0.75);
  }],
  // Cloth torn, then wound tight.
  heal: [2, () => {
    const out = samples(1.7);
    const tear = samples(0.45);
    for (let t = 0; t < 0.43; t += 1 / (70 + 260 * t)) mix(tear, burst(0.012, 'bp', rand(1800, 4200), 1, 0.0003, 0.003), t, rand(0.4, 1));
    mix(out, shape(tear, (t) => hold(t, 0.45, 0.06, 0.08)), 0, 1.3);
    for (const [at, f] of [[0.58, 700], [0.91, 850], [1.22, 1000]]) {
      mix(out, shape(filter(noise(0.24), 'bp', (t) => f + 2200 * t, 1.2), (t) => Math.sin(Math.PI * t / 0.24) ** 2), at, 0.55);
      mix(out, creak(0.18, 120, f * 0.8), at + 0.1, 3);
    }
    knock(out, 1.47, 180, 0.12, 0.02);
    return finish(out, 0.7);
  }],
  heart: [1, () => {
    const out = samples(0.55);
    mix(out, thump(0.3, 82, 42, 0.07, 0.012));
    mix(out, thump(0.3, 70, 38, 0.06, 0.012), 0.21, 0.7);
    mix(out, burst(0.1, 'lp', 260, 0.8, 0.005, 0.02), 0, 0.6);
    return finish(out, 0.95);
  }],
  // Full power of a held blow: a dull click.
  click: [2, () => {
    const out = samples(0.12);
    knock(out, 0, rand(420, 480), 0.7, 0.016);
    mix(out, thump(0.08, 190, 95, 0.018, 0.001), 0, 0.9);
    return finish(out, 0.8);
  }],
  // Seamless loop of leather and wood under strain.
  strain: [1, () => {
    const out = creak(1.7, 34, 430, true);
    mix(out, creak(1.7, 19, 950, true), 0, 0.6);
    mix(out, filter(noise(1.7), 'bp', 300, 1.5), 0, 0.004);
    const fade = Math.floor(0.2 * SR), loop = out.slice(0, out.length - fade);
    for (let i = 0; i < fade; i++) loop[i] = out[i] * (i / fade) + out[loop.length + i] * (1 - i / fade);
    let max = 1e-9;
    for (const v of loop) max = Math.max(max, Math.abs(v));
    return loop.map((v) => v * 0.8 / max);
  }],
};

const blows = {
  ...Object.fromEntries(Object.entries(BLADE_AIR).map(([type, p]) => [type, [4, () => blade(p)]])),
  ...Object.fromEntries(Object.keys(IMPACTS).map((name) => [name, [4, impact(name)]])),
  crack: [3, crack],
  gore: [3, gore],
  slam: [2, () => {
    const out = samples(2.2);
    mix(out, thump(2.2, rand(75, 90), 24, 0.42, 0.004), 0, 1.6);
    mix(out, burst(2, 'lp', (t) => 90 + 1400 * Math.exp(-t / 0.06), 0.8, 0.003, 0.34), 0, 2.6);
    knock(out, 0, rand(90, 120), 0.5, 0.09);
    grains(out, 0.05, 1.3, 40, 400, 2600, 0.55, 0.006);
    return finish(drive(out, 1.4), 0.95);
  }],
};

// Reactions of two elements.
const reactions = {
  explosion: [2, () => {
    const out = samples(2.4);
    mix(out, thump(1.8, rand(95, 110), 26, 0.38, 0.004), 0, 1.5);
    mix(out, burst(2.4, 'lp', (t) => 140 + 4200 * Math.exp(-t / 0.12), 0.7, 0.004, 0.45), 0, 2.6);
    mix(out, burst(0.1, 'hp', 1200, 0.7, 0.0005, 0.012), 0, 1.4);
    grains(out, 0.15, 1.7, 45, 800, 4000, 0.6, 0.004);
    return finish(drive(out, 1.6), 0.95);
  }],
  // Fire leaping to the neighbours.
  spread: [1, () => {
    const out = samples(1.5);
    const gust = flutter(23, 0.35);
    mix(out, shape(filter(noise(1.3), 'bp', (t) => 280 + 1700 * Math.sin(Math.PI * Math.min(1, t / 1.1)), 1.1), (t) => hold(t, 1.3, 0.22, 0.7) * gust(t)), 0, 2);
    for (const at of [0.22, 0.47, 0.7]) {
      mix(out, thump(0.3, 130, 55, 0.07, 0.03), at, 0.5);
      grains(out, at, at + 0.45, 14, 1500, 5000, 0.7, 0.002);
    }
    return finish(out, 0.85);
  }],
  // Flesh seared shut.
  cauterize: [1, () => {
    const out = samples(1.3);
    const spit = flutter(60, 0.05);
    mix(out, shape(filter(noise(1.3), 'hp', 3200), (t) => decay(t, 0.012, 0.32) * spit(t)), 0, 1.3);
    mix(out, thump(0.3, 120, 55, 0.06, 0.002), 0, 0.8);
    grains(out, 0, 0.9, 26, 1400, 3800, 0.7, 0.002);
    return finish(out, 0.8);
  }],
  // Everything draws inward, then folds with a snap of charge.
  collapse: [1, () => {
    const out = samples(1.5);
    mix(out, shape(filter(noise(0.42), 'bp', (t) => 200 + 5000 * t ** 2, 2), (t) => (t / 0.42) ** 3 * hold(t, 0.42, 0.01, 0.015)), 0, 1.6);
    mix(out, thump(1, 105, 30, 0.22, 0.002), 0.43, 1.5);
    mix(out, burst(0.5, 'lp', 600, 0.8, 0.002, 0.09), 0.43, 2);
    grains(out, 0.43, 1.1, 30, 2500, 6500, 1.1, 0.0015);
    return finish(drive(out, 1.4), 0.9);
  }],
  // Something dries up and sags.
  wither: [1, () => {
    const out = samples(1.6);
    const sag = formants(mix(throat(1.6, (t) => 118 - 45 * t, 0.12), noise(1.6), 0, 0.9), [[(t) => 640 - 250 * t, 6, 1], [(t) => 1250 - 450 * t, 8, 0.5]]);
    mix(out, shape(sag, (t) => hold(t, 1.6, 0.12, 0.9)), 0, 1.6);
    mix(out, creak(1.2, 26, 1300), 0, 3.5);
    mix(out, shape(filter(noise(1.6), 'bp', (t) => 3800 - 1800 * t, 2), (t) => decay(t, 0.1, 0.4)), 0, 0.5);
    return finish(out, 0.75);
  }],
  // All the bleeding at once.
  rupture: [1, () => {
    const out = samples(1);
    mix(out, thump(0.7, 140, 38, 0.13, 0.002), 0, 1.4);
    for (const [at, g] of [[0, 1], [0.055, 0.75], [0.13, 0.5]]) mix(out, burst(0.5, 'bp', (t) => 1300 * Math.exp(-t / 0.15) + 220, 1.8, 0.003, 0.07), at, g * 2.6);
    for (let k = 0; k < 12; k++) mix(out, thump(0.04, rand(280, 700), 130, 0.008), rand(0.05, 0.55), rand(0.05, 0.16));
    return finish(drive(out, 1.5), 0.9);
  }],
};

// A mark ticking on a body: very quiet, barely more than texture.
const marks = {
  fire: [2, () => finish(grains(samples(0.4), 0, 0.32, 9, 1200, 4800, 1, 0.0018), 0.7)],
  rot: [2, () => {
    const out = samples(0.4);
    for (let k = 0; k < 3; k++) {
      const f = rand(420, 700);
      mix(out, thump(0.06, f * 0.7, f * 1.5, 0.014), rand(0, 0.06) + k * 0.11, rand(0.5, 1));
    }
    return finish(out, 0.6);
  }],
  storm: [2, () => {
    const out = samples(0.25);
    for (let k = 0; k < 14; k++) mix(out, burst(0.006, 'bp', rand(3000, 7500), 3, 0.0002, 0.0012), rand(0, 0.19), rand(0.2, 1));
    return finish(out, 0.6);
  }],
  blood: [2, () => {
    const out = samples(0.45);
    for (let k = 0; k < 5; k++) {
      const at = k * 0.075 + rand(0, 0.04);
      mix(out, burst(0.05, 'lp', rand(700, 1500), 1, 0.001, 0.008), at, rand(0.5, 1.4));
      mix(out, thump(0.04, rand(230, 330), 130, 0.008), at, 0.4);
    }
    return finish(out, 0.6);
  }],
};

// Things of the world that are handled.
const things = {
  coin: [3, () => {
    const out = samples(0.5);
    clink(out, 0.002, rand(2500, 2900), 0.6, 0.11);
    clink(out, rand(0.06, 0.09), rand(3000, 3400), 0.35, 0.08);
    clink(out, rand(0.14, 0.19), rand(2300, 2700), 0.18, 0.06);
    return finish(out, 0.6);
  }],
  pickup: [3, () => {
    const out = samples(0.35);
    mix(out, shape(filter(noise(0.18), 'bp', rand(700, 1000), 0.9), (t) => Math.sin(Math.PI * t / 0.18) ** 2), 0, 1.2);
    mix(out, creak(0.15, 90, 600), 0.03, 3);
    knock(out, 0.15, rand(210, 270), 0.3, 0.025);
    clink(out, 0.17, rand(1500, 1900), 0.12, 0.04);
    return finish(out, 0.7);
  }],
  // Two shovels of earth, then the wooden lid.
  grave: [1, () => {
    const out = samples(2.6);
    for (const at of [0, 0.62]) {
      mix(out, burst(0.55, 'lp', 1100, 0.8, 0.025, 0.11), at, 1.4);
      mix(out, thump(0.3, 100, 45, 0.06, 0.01), at, 0.7);
      grains(out, at + 0.02, at + 0.5, 45, 500, 2600, 0.7, 0.005);
    }
    mix(out, creak(0.5, 30, 340), 1.25, 7);
    knock(out, 1.82, 105, 0.9, 0.14);
    mix(out, thump(0.6, 90, 36, 0.12, 0.003), 1.82, 1);
    grains(out, 1.9, 2.3, 12, 500, 2000, 0.35, 0.004);
    return finish(out, 0.9);
  }],
  // Hammer on anvil, twice, then the quench.
  forge: [1, () => {
    const out = samples(2.2), f = rand(760, 860);
    for (const [at, g] of [[0, 1], [0.42, 0.85]]) {
      for (const [r, a, tau] of [[1, 0.5, 0.35], [2.76, 0.4, 0.22], [5.4, 0.2, 0.12], [1.006, 0.35, 0.3]]) ring(out, at, f * r, a * g, tau);
      mix(out, burst(0.04, 'hp', 1500, 0.7, 0.0003, 0.006), at, g);
      mix(out, thump(0.15, 180, 80, 0.03, 0.001), at, g);
    }
    mix(out, burst(1.2, 'hp', 3500, 0.7, 0.04, 0.3), 0.95, 0.45);
    return finish(out, 0.85);
  }],
};

export const SOUNDS = { ...world, ...guns, ...feel, ...blows, ...reactions, ...marks, ...things };
for (const [kind, voices] of Object.entries(FOE_VOICES)) {
  // Wind-ups are heard most: two takes of those, one of the rest (pitch still varies).
  for (const [what, render] of Object.entries(voices)) SOUNDS[`${kind}.${what}`] = [what === 'light' || what === 'heavy' ? 2 : 1, render];
}
