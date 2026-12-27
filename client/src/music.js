// The live score: a slow western in D phrygian that does not say it is one.
// Generative from small written motifs; plucked notes are buffers, the bowed
// string, the harmonium and the drone are live oscillators.

import { SR, rand, samples, noise, shape, mix, filter, burst, thump, ring, clink, finish } from './sounds.js';

// D2 A2 | D3 Eb3 F3 G3 A3 Bb3 C4 D4
const NOTES = [73.42, 110, 146.83, 155.56, 174.61, 196, 220, 233.08, 261.63, 293.66];

// Two detuned Karplus-Strong strings, tuned exactly by a fractional delay.
function string(freq, dur, loss) {
  const out = samples(dur);
  for (const [cents, gain] of [[-5, 1], [6, 0.7]]) {
    // Loop delay = n samples of the line + 0.5 of the averager + the allpass.
    const period = SR / (freq * 2 ** (cents / 1200)), n = Math.floor(period - 0.6), frac = period - n - 0.5;
    const c = (1 - frac) / (1 + frac), line = filter(noise(n / SR).slice(0, n), 'lp', 1900);
    let last = 0, apX = 0, apY = 0;
    for (let k = 0; k < out.length; k++) {
      const j = k % n, v = line[j];
      const avg = (v + last) * 0.5 * loss;
      last = v;
      apY = c * (avg - apY) + apX;
      apX = avg;
      line[j] = apY;
      out[k] += v * gain;
    }
  }
  return finish(out, 0.8);
}

export const INSTRUMENTS = {
  pluck: [NOTES.length, (i) => string(NOTES[i], 2.6, 0.997)],
  // The one string left ringing when a fight is over.
  last: [1, () => string(NOTES[2], 5.5, 0.9994)],
  // Iron struck somewhere far off.
  iron: [2, () => {
    const out = samples(3.5), f = rand(205, 235);
    for (const [r, a, tau] of [[1, 1, 1.1], [1.006, 0.6, 1], [2.41, 0.5, 0.6], [3.93, 0.3, 0.35], [5.12, 0.15, 0.2]]) ring(out, 0, f * r, a * 0.4, tau);
    mix(out, burst(0.1, 'bp', 900, 1, 0.002, 0.02), 0, 0.8);
    return finish(filter(out, 'lp', 1500), 0.8);
  }],
  tom: [2, () => {
    const out = samples(1.3);
    mix(out, thump(1.3, rand(100, 110), 40, 0.26, 0.004), 0, 1.3);
    mix(out, burst(0.4, 'lp', 340, 0.8, 0.003, 0.07), 0, 1.5);
    return finish(out, 0.95);
  }],
  links: [3, () => {
    const out = samples(0.8);
    clink(out, 0.002, rand(480, 620), 0.8, 0.24);
    for (let k = 0; k < 7; k++) clink(out, rand(0.02, 0.3), rand(800, 1700), 0.2, 0.05);
    mix(out, shape(filter(noise(0.5), 'bp', 1500, 1.5), (t) => Math.max(0, 1 - t / 0.5) * Math.random()), 0, 0.5);
    return finish(out, 0.7);
  }],
  // A slow, low bell.
  toll: [1, () => {
    const out = samples(6);
    for (const [r, a, tau] of [[0.5, 0.7, 2.6], [1, 1, 2], [1.19, 0.6, 1.5], [1.5, 0.25, 1], [2, 0.4, 0.8], [2.74, 0.2, 0.5]]) {
      ring(out, 0, 146.83 * r, a * 0.5, tau);
      ring(out, 0, 146.83 * r * 1.009, a * 0.35, tau * 0.8);
    }
    mix(out, burst(0.1, 'bp', 1200, 1, 0.002, 0.02), 0, 1.2);
    return finish(out, 0.8);
  }],
};

