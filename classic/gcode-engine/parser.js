// parser.js - turns one line of RS274NGC text into a block description (an AST), the way
// LinuxCNC 2.9's reader (interp_read.cc) does: spaces and tabs are removed outside comments,
// everything outside comments is case-folded, expressions are kept as trees and evaluated
// later (at execution time, against the parameter values of that moment).
//
// parseLine(text) -> {
//   empty: bool,              nothing to execute (blank line or only a ';' comment)
//   percent: bool,            the line is a lone '%'
//   blockDelete: bool,        leading '/'
//   nWord: string|null,       the N number text, as written (for the rs274 'N' column)
//   comments: [string],       ( ) comments in order (case kept)
//   words: [{letter, expr}],  letter is one of a-z, '$', '@', '^' ; expr is an expression node
//   assigns: [{target, expr}] target: {kind:'num', index: expr} | {kind:'name', name}
//   o: null | {label, keyword, expr|null, args:[expr]}
// }
// Parse errors throw GcodeError (message only; the caller adds file/line).

export class GcodeError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GcodeError';
  }
}

const UNARY = new Set(['abs', 'acos', 'asin', 'atan', 'cos', 'exp', 'fix', 'fup', 'ln', 'round', 'sin',
  'sqrt', 'tan', 'exists']);

// Binary operators: name -> precedence (LinuxCNC precedence(): logical 2, relational 3,
// plus-like 4, times-like 5, power 6). Same precedence evaluates left to right.
const BINOPS = [
  // longest first so '**' wins over '*'
  ['**', 'pow', 6],
  ['*', 'mul', 5], ['/', 'div', 5], ['mod', 'mod', 5],
  ['+', 'add', 4], ['-', 'sub', 4],
  ['eq', 'eq', 3], ['ne', 'ne', 3], ['gt', 'gt', 3], ['ge', 'ge', 3], ['lt', 'lt', 3], ['le', 'le', 3],
  ['and', 'and', 2], ['or', 'or', 2], ['xor', 'xor', 2],
];
export const PRECEDENCE = Object.fromEntries(BINOPS.map(([, op, p]) => [op, p]));

const O_KEYWORDS = ['sub', 'endsub', 'call', 'do', 'while', 'if', 'elseif', 'else', 'endif', 'break',
  'continue', 'endwhile', 'return', 'repeat', 'endrepeat'];

const WORD_LETTERS = new Set('abcdefghijklmpqrstuvwxyz$@^'.split(''));

// Step 1: split the raw line into "code" (spaces removed, lowercased) with comment markers.
// Returns {code, comments} where code contains \u0000 at each comment position (removed later).
function closeAndDowncase(raw) {
  let code = '';
  const comments = [];
  let i = 0;
  const n = raw.length;
  while (i < n) {
    const c = raw[i];
    if (c === '(') {
      const end = raw.indexOf(')', i + 1);
      if (end < 0) throw new GcodeError('Unclosed comment found');
      const text = raw.slice(i + 1, end);
      if (text.includes('(')) throw new GcodeError('Nested comment found');
      comments.push(text);
      code += '\u0000';
      i = end + 1;
    } else if (c === ')') {
      throw new GcodeError('Unopened comment found');
    } else if (c === ';') {
      break; // rest of the line is a comment
    } else if (c === ' ' || c === '\t' || c === '\r' || c === '\n') {
      i++;
    } else {
      code += c.toLowerCase();
      i++;
    }
  }
  return { code, comments };
}

class Reader {
  constructor(code) {
    this.s = code;
    this.i = 0;
  }
  peek(k = 0) { return this.s[this.i + k]; }
  eof() { return this.i >= this.s.length; }
  startsWith(t) { return this.s.startsWith(t, this.i); }
  skipComments() { while (this.s[this.i] === '\u0000') this.i++; }
  error(msg) { throw new GcodeError(msg); }
}

// read_real_number: optional sign(s) then digits and at most one '.', no exponent.
function readNumber(r) {
  const start = r.i;
  let sign = 1;
  while (r.peek() === '+' || r.peek() === '-') {
    if (r.peek() === '-') sign = -sign;
    r.i++;
  }
  const ds = r.i;
  let dot = false;
  while (!r.eof()) {
    const c = r.peek();
    if (c >= '0' && c <= '9') r.i++;
    else if (c === '.' && !dot) { dot = true; r.i++; }
    else break;
  }
  const txt = r.s.slice(ds, r.i);
  if (txt === '' || txt === '.') {
    r.i = start;
    r.error('Bad number format');
  }
  return { t: 'num', v: sign * parseFloat(txt.startsWith('.') ? '0' + txt : txt) };
}

