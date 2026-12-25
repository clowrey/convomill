// The PART page's Python: real build123d in a worker, inside a sandboxed frame that can reach nothing
// but the page through one port (part_engine.js). So a pasted script can't call the console's
// service, the machine or the network; the page hands over the pinned files Python is made of.
let port = null;
let py = null;
let asked = 0;
const waiting = new Map();
const say = (m, take) => port.postMessage(m, take || []);

self.onmessage = (e) => {
  port = e.data.port;
  port.onmessage = onPort;
  say({ hello: true });
};
function get(url) {
  return new Promise((ok, no) => {
    waiting.set(++asked, { ok, no });
    say({ get: url, id: asked });
  });
}
let kept = {};                 // of an earlier start in this browser: {mods: the compiled modules, library: Python's own with its modules compiled}
self.fetch = async (what) => {
  const url = String((what && what.url) || what);
  if (kept.library && url.endsWith('/python_stdlib.zip')) return new Response(kept.library);
  const body = await get(url);
  const type = url.endsWith('.wasm') ? 'application/wasm' : url.endsWith('.json') ? 'application/json' : 'application/octet-stream';
  return new Response(body, { headers: { 'Content-Type': type } });
};
const importText = async (url, change = (t) => t) => import(URL.createObjectURL(new Blob([change(new TextDecoder().decode(await get(url)))], { type: 'text/javascript' })));

// Each time one of build123d's hundred libraries is loaded, Pyodide looks through all names that any of them ever asked for: that was most of the wait. Only
// the names that are new since the last time can still lack their value. The file is pinned (part_files.js); a newer one that reads otherwise is left as it is.
const NAMES = [
  ['var GOT={};', 'var GOT={},GOTNEW=[];'],
  ['if(!rtn){rtn=GOT[symName]=new WebAssembly.Global({value:"i32",mutable:true},-1)}', 'if(!rtn){rtn=GOT[symName]=new WebAssembly.Global({value:"i32",mutable:true},-1);GOTNEW.push(symName)}'],
  ['for(var[symName,entry]of Object.entries(GOT)){if(entry.value==-1)', 'for(var symName of GOTNEW){var entry=GOT[symName];if(entry.value==-1)'],
  // (a call from one library of the kernel into another went through JavaScript each time, though the other is there already: booleans and nets are full of such calls)
  ['if(!(prop in stubs)){var resolved;', 'if(!(prop in stubs)){var there=localScope&&localScope[prop];if(typeof there=="function")return there;var resolved;'],
  ["throw new Error(`bad export type for '${symName}': ${typeof value} (${value})`)}}}};", "throw new Error(`bad export type for '${symName}': ${typeof value} (${value})`)}}}GOTNEW.length=0};"],
];
function onlyNewNames(text) {
  if (NAMES.some(([was]) => text.split(was).length !== 2)) { say({ log: 'Pyodide reads otherwise now: its libraries load slowly' }); return text; }
  return NAMES.reduce((t, [was, now]) => t.replace(was, () => now), text);
}

// build123d imports these when it starts, for things the PART page doesn't do: 3MF files, notebooks,
// downloads and a 90 MB library of rendered materials
const STUBS = `
import sys, types
class _Name(type):
    def __getattr__(cls, k):
        if k.startswith('__'): raise AttributeError(k)
        v = _name(cls.__name__ + '.' + k); setattr(cls, k, v); return v
def _name(name):
    def no(self, *a, **k): raise RuntimeError(name + ' is not available on the PART page')
    return _Name(name, (), {'__init__': no})
class _Off(types.ModuleType):
    __path__ = []
    def __getattr__(self, k):
        if k.startswith('__'): raise AttributeError(k)
        v = _name(self.__name__ + '.' + k); setattr(self, k, v); return v
for n in ('lib3mf', 'IPython', 'IPython.display', 'IPython.lib', 'IPython.lib.pretty', 'threejs_materials', 'requests'):
    sys.modules[n] = _Off(n)
sys.modules['IPython.lib.pretty'].pretty = lambda o, *a, **k: repr(o)
`;

