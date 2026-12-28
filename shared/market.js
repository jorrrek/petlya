export const DEN = { x: -2, z: 190, reach: 2.9 };
export const PRICE_RACCOON = 8, PURSE = 20, PAY_MS = 260;
export const GRAB_RADIUS = 14, GRAB_MS = 16000;

export const PANTHER_DEN = { x: 6, z: 188, reach: 2.9 };
export const STALLS = [
  { ...DEN, kind: 'raccoon', price: PRICE_RACCOON, name: 'Полоскун', call: 'Позвать енота' },
  { ...PANTHER_DEN, kind: 'panther', price: 12, name: 'Пантера', call: 'Позвать пантеру' },
];
export const nearestStall = (x, z) => STALLS.reduce((a, b) =>
  Math.hypot(x - a.x, z - a.z) <= Math.hypot(x - b.x, z - b.z) ? a : b);
