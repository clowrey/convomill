// fake_page.mjs - as much of a browser's page as the page's own code needs, for tests in node: elements, their text and attributes, a
// simple reading of HTML, simple selectors, and events that go up. Nothing is laid out: every size is 0.
//   const page = createPage(html);  page.document, page.window;  el.fire('click'), el.type('1.25')
const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/;
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: '\u00a0', '#39': '\'' };
const plain = (s) => s.replace(/&(amp|lt|gt|quot|nbsp|#39);/g, (_m, k) => ENT[k]), safe = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

class Node0 {
  constructor() { this.parentNode = null; }
  get parentElement() { return this.parentNode instanceof Element0 ? this.parentNode : null; }
  remove() { if (this.parentNode) { this.parentNode.nodes = this.parentNode.nodes.filter((q) => q !== this); this.parentNode = null; } }
  replaceWith(...list) { const p = this.parentNode, i = p.nodes.indexOf(this); this.remove(); p.put(i, list); }
  after(...list) { this.parentNode.put(this.parentNode.nodes.indexOf(this) + 1, list); }
  before(...list) { this.parentNode.put(this.parentNode.nodes.indexOf(this), list); }
}
class Text0 extends Node0 { constructor(t) { super(); this.nodeType = 3; this.data = String(t); } get textContent() { return this.data; } }
class List { constructor(e) { this.e = e; } get all() { return this.e.className.split(/\s+/).filter(Boolean); } contains(c) { return this.all.includes(c); } add(...c) { this.e.className = [...new Set([...this.all, ...c])].join(' '); } remove(...c) { this.e.className = this.all.filter((q) => !c.includes(q)).join(' '); } toggle(c, on = !this.contains(c)) { if (on) this.add(c); else this.remove(c); return on; } }

export class Element0 extends Node0 {
  constructor(tag, doc) {
    super();
    Object.assign(this, { nodeType: 1, tagName: tag, nodes: [], attrs: new Map(), heard: new Map(), ownerDocument: doc, scrollTop: 0, scrollLeft: 0, scrollHeight: 0, clientWidth: 0, clientHeight: 0, scrollWidth: 0 });
    this.classList = new List(this);
    this.style = { setProperty() {} };
    this.dataset = new Proxy({}, { get: (_t, k) => (typeof k === 'string' ? this.attrs.get(`data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`) : undefined), set: (_t, k, v) => { this.setAttribute(`data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`, v); return true; }, has: (_t, k) => this.attrs.has(`data-${k}`) });
  }
  // attributes
  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  removeAttribute(k) { this.attrs.delete(k); }
  hasAttribute(k) { return this.attrs.has(k); }
  get attributes() { return [...this.attrs].map(([name, value]) => ({ name, value })); }
  get className() { return this.attrs.get('class') || ''; }
  set className(v) { this.attrs.set('class', String(v)); }
  get id() { return this.attrs.get('id') || ''; }
  get hidden() { return this.attrs.has('hidden'); }
  set hidden(v) { if (v) this.attrs.set('hidden', ''); else this.attrs.delete('hidden'); }
  get disabled() { return this.attrs.has('disabled'); }
  set disabled(v) { if (v) this.attrs.set('disabled', ''); else this.attrs.delete('disabled'); }
  get value() { if (this.typed !== undefined) return this.typed; if (this.tagName === 'select') { const o = this.querySelector('option'); return o ? o.value : ''; } if (this.tagName === 'option') return this.attrs.get('value') ?? this.textContent; return this.attrs.get('value') || ''; }
  set value(v) { this.typed = String(v); }
  // what is in it
  get childNodes() { return this.nodes; }
  get children() { return this.nodes.filter((q) => q.nodeType === 1); }
  get childElementCount() { return this.children.length; }
  get firstElementChild() { return this.children[0] || null; }
  get lastElementChild() { return this.children.at(-1) || null; }
  get lastChild() { return this.nodes.at(-1) || null; }
  get firstChild() { return this.nodes[0] || null; }
  get nextElementSibling() { const c = this.parentNode ? this.parentNode.children : []; return c[c.indexOf(this) + 1] || null; }
  get previousElementSibling() { const c = this.parentNode ? this.parentNode.children : []; return c[c.indexOf(this) - 1] || null; }
  put(i, list) { const all = list.filter((q) => q !== null && q !== undefined).map((q) => (q instanceof Node0 ? q : new Text0(q))); for (const q of all) q.remove(); this.nodes.splice(i, 0, ...all); for (const q of all) q.parentNode = this; }
  append(...list) { this.put(this.nodes.length, list); }
  prepend(...list) { this.put(0, list); }
  appendChild(q) { this.append(q); return q; }
  replaceChildren(...list) { for (const q of [...this.nodes]) q.remove(); this.append(...list); }
  get textContent() { return this.nodes.map((q) => q.textContent).join(''); }
  set textContent(t) { this.replaceChildren(...(t === '' || t === null ? [] : [String(t)])); }
  get innerText() { return this.textContent; }
  get innerHTML() { return this.nodes.map((q) => (q.nodeType === 3 ? safe(q.data) : q.outerHTML)).join(''); }
  set innerHTML(t) { this.replaceChildren(); read(t, this, this.ownerDocument); }
  get outerHTML() { return `<${this.tagName}${[...this.attrs].map(([k, v]) => ` ${k}="${safe(v)}"`).join('')}>${VOID.test(this.tagName) ? '' : `${this.innerHTML}</${this.tagName}>`}`; }
  // finding
  matches(sel) { return sel.split(/,(?![^(]*\))/).some((s) => fits(this, steps(s.trim()))); }
  closest(sel) { for (let e = this; e; e = e.parentElement) if (e.matches(sel)) return e; return null; }
  contains(q) { for (let e = q; e; e = e.parentNode) if (e === this) return true; return false; }
  querySelectorAll(sel) { const out = [], go = (e) => { for (const c of e.children) { if (c.matches(sel)) out.push(c); go(c); } }; go(this); return out; }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  get isConnected() { return this.ownerDocument.documentElement.contains(this); }
  get offsetParent() { for (let e = this; e; e = e.parentElement) if (e.hidden) return null; return this.isConnected ? this.parentElement : null; }
  // events and what a person does
  addEventListener(name, fn, first = false) { if (first === true || (first && first.capture)) name = `${name} first`; this.heard.set(name, [...(this.heard.get(name) || []), fn]); }
  removeEventListener(name, fn) { for (const n of [name, `${name} first`]) this.heard.set(n, (this.heard.get(n) || []).filter((q) => q !== fn)); }
  fire(name, more = {}) {
    const e = { type: name, target: this, button: 0, stopped: false, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, ...more };
    const up = [];
    for (let q = this; q; q = q.parentNode) up.unshift(q);
    for (const q of up) if (!e.stopped) for (const fn of q.heard.get(`${name} first`) || []) fn(e);          // (from the outside in, as in a browser)
    for (let q = this; q && !e.stopped; q = q.parentNode) { if (typeof q[`on${name}`] === 'function') q[`on${name}`](e); for (const fn of q.heard.get(name) || []) fn(e); }
    return e;
  }
  dispatchEvent(e) { this.fire(e.type, e); return true; }
  click() { if (!this.disabled) this.fire('click'); }
  type(text) { this.focus(); this.value = text; this.fire('input'); }
  choose(v) { if (![...this.querySelectorAll('option')].some((o) => o.value === String(v))) throw new Error(`${v} is not to be chosen`); this.focus(); this.value = v; this.fire('input'); this.fire('change'); }
  focus() { if (this.ownerDocument.activeElement !== this) { this.ownerDocument.activeElement = this; this.fire('focus'); } }
  blur() { if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body; }
  select() {}
  setSelectionRange() {}
  scrollIntoView() {}
  setPointerCapture() {}
  getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 }; }
  getScreenCTM() { return { a: 0.4, d: 0.4, e: 10, f: 300 }; }
}
/** 'a.b > c' as [[test, ...], '>' or ' ', ...], the last one first */
function steps(sel) {
  const parts = sel.replace(/\s*>\s*/g, '>').match(/(?:\[[^\]]*\]|\([^)]*\)|[^\s>])+|[\s>]+/g) || [];
  return parts.map((p) => (/^[\s>]+$/.test(p) ? (p.includes('>') ? '>' : ' ') : p)).reverse();
}
function one(e, part) {
  let s = part;
  while (s) {
    const m = s.match(/^(?:([\w*-]+)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:([~^$*]?=)"?([^"\]]*)"?)?\]|:(not|is)\(([^)]*)\)|:([\w-]+))/);
    if (!m) throw new Error(`fake_page: no such selector ${part}`);
    const [all, tag, id, cls, attr, how, val, fn, inside] = m;
    if (tag && tag !== '*' && e.tagName !== tag) return false;
    if (id && e.id !== id) return false;
    if (cls && !e.classList.contains(cls)) return false;
    if (attr && !(e.hasAttribute(attr) && (!how || (how === '=' ? e.getAttribute(attr) === val : how === '*=' ? e.getAttribute(attr).includes(val) : how === '^=' ? e.getAttribute(attr).startsWith(val) : e.getAttribute(attr).endsWith(val))))) return false;
    if (fn && e.matches(inside) !== (fn === 'is')) return false;
    s = s.slice(all.length);
  }
  return true;
}
function fits(e, [first, how, ...rest]) {
  if (!one(e, first)) return false;
  if (!how) return true;
  if (how === '>') return !!e.parentElement && fits(e.parentElement, rest);
  for (let q = e.parentElement; q; q = q.parentElement) if (fits(q, rest)) return true;
  return false;
}
function read(html, into, doc) {
  const open = [into];
  for (const [, tag, close, name, attrs, self, text] of String(html).matchAll(/(<!--[^]*?-->|<!DOCTYPE[^>]*>)|<\/([\w-]+)>|<([\w-]+)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/gi)) {
    if (tag) continue;
    if (text !== undefined) { open.at(-1).append(plain(text)); continue; }
    if (close) { if (open.length > 1) open.pop(); continue; }
    const e = new Element0(name, doc);
    for (const [, k, v = ''] of attrs.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)) e.setAttribute(k, plain(v));
    open.at(-1).append(e);
    if (!self && !VOID.test(name)) open.push(e);
  }
}
export function createPage(html = '<html><head></head><body></body></html>') {
  const document = Object.assign(new Element0('#document', null), { nodeType: 9 });
  document.ownerDocument = document;
  read(html, document, document);
  Object.assign(document, { createElement: (t) => new Element0(t.toLowerCase(), document), createTextNode: (t) => new Text0(t), getElementById: (id) => document.querySelector(`#${id}`) });
  Object.defineProperties(document, { documentElement: { get: () => document.children[0] }, body: { get: () => document.querySelector('body') } });
  document.activeElement = document.body;
  return { document };
}
