#!/usr/bin/env python3
"""Build the offline console: one folder of static files that runs the whole web console,
service included, in a browser with no server (Pyodide).

    python3 online-copy/build.py OUT_DIR

OUT_DIR gets the pages at its top and all that they load in the same folders as here (folders.PAGE),
offline.js (answers /api and the state stream from Pyodide, which offline_worker.js runs), first/ (first_answers.py: what the page asks
before Pyodide is there), programs/ (the examples' programs, fetched one by one) and bundle.json: the service's
Python files, the sim INI, the tool table, the program that opens first and the parts of all, as text by repo path (tracked files only), and "later": the size,
the lines and the title of each program in programs/. Serve OUT_DIR from any static host, e.g. python3 -m http.server. For a public one two more steps: prebuilt.py, then by_version.py.
"""
from __future__ import annotations

import ast
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
import folders  # noqa: E402

folders.import_all()
HERE = folders.REPO / "online-copy"

import app_version  # noqa: E402
import first_answers  # noqa: E402
import page_files  # noqa: E402
import program_list  # noqa: E402
import small_pictures  # noqa: E402

REPO = folders.REPO


def here(p: Path) -> str:
    """a file or folder by its place in the repository"""
    return p.relative_to(REPO).as_posix()


# Data files the service reads (its Python is found from host.py's imports)
DATA = (
    here(folders.PRACTICE_INI),
    here(folders.REPO / "linuxcnc/practice-machine/tool.tbl"),
    here(small_pictures.EXAMPLES),
    here(program_list.FILE),
    here(folders.page_file("usual.js")),
    here(folders.page_file("switches.js")),
    here(app_version.FILE),
)
PROGRAMS = here(folders.PROGRAMS) + "/"
SUBS = here(folders.SUBROUTINES) + "/dp_"
# Of the programs without a part a few simple ones: the others are there to test with, and nobody who looks at the page needs them
FEW = {"bracket.dp", "drill_row.dp", "ellipse_and_hex_pocket.dp", "helical_bore_and_thread.dp"}

# Kept out of the page, so it can be shared publicly:
# - modules the page never loads: the AI assistant (host.py turns it off)
NOT_LOADED = {
    "server/assistant/voice_assistant.py",
    "server/assistant/chat_sessions.py",
    "server/assistant/dev_agent.py",
    "server/assistant/cad_cam_engine.py",
    "server/assistant/audio_io.py",
    "classic/old-control-look/phosphor_theme.py",
}
# - programs kept private
PRIVATE_PROGRAMS: set[str] = set()
# The build refuses output that holds any of these: a user's home path, an email address, a
# LAN address or .local host, and the words in PRIVATE_TERMS (one per line; kept outside the
# repo so the words themselves are not in it either).
PRIVATE_PATTERNS = (
    r"/mnt/c/Users/(?!\*)[^/\s'\"]+",  # privacy: ok
    r"[A-Za-z]:\\{1,2}Users\\{1,2}[^\\\s'\"]+",
    r"/home/(?!pyodide\b)[a-z_][\w-]*",
    r"\b[\w.+-]+@[\w-]+\.[a-z]{2,}\b",
    r"\b(?:10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}(?:\.\d{1,3})?\b",
    r"\b[\w-]+\.local\b(?!/)",
)
HAVE = ("/mnt/c/Users/", "Users", "/home/", "@", ".", ".local")            # (each of them needs this: quick to see in millions of letters)
PRIVATE_TERMS = Path.home() / ".config" / "convomill-offline" / "private-terms.txt"

OWN_REPO = "https://github.com/clowrey/convomill"          # this one address may stand in the page (About, in its menu), and the name in it nowhere else
CDN = "https://cdn.jsdelivr.net"           # where offline.js gets Pyodide
TITLE = "ConvoMill console: offline simulator"
SEARCH = ("classic control to LinuxCNC console running fully in the browser: "
          "simulated mill, ConvoMill program editor, toolpath viewer, jog, MDI and tool table")


def tracked() -> list[str]:
    """What belongs to ConvoMill. In a folder that was unpacked from the archive there is no git to ask, and nothing else in it either"""
    try:
        return subprocess.run(["git", "-C", str(folders.REPO), "ls-files", "--error-unmatch", "online-copy/build.py", "."], check=True, capture_output=True, text=True).stdout.splitlines()
    except (OSError, subprocess.CalledProcessError):
        return sorted(p.relative_to(REPO).as_posix() for p in REPO.rglob("*") if p.is_file() and not any(q.startswith(".") or q in ("__pycache__", "add-ons") for q in p.relative_to(REPO).parts[:-1]))


