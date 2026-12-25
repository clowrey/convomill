// welcome.js - what somebody sees first on the public page (online-copy/offline.js sets window.publicCopy): what this is in one sentence, three things to try and a
// few examples. It goes away for good as soon as one of them is pressed. At a machine it is never there. No page of its own (test_welcome.mjs).

import { PICTURES } from './welcome_pictures.js';

/** the examples with a picture (welcome_pictures.js): [program, what it is] */
export const EXAMPLES = [['electronics_box.ngc', 'A box'], ['compass_rose.ngc', 'An engraving'], ['star_knob.ngc', 'A rounded knob']];
/** the vise in the picture, as long as nobody has said which one the shop has: here that is only a picture */
export const viseHere = (own, here) => own || (here ? { kind: 'six9' } : null);
/** is it to be seen? kept: what the browser remembers */
export const isShown = (here, kept) => !!here && kept !== 'done';

/**
 * box: an empty, hidden element. ctx: {el, here: it is the public page, keep: {get, set}, watch(), size(), own(), open(name)}
 * -> {render(), done()}
 */
export function createWelcome(box, ctx) {
  const { el } = ctx;
  const done = () => { if (box.hidden) return; ctx.keep.set('welcome', 'done'); box.hidden = true; box.replaceChildren(); };
  const button = (words, does, kind = '') => { const b = el('button', kind, words); b.type = 'button'; b.onclick = () => { done(); does(); }; return b; };
  return {
    done,
    render() {
      if (!isShown(ctx.here, ctx.keep.get('welcome', ''))) { box.hidden = true; return; }
      if (!box.hidden) return;
      const go = el('div', 'extras'), off = el('button', 'quiet', '\u00d7');
      off.type = 'button'; off.title = 'Close this'; off.setAttribute('aria-label', 'Close this'); off.onclick = done;
      go.append(button('Watch it being cut', ctx.watch, 'solid'), button('Change a size', ctx.size), button('Try your own part', ctx.own));
      box.replaceChildren(off, el('p', 'what', 'From a drawing to a finished milling program, right here in your browser. Free and open source.'), go);
      const row = el('div', 'shown');
      row.append(...EXAMPLES.map(([n, words]) => { const b = button('', () => ctx.open(n)), i = el('img'); i.src = PICTURES[n.replace(/\..*$/, '')] || ''; i.alt = ''; i.width = 160; i.height = 110; b.append(i, el('span', '', words)); return b; }));
      box.append(row);
      box.hidden = false;
    },
  };
}
