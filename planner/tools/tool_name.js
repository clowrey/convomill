// tool_name.js - what a tool is called on the page, from its comment in the tool table: '1/2 90-deg spot drill', and its diameter where the comment has no name. In a program: namedIn()
// (part_post.js). No page here (node --test test_tool_name.mjs).

const first = (s) => { const w = String(s || '').split(/[,(]/)[0].trim(); return /^sim tool/i.test(w) ? '' : w; }, bare = (comment) => String(comment || '').replace(/\[[^\]]*\]/g, '');
/** the name in a comment, '' when it has none. Some have it behind a colon, after what is no name: 'sim tool, length 0: 60-deg single-point thread mill' */
export const namedIn = (comment) => first(bare(comment)) || first(bare(comment).split(':').slice(1).join(':'));

/** t: {comment, diameter}, units: the tool table's, 'mm' or 'inch' */
export function toolName(t, units) {
  if (!t) return '';
  const unit = units === 'mm' ? 'mm' : 'in', d = `${+Number(t.diameter).toFixed(4)} ${unit}`, words = namedIn(t.comment);
  // (its name stands behind a colon, after what is no name, and says no size)
  if (words && !first(bare(t.comment))) return `${d} ${words}`;
  // '0.6 end mill' of a table in inches is no cutter of 0.6 mm: in a program in mm it would be read as one
  const size = /^(\d*\.\d+)(?= +[a-z])(?! +(?:mm|in|inch)\b)/i.exec(words);
  return size && Math.abs(Number(size[1]) - Number(t.diameter)) < 1e-3 ? `${size[1]} ${unit}${words.slice(size[1].length)}` : words || d;
}
