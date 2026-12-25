// catalog.js - CATALOG page: browse the program files, preview one, load / edit / delete it.
//
// The list is the same set of files the keypad's CATALOG mode shows. Picking a file shows its
// listing (ConvoMill events decoded) and draws its toolpath in the right-hand preview without
// loading it. LOAD puts it in the machine; EDIT loads it and opens the PROGRAM editor; DELETE
// (tap twice) moves it to .deleted/ in its folder, so it can be recovered.

import { fitEventColumns } from '../../page/program/listcols.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// where a program comes from, in the colours of the new interface (page.js FROM)
const FROM = { prompt: ['PROMPT', 'Made by the assistant from words or a picture'], step: ['STEP', 'Its part is a STEP file'], dxf: ['DXF', 'Its part is made from a flat drawing'], svg: ['SVG', 'Its part is made from a drawing of a drawing program'], python: ['PYTHON', 'Its part is a build123d script'], gcode: ['G-CODE ONLY', 'No part behind it: nothing to compare the cut with'] };
const fromKinds = (o) => ((o && o.from) || []).map((k) => (FROM[k] ? `<span class="kind from-${k}" title="${esc(FROM[k][1] + (o.prompt ? `: ${o.prompt}` : o.step || o.dxf || o.svg ? `: ${o.step || o.dxf || o.svg}` : ''))}">${FROM[k][0]}</span>` : '')).join('');

function when(ts) {
  const d = new Date(ts * 1000);
  const now = new Date();
  const hm = d.toTimeString().slice(0, 5);
  if (d.toDateString() === now.toDateString()) return `today ${hm}`;
  return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' })} ${hm}`;
}
const size = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

export function formatCatalogEventLine(text, preview, lineNo) {
  const s = String(text || '');
  const m = s.match(/^\s*(?:\/\s*)?N([\d.]+)\(\s*([0-9A-Z])\s*(?:G?\s*(\d+))?\s*\)(.*?)\$?\s*$/i);
  if (!m) return null;
  const seq = m[1];
  const code = m[2].toUpperCase();
  const parenG = m[3] ? parseInt(m[3], 10) : null;
  let rest = m[4] || '';
  const evMeta = preview && preview.events ? preview.events[lineNo] : null;

  let evLabel = `(${code}) ${(preview && preview.titles && preview.titles[code]) || ''}`.trim();
  if (code === 'X') {
    let g = evMeta && evMeta.cycle_g != null ? evMeta.cycle_g : parenG;
    let hadLeadingG = false;
    if (g == null) {
      const gm = rest.match(/^\s*G\s*(\d+)(?=\s|[A-Z]|$)/i) || rest.match(/\bG\s*(\d+)(?=\s|[A-Z]|$)/i);
      if (gm) {
        g = parseInt(gm[1], 10);
        hadLeadingG = /^\s*G\s*\d+(?=\s|[A-Z]|$)/i.test(rest);
      }
    } else if (!parenG && /^\s*G\s*\d+(?=\s|[A-Z]|$)/i.test(rest)) {
      hadLeadingG = true;
    }
    const cycName = (evMeta && evMeta.cycle_name)
      || (g != null && preview && preview.cycles ? preview.cycles[String(g)] : '')
      || '';
    if (evMeta && evMeta.cycle_label) {
      evLabel = evMeta.cycle_label;
      if (hadLeadingG) rest = rest.replace(/^\s*G\s*\d+\s*/i, '');
    } else if (g != null && cycName) {
      evLabel = `X${g} ${cycName}`;
      if (hadLeadingG) rest = rest.replace(/^\s*G\s*\d+\s*/i, '');
    }
  }

  const words = code === 'T' ? rest : rest.replace(/([A-Z])/gi, ' $1').trim();
  return { seq, code, evLabel, words };
}

