// part_whole_text.js - the programs of a part's holdings as one program text, with a stop between them (part_whole.js). G-code and conversational.
// No page here (tested with node --test).
//
// Every holding has a work offset of its own: G54 the first, G55 the second, and so on (E1, E2 in the control's own words); with a zero for every vise each
// holding takes the next so many of them. Why not one offset that is moved at every turn: nothing that an earlier holding needs is ever written over. So the
// next part of a row begins without setting anything, a run that was stopped can be taken up again at any holding, the table of offsets shows an operator which zero is
// whose, and the lengths of the tools stay good (tool_lengths.py): they count from a zero that is still there.
//
// What the page, the service (turned_zero.py) and people read in it, the same in both kinds:
//   (HOLDING 2 OF 3: BOTTOM UP)                 the holding begins here; ", PART 4 OF 6" when it is made for one part after the other
//   (HOLDING 2 OF 3: SOFT JAWS)                 what is cut here is not the part, but the jaws that hold it in the next holding (soft_jaws.js), whose zero is the same place
//   (ZERO G55 IS G54 X0 Y-1.25 Z0.5)            against the stop its zero is so far from that earlier holding's, in the program's units
//   (MSG, TURN THE PART OVER ...) and M0        the machine waits here, the tool up and out of the way, spindle and coolant off
export const ZEROS = ['G54', 'G55', 'G56', 'G57', 'G58', 'G59', 'G59.1', 'G59.2', 'G59.3'];

