// own_kept.js - where somebody's own building blocks are kept (own_blocks.js says what they are): with the shop's other things on its computer (own_blocks.py, /api/blocks), which in the online copy is the
// browser itself. Without such a service, in the browser's small store. And the file they go into, to give them to somebody else. No page here (test_next_own.mjs).
//   const kept = createKept({get, post}, store);   await kept.load(): '' or why not;   kept.list(): the blocks, two of ours last;   keep(block), drop(id): {ok, message, back()};   fileOf(blocks), inFile(text)
import { STARTERS, cleanBlock, roomOfBlock } from './own_blocks.js';

const KEY = 'build own blocks', MOST = 300;
/** what own_blocks.py does, for a browser alone */
function atHome(store) {
  const read = () => { try { const o = JSON.parse(store.get(KEY) || '{}'); return { next: Number(o.next) || 1, blocks: Array.isArray(o.blocks) ? o.blocks : [], gone: Array.isArray(o.gone) ? o.gone : [] }; } catch { return { next: 1, blocks: [], gone: [] }; } };
  const says = () => { const { blocks, gone } = read(); return { ok: true, blocks, gone }; };
  return { get: async () => says(), async post(_url, req) {
    const o = read(), at = o.blocks.findIndex((b) => b.id === (req.block || {}).id);
    let { id } = req.block || req;
    if (/^(keep|back)$/.test(req.action)) {
      if (at >= 0) o.blocks[at] = req.block; else if (o.blocks.length >= MOST) return { ...says(), ok: false, message: `${MOST} blocks can be kept: throw some away first` }; else { if (!id) { id = `B${o.next}`; o.next += 1; } o.blocks.splice(req.at || 0, 0, { ...req.block, id }); }
      o.gone = o.gone.filter((q) => q !== id);
    } else if (req.action === 'drop') { o.blocks = o.blocks.filter((b) => b.id !== id); if (/^start/.test(id)) o.gone = [...new Set([...o.gone, id])]; } else o.gone = o.gone.filter((q) => q !== id);
    store.set(KEY, JSON.stringify(o));
    return { ...says(), id };
  } };
}
export function createKept(service, store) {
  const from = service || atHome(store), starters = STARTERS.map(cleanBlock);
  let blocks = [], gone = [], here = false;
  const took = (r) => { if (!r || !Array.isArray(r.blocks)) return; blocks = r.blocks.map((b) => { const q = cleanBlock(b); return q && b.id ? { ...q, id: b.id } : null; }).filter(Boolean); gone = Array.isArray(r.gone) ? r.gone : []; here = true; };
  const send = async (body) => { const r = await Promise.resolve(from.post('/api/blocks', body)).catch(() => null); took(r); return r && r.ok ? { ok: true, message: '', id: r.id } : { ok: false, message: (r && r.message) || 'It could not be kept: is the computer with the page still on?' }; };
  const list = () => [...blocks, ...starters.filter((b) => !gone.includes(b.id) && !blocks.some((q) => q.id === b.id))];
  return {
    list,
    /** whether they have come */
    get here() { return here; },
    /** '' or why they did not come */
    async load() { const r = await Promise.resolve(from.get('/api/blocks')).catch(() => null); took(r); return r && r.ok !== false && Array.isArray(r.blocks) ? '' : (r && r.message) || 'Your own blocks did not come. Try once more'; },
    names: () => list().map((b) => b.name),
    called: (name) => list().find((b) => b.name.toLowerCase() === String(name).trim().toLowerCase()) || null,
    /** with an id: that one is like this now. back(): as it was before */
    async keep(block) {
      const was = block.id ? list().find((b) => b.id === block.id) : null, r = await send({ action: 'keep', block });
      return { ...r, back: () => (was ? send({ action: 'keep', block: was }) : send({ action: 'drop', id: r.id })) };
    },
    async drop(id) {
      const at = blocks.findIndex((b) => b.id === id), was = blocks[at], r = await send({ action: 'drop', id });
      return { ...r, back: () => send(was ? { action: 'back', block: was, at } : { action: 'start', id }) };
    },
  };
}

// ------------------------------------------------------------------ a file
const WHAT = 'ConvoMill building blocks';
export const fileOf = (blocks) => JSON.stringify({ what: WHAT, version: 1, blocks: blocks.map(({ id, ...b }) => b) }, null, 1);
/** What a file has: {blocks, lost: how many of them are none}; it is only looked through, as data. Throws the words why not */
export function inFile(text) {
  let raw = null;
  if (String(text).length > 20e6) throw new Error('That file is too big for building blocks');
  try { raw = JSON.parse(text); } catch { /* it is none */ }
  const list = raw && Array.isArray(raw.blocks) ? raw.blocks.slice(0, MOST) : null, blocks = (list || []).map(cleanBlock).filter((b) => b && (b.plate || roomOfBlock(b)[2] > roomOfBlock(b)[0])).map(({ id, ...b }) => b);
  if (!list || !blocks.length) throw new Error(list && raw.what === WHAT ? 'There is no block in it that can be used here' : 'That is no file with building blocks. They are saved with \u22ef and Save to a file');
  return { blocks, lost: raw.blocks.length - blocks.length };
}
