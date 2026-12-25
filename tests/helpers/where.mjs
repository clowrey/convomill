// where.mjs - a file for a test by its name alone, wherever it lies: one of the page's, one made to test with (tests/test-data/), one of the service's, or a program. No two of them have the same name.
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TOP = new URL('../../', import.meta.url), PAGE = ['page/', 'planner/', 'simulator/', 'classic/older-page/', 'classic/old-control-look/', 'examples/ask-the-assistant/'], IN = [...PAGE, 'tests/test-data/', 'tests/helpers/', 'examples/programs/', 'tests/programs/', 'online-copy/', 'server/'];
let all = null;
function look(folder) {
  for (const f of readdirSync(folder, { withFileTypes: true })) {
    if (f.isDirectory()) { if (!/^(prebuilt|node_modules|\.)/.test(f.name)) look(new URL(`${f.name}/`, folder)); } else if (!all.has(f.name)) all.set(f.name, new URL(encodeURIComponent(f.name), folder));
  }
}
const known = () => { if (!all) { all = new Map(); for (const f of IN) look(new URL(f, TOP)); } return all; };
/** the names of all the programs that come with the page, and of what lies beside them */
export const programs = () => [...known()].filter(([, at]) => /\/programs\//.test(at.pathname) && !/\/add-ons\//.test(at.pathname)).map(([name]) => name);
/** the names of the page's own files */
export const pageNames = () => [...known()].filter(([, at]) => PAGE.some((f) => at.href.startsWith(new URL(f, TOP).href)) && !/\/add-ons\//.test(at.pathname)).map(([name]) => name);
/** the address (file:) of the file with this name */
export function fileNamed(name) {
  const at = known().get(name);
  if (!at) throw new Error(`no file is called ${name}`);
  return at;
}
/** the folder that it lies in, as a path: for Python's own list of folders */
export const folderOf = (name) => fileURLToPath(new URL('.', fileNamed(name)));
