// part_places.js - where each of several copies of a part lies (part_copies.js, which plans them). Apart, for the first picture waits for it (page/first_look.js).
/** where each of them is, from where the part was planned: [[x, y]], left to right, the front row first */
export function placesOf(c) {
  if (!c) return [[0, 0]];
  return Array.from({ length: c.count }, (_v, n) => (c.wcs ? [0, 0] : [c.from[0] + (n % c.nx) * c.stepX, c.from[1] + Math.floor(n / c.nx) * c.stepY]));
}