// What is fetched later (LATER in part_files.js): build123d finds a name for each thing it imports from there. A script that comes to use one is stopped, the real
// ones are fetched, build123d starts anew with them, and the script runs again from its beginning: what it makes is the same as if they had been there.
const SOON = `
import importlib.abc, importlib.machinery, sys, types
sys.dont_write_bytecode = False
_later, _need, _running = set(), set(), [False]
class _Need(BaseException): pass
def _ask(name):
    _need.add(name)
    raise _Need(name)
class _Soon(type):
    def __getattr__(cls, k):
        if k.startswith('__'): raise AttributeError(k)
        if _running[0]: _ask(cls.__name__)
        v = _Soon(cls.__name__ + '.' + k, (), {}); setattr(cls, k, v); return v
    __hash__ = type.__hash__
    def __eq__(cls, other): return cls is other or (_ask(cls.__name__) if _running[0] else False)          # (typing compares while build123d starts)
    def __ne__(cls, other): return not cls == other
for _k in 'call instancecheck subclasscheck lt le gt ge iter len getitem contains bool add radd sub rsub mul rmul truediv rtruediv neg float int index'.split():
    setattr(_Soon, '__' + _k + '__', lambda cls, *a, **k: _ask(cls.__name__))
class _Tree:
    '''scipy.spatial.cKDTree for the one thing that build123d asks it with every wire: which of its few ends lie within r of each other. Anything else needs the real one'''
    def __init__(self, data, *a, **k):
        import numpy as np
        self._at = np.asarray(data, dtype='float64')
        if a or k or self._at.ndim != 2 or self._at.shape[1] != 3 or len(self._at) > 3000 or not np.isfinite(self._at).all(): _ask('scipy.spatial.cKDTree')
    def query_pairs(self, r, *a, **k):
        if a or k: _ask('scipy.spatial.cKDTree')
        out, most = set(), r * r
        for i in range(len(self._at) - 1):
            d = self._at[i + 1:] - self._at[i]
            for j in (d[:, 0] * d[:, 0] + d[:, 1] * d[:, 1] + d[:, 2] * d[:, 2] <= most).nonzero()[0].tolist(): out.add((i, i + 1 + j))
        return out
    def __getattr__(self, k):
        if k.startswith('_'): raise AttributeError(k)
        _ask('scipy.spatial.cKDTree.' + k)
class _SoonModule(types.ModuleType):
    def __getattr__(self, k):
        if k.startswith('__') and k != '__version__': raise AttributeError(k)
        if k == 'cKDTree' and self.__name__ == 'scipy.spatial': return _Tree
        if _running[0]: _ask(self.__name__)
        v = _Soon(self.__name__ + '.' + k, (), {}); setattr(self, k, v); return v
class _SoonFinder(importlib.abc.MetaPathFinder, importlib.abc.Loader):
    def find_spec(self, name, path=None, target=None):
        return importlib.machinery.ModuleSpec(name, self, is_package=True) if name.partition('.')[0] in _later else None
    def create_module(self, spec): return _SoonModule(spec.name)
    def exec_module(self, module): pass
sys.meta_path.insert(0, _SoonFinder())
def _begin(code):
    '''what _run() says, or None: it needs what is still to come'''
    _need.clear()
    _running[0] = True
    try: r = _run(code)
    finally: _running[0] = False
    return None if _need else r
def _real():
    again = _later | {'build123d', 'ocpsvg', 'ocp_gordon', 'mill', 'sign_text', 'stick_font', 'gear_teeth', 'machine_parts'}
    for n in [n for n in sys.modules if n.partition('.')[0] in again]: del sys.modules[n]
    _later.clear()
    importlib.invalidate_caches()
`;