def python_closure() -> set[str]:
    """Repo Python that host.py can import: every import statement, function-level (lazy)
    ones included, followed through the repo only (the stdlib comes with Pyodide)."""
    import host  # noqa: F401  (puts server.py's folders on sys.path, as in the page)
    roots = [Path(p).resolve() for p in sys.path if p and REPO in Path(p).resolve().parents]

    def find(name: str, base: list[Path]) -> list[Path]:
        parts = name.split(".")
        for root in base:
            hits = []
            for i in range(1, len(parts) + 1):
                d = root.joinpath(*parts[:i])
                if (d / "__init__.py").is_file():
                    hits.append(d / "__init__.py")
                elif d.with_suffix(".py").is_file() and i == len(parts):
                    hits.append(d.with_suffix(".py"))
                else:
                    break
            if len(hits) == len(parts):
                return hits
        return []

    found: set[Path] = set()
    todo = [folders.REPO / "online-copy/host.py"]
    while todo:
        f = todo.pop()
        if f in found:
            continue
        found.add(f)
        for node in ast.walk(ast.parse(f.read_text(encoding="utf-8"), str(f))):
            names: list[tuple[str, list[Path]]] = []
            if isinstance(node, ast.Import):
                names = [(a.name, roots) for a in node.names]
            elif isinstance(node, ast.ImportFrom):
                base = roots
                if node.level:
                    pkg = f.parent
                    for _ in range(node.level - 1):
                        pkg = pkg.parent
                    base = [pkg]
                mod = node.module or ""
                names = [(f"{mod}.{a.name}" if mod else a.name, base) for a in node.names]
                if mod:
                    names.append((mod, base))
            for name, base in names:
                todo.extend(find(name, base))
    return {p.relative_to(REPO).as_posix() for p in found}


def is_example(rel: str) -> bool:
    side = REPO / re.sub(r"\.(dp|ngc)$", ".cad.json", rel, flags=re.I)
    try:
        return json.loads(side.read_text(encoding="utf-8")).get("example") is True
    except (OSError, ValueError, AttributeError):
        return False


def bundle_files() -> dict[str, str]:
    py = python_closure()
    files: dict[str, str] = {}
    for rel in sorted(set(tracked()) | py):
        # sim_timing reads the feed and plunge argument positions from
        # these declarations. The offline host needs no subroutine bodies.
        if rel.startswith(SUBS) and rel.endswith(".ngc"):
            declared = re.findall(r"^\s*#<fp?>\s*=\s*#\d+\b", (REPO / rel).read_text(encoding="utf-8"), re.M)
            if declared:
                files[rel] = "\n".join(declared)
            continue
        # (conversational ones, and G-code that was made from a part)
        is_program = rel.startswith(PROGRAMS) and "/" not in rel[len(PROGRAMS):] and (rel.lower().endswith(".dp") or rel.lower().endswith(".ngc") and (REPO / f"{rel[:-4]}.cad.json").is_file())
        if is_program and rel.rsplit("/", 1)[-1] not in FEW and not is_example(rel):
            continue
        if rel in NOT_LOADED or rel.rsplit("/", 1)[-1] in PRIVATE_PROGRAMS:
            continue
        if rel in py or rel in DATA or is_program:
            files[rel] = (REPO / rel).read_text(encoding="utf-8", errors="replace")
            side = REPO / re.sub(r"\.(dp|ngc)$", ".cad.json", rel, flags=re.I)      # a program's PART script
            if is_program and side.is_file() and '"part_script"' in side.read_text(encoding="utf-8"):
                # (without the spaces that make it readable in the repository: a fourth of what the first visit waits for)
                files[side.relative_to(REPO).as_posix()] = json.dumps(json.loads(side.read_text(encoding="utf-8")), ensure_ascii=False, separators=(",", ":"))
            args = REPO / re.sub(r"\.(dp|ngc)$", ".args", rel, flags=re.I)          # what it is read with, such as --units mm
            if is_program and args.is_file():
                files[args.relative_to(REPO).as_posix()] = args.read_text(encoding="utf-8")
    return files


def split(files: dict[str, str], out: Path) -> dict:
    """The programs, except the one that opens first, go into a folder of their own: a visitor gets each when it is read, or behind everything else. The list has their sizes and titles"""
    import server
    later, into = {}, out / "programs"
    shutil.rmtree(into, ignore_errors=True)
    into.mkdir()
    for rel, text in files.items():
        name = rel.rsplit("/", 1)[-1]
        if rel.startswith(PROGRAMS) and name.lower().endswith((".dp", ".ngc")) and name != server.DEFAULT_PROGRAM:
            p = into / f"{name}.txt"                    # (as text: the host packs those)
            p.write_text(text, encoding="utf-8", newline="")
            said = server.WebConsole._file_summary(REPO / rel)
            later[rel] = [p.stat().st_size, said["count"], said["title"]]
    return {"files": {rel: text for rel, text in files.items() if rel not in later}, "later": later, "at": "programs/"}


