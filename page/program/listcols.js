// Size the N and event-name columns of an event listing to what the program holds (monospace,
// so 1ch is one character): room for N9999 at least, the longest name, and no more.
// Used by the AUTO listing (app.js), the PROGRAM editor (editor.js) and CATALOG previews (catalog.js).
export function fitEventColumns(ol, seqCh, evCh, extraCh = 0) {
  ol.style.setProperty('--seqw', `${Math.max(5, seqCh) + 0.5}ch`);
  ol.style.setProperty('--evw', `${Math.min(24, Math.max(8, evCh)) + extraCh + 0.5}ch`);
}
