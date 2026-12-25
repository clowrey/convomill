// view_menu.js - the menu behind View, over the 3D view: a press anywhere else and Escape shut it, so that it does not stay over the part on every other page; and when there
// is a way back to the finished part beside it. Without the page's own parts, so that it can be tried without a browser (test_view_menu.mjs).

/** doc: where presses and keys come in; pop: the menu, button: what opens it; shut(): closes it */
export function shutsByItself(doc, pop, button, shut) {
  doc.addEventListener('pointerdown', (e) => { if (!pop.hidden && !pop.contains(e.target) && !button.contains(e.target)) shut(); }, true);
  // (first of all that listen to Escape: one press, one thing)
  doc.addEventListener('keydown', (e) => { if (e.key !== 'Escape' || pop.hidden) return; e.preventDefault(); e.stopPropagation(); shut(); button.focus(); }, true);
}
/** is "Finished part" offered? Wherever something else is in the view: the middle of the cutting, or the colours of Compare. at: {cuts: there is a program, playing, busy, preview, home, showing} */
export const wayBack = ({ cuts, playing, busy, preview, home, showing }) => !!cuts && !playing && !busy && !preview && (showing === 'compare' || (showing === 'stock' && !home));