# the public page opens FINISH and FLUTE 3D as a real cut looks: a slightly worn edge at true scale
VIEW_DEFAULTS = {"finish-wear": "3", "finish-scale": "1", "finish-spin": "1"}


def view_defaults(html: str) -> str:
    for box, value in VIEW_DEFAULTS.items():
        m = re.search(rf'<select id="{box}".*?</select>', html, re.S)
        assert m and f'<option value="{value}"' in m[0], f"index.html changed: {box}"
        new = m[0].replace(" selected>", ">").replace(f'<option value="{value}"', f'<option value="{value}" selected', 1)
        html = html[:m.start()] + new + html[m.end():]
    return html


ICON = '<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 64 64\'%3E%3Crect x=\'3\' y=\'3\' width=\'58\' height=\'58\' rx=\'13\' fill=\'%23fbbf24\'/%3E%3Cpath d=\'M43 19.7a16.5 16.5 0 1 0 0 24.6\' fill=\'none\' stroke=\'%2318191c\' stroke-width=\'11.5\' stroke-linecap=\'round\'/%3E%3Ccircle cx=\'43\' cy=\'44.3\' r=\'7.6\' fill=\'%23ecebe6\' stroke=\'%2318191c\' stroke-width=\'2.6\'/%3E%3C/svg%3E">'          # page/logo.svg


def head(html: str) -> str:
    return re.sub(r"<title>.*?</title>", lambda _m: f"<title>{TITLE}</title>\n"
                  f'<meta name="claude:search" content="{SEARCH}">' + ('' if 'rel="icon"' in html else '\n' + ICON), html, count=1)


def page(html: str) -> str:
    html = view_defaults(html)
    html = html.replace("<body>", '<body data-start-view="flute">')
    html = head(html)
    assert 'data-start-view="flute"' in html and "offline.js" in html and "claude:search" in html, "index.html changed: update page()"
    return html


def with_licence(html: str, out: Path) -> str:
    """Puts the licence and the list of others' work beside the page, with a link where it says that it has no warranty."""
    texts = [folders.REPO / "LICENSE", folders.REPO / "THIRD_PARTY.md"]
    if not all(p.is_file() for p in texts):
        return html
    for p in texts:
        shutil.copyfile(p, out / f"{p.stem}.txt")
    said = "Experimental, and without any warranty."
    assert html.count(said) == 1, "next.html changed: update with_licence()"
    return html.replace(said, said + ' Free software under the <a href="LICENSE.txt">GPL, version 3 or later</a>, with <a href="THIRD_PARTY.txt">work by others</a>.')


def with_first(html: str, mark: str) -> str:
    """The new page starts with the answers made beforehand (first_answers.py): it names the mark that they must have, and those of the default program come with its scripts."""
    import server
    script = '<script src="offline.js"></script>'
    assert html.count(script) == 1, "update with_first()"
    look, all_of = (f'<script type="module" src="{folders.address_of(n)}"></script>' for n in ("first_look.js", "page.js"))
    assert html.count(all_of) == 1, "update with_first()"
    html = html.replace(all_of, look)                       # (it brings page.js when the part is seen)
    html = html.replace(script, f'<script defer src="offline.js" data-first="first/" data-mark="{mark}" data-program="{server.DEFAULT_PROGRAM}"></script>')
    # (defer: the page is seen while its scripts still come. They keep their order)
    return html.replace("</head>", f'<link rel="preload" as="script" href="offline.js">\n<link rel="preload" as="fetch" crossorigin href="first/{server.DEFAULT_PROGRAM}.json">\n<link rel="preconnect" href="{CDN}">\n</head>', 1)


def words_in(v) -> set[str]:
    """every text in this JSON, also in JSON that is a text in it"""
    if isinstance(v, dict):
        # (a key of digits only is the running number of a move, as the numbers in lists are)
        return {k for k in v if not k.isdigit()}.union(*map(words_in, v.values()))
    if isinstance(v, list):
        return set().union(*(words_in(q) for q in v if not isinstance(q, (int, float))))
    if isinstance(v, str) and v[:1] in ("{", "["):
        try:
            return words_in(json.loads(v))
        except ValueError:
            pass
    return {v} if isinstance(v, str) else set()


