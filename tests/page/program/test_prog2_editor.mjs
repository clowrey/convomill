// prog2.js as a whole, on a stand-in page and service: what is typed gets into the program, or nothing is cut as if it had.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createProg2 } from '../../../page/program/prog2.js';

const wait = (ms = 0) => new Promise((r) => { setTimeout(r, ms); });
function page() {
  const els = {};
  const make = (id) => { const on = {}; return { id, value: '', selectionStart: 0, selectionEnd: 0, scrollTop: 0, hidden: false, textContent: '', className: '', innerHTML: '', style: {},
    addEventListener: (n, f) => { (on[n] ||= []).push(f); }, fire: (n, e = {}) => { for (const f of on[n] || []) f({ preventDefault() {}, ...e }); },
    focus() {}, setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; }, setRangeText(t, a, b) { this.value = this.value.slice(0, a) + t + this.value.slice(b); }, setPointerCapture() {} }; };
  globalThis.document = { getElementById: (id) => (els[id] ||= make(id)), addEventListener() {}, activeElement: null };
  globalThis.getComputedStyle = () => ({ lineHeight: '26px', paddingTop: '6px' });
  // the service: a program's text, and what it says of another; slow: how long an answer takes
  const srv = { text: '(A)\nN1(9)M5$\nEND', over: '', slow: 0, slowGet: 0, sets: [], checks: 0, down: false, lose: false, no: '' };
  const editor = () => ({ text: srv.text, over: srv.over, events: [{ id: '9', title: 'M', fields: [] }, { id: 'T', title: 'TEXT', fields: [] }], cycles: [], cycle_groups: [], prog_name: 'A' });
  globalThis.fetch = async (_url, o) => {
    const then = editor();
    await wait(o ? srv.slow : srv.slowGet || srv.slow);
    if (!o && !srv.down) return { json: async () => then };       // as it was when it was asked
    if (srv.down) throw new Error('no connection');
    const q = JSON.parse(o.body), bad = q.text ? q.text.split('\n').findIndex((l) => /BAD/.test(l)) : -1;
    if (q.action === 'undo') { srv.text = '(A)\nN1(9)M5$\nEND'; return { json: async () => ({ ok: true, message: 'Reverted last edit', editor: editor() }) }; }
    if (q.action === 'check_text') srv.checks += 1;
    if (q.action === 'check_text') return { json: async () => ({ ok: true, name: 'A', text: q.text, messages: bad < 0 ? [] : [{ line: bad + 1, level: 'error', text: 'bad' }], seq_of_line: {} }) };
    if (srv.no) return { json: async () => ({ ok: false, message: srv.no, editor: editor() }) };
    if ((q.over || '') !== srv.over || (q.base !== undefined && q.base.trim() !== srv.text.trim())) return { json: async () => ({ ok: false, changed: true, editor: editor() }) };
    srv.sets.push(q.text); srv.text = q.text;
    if (srv.lose) { srv.lose = false; throw new Error('the answer was lost'); }
    return { json: async () => ({ ok: true, editor: editor() }) };
  };
  const said = { toast: [], kept: 0 };
  const ed = createProg2({ toast: (m) => said.toast.push(m), info() {}, onKept: () => { said.kept += 1; } });
  const ta = document.getElementById('p2-text');
  const type = (t) => { ta.value = t; ta.fire('input'); };
  return { ed, ta, srv, said, type };
}

test('typed text counts as not in the program until the service has it', async () => {
  const p = page();
  await p.ed.load();
  assert.equal(p.ed.unsaved(), false);
  p.type('(A)\nN1(9)M5$\nN2(T)HI$\nEND');
  assert.equal(p.ed.unsaved(), true);
  p.srv.slow = 15;
  const done = p.ed.put();
  assert.equal(p.ed.unsaved(), true);                     // on its way is not there yet
  assert.equal(await done, true);
  assert.equal(p.ed.unsaved(), false);
  assert.match(p.srv.text, /HI/);
});

test('left before its error was known: it is not in the program, and the page is told', async () => {
  const p = page();
  await p.ed.load();
  p.type('(A)\nN1(9)M5$\nBAD\nEND');                      // left at once: nobody has checked it yet
  assert.equal(p.ed.mayLeave(), true);
  await wait(20);
  assert.equal(p.said.kept, 1);
  assert.equal(p.ed.unsaved(), true);
  assert.equal(await p.ed.put(), false);
  assert.doesNotMatch(p.srv.text, /BAD/);
});

test('asked twice, the last text gets in', async () => {
  const p = page();
  await p.ed.load();
  p.srv.slow = 5;
  p.type('(A)\nN1(9)M5$\nN2(T)ONE$\nEND');
  const one = p.ed.put();
  await wait(12);
  p.type('(A)\nN1(9)M5$\nN2(T)ONE$\nN3(T)TWO$\nEND');
  const two = p.ed.put();
  await one;
  assert.equal(await two, true);
  assert.match(p.srv.text, /TWO/);
  assert.equal(p.ed.unsaved(), false);
});

