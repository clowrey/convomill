// next_material.js - the list to choose a material from: the everyday ones first, the others behind "More", and below it the one plain line that says
// what the chosen one needs. What there is, and in which words, is in part_materials.js.
import { MATERIALS, EVERYDAY, labelOf, needOf } from '../../planner/speeds-and-feeds/part_materials.js';

const MORE = 'more';
/** el: the page's own maker of elements; now: the material's key; set(key): another one was chosen */
export function materialPick(el, now, set) {
  const box = el('div', 'material'), list = el('select'), need = el('p', 'dim');
  let chosen = MATERIALS[now] ? now : EVERYDAY[0];
  const option = (id) => { const o = el('option', '', id === MORE ? 'More\u2026' : labelOf(id)); o.value = id; return o; };
  // one of the others that is chosen stands in the short list as well
  const fill = (all) => {
    list.replaceChildren(...EVERYDAY.map(option), ...(all ? Object.keys(MATERIALS).filter((id) => !EVERYDAY.includes(id)).map(option) : [...(EVERYDAY.includes(chosen) ? [] : [option(chosen)]), option(MORE)]));
    list.value = chosen;
  };
  const say = () => { need.textContent = needOf(chosen); need.hidden = !needOf(chosen); };
  list.setAttribute('aria-label', 'Material');
  list.onchange = (e) => {
    if (list.value === MORE) {
      if (e && e.stopPropagation) e.stopPropagation();        // (nothing is chosen yet)
      fill(true);
      try { list.showPicker(); } catch { /* it opens with the next tap */ }
      return;
    }
    chosen = list.value;
    say();
    set(chosen);
  };
  fill(false);
  say();
  box.append(list, need);
  return box;
}
