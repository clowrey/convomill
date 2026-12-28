// version.js - which version this is (the file VERSION at the top of the repository; the server, or the build of the online copy, writes it into the head of the page),
// and the comment that says it in a G-code file that is saved. The same in Python: server/app_version.py. Tests: test_version.mjs.
export const versionIn = (doc = globalThis.document) => { const m = doc && doc.querySelector && doc.querySelector('meta[name="convomill-version"]'); return (m && m.getAttribute('content')) || '0-unknown'; };

const STAMP = /^[ \t]*\(CONVOMILL \d[\w.+-]*\)[ \t]*\r?$/;
/** G-code with the version in a comment of its own, under the program's name; one that says it already keeps what it says: its cuts are from then. A "%" at the very top stays there, as LinuxCNC wants it */
export function stamped(text, version = versionIn()) {
  const lines = String(text).split('\n');
  if (lines.slice(0, 60).some((q) => STAMP.test(q))) return text;
  let at = lines.findIndex((q) => q.trim());
  if (at < 0) return text;
  const end = lines[at].endsWith('\r') ? '\r' : '';
  if (lines[at].trim() === '%') at += 1;
  if (at < lines.length && /^\s*\([^()]*\)\s*$/.test(lines[at])) at += 1;
  lines.splice(at, 0, `(CONVOMILL ${version})${end}`);
  return lines.join('\n');
}
