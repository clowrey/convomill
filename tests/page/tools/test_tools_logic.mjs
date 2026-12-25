// node --test tests/page/tools/test_tools_logic.mjs : TOOLS page pure helpers.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TOOL_SHAPES,
  buildToolRows,
  createTools,
  formatToolCommentWithShape,
  formatToolVal,
  nextFreeToolNumber,
  parseToolCommentProfile,
  validateToolDraft,
} from '../../../page/tools/tools.js';

test('nextFreeToolNumber picks 1, max+1, or first gap', () => {
  assert.equal(nextFreeToolNumber([]), 1);
  assert.equal(nextFreeToolNumber([{ tool: 1 }, { tool: 3 }, { tool: 21 }]), 22);
  assert.equal(nextFreeToolNumber([{ tool: 1 }, { tool: 999 }]), 2);
});

test('buildToolRows merges missing program tools and flags zero diameters', () => {
  const rows = buildToolRows(
    [
      { tool: 5, pocket: 5, diameter: 0.375, z_offset: -1.5, comment: '3/8' },
      { tool: 3, pocket: 3, diameter: 0, z_offset: 0, comment: 'zero' },
    ],
    [3, 9],
    5,
  );
  assert.deepEqual(rows.map((r) => r.tool), [3, 5, 9]);
  assert.equal(rows[0].inProgram, true);
  assert.equal(rows[0].zeroDia, true);
  assert.equal(rows[0].missing, false);
  assert.equal(rows[1].inSpindle, true);
  assert.equal(rows[2].inProgram, true);
  assert.equal(rows[2].missing, true);
});

test('validateToolDraft validates T, P, D, Z and uniqueness', () => {
  const existing = [{ tool: 1 }, { tool: 3 }];
  const ok = validateToolDraft({ tool: '4', pocket: '', diameter: '.5', z_offset: '-1.25', comment: ' 1/2\nEM ' }, existing, 'add', '');
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.normalized, { tool: 4, pocket: 4, diameter: 0.5, z_offset: -1.25, comment: '1/2 EM' });

  assert.equal(validateToolDraft({ tool: '', pocket: '', diameter: '0.25', z_offset: '0' }, existing, 'add', '').ok, false);
  assert.equal(validateToolDraft({ tool: '0', pocket: '1', diameter: '0.25', z_offset: '0' }, existing, 'add', '').ok, false);
  assert.equal(validateToolDraft({ tool: '3', pocket: '3', diameter: '0.25', z_offset: '0' }, existing, 'add', '').ok, false);
  assert.equal(validateToolDraft({ tool: '3', pocket: '3', diameter: '-0.1', z_offset: '0' }, existing, 'edit', 3).ok, false);
  assert.equal(validateToolDraft({ tool: '3', pocket: '3', diameter: 'abc', z_offset: '0' }, existing, 'edit', 3).ok, false);
  assert.equal(validateToolDraft({ tool: '3', pocket: '3', diameter: '0.25', z_offset: '0' }, existing, 'edit', 3).ok, true);
});

test('formatToolVal renders signed/unsigned 4-decimal numbers', () => {
  assert.equal(formatToolVal(0.25), '0.2500');
  assert.equal(formatToolVal(0, true), '+0.0000');
  assert.equal(formatToolVal(-1.5, true), '-1.5000');
});

