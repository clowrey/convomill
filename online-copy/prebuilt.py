#!/usr/bin/env python3
"""The parts of the examples, built beforehand, so that the public copy of the console shows them without starting its own Python first.

    ~/build123d-venv/bin/python online-copy/prebuilt.py OUT_DIR

OUT_DIR is what build.py made. Each program in it that has a part script is built with the same mill.py the page uses, and written to
prebuilt/KEY.json; prebuilt.json lists the keys. The key says all that a part depends on (page/part-engine/part_kept.js works out the same one), so a
script that somebody changes is built in the page as ever. What was built before is kept in ~/.cache/convomill-prebuilt.
"""
from __future__ import annotations

import json
import re
import shutil
import sys
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
import folders  # noqa: E402

folders.import_all()

KEEP = Path.home() / ".cache" / "convomill-prebuilt"
M = 0xFFFFFFFF


def key_for(lists: list[bytes]) -> str:
    """keyFor() of page/part-engine/part_kept.js"""
    a, b, c, d, n = 0xDEADBEEF, 0x41C6CE57, 0x9E3779B9, 0x85EBCA6B, 0
    for body in lists:
        for v in body:
            a, b, c, d = (a ^ v) * 2654435761 & M, (b ^ v) * 1597334677 & M, (c ^ v) * 3266489909 & M, (d ^ v) * 668265263 & M
            a ^= b >> 13
            c ^= d >> 11
        n += len(body)
        a, b, c, d = (a ^ 0x100) * 2654435761 & M, (b ^ n) * 1597334677 & M, (c ^ 0x101) * 3266489909 & M, (d ^ n) * 668265263 & M

    def mix(x: int) -> int:
        x = (x ^ (x >> 16)) * 2246822507 & M
        x = (x ^ (x >> 13)) * 3266489909 & M
        return x ^ (x >> 16)
    return "".join(f"{mix(x):08x}" for x in (a ^ d, b ^ c, c ^ a, d ^ b))[:26]


def own_of(folder: Path) -> list[bytes]:
    """the page's own files that a part depends on"""
    return [(folder / folders.address_of(n)).read_bytes() for n in ("mill.py", "stick_font.py", "sign_text.py", "sign_fonts.js", "gear_teeth.py", "machine_parts.py")]


def built(folder: Path, scripts: dict[str, tuple[str, str]]) -> int:
    """Builds what is not in KEEP yet: {key: (name, the part's Python)}, with the mill.py and part_worker.js of this folder. How many that were."""
    KEEP.mkdir(parents=True, exist_ok=True)
    todo = [k for k in scripts if not (KEEP / f"{k}.json").is_file()]
    if todo:
        sys.path.insert(0, str((folder / folders.address_of("mill.py")).parent))
        run = re.search(r"const RUN = `(.*?)`;", (folder / folders.address_of("part_worker.js")).read_text(encoding="utf-8"), re.S)[1]        # the page's own way to build one
        ns: dict = {}
        exec(run, ns)  # noqa: S102
        for k in todo:
            head, *big = ns["_run"](scripts[k][1])
            res = json.loads(head)
            if res.get("error"):
                raise SystemExit(f"{scripts[k][0]}: {res['error']}")
            for name, a in zip(("verts", "tris", "edges"), big):
                # (to a millionth of a thousandth: points that are the same stay the same)
                res[name] = a.tolist() if name == "tris" else [round(v, 9) + 0.0 for v in a.tolist()]
            (KEEP / f"{k}.json").write_text(json.dumps(res, separators=(",", ":")), encoding="utf-8")
    return len(todo)


def main(out: Path) -> dict:
    own = own_of(out)
    files = json.loads((out / "bundle.json").read_text(encoding="utf-8"))["files"]
    scripts = {}
    for name, text in files.items():
        if name.endswith(".cad.json"):
            side = json.loads(text)
            # (a STEP file does not come with the page)
            if str(side.get("part_script") or "").strip() and not side.get("part_step"):
                scripts[key_for([*own, side["part_script"].encode("utf-8"), b""])] = (Path(name).name[:-len(".cad.json")], side["part_script"])
    todo = built(out, scripts)
    into = (out / folders.address_of("prebuilt.json")).with_name("prebuilt")
    shutil.rmtree(into, ignore_errors=True)
    into.mkdir()
    for k in scripts:
        shutil.copyfile(KEEP / f"{k}.json", into / f"{k}.json")
    (out / folders.address_of("prebuilt.json")).write_text(json.dumps({"parts": sorted(scripts)}), encoding="utf-8")
    return {"parts": len(scripts), "built": todo, "bytes": sum(p.stat().st_size for p in into.iterdir())}


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    print(json.dumps(main(Path(sys.argv[1]))))
