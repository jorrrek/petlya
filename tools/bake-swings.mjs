// Writes shared/swings.js: where the fist and the weapon really are during the cut of every move.
// Enemies hurt exactly along these paths, so a strike can be dodged by looking at it.  node tools/bake-swings.mjs
import fs from 'node:fs/promises';
import { MOVES } from '../shared/moves.js';
import { humanRig } from './rig.mjs';

const STEPS = 24, RIGS = { man: 'foes/bandit_b', dead: 'foes/dead_a', brute: 'foes/brute' }, out = [];
for (const [body, model] of Object.entries(RIGS)) {
  const rig = await humanRig(model);
  out.push(`  ${body}: {`);
  for (const [name, { clip, at: [, b, c] }] of Object.entries(MOVES)) {
    const rows = [];
    for (let i = 0; i <= STEPS; i++) {
      rig.pose(clip, b + ((c - b) * i) / STEPS);
      const [fist, end] = rig.weapon('r', 1);
      rows.push([...fist.toArray(), ...end.sub(fist).toArray()].map((v) => +v.toFixed(2)));
    }
    out.push(`    ${name}: ${JSON.stringify(rows)},`);
  }
  out.push('  },');
}
await fs.writeFile(new URL('../shared/swings.js', import.meta.url), `// Made by tools/bake-swings.mjs, do not edit.
// Per body and move, ${STEPS + 1} moments of the cut: fist x, y, z and the unit direction of the weapon, in the body's own frame.
export const SWINGS = {
${out.join('\n')}
};
`);