test('parseToolCommentProfile parses bracket tags for all 6 shapes', () => {
  assert.deepEqual(TOOL_SHAPES, ['flat', 'ball', 'bull', 'chamfer', 'drill', 'tslot']);

  const flat = parseToolCommentProfile('[FLAT] 1/2 endmill', 0.5);
  assert.equal(flat.shape, 'flat');
  assert.equal(flat.diameter, 0.5);
  assert.equal(flat.explicit, true);
  assert.equal(flat.cleanComment, '1/2 endmill');

  const ball = parseToolCommentProfile('[ball] 1/4 finish', 0.25);
  assert.equal(ball.shape, 'ball');
  assert.equal(ball.explicit, true);
  assert.equal(ball.cleanComment, '1/4 finish');

  const bullBare = parseToolCommentProfile('[BULL] corner', 0.5);
  assert.equal(bullBare.shape, 'bull');
  assert.equal(bullBare.corner_radius, 0);
  assert.equal(bullBare.explicit, true);

  const bull = parseToolCommentProfile('[BULL R0.06] 1/2 bullnose', 0.5);
  assert.equal(bull.shape, 'bull');
  assert.equal(bull.corner_radius, 0.06);
  assert.equal(bull.explicit, true);
  assert.equal(bull.cleanComment, '1/2 bullnose');

  const chBare = parseToolCommentProfile('[CHAMFER]', 0.5);
  assert.equal(chBare.shape, 'chamfer');
  assert.equal(chBare.tip_angle, 90);
  assert.equal(chBare.tip_dia, 0);
  assert.equal(chBare.explicit, true);

  const ch = parseToolCommentProfile('[chamfer 60 T0.04] spot tool', 0.375);
  assert.equal(ch.shape, 'chamfer');
  assert.equal(ch.tip_angle, 60);
  assert.equal(ch.tip_dia, 0.04);
  assert.equal(ch.explicit, true);
  assert.equal(ch.cleanComment, 'spot tool');

  const drBare = parseToolCommentProfile('[DRILL]', 0.25);
  assert.equal(drBare.shape, 'drill');
  assert.equal(drBare.tip_angle, 118);
  assert.equal(drBare.explicit, true);

  const dr = parseToolCommentProfile('[DRILL 135] cobalt', 0.25);
  assert.equal(dr.shape, 'drill');
  assert.equal(dr.tip_angle, 135);
  assert.equal(dr.explicit, true);
  assert.equal(dr.cleanComment, 'cobalt');

  const ts1 = parseToolCommentProfile('[TSLOT H0.25] keyseat', 0.75);
  assert.equal(ts1.shape, 'tslot');
  assert.equal(ts1.head_height, 0.25);
  assert.equal(ts1.neck_dia, 0);
  assert.equal(ts1.explicit, true);
  assert.equal(ts1.cleanComment, 'keyseat');

  const ts2 = parseToolCommentProfile('[TSLOT H0.25 N0.312] cutter', 0.75);
  assert.equal(ts2.shape, 'tslot');
  assert.equal(ts2.head_height, 0.25);
  assert.equal(ts2.neck_dia, 0.312);
  assert.equal(ts2.explicit, true);
  assert.equal(ts2.cleanComment, 'cutter');
});

test('parseToolCommentProfile infers shapes from natural keywords', () => {
  assert.deepEqual(
    [
      parseToolCommentProfile('1/4 ball endmill', 0.25).shape,
      parseToolCommentProfile('1/2 bullnose R0.05', 0.5).shape,
      parseToolCommentProfile('3/8 corner rad cutter', 0.375).shape,
      parseToolCommentProfile('60-deg chamfer mill', 0.5).shape,
      parseToolCommentProfile('82 deg countersink', 0.5).shape,
      parseToolCommentProfile('3/8 spot drill', 0.375).shape,
      parseToolCommentProfile('45 deg v-bit', 0.25).shape,
      parseToolCommentProfile('3/4 t-slot cutter', 0.75).shape,
      parseToolCommentProfile('tslot keyway', 0.5).shape,
      parseToolCommentProfile('keyseat cutter', 0.5).shape,
      parseToolCommentProfile('60-deg single-point thread mill', 0.3125).shape,
      parseToolCommentProfile('stub drill', 0.125).shape,
      parseToolCommentProfile('quarter endmill', 0.25).shape,
    ],
    ['ball', 'bull', 'bull', 'chamfer', 'chamfer', 'chamfer', 'chamfer', 'tslot', 'tslot', 'tslot', 'tslot', 'drill', 'flat'],
  );

  const chNat = parseToolCommentProfile('60-deg chamfer mill', 0.5);
  assert.equal(chNat.explicit, false);
  assert.equal(chNat.tip_angle, 60);

  const drNat = parseToolCommentProfile('stub drill', 0.125);
  assert.equal(drNat.explicit, false);
  assert.equal(drNat.tip_angle, 118);
});

