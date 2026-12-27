// Which clip shows a strike, and where in it the wind-up tops out and the cut ends.
// at: clip seconds at [the start, the top of the wind-up, the end of the cut, the end of the follow-through].
// The game stretches each stretch separately, so one recording serves a quick sabre and a slow brute.

export const MOVES = {
  slashUp: { clip: 'A', at: [0, 0.175, 0.29, 0.95] },
  slashBack: { clip: 'B', at: [0.02, 0.19, 0.33, 1.1] },
  chop: { clip: 'Sword_Attack', at: [0.1, 0.335, 0.5, 0.95] },
  stab: { clip: 'Hook', at: [0, 0.2, 0.28, 0.9] },
  dashCut: { clip: 'Sword_Dash', at: [0, 0.27, 0.41, 1.15] },
  wideRight: { clip: 'Sword_Heavy_Combo', at: [0.1, 0.42, 0.62, 0.95] },
  wideLeft: { clip: 'B', at: [0.02, 0.19, 0.33, 1.1] },
  slam: { clip: 'Sword_Heavy_Combo', at: [2.07, 2.53, 2.665, 3.7] },
  scratch: { clip: 'Zombie_Scratch', at: [0.05, 0.53, 0.68, 1.4] },
  swipe: { clip: 'OverhandThrow', at: [0, 0.27, 0.42, 1.05] },
  punch: { clip: 'Punch_Cross', at: [0, 0.17, 0.25, 0.8] },
};
/** Recordings that come in two halves. */
export const JOINED = { A: ['Sword_Regular_A', 'Sword_Regular_A_Rec'], B: ['Sword_Regular_B', 'Sword_Regular_B_Rec'], Hook: ['Melee_Hook', 'Melee_Hook_Rec'] };

/** Clip time `t` seconds into a strike with the given wind-up, cut and rest. The weapon goes up fast and then hangs, which is what makes it readable. */
export function clipTime({ at: [a, b, c, d] }, wind, cut, rest, t) {
  if (t < wind) return a + (b - a) * (1 - (1 - t / wind) ** 2.2);
  if (t < wind + cut) return b + (c - b) * ((t - wind) / cut);
  return c + (d - c) * Math.min(1, (t - wind - cut) / rest);
}

/** Animals and other bodies without a weapon path. The clips belong to their own models. */
export const BODY_MOVES = {
  bite: { clip: 'Attack', at: [0, 0.42, 0.62, 1.25] },
  rush: { clip: 'Sprint_Loop', at: [0, 0, 0, 0] },
  aim: { clip: 'Pistol_Aim_Neutral', at: [0, 0, 0, 0] },
};