// Python compiles each module when it is imported: a third of a start. What it made is handed to the page before any script has run here, and the next start begins with it:
// that of build123d and its packages as soon as they are there, that of Python's own library (a second of work) when nobody waits for a part.
const KEEP = `
import importlib.util, io, marshal, os, sys, zipfile
_head = importlib.util.MAGIC_NUMBER + (1).to_bytes(4, 'little') + bytes(8)            # (goes with its source, whatever the time says)
def _mods():
    site, out = next(q for q in sys.path if q.endswith('site-packages')), io.BytesIO()
    with zipfile.ZipFile(out, 'w') as z:
        for d, _, names in os.walk(site):
            for n in names:
                if n.endswith('.pyc'):
                    with open(os.path.join(d, n), 'rb') as f: z.writestr(os.path.relpath(os.path.join(d, n), site), _head + f.read()[16:])
    return out.getvalue()
def _library():
    lib, out = next(q for q in sys.path if q.endswith('.zip')), io.BytesIO()
    used = {f[len(lib) + 1:] for f in (getattr(m, '__file__', None) or '' for m in list(sys.modules.values())) if f.startswith(lib + '/')}
    with zipfile.ZipFile(lib) as was, zipfile.ZipFile(out, 'w') as z:
        for i in was.infolist():
            if i.is_dir(): continue
            body = was.read(i)
            z.writestr(i.filename, body)
            if i.filename in used: z.writestr(i.filename + 'c', _head + marshal.dumps(compile(body, lib + '/' + i.filename, 'exec', dont_inherit=True)))
    return out.getvalue()
`;

// A library that is loaded has its code twice: in the browser's own memory, and as the file that it came from. The file is not read again: emptied, that is some hundred megabytes less
const SHED = `
import os, sys
for _m in list(sys.modules.values()):
    _f = getattr(_m, '__file__', None)
    if isinstance(_f, str) and _f.endswith('.so') and os.path.isfile(_f): os.truncate(_f, 0)
`;

const RUN = `
import contextlib, io, json, sys, traceback
import build123d, mill
import numpy as np
def _run(code):
    mill.reset()
    ns = {'__name__': '__main__'}
    for m in (build123d, mill):
        ns.update({k: getattr(m, k) for k in m.__all__})
    before = dict(ns)
    out = io.StringIO()
    try:
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            exec(compile(code, 'part.py', 'exec'), ns)
            res = mill.collect({k: v for k, v in ns.items() if before.get(k) is not v})
    except BaseException as e:
        line = e.lineno if isinstance(e, SyntaxError) and e.filename == 'part.py' else None
        if line is None:
            for f in traceback.extract_tb(e.__traceback__):
                if f.filename == 'part.py': line = f.lineno
        text = (e.msg if isinstance(e, SyntaxError) else str(e)) or type(e).__name__
        if not isinstance(e, (ValueError, SyntaxError)) and text != type(e).__name__: text = type(e).__name__ + ': ' + text
        return [json.dumps({'error': text[:2000], 'line': line, 'out': out.getvalue()[-4000:]})]
    big = [np.asarray(res.pop(k), t) for k, t in (('verts', 'float64'), ('tris', 'uint32'), ('edges', 'float64'))]
    res['out'] = out.getvalue()[-4000:]
    return [json.dumps(res), *big]
def _sheet_of(source):
    '''what sheet_metal.py (its text) finds out about the part that was just made, so that nobody has to build it once more for that'''
    import types
    if mill._s.found is None: return 'null'
    sheet = types.ModuleType('sheet_metal')
    exec(compile(source, 'sheet_metal.py', 'exec'), sheet.__dict__)
    return json.dumps(sheet.look(mill._s.found))
`;

