// ai.js - AI page: voice/text conversational programming and CAD/CAM assistant.

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function aiStatusBadge(aiState) {
  const s = String(aiState || 'IDLE').toUpperCase();
  if (s === 'BUSY') return { text: 'THINKING', cls: 'amber' };
  if (s === 'REC') return { text: 'RECORDING', cls: 'bad' };
  if (s === 'LIVE') return { text: 'LIVE', cls: 'ok' };
  return { text: 'IDLE', cls: 'ok' };
}

export function formatTurnActions(actions) {
  return (actions || [])
    .filter((a) => a && (a.tool || a.message))
    .map((a) => ({
      tool: String(a.tool || 'action'),
      ok: a.ok !== false,
      message: String(a.message || ''),
    }));
}

export function createAi(ctx) {
  let data = null;
  let lastAiVer = -1;
  let busySend = false;

  const inp = $('ai-input');

  async function load() {
    const r = await fetch('/api/ai');
    applySnapshot(await r.json());
  }

  function applySnapshot(snapshot) {
    data = snapshot;
    lastAiVer = Number(snapshot.version || 0);
    renderTop();
    renderSessions();
    renderLog();
  }

  function renderTop() {
    if (!data) return;
    const st = aiStatusBadge(data.state);
    const sp = $('ai-state-pill');
    sp.textContent = st.text;
    sp.className = 'pill ' + st.cls;

    const pp = $('ai-provider-pill');
    pp.textContent = data.has_api_key ? `GEMINI · ${data.model || 'NEON'}` : 'LOCAL PARSER';
    pp.className = 'pill ' + (data.has_api_key ? 'ok' : '');
    pp.title = data.has_api_key ? 'Using Gemini API key from environment/config' : 'No API key set — runs deterministic local parser offline';

    for (const b of document.querySelectorAll('#ai-mode-seg button')) {
      b.classList.toggle('on', b.dataset.mode === data.path_mode);
    }

    const active = data.state === 'BUSY' || data.state === 'REC' || data.state === 'LIVE';
    $('ai-stop').disabled = !active;
    $('ai-send').disabled = busySend || data.state === 'BUSY' || !data.available;
    $('ai-ptt').textContent = data.state === 'REC' ? 'STOP MIC' : 'TALK';
    $('ai-ptt').classList.toggle('on', data.state === 'REC');
    $('ai-ptt').disabled = data.state === 'BUSY' || !data.available;
    $('ai-replay').disabled = data.state === 'BUSY' || !(data.recordings && data.recordings.length);
    $('ai-undo').textContent = `UNDO EDIT${data.undo_depth ? ` (${data.undo_depth})` : ''}`;
    $('ai-undo').disabled = !data.undo_depth;
    $('ai-sessions-btn').textContent = `${data.active_session?.title ? data.active_session.title.slice(0, 16) : 'SESSIONS'} ▾`;
  }

  function renderSessions() {
    if (!data) return;
    const ol = $('ai-sess-list');
    ol.textContent = '';
    const activeId = data.active_session ? data.active_session.id : '';
    for (const s of data.sessions || []) {
      const li = document.createElement('li');
      if (s.id === activeId) li.classList.add('sel');
      li.innerHTML = `<span class="snm" title="${esc(s.title || s.id)}">${esc(s.title || s.id)}</span>`
        + `<span class="scnt dim">${Number(s.turn_count || 0)} turns</span>`;
      li.onclick = async () => {
        await postAi({ action: 'switch_session', id: s.id });
        $('ai-sess-pop').hidden = true;
      };
      ol.appendChild(li);
    }
  }

  function renderLog() {
    const box = $('ai-log');
    if (!data) return;
    if (!data.available) {
      box.innerHTML = `<div class="ai-empty warn">${esc(data.error || 'AI service unavailable')}</div>`;
      return;
    }
    const turns = data.turns || [];
    const pieces = [];
    if (!turns.length && data.state !== 'BUSY') {
      pieces.push(
        '<div class="ai-empty dim">Describe a part ("make a 4x4 aluminum plate with four 0.25 corner holes") or ask for a conversational block ("add a 2 by 1.5 frame mill 0.1 deep"). Changes update the program buffer directly — press CYCLE START to run.</div>',
      );
    }
    for (const t of turns) {
      if (t.type === 'summary') {
        pieces.push(`<div class="ai-turn summary"><div class="ai-meta">COMPACTED SUMMARY · ${esc(t.ts_hms || '')}</div><div class="ai-txt">${esc(t.summary || t.reply || '')}</div></div>`);
        continue;
      }
      const acts = formatTurnActions(t.actions);
      const thoughts = (t.thoughts || []).filter(Boolean);
      pieces.push(
        `<div class="ai-turn">`
        + `<div class="ai-meta"><span class="who-u">YOU</span><span>${esc(t.ts_hms || '')} · ${esc(t.mode || '')}</span></div>`
        + `<div class="ai-u">${esc(t.user_text || '')}</div>`
        + (thoughts.length ? `<details class="ai-think"><summary>Reasoning (${thoughts.length})</summary><pre>${esc(thoughts.join('\n'))}</pre></details>` : '')
        + (acts.length ? `<div class="ai-acts">${acts.map((a) => `<span class="kind ${a.ok ? 'loaded' : 'warn'}" title="${esc(a.message)}">${esc(a.tool)}: ${esc(a.message)}</span>`).join('')}</div>` : '')
        + (t.error ? `<div class="ai-err">${esc(t.error)}</div>` : '')
        + (t.reply ? `<div class="ai-a"><span class="who-a">AI</span> <span>${esc(t.reply)}</span></div>` : '')
        + `</div>`,
      );
    }
    if (data.state === 'BUSY') {
      const evs = (data.events || []).slice(-6).map((e) => `${e.ts} ${e.message}`).join('\n');
      pieces.push(
        `<div class="ai-turn live">`
        + `<div class="ai-meta"><span class="who-a">WORKING…</span></div>`
        + (data.live_thought ? `<details class="ai-think" open><summary>Live reasoning</summary><pre>${esc(data.live_thought)}</pre></details>` : '')
        + (data.live_reply ? `<div class="ai-a">${esc(data.live_reply)}</div>` : '')
        + (evs ? `<pre class="ai-evlog">${esc(evs)}</pre>` : '')
        + `</div>`,
      );
    }
    box.innerHTML = pieces.join('');
    box.scrollTop = box.scrollHeight;
  }

  async function postAi(body) {
    busySend = true;
    renderTop();
    try {
      const r = await fetch('/api/ai', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const res = await r.json();
      if (!res.ok) ctx.toast(res.message || 'AI request failed');
      else if (res.message && body.action !== 'send') ctx.info(res.message);
      if (res.ai) applySnapshot(res.ai);
      return res;
    } catch (_e) {
      ctx.toast('No connection to the machine service');
      return { ok: false };
    } finally {
      busySend = false;
      renderTop();
    }
  }

  async function sendPrompt() {
    const txt = inp.value.trim();
    if (!txt || busySend) return;
    const res = await postAi({ action: 'send', text: txt });
    if (res.ok) inp.value = '';
  }

  inp.onkeydown = (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); sendPrompt(); }
    else if (ev.key === 'Escape') { ev.preventDefault(); inp.value = ''; }
  };
  $('ai-send').onclick = sendPrompt;
  $('ai-stop').onclick = () => postAi({ action: 'cancel' });
  $('ai-replay').onclick = () => postAi({ action: 'replay' });
  $('ai-undo').onclick = () => postAi({ action: 'undo' });
  $('ai-ptt').onclick = () => {
    if (data && data.state === 'REC') postAi({ action: 'ptt_stop' });
    else postAi({ action: 'ptt_start' });
  };
  for (const b of document.querySelectorAll('#ai-mode-seg button')) {
    b.onclick = () => postAi({ action: 'mode', mode: b.dataset.mode });
  }
  $('ai-sessions-btn').onclick = () => { $('ai-sess-pop').hidden = !$('ai-sess-pop').hidden; };
  $('ai-sess-close').onclick = () => { $('ai-sess-pop').hidden = true; };
  $('ai-sess-new').onclick = async () => { await postAi({ action: 'new_session' }); $('ai-sess-pop').hidden = true; };
  $('ai-sess-compact').onclick = async () => { await postAi({ action: 'compact' }); };

  document.addEventListener('keydown', (ev) => {
    if (!ctx.active() || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    if (document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
    if (ev.key.length === 1 && !ev.isComposing) {
      ev.preventDefault();
      inp.focus();
      inp.value += ev.key;
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      inp.focus();
    }
  });

  return {
    load,
    onState(st) {
      if (!ctx.active()) return;
      if (!data || Number(st.ai_version || 0) !== lastAiVer) load();
    },
  };
}
