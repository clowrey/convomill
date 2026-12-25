// next_save.js - is the open project saved? A word beside its name says it, and before another project takes its place one small sheet asks "Save it first?": Save, Don't save, Cancel. One question,
// never two, and none where all of it is saved. What there is to save is told by whoever has it (page.js); what is typed and not made is kept by next_waiting.js as well, so that a page that is shut
// loses nothing: saved means that somebody said so. Looks: next_save.css. Tests: test_next_save.mjs.

/** ['the new sizes', 'how it is held'] -> 'the new sizes and how it is held' */
export const listed = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0] || '');
/** what stands beside the name: {text, tone}, or null: nothing is open. what: the list of what is not saved */
export const savedWord = ({ open, what }) => (!open ? null : what.length ? { text: 'Not saved', tone: 'not' } : { text: 'Saved', tone: '' });
/** a name as a file can have it */
export const cleanName = (text) => String(text || '').normalize('NFKD').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 36);

/**
 * The sheet. box: its element, over the whole page. ctx: {el, page: what is out of reach meanwhile, file(): saves the project as a file of its own, or null}
 * ask({name, what: [words], newName: a name is asked for, and this one proposed, only: Save itself was pressed, so there is nothing to ask but the name, file: it can be saved as a file, too}) -> Promise of {save: true, name} | {save: false} | null: stay
 */
export function createSaveSheet(box, ctx) {
  const { el } = ctx;
  let answer = null, from = null;
  const button = (text, act, cls = '') => { const b = el('button', cls, text); b.type = 'button'; b.onclick = act; return b; };
  function done(v) {
    if (!answer) return;
    const tell = answer;
    answer = null;
    box.hidden = true;
    box.replaceChildren();
    if (ctx.page) ctx.page.inert = false;
    if (from && from.isConnected !== false && from.focus) from.focus({ preventScroll: true });
    tell(v);
  }
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); } });
  box.onclick = (e) => { if (e.target === box) done(null); };
  return {
    get open() { return !!answer; },
    shut: () => done(null),
    ask({ name, what, newName, only = false, file = false }) {
      done(null);
      from = (box.ownerDocument || document).activeElement;
      return new Promise((tell) => {
        answer = tell;
        const card = el('form', 'save-card'), title = el('h2', '', only ? `Save ${name}` : `Save ${name} first?`), row = el('div', 'save-row'), save = el('button', 'solid', 'Save'), field = newName === undefined ? null : el('input');
        title.setAttribute('id', 'save-title');
        save.type = 'submit';
        row.append(save, ...(only ? [] : [button('Don\u2019t save', () => done({ save: false }))]), button('Cancel', () => done(null), 'quiet'));
        card.append(title, el('p', '', `Not saved: ${listed(what)}.`));
        if (field) {
          const l = el('label', 'called');
          Object.assign(field, { value: newName, autocomplete: 'off', spellcheck: false, maxLength: 36 });
          l.append(el('span', '', 'Name'), field);
          card.append(l);
        }
        card.append(row);
        if (file && ctx.file) card.append(button('Save it as a file, too (.millpart)', () => ctx.file(), 'quiet save-file'));
        card.onsubmit = (e) => {
          e.preventDefault();
          const called = field ? cleanName(field.value) : '';
          if (field && !called) { field.focus(); return; }
          done({ save: true, name: called });
        };
        box.replaceChildren(card);
        box.hidden = false;
        if (ctx.page) ctx.page.inert = true;
        (field || save).focus();
        if (field) field.select();
      });
    },
  };
}
