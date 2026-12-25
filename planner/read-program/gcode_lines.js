// gcode_lines.js - one line of G-code, taken apart so that a word of it can be changed and all else stays as somebody wrote it. For programs that
// were made elsewhere: it also takes what LinuxCNC does not, such as X=1.5, X1,5, ,R.25 or a text in quotes. Pure: no page.

const NUMBER = /[+-]?\s*(?:\d+(?:\.\d*)?|\.\d+)/y;
const PLAIN = /^(?:N\d+ ?)?(?:G0?1 ?)?(?:[XYZF]-?\d*\.\d* ?)+$/;           // a straight move with points in all its numbers: there is nothing to say of it
/** is it such a line? Programs over curved faces are made of them */
export const isPlain = (raw) => PLAIN.test(raw);

const OWN_O = /^O\s*(?:<|\[|#|\d+\s*(?:sub|endsub|call|if|else|elseif|endif|while|endwhile|do|repeat|endrepeat|return|break|continue)\b)/i;
/** where the sum or variable that begins at k ends */
function pastSum(raw, k) {
  if (raw[k] === '-') k += 1;
  if (raw[k] === '#') return k + /^#+(?:<[^>]*>|\d+)?/.exec(raw.slice(k))[0].length;
  for (let deep = 0; k < raw.length; k += 1) { if (raw[k] === '[') deep += 1; else if (raw[k] === ']' && (deep -= 1) === 0) return k + 1; }
  return k;
}

/**
 * {raw, words: [{a: 'X', v: 1.5, t: '1.5', at, to, point: a point was written, comma: a comma in the place of the point, eq: X=1.5}], notes: [{at, to, text, open: it is
 *  not closed, deep: there are ( ) in it, semi: it begins with ;}], strange: [{at, to, text}], slash: it begins with /, tape: it is a % line, expr: it has # or [ ] in it, o: an O word of
 *  LinuxCNC's own (sub, call, if ...), number: the program's number O1234}. at and to are places in raw. ',R.25' is the word ',R'; v is NaN where LinuxCNC has to work it out
 */
export function takeApart(raw) {
  const out = { raw, words: [], notes: [], strange: [], slash: false, tape: false, expr: false, o: false, number: null }, n = raw.length;
  let i = 0, begun = false;
  const odd = (to) => { const last = out.strange.at(-1); if (last && last.to === i) { last.to = to; last.text = raw.slice(last.at, to); } else out.strange.push({ at: i, to, text: raw.slice(i, to) }); i = to; };
  while (i < n) {
    const c = raw[i];
    if (c === ' ' || c === '\t' || c === '\r') { i += 1; continue; }
    if (c === '(') {
      let deep = 0, most = 0, k = i;
      for (; k < n; k += 1) { if (raw[k] === '(') { deep += 1; most = Math.max(most, deep); } else if (raw[k] === ')') { deep -= 1; if (!deep) break; } }
      const open = k >= n, to = open ? n : k + 1;
      out.notes.push({ at: i, to, text: raw.slice(i + 1, open ? n : k).trim(), open, deep: most > 1, semi: false });
      i = to;
      continue;
    }
    if (c === ';') { out.notes.push({ at: i, to: n, text: raw.slice(i + 1).trim(), open: false, deep: false, semi: true }); break; }
    if (!begun && c === '%') { out.tape = true; break; }
    if (!begun && c === '/') { out.slash = true; i += 1; continue; }
    if (!begun && /[:Oo]/.test(c)) {
      const rest = raw.slice(i);
      if (c !== ':' && OWN_O.test(rest)) { out.o = out.expr = true; break; }
      const m = /^[:Oo]\s*(\d+)/.exec(rest);
      if (m) { begun = true; out.number = { v: Number(m[1]), at: i, to: i + m[0].length }; i += m[0].length; continue; }
    }
    if (c === '#') {                                // #1 = ...: the rest of it is a sum
      out.expr = begun = true;
      while (i < n && raw[i] !== '(' && raw[i] !== ';') i += 1;
      continue;
    }
    if (c === '[') { out.expr = begun = true; i = pastSum(raw, i); continue; }
    begun = true;
    if (c === '"') { const k = raw.indexOf('"', i + 1); odd(k < 0 ? n : k + 1); continue; }
    const at = i;
    let a = c.toUpperCase(), k = i + 1;
    if (c === ',') { a = ',' + (raw[k] || '').toUpperCase(); k += 1; }
    if (!/^,?[A-Z]$/.test(a)) { odd(i + 1); continue; }
    while (raw[k] === ' ') k += 1;
    const eq = raw[k] === '=';
    if (eq) { k += 1; while (raw[k] === ' ') k += 1; }
    if (raw[k] === '#' || raw[k] === '[' || (raw[k] === '-' && /[#[]/.test(raw[k + 1] || ''))) {        // LinuxCNC works it out
      out.expr = true;
      i = pastSum(raw, k);
      out.words.push({ a, v: NaN, t: raw.slice(k, i), at, to: i, point: true, comma: false, eq });
      continue;
    }
    NUMBER.lastIndex = k;
    const m = NUMBER.exec(raw);
    if (!m) { let to = k; while (to < n && /[\w.]/.test(raw[to])) to += 1; odd(Math.max(i + 1, to)); continue; }
    let to = k + m[0].length, t = m[0].replace(/\s+/g, '');
    const more = raw[to] === ',' && !t.includes('.') ? /^,(\d+)/.exec(raw.slice(to)) : null;
    if (more) { t += '.' + more[1]; to += more[0].length; }
    out.words.push({ a, v: Number(t), t, at, to, point: t.includes('.'), comma: !!more, eq });
    i = to;
  }
  return out;
}

/** the word with this letter, or undefined */
export const word = (q, a) => q.words.find((w) => w.a === a);
export const has = (q, a, v) => q.words.some((w) => w.a === a && w.v === v);
export const codes = (q, a = 'G') => q.words.filter((w) => w.a === a).map((w) => w.v);

/** The line with some of its words changed: changes is a Map word -> its new text, '' to leave it out; add: words that go behind the last one, in front of a comment */
export function rewrite(q, changes, add = '') {
  const tail = q.words.reduce((m, w) => Math.max(m, w.to), 0);
  let s = q.raw;
  if (add) s = `${s.slice(0, tail)}${tail && !/\s$/.test(s.slice(0, tail)) ? ' ' : ''}${add}${s[tail] && s[tail] !== ' ' ? ' ' : ''}${s.slice(tail)}`;
  for (const [w, t] of [...changes].sort((a, b) => b[0].at - a[0].at)) {
    let to = w.to;
    if (!t) while (s[to] === ' ') to += 1;
    s = s.slice(0, w.at) + t + (t && /[A-Z0-9.]$/i.test(t) && t.includes(' ') && s[to] && s[to] !== ' ' ? ' ' : '') + s.slice(to);
  }
  return s.replace(/\s+$/, '');
}
/** is nothing left on it that the machine would do? */
export const isEmpty = (raw) => { const q = takeApart(raw); return !q.expr && !q.strange.length && !q.words.some((w) => w.a !== 'N'); };

/** a number as a program has it: never 1e-7, no zeros at its end */
export function short(v, places = 4) { const s = (Math.abs(v) < 0.5 * 10 ** -places ? 0 : v).toFixed(places); return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s; }
