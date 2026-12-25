#!/usr/bin/env python3
"""The last step for the public copy: its scripts go into a folder named after their version, so that a browser keeps them and never mixes two versions.

    python3 online-copy/by_version.py OUT_DIR

OUT_DIR is what build.py made, after prebuilt.py. The pages stay where they are and are asked for each time. All that they load goes to v/VERSION/ and is named in
their heads (page_files.py does the same for the machine's own service). _headers tells the host to let browsers keep that folder; it is in the form
that Cloudflare Pages and Netlify read, another host needs the same said in its own way, and without it everything works as before, only asked for again.
"""
from __future__ import annotations

import hashlib
import json
import re
import shutil
import sys
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
import folders  # noqa: E402

folders.import_all()
from page_files import imports_of, tags  # noqa: E402

STAYS = {"offline.js", "offline_host.js", "offline_worker.js"}         # asked for by the page itself, beside bundle.json
MOVES = (".js", ".css", ".py", ".jpg")
SOON = ("mill.py", "stick_font.py", "sign_text.py", "gear_teeth.py", "prebuilt.json")    # the page reads them one after the other before it asks for its first part, which is after its first picture (part_kept.js)
HEADERS = "/v/*\n  Cache-Control: public, max-age=31536000, immutable\n"
_FIRST = re.compile(r'\b(data-first|href)="first/')                      # (the answers made beforehand, first_answers.py)
_SHEET = re.compile(r'<link rel="stylesheet"[^>]*>\n?')
_ENTRY = re.compile(r'<script type="module" src="([^"]+)"></script>')


def by_version(out: Path) -> dict:
    if (out / "v").exists():
        raise SystemExit(f"{out} has a folder v already: build it anew first")
    files = sorted(p for p in out.rglob("*") if p.is_file() and p.name not in STAYS and (p.suffix in MOVES or p.name == "prebuilt.json" or p.parent.name in ("prebuilt", "first", "programs")))
    mark = hashlib.sha256()
    for p in files:
        body = p.read_bytes()
        mark.update(f"{p.relative_to(out).as_posix()}\0{len(body)}\0".encode())
        mark.update(body)
    name = mark.hexdigest()[:16]
    into, was = out / "v" / name, {p.parent for p in files} - {out}
    for p in files:
        (into / p.relative_to(out)).parent.mkdir(parents=True, exist_ok=True)
    needs: dict[str, list[str]] = {}
    for p in files:
        rel = p.relative_to(out).as_posix()
        if p.suffix == ".js":
            needs[rel] = imports_of(rel, p.read_text(encoding="utf-8"))
        shutil.move(p, into / rel)
    for d in {out / p.relative_to(out).parts[0] for p in was}:           # (nothing but these files was in them)
        shutil.rmtree(d, ignore_errors=True)

    def first(entry: str) -> list[str]:
        found = [entry]
        for n in found:
            found += [q for q in needs.get(n, ()) if q not in found]
        return found
    pages = 0
    for p in sorted(out.glob("*.html")):
        text = p.read_text(encoding="utf-8")
        entries = [e.removeprefix("./") for e in _ENTRY.findall(text)]
        text = tags(p.name, text, lambda at: f"v/{name}/{at}" if (into / at).is_file() else None)
        soon = [q for n in SOON for q in sorted(f.relative_to(into).as_posix() for f in into.rglob(n))] if _FIRST.search(text) else []
        text = _FIRST.sub(lambda m: f'{m[1]}="v/{name}/first/', text)
        links = "".join(f'<link rel="modulepreload" href="v/{name}/{n}">\n' for n in dict.fromkeys(q for e in entries for q in first(e)))
        links += "".join(f'<link rel="preload" as="fetch" crossorigin href="v/{name}/{n}" fetchpriority="low">\n' for n in soon)
        sheets = list(_SHEET.finditer(text))
        at = sheets[-1].end() if sheets else text.index("</head>")
        p.write_text(text[:at] + links + text[at:], encoding="utf-8")
        pages += 1
    bundle = out / "bundle.json"                 # (it says where the programs are that come later)
    if bundle.is_file():
        said = json.loads(bundle.read_text(encoding="utf-8"))
        if said.get("at"):
            bundle.write_text(json.dumps({**said, "at": f"v/{name}/{said['at']}"}, separators=(",", ":")), encoding="utf-8")
    (out / "_headers").write_text(HEADERS, encoding="utf-8")
    return {"version": name, "files": len(files), "pages": pages}


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    print(json.dumps(by_version(Path(sys.argv[1]))))