test('formatToolCommentWithShape formats, replaces tags, and round-trips comments', () => {
  assert.equal(formatToolCommentWithShape('1/2 endmill', { shape: 'flat' }), '1/2 endmill');
  assert.equal(formatToolCommentWithShape('[BALL] 1/2 endmill', { shape: 'flat' }), '1/2 endmill');
  assert.equal(formatToolCommentWithShape('1/2 endmill', { shape: 'flat', explicit: true }), '[FLAT] 1/2 endmill');
  assert.equal(formatToolCommentWithShape('1/4 finish', { shape: 'ball' }), '[BALL] 1/4 finish');
  assert.equal(formatToolCommentWithShape('[BALL] 1/2 cutter', { shape: 'bull', corner_radius: 0.06 }), '[BULL R0.06] 1/2 cutter');
  assert.equal(formatToolCommentWithShape('edge break', { shape: 'chamfer', tip_angle: 90, tip_dia: 0.04 }), '[CHAMFER 90 T0.04] edge break');
  assert.equal(formatToolCommentWithShape('hole', { shape: 'drill', tip_angle: 135 }), '[DRILL 135] hole');
  assert.equal(formatToolCommentWithShape('slot', { shape: 'tslot', head_height: 0.25, neck_dia: 0.25 }), '[TSLOT H0.25 N0.25] slot');
  assert.equal(formatToolCommentWithShape('', { shape: 'tslot', head_height: 0.25 }), '[TSLOT H0.25]');

  const roundTripCases = [
    { shape: 'ball', comment: 'finishing pass' },
    { shape: 'bull', corner_radius: 0.05, comment: 'rougher' },
    { shape: 'chamfer', tip_angle: 82, tip_dia: 0.03, comment: 'csink' },
    { shape: 'drill', tip_angle: 118, comment: 'carbide' },
    { shape: 'tslot', head_height: 0.18, neck_dia: 0.28, comment: 'undercut' },
  ];
  for (const tc of roundTripCases) {
    const formatted = formatToolCommentWithShape(tc.comment, tc);
    const parsed = parseToolCommentProfile(formatted, 0.5);
    assert.equal(parsed.shape, tc.shape);
    assert.equal(parsed.explicit, true);
    assert.equal(parsed.cleanComment, tc.comment);
    if (tc.corner_radius) assert.equal(parsed.corner_radius, tc.corner_radius);
    if (tc.tip_angle) assert.equal(parsed.tip_angle, tc.tip_angle);
    if (tc.tip_dia) assert.equal(parsed.tip_dia, tc.tip_dia);
    if (tc.head_height) assert.equal(parsed.head_height, tc.head_height);
    if (tc.neck_dia) assert.equal(parsed.neck_dia, tc.neck_dia);
  }
});

function makeMockDom(includeShapeControls) {
  const byId = new Map();
  const makeClassList = () => {
    const s = new Set();
    return {
      add: (...xs) => xs.forEach((x) => s.add(x)),
      remove: (...xs) => xs.forEach((x) => s.delete(x)),
      toggle: (x, f) => (f === undefined ? (s.has(x) ? (s.delete(x), false) : (s.add(x), true)) : (f ? s.add(x) : s.delete(x), !!f)),
      contains: (x) => s.has(x),
    };
  };
  const makeEl = (tag = 'div', id = null) => {
    const el = {
      tagName: tag.toUpperCase(),
      id,
      value: '',
      disabled: false,
      hidden: false,
      textContent: '',
      innerHTML: '',
      title: '',
      placeholder: '',
      dataset: {},
      children: [],
      parentElement: null,
      className: '',
      classList: makeClassList(),
      listeners: {},
      appendChild(c) { c.parentElement = el; el.children.push(c); return c; },
      addEventListener(ev, fn) { (el.listeners[ev] ||= []).push(fn); },
      closest(sel) {
        if (sel === '.fld') {
          let cur = el.parentElement;
          while (cur) {
            if (cur.classList.contains('fld')) return cur;
            cur = cur.parentElement;
          }
        }
        return null;
      },
      querySelector(sel) {
        if (sel === 'li.sel') return el.children.find((c) => c.classList.contains('sel')) || null;
        return null;
      },
      scrollIntoView() {},
      focus() {},
      select() {},
      blur() {},
    };
    if (id) byId.set(id, el);
    return el;
  };
  const regFldInput = (id, tag = 'input', parent = null) => {
    const fld = makeEl('label');
    fld.classList.add('fld');
    if (parent) parent.appendChild(fld);
    const inp = makeEl(tag, id);
    fld.appendChild(inp);
    return inp;
  };
  for (const id of ['tl-f-tool', 'tl-f-dia', 'tl-f-z', 'tl-f-pocket', 'tl-f-comment']) regFldInput(id);
  for (const id of [
    'tl-count', 'tl-d-lbl', 'tl-z-lbl', 'tl-path', 'tl-warn', 'tl-note',
    'tl-list', 'tl-form-title', 'tl-tags', 'tl-msg', 'tl-dirty',
    'tl-apply', 'tl-revert', 'tl-load', 'tl-del', 'tl-add', 'tl-jump',
  ]) makeEl('div', id);
  if (includeShapeControls) {
    regFldInput('tl-f-shape', 'select');
    const extra = makeEl('div', 'tl-shape-extra');
    for (const id of ['tl-f-cr', 'tl-f-angle', 'tl-f-headh', 'tl-f-neckd']) regFldInput(id, 'input', extra);
  }
  const docListeners = {};
  const doc = {
    activeElement: null,
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => makeEl(tag),
    addEventListener(ev, fn) { (docListeners[ev] ||= []).push(fn); },
  };
  return { byId, doc };
}