const OWN = /^(?:N\d+\(T\)|\()THE RAW BLOCK'S |EACH WITH A ZERO OF ITS OWN|\)E1 TO E\d, WHICH ARE/;          // (which zeros those of the first holding are: here they are others)
const plain = (s) => String(s).toUpperCase().replace(/[×]/g, 'X').replace(/°/g, ' DEG').replace(/[()$;%]/g, ' ').replace(/[^\x20-\x7E]/g, ' ').replace(/ +/g, ' ').trim();
/** words in lines no longer than this, for G-code */
export function inLines(text, wide) {
  const out = [''];
  for (const w of plain(text).split(' ')) if (!out[out.length - 1] || (out[out.length - 1] + ' ' + w).length <= wide) out[out.length - 1] += (out[out.length - 1] ? ' ' : '') + w; else out.push(w);
  return out;
}
/** The same for the control. A text of it ends at a '#': '#8-32 tap' would be nothing at all in it, so it is NO.8-32 (plainWords() in next_steps.js has it back) */
export const wrapped = (text, wide) => inLines(plain(text).replace(/#(?=\d)/g, 'NO.').replace(/ *#/g, ''), wide);

/**
 * parts: the holdings in their order, [{program: its own text, title: 'Bottom up', notes: [how it is held], times: how often it is made one after the other (1),
 *   again: what is said before the second and the next of those, zero: zeroFrom()'s or null, stop: before it {x, y, up: where the tool waits, in the program of the holding before it, inches, words, short: said instead when they are too many for one line}}]
 * o: {kind: 'ngc' | 'dp', mm, vises: how many zeros each holding needs (1)}
 * -> {text, marks: [{holding, part, from, to: its lines, stop: the line of its M0 (0: the first), change: of its first tool change, zeros: its offsets}], error}
 */
export function joinPrograms(parts, { kind = 'ngc', mm = false, vises = 1 } = {}) {
  if (parts.length * vises > ZEROS.length) return { text: '', marks: [], error: `${parts.length} holdings in ${vises} vises with a zero each need ${parts.length * vises} work offsets, and there are ${ZEROS.length}. Make it for fewer vises, or type how far it is from one to the next` };
  const k = mm ? 25.4 : 1, out = [], marks = [], n4 = (v) => { const s = (v * k).toFixed(mm ? 3 : 4); return /^-?0\.0*$/.test(s) ? '0' : s.replace(/\.?0+$/, ''); };
  const dp = kind === 'dp';
  let seq = 0, id = 9000;
  const event = (ev, words) => out.push(`N${seq += 2}(${ev})${words}$`), note = (s) => { if (dp) for (const t of wrapped(s, 58)) event('T', t); else for (const t of inLines(s, 200)) out.push(`(${t})`); };
  const point = (s) => (s.includes('.') ? s : `${s}.`);                                 // (the control reads X2 as 0.0002)
  parts.forEach((h, n) => {
    const at = n * vises;
    for (let time = 1; time <= (h.times || 1); time++) {
      const mark = { holding: n + 1, part: h.times > 1 ? time : 0, from: 0, to: 0, stop: 0, change: 0, zeros: ZEROS.slice(at, at + vises) }, lines = h.program.replace(/\s+$/, '').split('\n');
      const says = () => {
        note(`Holding ${n + 1} of ${parts.length}: ${h.title}${h.times > 1 ? `, part ${time} of ${h.times}` : ''}`);
        if (time < 2) for (const t of h.notes || []) note(t);
        if (n && h.zero) for (let v = 0; v < vises; v++) note(`Zero ${ZEROS[at + v]} is ${ZEROS[(h.zero.of || 0) + v]} X${n4(h.zero.add[0])} Y${n4(h.zero.add[1])} Z${n4(h.zero.add[2])}`);
      };
      if (out.length) {
        mark.from = out.length + 1;
        says();
        const s = h.stop, words = plain(time > 1 ? h.again || s.words : s.words);
        if (dp) {
          event('0', `Z${point(n4(s.up))}`);
          event('0', `X${point(n4(s.x))}Y${point(n4(s.y))}`);
          for (const t of wrapped(words, 58)) event('T', t);
          event('9', 'M0');
        } else {
          out.push(`G0 Z${n4(s.up)}`, `G0 X${n4(s.x)} Y${n4(s.y)}`);
          if (words.length > 220) inLines(words, 180).forEach((t) => out.push(`(${t})`));
          out.push(`(MSG, ${words.length > 220 ? plain(s.short || 'Turn the part as it is said above') : words})`, 'M0');
        }
        mark.stop = out.length;
      }
      if (dp) {
        // events are numbered through, and a Repeat says from which one on
        let more = seq;
        const body = lines.filter((l, i) => !(i === 0 && /^\(/.test(l)) && l !== 'END');
        if (!out.length) out.push(lines[0]);
        for (const l of body) {
          if (n && OWN.test(l)) continue;
          const m = /^N(\d+)\((\w)\)(.*)\$$/.exec(l);
          if (!m) { out.push(l); continue; }
          let [, no, ev, words] = m;
          if (ev === '9' && words === 'M30') continue;
          if (ev === 'S' && marks.length) continue;                                     // (its units are said once)
          if (ev === '9' && /^E\d+$/.test(words)) words = `E${Number(words.slice(1)) + at}`;
          if (ev === '6') words = words.replace(/^F(\d+)/, (_q, f) => `F${Number(f) + more}`);
          seq = Number(no) + more;
          out.push(`N${seq}(${ev})${words}$`);
          if (!mark.from) { if (ev === 'T' && /^MADE FROM THE PART/.test(words)) { mark.from = out.length + 1; says(); more = seq - Number(no); } }
          if (!mark.change && ev === '9' && /^M6T/.test(words)) mark.change = out.length;
        }
      } else {
        const ids = new Map();
        for (const l of lines) {
          if ((n && OWN.test(l)) || /^M30\s*$/.test(l)) continue;
          const o = /^o(\d+)( .*)$/.exec(l), w = ZEROS.indexOf(l.trim());
          if (o) { if (!ids.has(o[1])) ids.set(o[1], ++id); out.push(`o${ids.get(o[1])}${o[2]}`); } else out.push(w >= 0 ? ZEROS[w + at] : l);
          if (!mark.from && marks.length === 0 && out.length === 1) { mark.from = 2; says(); }
          if (!mark.change && /^T\d+ M6\b/.test(l)) mark.change = out.length;
        }
      }
      mark.to = out.length;
      marks.push(mark);
    }
  });
  if (dp) { event('9', 'M30'); out.push('END'); } else out.push('M30');
  marks[marks.length - 1].to = out.length;
  return { text: out.join('\n') + '\n', marks, error: '' };
}

/** what is kept with the program of its holdings, for the page: small enough to go along with the list of its cuts */
export function keptWhole(made) {
  if (!made.holdings || !made.holdings.length) return {};
  const holdings = made.holdings.map((h) => ({ n: h.n, ...(h.fixture ? { fixture: true, shape: h.shape, needs: h.needs } : {}), side: h.side, face: h.face, setup: h.setup, origin: h.origin, words: h.words, stand: h.stand, say: h.say || '', how: h.how, turn: h.turn && { rows: h.turn.rows, shift: h.turn.shift, axis: h.turn.axis }, zero: h.zero,
    times: h.times, ...(h.copies ? { copies: h.copies, block: h.block && { min: h.block.min, max: h.block.max } } : {}), box: h.box, ...(h.size ? { size: h.size.map((v) => +v.toFixed(5)) } : {}), minutes: h.minutes, changes: h.changes, tools: h.tools, ok: h.ok, errors: h.errors.slice(0, 3), left: h.left.slice(0, 4) }));
  return { whole: { raw: made.raw, holdings, ways: made.ways, never: made.never || '', check: { ...made.check, left: made.check.left.slice(0, 12) } } };
}