// Motifs as [beat, note, weight]. Questions mostly left unanswered.
const MOTIFS = [
  [[0, 2, 1], [1.5, 6, 0.7], [2, 4, 0.55], [5, 3, 0.8], [6, 2, 0.6]],
  [[0, 0, 1], [3, 6, 0.6], [3.5, 7, 0.5], [4, 6, 0.7]],
  [[0, 4, 0.8], [1, 5, 0.55], [2.5, 3, 1]],
  [[0, 9, 0.7], [1, 8, 0.55], [2, 6, 0.8], [5, 1, 0.9]],
  [[0, 1, 0.9], [4, 2, 0.7]],
  [[0, 6, 0.8], [0.5, 4, 0.5], [1, 3, 0.6], [4, 2, 1]],
];

// Low bowed notes (D2 Eb2 F2 D2 C2 A1) and harmonium chords (Dm Eb Dm Gm Cm Dm).
const BOWED = [73.42, 77.78, 87.31, 73.42, 65.41, 55];
const CHORDS = [[146.83, 174.61, 220], [155.56, 196, 233.08], [146.83, 174.61, 220], [146.83, 196, 233.08], [130.81, 155.56, 196], [146.83, 220, 293.66]];

// Seconds per beat and bars of rest between phrases.
const MOODS = {
  ride: { beat: 0.95, rest: [3, 7] },
  town: { beat: 0.9, rest: [0, 1] },
  lurk: { beat: 1, rest: [3, 7] },
  fight: { beat: 60 / 76, rest: [2, 5] },
  boss: { beat: 60 / 56, rest: [3, 6] },
  dead: { beat: 1.1, rest: [8, 12] },
};
const fighting = (state) => state === 'fight' || state === 'boss';
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** `play(name, options)` starts a buffer on the music bus; `node` and `bus` come from the engine. */
export function createScore({ ctx, node, play, bus, send }) {
  const osc = (type, frequency, out, detune = 0) => {
    const o = node('Oscillator', { type, frequency, detune }, out);
    o.start();
    return o;
  };
  // Slow wobble of a parameter around its value.
  const lfo = (freq, depth, param) => osc('sine', freq, node('Gain', { gain: depth }, param));
  const layer = (room) => {
    const g = node('Gain', { gain: 0 }, bus);
    g.connect(node('Gain', { gain: room }, send));
    return g;
  };
  const to = (param, value, at, tc) => param.setTargetAtTime(value, at, tc);

  // Low bowed drone on D.
  const drone = layer(0.5);
  const droneBow = node('Gain', { gain: 1 }, drone);
  const droneBody = node('BiquadFilter', { type: 'lowpass', frequency: 320, Q: 2 }, droneBow);
  osc('sawtooth', 73.42, droneBody, -6);
  osc('sawtooth', 73.42, droneBody, 7);
  osc('triangle', 36.71, droneBody);
  lfo(0.07, 110, droneBody.frequency);
  lfo(0.13, 0.3, droneBow.gain);

  // The bowed low string that sings single long notes.
  const cello = layer(0.6);
  const celloBody = node('BiquadFilter', { type: 'lowpass', frequency: 520, Q: 1.5 }, cello);
  const celloOsc = [osc('sawtooth', 73.42, celloBody, -4), osc('sawtooth', 73.42, celloBody, 5), osc('triangle', 73.42, celloBody, 1)];
  const vibrato = node('Gain', { gain: 7 });
  osc('sine', 4.7, vibrato);
  for (const o of celloOsc) vibrato.connect(o.detune);

  // Harmonium: reeds in pairs behind a bellows that breathes.
  const pad = layer(0.8);
  const bellows = node('Gain', { gain: 0.7 }, pad);
  const reed = node('BiquadFilter', { type: 'lowpass', frequency: 850, Q: 0.8 }, bellows);
  const padOsc = CHORDS[0].flatMap((f) => [osc('square', f, node('Gain', { gain: 0.16 }, reed), -7), osc('sawtooth', f, node('Gain', { gain: 0.22 }, reed), 6)]);
  lfo(0.16, 0.3, bellows.gain);

  // A minor second high up, with a nervous tremolo.
  const tense = layer(0.7);
  const tremolo = node('Gain', { gain: 0.7 }, tense);
  const nasal = node('BiquadFilter', { type: 'bandpass', frequency: 1000, Q: 1.3 }, tremolo);
  osc('sawtooth', 293.66, nasal, -4);
  osc('sawtooth', 311.13, nasal, 6);
  lfo(6.3, 0.3, tremolo.gain);

  let state = null, want = { tension: 0, night: 0 };
  let tension = 0, next = 0, beat = 0, bar = 0, fought = 0, rest = 2, motif = null, chord = 0, bowed = 0, lastStrike = -10;

  const note = (i, at, gain) => play('pluck', { variant: i, at, gain, send: 0.7, vary: 0.002 });
  const hit = (name, at, gain, more) => play(name, { at, gain, send: 0.45, vary: 0.02, ...more });

  function sing(at, freq, level, length) {
    for (const o of celloOsc) to(o.frequency, freq, at, 0.12);
    to(cello.gain, level, at, length * 0.25);
    to(cello.gain, 0, at + length * 0.6, length * 0.25);
  }

  function phrase(at, len) {
    let m;
    do m = pick(MOTIFS); while (m === motif);
    motif = m;
    const octave = Math.random() < 0.15, half = Math.random() < 0.25;
    for (const [b, i, w] of m) {
      if ((b > 0 && Math.random() < 0.18) || (half && b >= 4)) continue;
      const n = octave && i >= 2 && i <= 4 ? i + 4 : i;
      note(n, at + b * len + rand(0, 0.05), (fighting(state) ? 0.2 : 0.34) * w * rand(0.75, 1.1));
    }
    return Math.ceil((m.at(-1)[0] + 1) / 4);
  }

  // The grid of one bar: sustained layers move here, so tension changes on the bar.
  function newBar(at, len) {
    const fight = fighting(state), mood = MOODS[state], night = want.night;
    const aim = fight ? Math.max(want.tension, state === 'boss' ? 0.6 : 0.3) : want.tension;
    tension += Math.max(-0.25, Math.min(0.25, aim - tension));
    fought = fight ? fought + 1 : 0;
    bar++;

    const droneLevel = { ride: 0.012 * night, town: 0, lurk: (0.02 + 0.02 * tension) * (bar % 12 < 8 ? 1 : 0.25), fight: 0.022 + 0.026 * tension, boss: 0.045, dead: 0.012 }[state];
    to(drone.gain, droneLevel, at, 1.5);
    to(tense.gain, state === 'dead' ? 0 : 0.03 * Math.max(0, tension - (fight ? 0.55 : 0.35)) ** 1.2 * (fight ? 1.4 : 1), at, 1);
    to(droneBody.frequency, 300 + 260 * tension, at, 1.5);

    if (state === 'town' && bar % 4 === 1) {
      chord = (chord + pick([1, 2, 3])) % CHORDS.length;
      padOsc.forEach((o, i) => to(o.frequency, CHORDS[chord][i >> 1], at, 0.25));
    }
    to(pad.gain, state === 'town' ? 0.06 : state === 'lurk' && night > 0.5 ? 0.012 : 0, at, 2);

    if ((state === 'lurk' && bar % 4 === 0 && Math.random() < 0.6) || (state === 'boss' && bar % 2 === 0) || (state === 'fight' && tension > 0.45 && bar % 2 === 0)) {
      bowed = state === 'boss' ? (bowed + 1) % 2 : (bowed + pick([1, 2, 5])) % BOWED.length;
      sing(at, BOWED[bowed], fight ? 0.03 + 0.03 * tension : 0.045, len * (fight ? 6 : 8));
    }
    if (state === 'boss' && bar % 4 === 1) hit('toll', at, 0.2, { send: 0.7 });
    if ((state === 'lurk' && Math.random() < 0.12 + 0.2 * tension) || (state === 'ride' && Math.random() < 0.025)) {
      hit('iron', at + pick([0, 1, 2, 3]) * len, 0.1, { near: 0.45, send: 0.8 });
    }

    if (fight) return;
    if (rest > 0) rest--;
    else if (state !== 'dead') rest = phrase(at, len) - 1 + Math.round(rand(...mood.rest));
  }

  // The pulse of a fight, beat by beat. It grows over the first bars.
  function pulse(at, len) {
    const grown = Math.min(1, 0.4 + fought / 8), k = tension * grown, low = (b, gain, rate = 1) => hit('tom', at + b * len, gain, { rate });
    if (state === 'boss') {
      if (beat === 0) low(0, 0.5, 0.82);
      if (beat === 1) low(0.5, 0.3 * grown, 0.82);
      if (beat === 2) { hit('links', at, 0.14 + 0.08 * k, { near: 0.65 }); if (k > 0.7) low(0, 0.28); }
      if (beat === 3) { low(0.5, 0.25 * grown); if (k > 0.55) hit('links', at + len * 0.5, 0.07, { near: 0.45 }); }
    } else {
      if (beat === 0) low(0, 0.3 + 0.2 * k);
      if (beat === 2 && k > 0.3) low(0, 0.16 + 0.2 * k, 1.12);
      if (beat === 1 && k > 0.65) low(0.5, 0.2 * k, 1.12);
      if (beat === 3 && k > 0.8) low(0.5, 0.26 * k, 0.9);
      if (beat === 2 && k > 0.45 && bar % 2) hit('links', at, 0.09 * k, { near: 0.55 });
    }
    // A plucked ostinato rubbing D against Eb.
    if (k > 0.5 && (beat === 0 || beat === 2 || (beat === 3 && k > 0.75))) note(beat === 3 ? 3 : 2, at + (beat === 3 ? len * 0.5 : 0), 0.09 + 0.06 * k);
    // Now and then a few notes over the top.
    if (beat === 0) {
      if (rest > 0) rest--;
      else rest = phrase(at, len) + Math.round(rand(...MOODS[state].rest));
    }
  }

  // Changes that cannot wait for the bar line: a fight starting or ending, death.
  function turn(before) {
    const now = ctx.currentTime;
    const silence = () => { for (const g of [cello, tense, pad]) { g.gain.cancelScheduledValues(now); to(g.gain, 0, now, 0.4); } };
    if (fighting(state) && !fighting(before)) {
      if (now - lastStrike > 4) {
        lastStrike = now;
        hit('tom', 0, 0.55, { rate: 0.7, send: 0.7 });
        hit('iron', 0, 0.2, { rate: 0.6 });
        note(0, 0, 0.24);
      }
      next = now + MOODS[state].beat * 2;
      beat = 0;
      tension = 0.2;
      rest = 4;
    } else if (state === 'dead') {
      silence();
      to(drone.gain, 0, now, 0.3);
      hit('toll', 0.6, 0.16, { rate: 0.75, send: 0.8 });
      sing(now + 1.2, 55, 0.04, 9);
      next = now + 8;
      beat = 0;
    } else if (!fighting(state) && fighting(before)) {
      silence();
      to(drone.gain, 0, now, 1.2);
      hit('last', 0.25, 0.26, { send: 0.8, vary: 0 });
      next = now + 7;
      beat = 0;
      rest = 3;
      tension = 0;
    } else if (!fighting(state)) {
      // A new place: do not sit out the rest owed by the old one.
      rest = Math.min(rest, 1);
    }
  }

  return {
    score({ state: asked = 'ride', tension: t = 0, night = 0 } = {}) {
      const name = Object.hasOwn(MOODS, asked) ? asked : 'ride';
      want = { tension: Math.max(0, Math.min(1, t || 0)), night: Math.max(0, Math.min(1, night || 0)) };
      const now = ctx.currentTime;
      if (name !== state) {
        const before = state;
        state = name;
        if (before === null) next = now + 0.1;
        turn(before);
      }
      // Schedule slightly ahead of the clock; after a stall start afresh.
      if (next < now - 0.5) { next = now + 0.05; beat = 0; }
      while (next < now + 0.25) {
        const at = Math.max(0, next - now), len = MOODS[state].beat;
        if (beat === 0) newBar(next, len);
        if (fighting(state)) pulse(at, len);
        beat = (beat + 1) % 4;
        next += len;
      }
    },
  };
}