test('createTools handles absent optional shape controls and wires present shape controls', async () => {
  const origDoc = globalThis.document;
  const origFetch = globalThis.fetch;
  const snapshot = {
    version: 1,
    in_spindle: 3,
    units: 'inch',
    path: '/tmp/tool.tbl',
    program_tools: [3, 7],
    missing_tools: [],
    zero_dia_tools: [],
    pending_reload: false,
    tools: [
      { tool: 1, pocket: 1, diameter: 0.25, z_offset: 0, comment: '[BALL] 1/4 ball' },
      { tool: 3, pocket: 3, diameter: 0.5, z_offset: -1.0, comment: '1/2 endmill' },
      { tool: 7, pocket: 7, diameter: 0.5, z_offset: -0.5, comment: '[CHAMFER 90 T0.04] chamfer' },
    ],
  };
  globalThis.fetch = async () => ({ json: async () => snapshot });

  try {
    // 1. Optional DOM elements absent (graceful degradation)
    const domMin = makeMockDom(false);
    globalThis.document = domMin.doc;
    const previewsMin = [];
    const ctlMin = createTools({
      active: () => true,
      getState: () => ({ prog_version: 1, pending_tool_reload: false }),
      toast: () => {},
      info: () => {},
      previewCutter: (p) => previewsMin.push(p),
    });
    await ctlMin.load();
    const listItems = domMin.byId.get('tl-list').children;
    assert.equal(listItems.length, 3);
    // the SHAPE column; a flat endmill is shown dim, and the [SHAPE] tag is not repeated in the comment
    assert.ok(listItems[0].innerHTML.includes('<span class="shp">BALL</span>'));
    assert.ok(listItems[1].innerHTML.includes('<span class="shp flat">FLAT</span>'));
    assert.ok(listItems[2].innerHTML.includes('<span class="shp">CHAMFER</span>'));
    assert.ok(!/<span class="cmt"[^>]*>\s*\[/.test(listItems[0].innerHTML));
    listItems[0].onmouseenter();
    assert.deepEqual(previewsMin.at(-1), {
      diameter: 0.25, shape: 'ball', tip_angle: 0, tip_dia: 0, corner_radius: 0, head_height: 0, neck_dia: 0,
    });

    // 2. Optional DOM elements present: bidirectional sync + cutter preview
    const domFull = makeMockDom(true);
    globalThis.document = domFull.doc;
    const previewsFull = [];
    const ctlFull = createTools({
      active: () => true,
      getState: () => ({ prog_version: 1, pending_tool_reload: false }),
      toast: () => {},
      info: () => {},
      previewCutter: (p) => previewsFull.push(p),
    });
    await ctlFull.load();

    // T3 is selected initially (in_spindle=3, flat)
    assert.equal(domFull.byId.get('tl-f-shape').value, 'flat');
    assert.equal(domFull.byId.get('tl-shape-extra').hidden, true);

    // Switch shape dropdown -> bull, then set corner radius
    domFull.byId.get('tl-f-shape').value = 'bull';
    domFull.byId.get('tl-f-shape').onchange();
    assert.equal(domFull.byId.get('tl-shape-extra').hidden, false);
    assert.equal(domFull.byId.get('tl-f-cr').closest('.fld').hidden, false);
    assert.equal(domFull.byId.get('tl-f-angle').closest('.fld').hidden, true);
    assert.equal(domFull.byId.get('tl-f-comment').value, '[BULL] 1/2 endmill');
    assert.equal(ctlFull.hasDraft(), true);

    domFull.byId.get('tl-f-cr').value = '0.06';
    domFull.byId.get('tl-f-cr').oninput();
    assert.equal(domFull.byId.get('tl-f-comment').value, '[BULL R0.06] 1/2 endmill');
    assert.deepEqual(previewsFull.at(-1), {
      diameter: 0.5, shape: 'bull', tip_angle: 0, tip_dia: 0, corner_radius: 0.06, head_height: 0, neck_dia: 0,
    });

    // Edit comment directly -> syncs #tl-f-shape and #tl-f-headh / #tl-f-neckd
    domFull.byId.get('tl-f-comment').value = '[TSLOT H0.25 N0.25] keyseat';
    domFull.byId.get('tl-f-comment').oninput();
    assert.equal(domFull.byId.get('tl-f-shape').value, 'tslot');
    assert.equal(domFull.byId.get('tl-shape-extra').hidden, false);
    assert.equal(domFull.byId.get('tl-f-headh').value, '0.25');
    assert.equal(domFull.byId.get('tl-f-neckd').value, '0.25');
    assert.equal(domFull.byId.get('tl-f-headh').closest('.fld').hidden, false);
    assert.equal(domFull.byId.get('tl-f-neckd').closest('.fld').hidden, false);
    assert.equal(domFull.byId.get('tl-f-cr').closest('.fld').hidden, true);
    assert.deepEqual(previewsFull.at(-1), {
      diameter: 0.5, shape: 'tslot', tip_angle: 0, tip_dia: 0, corner_radius: 0, head_height: 0.25, neck_dia: 0.25,
    });
  } finally {
    globalThis.document = origDoc;
    globalThis.fetch = origFetch;
  }
});