export function createCatalog(ctx) {
  let items = [];
  let loaded = '';
  let sel = null;
  let kind = 'all';
  let sort = 'name';
  let preview = null;
  let armedDel = null;

  async function load() {
    const r = await fetch('/api/catalog');
    const d = await r.json();
    items = d.items;
    loaded = d.loaded;
    $('cat-folder').textContent = `Folder: ${d.folder}`;
    const list = visible();
    if (!sel || !list.some((it) => it.name === sel)) sel = list.length ? list[0].name : null;
    render();
    if (sel) pick(sel, true);
    else ctx.showPreview(null);
  }

  function visible() {
    const q = $('cat-search').value.trim().toLowerCase();
    return items
      .filter((it) => kind === 'all' || it.kind === kind)
      .filter((it) => !q || it.name.toLowerCase().includes(q) || (it.title || '').toLowerCase().includes(q))
      .sort((a, b) => (sort === 'date' ? b.mtime - a.mtime : a.name.localeCompare(b.name, undefined, { numeric: true })));
  }

  function render() {
    const list = visible();
    $('cat-count').textContent = `${list.length} of ${items.length}`;
    const ol = $('cat-list');
    ol.textContent = '';
    for (const it of list) {
      const li = document.createElement('li');
      li.dataset.name = it.name;
      if (it.name === sel) li.classList.add('sel');
      const isLoaded = it.name.toUpperCase() === loaded.toUpperCase();
      li.innerHTML = `<div class="r1"><span class="nm" title="${esc(it.name)}">${esc(it.name)}</span>`
        + `<span class="kind ${it.kind}">${it.kind === 'dp' ? 'CONVOMILL' : 'G-CODE'}</span>`
        + fromKinds(it.origin)
        + (isLoaded ? '<span class="kind loaded">LOADED</span>' : '')
        + `<span class="when">${esc(when(it.mtime))}</span></div>`
        + `<div class="r2"><span class="ttl">${esc(it.title || '—')}</span>`
        + `<span class="cnt">${it.count} ${it.kind === 'dp' ? 'events' : 'lines'}</span></div>`;
      li.onclick = () => pick(it.name);
      li.ondblclick = () => act('load');
      ol.appendChild(li);
    }
  }

  async function pick(name, quiet = false) {
    sel = name;
    for (const li of $('cat-list').querySelectorAll('li')) li.classList.toggle('sel', li.dataset.name === name);
    const it = items.find((x) => x.name === name);
    if (!it) return;
    if (!quiet) $('cat-list').querySelector('li.sel')?.scrollIntoView({ block: 'nearest' });
    $('cat-name').textContent = it.name;
    const badge = $('cat-badge');
    badge.textContent = it.name.toUpperCase() === loaded.toUpperCase() ? 'LOADED' : '';
    badge.className = 'pill' + (badge.textContent ? ' ok' : '');
    $('cat-info').textContent = `${it.kind === 'dp' ? 'ConvoMill' : 'G-code'} · ${it.count} ${it.kind === 'dp' ? 'events' : 'lines'} · ${size(it.size)} · ${when(it.mtime)}`;
    $('cat-edit').disabled = it.kind !== 'dp';
    $('cat-lines').innerHTML = '<li class="dim">reading…</li>';
    const r = await fetch(`/api/catalog/preview?name=${encodeURIComponent(name)}`);
    const p = await r.json();
    if (sel !== name) return;     // the operator moved on meanwhile
    preview = p;
    renderLines(p);
    $('cat-err').textContent = p.ok ? '' : (p.error || 'This program does not translate');
    ctx.showPreview(p.result && p.result.segments.length ? p.result : null, name, p.workpiece, { ...p, catalogName: name });
  }

  function renderLines(p) {
    const ol = $('cat-lines');
    ol.textContent = '';
    const lines = p.lines || [];
    let seqCh = 0;
    let evCh = 0;
    for (let i = 0; i < lines.length; i += 1) {
      const text = lines[i];
      const li = document.createElement('li');
      const parsed = p.kind === 'dp' ? formatCatalogEventLine(text, p, i + 1) : null;
      if (parsed) {
        li.innerHTML = `<span class="seq">N${esc(parsed.seq)}</span>`
          + `<span class="ev" title="${esc(parsed.evLabel)}">${esc(parsed.evLabel)}</span>`
          + `<span class="w" title="${esc(parsed.words)}">${esc(parsed.words)}</span>`;
        seqCh = Math.max(seqCh, String(parsed.seq).length + 1);
        evCh = Math.max(evCh, String(parsed.evLabel).length);
      } else {
        li.className = 'raw';
        li.textContent = text;
        li.title = text;
      }
      ol.appendChild(li);
    }
    fitEventColumns(ol, seqCh, evCh);
  }

  async function act(action) {
    if (!sel) return;
    const r = await fetch('/api/catalog', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, name: sel }),
    });
    const res = await r.json();
    if (!res.ok) { ctx.toast(res.message || 'Not possible now'); return; }
    ctx.info(res.message);
    if (action === 'edit') { ctx.openEditor(); return; }
    await load();
  }

  $('cat-load').onclick = () => act('load');
  $('cat-edit').onclick = () => act('edit');
  $('cat-del').onclick = () => {
    const b = $('cat-del');
    if (armedDel) {
      clearTimeout(armedDel);
      armedDel = null;
      b.textContent = 'DELETE';
      b.classList.remove('armed');
      act('delete');
      return;
    }
    b.textContent = `DELETE ${sel}?`;
    b.classList.add('armed');
    armedDel = setTimeout(() => { armedDel = null; b.textContent = 'DELETE'; b.classList.remove('armed'); }, 3000);
  };
  $('cat-search').oninput = () => { render(); const v = visible(); if (v.length && !v.some((x) => x.name === sel)) pick(v[0].name); };
  $('cat-search').onkeydown = (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); act('load'); }
    else if (ev.key === 'Escape') { $('cat-search').value = ''; $('cat-search').blur(); render(); }
    else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); step(ev.key === 'ArrowDown' ? 1 : -1); }
  };
  for (const b of document.querySelectorAll('#cat-kind button')) {
    b.onclick = () => { kind = b.dataset.kind; for (const o of document.querySelectorAll('#cat-kind button')) o.classList.toggle('on', o === b); render(); };
  }
  for (const b of document.querySelectorAll('#cat-sort button')) {
    b.onclick = () => { sort = b.dataset.sort; for (const o of document.querySelectorAll('#cat-sort button')) o.classList.toggle('on', o === b); render(); };
  }

  function step(d) {
    const v = visible();
    const i = v.findIndex((x) => x.name === sel);
    const j = Math.max(0, Math.min(v.length - 1, i + d));
    if (v[j]) pick(v[j].name);
  }

  // With nothing focused: letters/digits go to the search box, arrows move, Enter loads.
  document.addEventListener('keydown', (ev) => {
    if (!ctx.active() || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    if (document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); step(ev.key === 'ArrowDown' ? 1 : -1); }
    else if (ev.key === 'Enter') { ev.preventDefault(); act('load'); }
    else if (ev.key.length === 1 && /[0-9A-Za-z._-]/.test(ev.key)) {
      ev.preventDefault();
      const s = $('cat-search');
      s.focus();
      s.value += ev.key;
      s.oninput();
    }
  });

  return { load, onState(st) { if (st.program_file && st.program_file.toUpperCase() !== loaded.toUpperCase() && items.length) { loaded = st.program_file; render(); } } };
}