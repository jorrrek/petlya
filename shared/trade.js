// Money: what the two merchants buy and sell. Prices by rank of the thing, in coins.
export const TRADER = { id: 'trader', x: 10.6, z: 188, rot: -Math.PI / 2, r: 4, name: 'Лавочник' }; // at the door of the store
export const SMITH = { x: 11.4, z: 172, rot: -Math.PI / 2, r: 4.5, name: 'Кузнец' };
export const ROAMER = { id: 'roamer', r: 4.5, name: 'Бродячий торговец' };
export const ASK = [0, 4, 12, 20, 20], GIVES = [0, 1, 3, 7, 15];
/** How much of a thing goes for one coin. */
export const BARTER = { hide: 3, bone: 4 };
export const STOCK = { trader: [1, 1, 1, 1, 2], roamer: [2, 2, 3] };