function readName(r) {
  // after '<' ; read up to '>'
  const end = r.s.indexOf('>', r.i);
  if (end < 0) r.error('Named parameter not terminated');
  const name = r.s.slice(r.i, end).replace(/\u0000/g, '');
  if (name === '') r.error('Named parameter name is empty');
  r.i = end + 1;
  return name;
}

// '#' already consumed
function readParamRef(r) {
  const c = r.peek();
  if (c === '<') {
    r.i++;
    return { t: 'named', name: readName(r) };
  }
  // numbered: index is a real value (digits, #..., [expr], function)
  const index = readRealValue(r);
  return { t: 'param', index };
}

function readUnary(r, name) {
  // name already consumed; expects '[' expr ']'
  if (r.peek() !== '[') r.error(`Left bracket missing after unary operation name`);
  if (name === 'exists') {
    r.i++;
    if (r.peek() !== '#' || r.peek(1) !== '<') r.error('EXISTS argument must be a named parameter');
    r.i += 2;
    const pname = readName(r);
    if (r.peek() !== ']') r.error('Right bracket missing after EXISTS argument');
    r.i++;
    return { t: 'exists', name: pname };
  }
  const arg = readBracketExpr(r);
  if (name === 'atan') {
    if (r.peek() !== '/') r.error('Slash missing after first atan argument');
    r.i++;
    if (r.peek() !== '[') r.error('Left bracket missing after slash with atan');
    const arg2 = readBracketExpr(r);
    return { t: 'atan', y: arg, x: arg2 };
  }
  return { t: 'fn', name, arg };
}

function readBracketExpr(r) {
  // at '['
  r.i++;
  const e = readExpression(r);
  if (r.peek() !== ']') r.error('Unclosed expression');
  r.i++;
  return e;
}

export function readRealValue(r) {
  r.skipComments();
  const c = r.peek();
  if (c === undefined) r.error('No characters found in reading real value');
  if (c === '[') return readBracketExpr(r);
  if (c === '#') {
    r.i++;
    return readParamRef(r);
  }
  if (c === '+' || c === '-') {
    const c1 = r.peek(1);
    if (c1 !== undefined && !(c1 >= '0' && c1 <= '9') && c1 !== '.') {
      r.i++;
      const v = readRealValue(r);
      return c === '-' ? { t: 'neg', arg: v } : v;
    }
    return readNumber(r);
  }
  if ((c >= '0' && c <= '9') || c === '.') return readNumber(r);
  if (c >= 'a' && c <= 'z') {
    for (const name of UNARY) {
      if (r.startsWith(name)) {
        const after = r.s[r.i + name.length];
        if (after === '[') {
          r.i += name.length;
          return readUnary(r, name);
        }
      }
    }
    if ('acefl rst'.includes(c)) r.error('Unknown word starting with ' + c);
    r.error('Unknown word where unary operation could be');
  }
  r.error(`Bad character '${c}' used`);
}

function readBinop(r) {
  for (const [txt, op] of BINOPS) {
    if (r.startsWith(txt)) {
      r.i += txt.length;
      return op;
    }
  }
  return null;
}

// read_real_expression body (inside brackets): value (op value)* with precedence.
function readExpression(r) {
  const values = [readRealValue(r)];
  const ops = [];
  for (;;) {
    r.skipComments();
    if (r.peek() === ']' || r.eof()) break;
    const op = readBinop(r);
    if (!op) r.error('amoxengl'.includes(r.peek()) ? `Unknown operation name starting with ${r.peek()}` : 'Unknown operation');
    // reduce while the stacked operator has precedence >= op (left to right)
    while (ops.length && PRECEDENCE[ops[ops.length - 1]] >= PRECEDENCE[op]) {
      const right = values.pop();
      const left = values.pop();
      values.push({ t: 'bin', op: ops.pop(), left, right });
    }
    ops.push(op);
    values.push(readRealValue(r));
  }
  while (ops.length) {
    const right = values.pop();
    const left = values.pop();
    values.push({ t: 'bin', op: ops.pop(), left, right });
  }
  return values[0];
}

function readOWord(r, out) {
  // at 'o'
  r.i++;
  let label;
  if (r.peek() === '<') {
    r.i++;
    label = readName(r);
  } else {
    const num = readRealValue(r);
    if (num.t !== 'num') r.error('O-word number must be a plain number');
    label = String(Math.round(num.v));
  }
  r.skipComments();
  let keyword = null;
  for (const k of O_KEYWORDS.slice().sort((a, b) => b.length - a.length)) {
    if (r.startsWith(k)) {
      keyword = k;
      r.i += k.length;
      break;
    }
  }
  if (!keyword) r.error('Unknown control statement in O-word');
  const o = { label, keyword, expr: null, args: [] };
  r.skipComments();
  if (keyword === 'call') {
    while (!r.eof()) {
      r.skipComments();
      if (r.eof()) break;
      if (r.peek() !== '[') r.error('Subroutine call arguments must be in brackets');
      o.args.push(readBracketExpr(r));
      if (o.args.length > 30) r.error('Too many subroutine parameters');
    }
  } else if (['while', 'if', 'elseif', 'repeat', 'return', 'endsub'].includes(keyword)) {
    if (r.peek() === '[') o.expr = readBracketExpr(r);
    else if (['while', 'if', 'elseif', 'repeat'].includes(keyword)) r.error(`Left bracket missing after '${keyword}'`);
  }
  r.skipComments();
  if (!r.eof()) r.error('Unexpected text after O-word statement');
  out.o = o;
}

