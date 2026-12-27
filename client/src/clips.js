// Small surgery on animation clips, shared by the game and the measuring tools.
import * as THREE from 'three';

/** Two clips played one after the other as a single one. */
export function join(name, a, b) {
  const tracks = a.tracks.map((ta) => {
    const tb = b.tracks.find((t) => t.name === ta.name), size = ta.getValueSize();
    if (!tb) return ta.clone();
    // The first key of the second clip repeats the last pose of the first one.
    const from = tb.times[0] < 1e-3 && ta.times.at(-1) > a.duration - 1e-3 ? 1 : 0;
    const times = [...ta.times, ...[...tb.times.slice(from)].map((t) => t + a.duration)], values = [...ta.values, ...tb.values.slice(from * size)];
    return new ta.constructor(ta.name, times, values, ta.getInterpolation());
  });
  return new THREE.AnimationClip(name, a.duration + b.duration, tracks);
}

const UPPER = /^(spine|neck|head|clavicle|upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)/i;

/** The same clip limited to the arms and torso, or to everything below them. */
export function half(clip, upper) {
  return new THREE.AnimationClip(`${clip.name}:${upper ? 'up' : 'low'}`, clip.duration, clip.tracks.filter((t) => UPPER.test(t.name) === upper));
}
