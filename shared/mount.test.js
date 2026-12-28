import test from 'node:test';
import assert from 'node:assert/strict';
import { raccoon } from '../client/src/raccoon.js';
import { HORSE, jumpMount, mountAir, newHorse, stepHorse } from './move.js';

test('Poloskun tucks all paws during the shared jump and returns to a level saddle', () => {
  const pet = raccoon(), [body, ...legs] = pet.group.children;
  const mount = newHorse(125, -85);
  assert.equal(jumpMount(mount), true);
  let rising = false, apex = false, falling = false;
  for (let i = 0; i < 60; i++) {
    stepHorse(mount, 0, 0, false, 1/60);
    const air = mountAir(mount);
    pet.animate(1/60, mount.v, air);
    if (air > .1 && air < .3) rising = body.rotation.x < 0;
    if (air > .49 && air < .51) apex = legs.every(leg => Math.abs(leg.rotation.x) > .9 && leg.position.y > .8);
    if (air > .7 && air < .9) falling = body.rotation.x > 0;
  }
  assert.ok(rising && apex && falling);
  assert.ok(Math.abs(body.rotation.x) < .001);
  assert.ok(legs.every(leg => Math.abs(leg.rotation.x) < .001));
  assert.equal(jumpMount(mount), false);
  stepHorse(mount, 0, 0, false, HORSE.recovery);
  assert.ok(jumpMount(mount));
});