const lineCache = new Map();

// Parse one physical line. Results are cached by text (blocks are immutable).
export function parseLine(raw) {
  let b = lineCache.get(raw);
  if (b) {
    if (b instanceof GcodeError) throw b;
    return b;
  }
  try {
    b = parseLineUncached(raw);
  } catch (e) {
    if (e instanceof GcodeError && lineCache.size < 50000) lineCache.set(raw, e);
    throw e;
  }
  if (lineCache.size < 50000) lineCache.set(raw, b);
  return b;
}

function parseLineUncached(raw) {
  const out = {
    empty: false, percent: false, blockDelete: false, nWord: null,
    comments: [], words: [], assigns: [], o: null,
  };
  const trimmed = raw.replace(/[\r\n]+$/, '');
  if (/^\s*%\s*$/.test(trimmed)) {
    out.percent = true;
    out.empty = true;
    return out;
  }
  const { code, comments } = closeAndDowncase(trimmed);
  out.comments = comments;
  const r = new Reader(code);
  r.skipComments();
  if (r.peek() === '/') {
    out.blockDelete = true;
    r.i++;
  }
  r.skipComments();
  if (r.peek() === 'n') {
    r.i++;
    const s = r.i;
    while (!r.eof() && /[0-9.]/.test(r.peek())) r.i++;
    if (r.i === s) r.error('Bad format line number');
    out.nWord = code.slice(s, r.i);
  }
  r.skipComments();
  if (r.peek() === 'o') {
    readOWord(r, out);
    return out;
  }
  const seen = new Set();
  while (!r.eof()) {
    r.skipComments();
    if (r.eof()) break;
    const c = r.peek();
    if (c === '#') {
      r.i++;
      let target;
      if (r.peek() === '<') {
        r.i++;
        target = { kind: 'name', name: readName(r) };
      } else {
        target = { kind: 'num', index: readRealValue(r) };
      }
      r.skipComments();
      if (r.peek() !== '=') r.error('Equal sign missing in parameter setting');
      r.i++;
      out.assigns.push({ target, expr: readRealValue(r) });
      continue;
    }
    if (WORD_LETTERS.has(c)) {
      r.i++;
      const expr = readRealValue(r);
      if (c !== 'g' && c !== 'm') {
        if (seen.has(c)) r.error(`Multiple ${'uvw'.includes(c) ? c.toUpperCase() : c} words on one line`);
        seen.add(c);
      }
      out.words.push({ letter: c, expr });
      continue;
    }
    if (c === 'n') r.error('Line number N word not at start of line');
    if (c === 'o') r.error('O-word must be at the start of the line');
    r.error(`Bad character '${c}' used`);
  }
  out.empty = out.words.length === 0 && out.assigns.length === 0 && out.comments.length === 0;
  return out;
}

// Quick label/keyword scan of an o-word line without a full parse (used while skipping).
export function peekOWord(raw) {
  // strip comments/spaces cheaply
  let s = '';
  let depth = 0;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (depth) {
      if (c === ')') depth = 0;
      continue;
    }
    if (c === '(') { depth = 1; continue; }
    if (c === ';') break;
    if (c === ' ' || c === '\t' || c === '\r') continue;
    s += c;
  }
  s = s.toLowerCase();
  let i = 0;
  if (s[i] === '/') i++;
  if (s[i] === 'n') {
    i++;
    while (i < s.length && /[0-9.]/.test(s[i])) i++;
  }
  if (s[i] !== 'o') return null;
  i++;
  let label;
  if (s[i] === '<') {
    const end = s.indexOf('>', i);
    if (end < 0) return null;
    label = s.slice(i + 1, end);
    i = end + 1;
  } else {
    const m = /^[0-9.]+/.exec(s.slice(i));
    if (!m) return null;
    label = String(Math.round(parseFloat(m[0])));
    i += m[0].length;
  }
  const rest = s.slice(i);
  let keyword = null;
  for (const k of O_KEYWORDS.slice().sort((a, b) => b.length - a.length)) {
    if (rest.startsWith(k)) { keyword = k; break; }
  }
  if (!keyword) return null;
  return { label, keyword };
}
