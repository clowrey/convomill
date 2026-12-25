// next_inserts.js - the question "Can it cut straight down?" in a tool's form on the tools page: only there for a cutter with inserts, or
// one whose words say something about its middle. The answer is kept in its words, where the planner reads it (part_inserts.js).
import { insertOf, asksCenter, withCenter } from '../../planner/tools/part_inserts.js';

/** words, dia: the form's fields; el: makes an element (page.js). It comes and goes under the words while these are typed */
export function centerField(words, dia, el) {
  const row = el('label', 'wide', 'Can it cut straight down?'), pick = el('select');
  pick.append(...[['', 'No, nothing cuts at its center'], ['1', 'Yes, it cuts to its center']].map(([value, text]) => { const o = el('option', '', text); o.value = value; return o; }));
  row.append(pick);
  const look = () => {
    const tool = { comment: words.value, diameter: Number(dia.value) || 1 };
    if (!asksCenter(tool)) { row.remove(); return; }
    pick.value = insertOf(tool).center ? '1' : '';
    if (!row.isConnected || row.previousElementSibling !== words.parentElement) words.parentElement.after(row);
  };
  pick.onchange = () => { words.value = withCenter(words.value, !!pick.value); look(); };
  words.addEventListener('input', look);
  look();
}