const SITE = '/lib/python3.14/site-packages';
let later = [], ran = false;
/** Only unpacked: a library is loaded when something imports it, not all of them beforehand */
async function unpack(urls) {
  for (const body of await Promise.all(urls.map(get))) py.unpackArchive(body, 'whl', { extractDir: SITE });
}
/** wheels: the files of the packages that are needed at once, more: {package: file} of those that come when a script needs them, compiled: what was handed over at an earlier start */
async function boot({ root, wheels, more, mill, font, letters = [], compiled = {} }) {
  kept = compiled;
  const { loadPyodide } = await importText(root + 'pyodide.mjs');
  const asm = await importText(root + 'pyodide.asm.mjs', onlyNewNames);
  py = await loadPyodide({ indexURL: root, createPyodideModule: asm.default });
  await unpack(wheels);
  if (kept.mods) py.unpackArchive(kept.mods, 'zip', { extractDir: SITE });
  py.FS.writeFile('/home/pyodide/stick_font.py', font);
  py.FS.writeFile('/home/pyodide/mill.py', mill);
  for (const [name, text] of letters) py.FS.writeFile(`/home/pyodide/${name}`, text);
  py.runPython(STUBS);
  py.runPython(SOON);
  later = Object.values(more);
  for (const name of Object.keys(more)) py.runPython(`_later.add('${name}')`);
  py.runPython(RUN);
  if (!kept.mods) keep('mods');
  shed();
  kept = {};
  say({ ready: true });
}
/** a script needs what was left out: all of it comes, once */
async function rest() {
  say({ status: 'Fetching what this part needs besides' });
  await unpack(later);
  later = [];
  say({ status: 'Starting the part builder' });
  py.runPython('_real()');
  py.runPython(RUN);
  shed();
}
function shed() {
  try {
    py.runPython(SHED);
    // (and the libraries that those need themselves)
    for (const name of Object.keys(py._module.LDSO.loadedLibsByName)) { const p = name.startsWith('/') ? name : `${SITE}/nanocct.libs/${name}`; if (name.endsWith('.so') && py.FS.analyzePath(p).exists) py.FS.truncate(p, 0); }
  } catch (e) { say({ log: 'its libraries stay twice in memory: ' + e.message }); }
}
/** how much memory Python has taken by now: it never gives any back (0: this Pyodide does not say) */
const heap = () => { try { return py._module.HEAP8.length; } catch { return 0; } };
/** what Python compiled, for the next start: 'mods' or 'library'. Never after a script has run here: that could have changed it */
function keep(what) {
  let body = null;
  if (!ran) try {
    py.runPython(KEEP);
    const a = py.runPython(`_${what}()`), b = a.getBuffer();
    body = b.data.slice().buffer;
    b.release(); a.destroy();
  } catch (e) { say({ log: 'nothing is kept for the next start: ' + e.message }); }
  say({ compiled: what, body }, body ? [body] : []);
}
async function run({ code, id, step }) {
  const t0 = performance.now();
  ran = true;
  const file = '/home/pyodide/part.step';                 // mill.py's step() reads it
  if (step) py.FS.writeFile(file, new Uint8Array(step)); else if (py.FS.analyzePath(file).exists) py.FS.unlink(file);
  const begin = () => { const fn = py.globals.get('_begin'), r = fn(code); fn.destroy(); return r; };
  let r = begin();
  if (r == null) { await rest(); r = begin(); }
  const res = JSON.parse(r.get(0));
  const take = [];
  if (!res.error) {
    ['verts', 'tris', 'edges'].forEach((name, i) => {
      const a = r.get(i + 1);
      const b = a.getBuffer();
      res[name] = b.data.slice();
      take.push(res[name].buffer);
      b.release();
      a.destroy();
    });
  }
  r.destroy();
  res.ms = Math.round(performance.now() - t0);
  say({ result: res, id, heap: heap() }, take);
}
async function onPort(e) {
  const m = e.data;
  if (m.id != null && waiting.has(m.id)) {
    const w = waiting.get(m.id);
    waiting.delete(m.id);
    if (m.body) w.ok(m.body); else w.no(new Error(m.error || 'not loaded'));
    return;
  }
  try {
    if (m.boot) await boot(m.boot);
    else if (m.run) await run(m.run);
    else if (m.keep) keep('library');
    else if (m.sheet) { let look = null; try { const fn = py.globals.get('_sheet_of'); look = JSON.parse(fn(m.sheet)); fn.destroy(); } catch (err) { say({ log: 'its sheet was not looked at: ' + err.message }); } say({ sheet: look, id: m.id }); }
  } catch (err) {
    say({ failed: String((err && err.message) || err).slice(-1500) });
  }
}