test('text typed for one program is never put over another', async () => {
  for (const how of ['load', 'refresh', 'put']) {
    const p = page();
    await p.ed.load();
    p.type('(A)\nN1(9)M5$\nN2(T)MINE$\nEND');
    p.srv.text = '(B)\nN1(9)M9$\nEND';                    // another one is opened
    await p.ed[how]();
    await wait(10);
    assert.equal(p.srv.text, '(B)\nN1(9)M9$\nEND', how);
    assert.equal(p.ta.value, p.srv.text, how);
    assert.equal(p.ed.unsaved(), false, how);
    assert.match(p.said.toast.join(), /given up/, how);
  }
});

test('the program\'s own news leave what is being typed alone', async () => {
  const p = page();
  await p.ed.load();
  const typed = '(A)\nN1(9)M5$\nN2(T)MINE$\n\nEND';
  p.type(typed);
  await p.ed.refresh();
  assert.equal(p.ta.value, typed);
  p.srv.down = true;
  assert.equal(await p.ed.put(), false);                  // no connection: still typed, still not there
  assert.equal(p.ed.unsaved(), true);
});

test('a G-code program opened meanwhile is not replaced by the text typed for the one before it', async () => {
  for (const how of ['refresh', 'put']) {
    const p = page();
    await p.ed.load();
    p.type('(A)\nN1(9)M5$\nN2(T)MINE$\nEND');
    p.srv.over = 'plug.ngc';                              // the service still has A's text
    await p.ed[how]();
    await wait(10);
    assert.deepEqual([p.srv.sets.length, p.ed.unsaved()], [0, false], how);
    assert.match(p.said.toast.join(), /given up/, how);
    // opened knowingly over it, the text can go in
    p.type('(A)\nN1(9)M5$\nN2(T)AGAIN$\nEND');
    await p.ed.put();
    assert.equal(p.srv.sets.length, 1, how);
  }
});

test('refused by the service: said why, and a second tap leaves it out', async () => {
  const p = page();
  await p.ed.load();
  p.srv.no = 'The program has no events';
  p.type('');
  assert.equal(p.ed.mayLeave(), true);
  await wait(20);
  assert.equal(p.said.kept, 1);
  assert.match(p.said.toast.at(-1), /no events: fix it, or tap again to drop/);
  assert.equal(p.ed.mayLeave(), true);                    // the second tap
  await wait(20);
  assert.deepEqual([p.said.kept, p.ed.unsaved(), p.ta.value], [1, false, p.srv.text]);
});

test('the second tap says beforehand how much it drops', async () => {
  const p = page();
  await p.ed.load();
  p.type('(A)\nN1(9)M5$\nBAD\nN3(T)GOOD$\nEND');
  await p.ed.put();
  assert.equal(p.ed.mayLeave(), false);
  assert.match(p.said.toast.at(-1), /Line 3 .*all 2 lines/);
});

test('passing many lines asks the service once more, not once a line', async () => {
  const p = page();
  await p.ed.load();
  p.srv.slow = 5;
  p.type('(A)\nN1(9)M5$\nN2(T)ONE$\nEND');
  const all = Array.from({ length: 40 }, () => p.ed.put());
  await Promise.all(all);
  assert.ok(p.srv.checks <= 3, String(p.srv.checks));
});

test('an answer from before our own change is not taken for news', async () => {
  const p = page();
  await p.ed.load();
  p.srv.slowGet = 40;
  p.type('(A)\nN1(9)M5$\nN2(T)LINE$\nEND');
  const late = p.ed.refresh();                            // answered with the text from before LINE
  await wait(2);
  await p.ed.put();
  const typed = '(A)\nN1(9)M5$\nN2(T)LINE$\nN3(T)NEXT$\nEND';
  p.type(typed);
  await late;
  assert.equal(p.ta.value, typed);
  assert.doesNotMatch(p.said.toast.join(), /given up/);
});

test('UNDO while a line is on its way takes back that line', async () => {
  const p = page();
  await p.ed.load();
  p.srv.slow = 10;
  p.type('(A)\nN1(9)M5$\nN2(T)LINE$\nEND');
  p.ed.put();
  await document.getElementById('p2-undo').onclick();
  await wait(60);
  assert.doesNotMatch(p.srv.text, /LINE/);
  assert.equal(p.ta.value, p.srv.text);
  assert.equal(p.ed.unsaved(), false);
});

test('an answer that was lost does not cost what was typed after it', async () => {
  for (const how of ['put', 'refresh']) {
    const p = page();
    await p.ed.load();
    p.srv.lose = true;
    p.type('(A)\nN1(9)M5$\nN2(T)ONE$\nEND');
    assert.equal(await p.ed.put(), false);                // the program has it, and nobody knows
    const typed = '(A)\nN1(9)M5$\nN2(T)ONE$\nN3(T)TWO$\nEND';
    p.type(typed);
    await p.ed[how]();
    await p.ed.put();
    assert.equal(p.srv.text, typed, how);
    assert.doesNotMatch(p.said.toast.join(), /given up/, how);
  }
});
