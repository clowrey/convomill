#!/usr/bin/env python3
"""The small pictures of the examples (small_pictures.py), drawn beforehand, so that the program list has them from the start, on a mill and in the online copy.

    ~/build123d-venv/bin/python examples/example_pictures.py [--check]

Every program in examples/programs that has a part is built as online-copy/prebuilt.py builds it (and kept where that keeps them), drawn by the page's own painter (example_pictures.mjs) and written
to example_pictures.json: {its mark: the PNG as base64}. Run it after an example was made anew or the painter was changed. --check: says which are missing, and writes nothing.
"""
from __future__ import annotations

import base64
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
sys.dont_write_bytecode = True
import prebuilt  # noqa: E402
import small_pictures as kept  # noqa: E402
NODE = os.environ.get("NODE") or shutil.which("node", path=str(Path.home() / "opt/node/bin")) or shutil.which("node") or "node"


def wanted() -> dict[str, tuple[str, str, str]]:
    """{mark: (name, the part's Python, its setup)}"""
    import server
    out = {}
    for side in sorted(folders.ALL_PROGRAMS.glob("*.cad.json")):
        raw = json.loads(side.read_text(encoding="utf-8"))
        script = server.part_script(raw)
        if script.strip() and not raw.get("part_step") and any(side.with_name(side.name[:-9] + e).is_file() for e in (".dp", ".ngc")):
            out[kept.mark_of(raw, script)] = (side.name[:-9], script, str(raw.get("part_setup") or ""))
    return out


def main(check: bool = False) -> int:
    parts = wanted()
    if check:
        there = json.loads(kept.EXAMPLES.read_text(encoding="utf-8")) if kept.EXAMPLES.is_file() else {}
        missing = [n for k, (n, *_rest) in parts.items() if k not in there]
        print("missing: " + ", ".join(missing) if missing else "all there")
        return 1 if missing or set(there) - set(parts) else 0
    keys = {mark: prebuilt.key_for([*prebuilt.own_of(folders.TOP), script.encode("utf-8"), b""]) for mark, (_n, script, _s) in parts.items()}
    prebuilt.built(folders.TOP, {keys[m]: (name, script) for m, (name, script, _s) in parts.items()})
    jobs = [{"mark": m, "file": str(prebuilt.KEEP / f"{keys[m]}.json"), "setup": setup} for m, (_n, _script, setup) in parts.items()]
    r = subprocess.run([NODE, str(folders.REPO / "examples/example_pictures.mjs")], input=json.dumps(jobs), capture_output=True, text=True, check=True)
    made = json.loads(r.stdout)
    for mark, data in made.items():
        kept.clean(base64.b64decode(data), mark)          # (what the service takes from a page, too)
    kept.EXAMPLES.write_text("{\n" + ",\n".join(f"{json.dumps(m)}: {json.dumps(made[m])}" for m in sorted(made, key=lambda q: parts[q][0])) + "\n}\n", encoding="utf-8")
    print(json.dumps({"pictures": len(made), "bytes": kept.EXAMPLES.stat().st_size, "biggest": max(len(q) * 3 // 4 for q in made.values())}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main("--check" in sys.argv[1:]))
