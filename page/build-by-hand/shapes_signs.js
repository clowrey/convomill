// shapes_signs.js - the small line drawings of the ready-made shapes of Build (shapes.js), for its panel, the list at the left and the bar: seen from above as they lie on the plate,
// 24 by 20, what is cut in blue (class lit). signOf(row) says which one a line of the table has.
const c = (x, y, r, cls = '') => `<circle${cls ? ` class="${cls}"` : ''} cx="${x}" cy="${y}" r="${r}"/>`, four = (dx, dy, r = 1.1) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => c(12 + i * dx, 10 + j * dy, r, 'lit')).join(''), box = (w, h, r = 1) => `<rect x="${12 - w / 2}" y="${10 - h / 2}" width="${w}" height="${h}" rx="${r}"/>`;
const hex = (r, cls = '') => `<path${cls ? ` class="${cls}"` : ''} d="M${[0, 1, 2, 3, 4, 5].map((i) => `${(12 + r * Math.cos(i * Math.PI / 3)).toFixed(1)} ${(10 + r * Math.sin(i * Math.PI / 3)).toFixed(1)}`).join('L')}Z"/>`;
const DRAWN = {
  ready: `${c(6.5, 6.5, 3.6, 'lit')}${c(6.5, 6.5, 1.2)}<rect class="lit" x="13.5" y="3" width="7" height="7" rx="1"/><path class="lit" d="M3 14h7v3H3zM14 13.5l3.5 4 3.5-4z"/>`,
  own: `<rect x="2" y="2" width="20" height="16" rx="2" stroke-dasharray="3 2"/>${box(9, 7, 1).replace('<rect', '<rect class="lit"')}${four(7.4, 5.4, 1.2)}`,
  motor: `${box(17, 17, 1.5)}${c(12, 10, 4.2, 'lit')}${c(12, 10, 1)}${four(6, 6)}`,
  bearing: `${c(12, 10, 8, 'lit')}${c(12, 10, 3)}${[0, 1, 2, 3, 4, 5].map((i) => c((12 + 5.5 * Math.cos(i * Math.PI / 3)).toFixed(1), (10 + 5.5 * Math.sin(i * Math.PI / 3)).toFixed(1), 1.2)).join('')}`,
  bush: `${c(12, 10, 8)}${c(12, 10, 5.6, 'lit')}${c(12, 10, 3.6)}`,
  oring: `${c(12, 10, 8.2, 'lit')}${c(12, 10, 5.6, 'lit')}<circle cx="12" cy="10" r="6.9" stroke-dasharray="2 1.6"/>`,
  pin: `<path d="M9 2.5h6M9 2.5v10h6v-10"/><path class="lit" d="M4 8.5h5v9h6v-9h5"/>`,
  fan: `${box(18, 18, 2)}${c(12, 10, 6.8, 'lit')}<path d="M12 10c-1-4 3-5 3-5M12 10c4-1 5 3 5 3M12 10c1 4-3 5-3 5M12 10c-4 1-5-3-5-3"/>${four(7.2, 7.2, 0.9)}`,
  hex: `${hex(8, 'lit')}${c(12, 10, 3.4)}`,
  slot: `<rect class="lit" x="3" y="6.5" width="18" height="7" rx="3.5"/>${c(8, 10, 2)}<path d="M12.5 10h5m-1.8-1.8L17.5 10l-1.8 1.8"/>`,
  insert: `${c(12, 10, 6.5, 'lit')}<path d="M8 6.5h8M8 9h8M8 11.5h8M8 14h8"/>`,
  magnet: `${c(12, 10, 7, 'lit')}<path d="M8.5 13V7l3.5 4 3.5-4v6"/>`,
  rail: `<rect x="1.5" y="6" width="21" height="8" rx="0.8"/>${[5, 12, 19].map((x) => c(x, 10, 1.5, 'lit')).join('')}`,
  block: `<path d="M1 8.5h5M1 11.5h5M18 8.5h5M18 11.5h5"/>${box(12, 15, 1)}${four(3.6, 5)}`,
  profile: `<path d="M3 2h7v4H8v3h8V6h-2V2h7v16H3z"/>${c(12, 14, 1.8, 'lit')}`,
  two: `${box(20, 9, 1.5)}${c(12, 10, 2.8)}${c(5, 10, 1.4, 'lit')}${c(19, 10, 1.4, 'lit')}`,
  grid: [5, 12, 19].flatMap((x) => [4, 10, 16].map((y) => c(x, y, 1.5, 'lit'))).join(''),
  round: `${c(12, 10, 7.5, 'lit')}<path d="M12 5v10M7 10h10"/>`,
  button: `${c(12, 10, 8)}${c(12, 10, 5.4, 'lit')}`,
  screen: `<rect x="1.5" y="2.5" width="21" height="13" rx="1"/><path d="M8 18.5h8"/>${[[8.5, 6], [15.5, 6], [15.5, 12], [8.5, 12]].map(([x, y]) => c(x, y, 1, 'lit')).join('')}`,
  flange: `${c(12, 10, 8.6)}${c(12, 10, 3.2, 'lit')}${four(4.3, 4.3)}`,
  hinge: `<path d="M12 2v16M3 3.5h18v13H3z"/>${[[7, 7], [7, 13], [17, 7], [17, 13]].map(([x, y]) => c(x, y, 1.1, 'lit')).join('')}`,
  handle: `<path d="M4 13V7q0-3 3-3h10q3 0 3 3v6"/>${c(4, 15, 1.6, 'lit')}${c(20, 15, 1.6, 'lit')}`,
};
export const READY_SIGNS = Object.fromEntries(Object.entries(DRAWN).map(([name, inside]) => [name === 'ready' ? name : `made-${name}`, `<svg viewBox="0 0 24 20" aria-hidden="true">${inside}</svg>`]));
/** the sign of a group in the panel, and of a line of the table */
export const GROUP_SIGN = { motor: 'motor', bearing: 'bearing', oring: 'oring', pin: 'pin', fan: 'fan', screw: 'hex', rail: 'block', opening: 'flange', fitting: 'handle' };
export const signOf = (r) => `made-${{ hex: 'hex', wire: 'insert', rivet: 'insert', clinch: 'insert', slot: 'slot', magnet: 'magnet', bush: 'bush', guide: r.t === 'four' ? 'block' : 'rail', din: 'rail', tslot: 'profile', shaft: 'two', grid: 'grid', gland: 'round', socket: 'round', button: 'button', vesa: 'screen', pipe: 'flange', hinge: 'hinge', handle: 'handle' }[r.f] || GROUP_SIGN[r.g] || 'round'}`;
