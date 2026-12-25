// upload_text.mjs FILM.json : what is written beside a film for whoever uploads it: its title, a few plain sentences, the page's address, and where its chapters begin
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';

export const LINK = 'https://convomill.pages.dev';
export const stamp = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** chapters only count where they are shown when there are three or more, each of ten seconds at least, the first at 0:00: what is shorter goes to the one before it */
export function chaptersOf(list, seconds) {
  const out = [];
  for (const c of list) if (!out.length || Math.floor(c.at) - Math.floor(out.at(-1).at) >= 10) out.push({ ...c, at: out.length ? c.at : 0 });
  while (out.length > 1 && seconds - out.at(-1).at < 10) out.pop();
  return out.length >= 3 ? out : [];
}
export function uploadText(q) {
  const c = chaptersOf(q.chapters, q.seconds);
  return `${q.title}\n\n${q.about}\n\nTry it in the browser: ${LINK}\n${c.length ? `\n${c.map((x) => `${stamp(x.at)} ${x.title}`).join('\n')}\n` : ''}`;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.stdout.write(uploadText(JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))));