def private_hits(out: Path) -> list[str]:
    """Where the built folder holds something private (see PRIVATE_PATTERNS / PRIVATE_TERMS)."""
    pats = [(re.compile(p), h) for p, h in zip(PRIVATE_PATTERNS, HAVE, strict=True)]
    if PRIVATE_TERMS.is_file():
        words = [w.strip() for w in PRIVATE_TERMS.read_text(encoding="utf-8").splitlines() if w.strip() and not w.startswith("#")]
        # a line "re:PATTERN" is a regular expression (case-insensitive), any other a word (letters
        # and digits on either side make it part of another word; an underscore does not)
        pats += [(re.compile(w[3:], re.I) if w.startswith("re:") else re.compile(r"(?i)(?<![a-z0-9])" + re.escape(w) + r"(?![a-z0-9])"), "")
                 for w in words]
    texts = {p.relative_to(out).as_posix(): p.read_text(encoding="utf-8") for p in out.rglob("*") if p.suffix in (".html", ".js", ".css", ".py")}
    said: dict[str, str] = {}               # every text in the answers made beforehand, once: they are mostly numbers, and much the same for each program
    for p in out.rglob("first/*.json"):
        for word in words_in(json.loads(p.read_text(encoding="utf-8"))):
            said.setdefault(word, f"first/{p.name}")
    for name in sorted(set(said.values())):
        texts[name] = "\n".join(w for w, n in said.items() if n == name)
    texts.update(first_answers.files_of(out))
    hits = []
    for name, text in texts.items():
        for pat, has in pats:
            for m in pat.finditer(name + "\n" + text.replace(OWN_REPO, "")) if has in text or has in name else ():
                hits.append(f"{name}: {m.group(0)}")
    return hits


def build(out: Path) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    for at, p in sorted(folders.page_files().items()):          # mill.py is one of them: the PART page hands it to its own Python
        if p.suffix in (".js", ".css", ".py", ".jpg", ".ngc") and not at.startswith((folders.ASKED, folders.ADD_ONS)):
            (out / at).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(p, out / at)
    # the parts of the examples are built by prebuilt.py afterwards, for this very mill.py
    kept = folders.address_of("prebuilt.json")
    shutil.copyfile(folders.page_file("prebuilt.json"), out / kept)
    shutil.rmtree((out / kept).with_name("prebuilt"), ignore_errors=True)
    # the pages stand at the top, and name what they load from there. The new one is the start page, and the full interface is current.html
    for name in ("current", "next", "classic", "handbook"):
        at = folders.PAGES[f"/{name}.html"]
        new = page_files.tags(at, app_version.in_page(folders.served(at).read_text(encoding="utf-8")), lambda q: q)
        assert 'href="./"' not in new, f"{name}.html changed: update build()"
        if name != "handbook":
            new, n = re.subn(r'(?=<script type="module")', '<script src="offline.js"></script>\n', new)
            assert n == 1, f"{name}.html changed: update build()"
        if name == "current":
            new = page(new)
        (out / f"{name}.html").write_text(new, encoding="utf-8")
        if name == "next":
            new = with_licence(new, out)
            (out / "index.html").write_text(head(new), encoding="utf-8")
    for name in ("offline.js", "offline_host.js", "offline_worker.js"):
        shutil.copyfile(HERE / name, out / name)
    commit = subprocess.run(["git", "-C", str(folders.REPO), "rev-parse", "--short", "HEAD"], capture_output=True, text=True).stdout.strip()
    files = bundle_files()
    (out / "bundle.json").write_text(json.dumps({"built": commit, **split(files, out)}, separators=(",", ":")), encoding="utf-8")
    first = first_answers.make(out)
    for name in ("index", "next"):
        p = out / f"{name}.html"
        p.write_text(with_first(p.read_text(encoding="utf-8"), first["mark"]), encoding="utf-8")
    leftover = [p.name for p in out.rglob("*.js") if re.search(r"from '/|'/[\w/-]+\.js'", p.read_text(encoding="utf-8"))]
    assert not leftover, f"a module there names another one from the top (/x.js), not by where it lies (./x.js): {leftover}"
    hits = private_hits(out)
    if hits:
        (out / "bundle.json").unlink(missing_ok=True)
        for name in ("first", "programs"):
            shutil.rmtree(out / name, ignore_errors=True)
        raise SystemExit("private details in the build, bundle.json, first/ and programs/ removed:\n  " + "\n  ".join(sorted(set(hits))[:40]))
    return {"out": str(out), "files": len(files), "bundle_bytes": (out / "bundle.json").stat().st_size, "commit": commit, "first": first["mark"]}


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    print(json.dumps(build(Path(sys.argv[1]))))
