#!/usr/bin/env python3
"""Every part there is, for check_all.mjs: all examples, and each maker at all the sizes of its table (motion_parts.py, makers_table.py, sprockets.py, gears.py in examples/).

    ~/build123d-venv/bin/python for-developers/all_parts.py FOLDER [JOBS]

Writes FOLDER/NAME/job.json for each, as make_program.mjs reads it, JOBS of them at a time (4). What is there already and still as its source is, stays; a part that comes out the same as another one is left out."""
from __future__ import annotations

import hashlib
import json
import re
import shutil
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "examples"))
import gears  # noqa: E402
import makers  # noqa: E402
import makers_table  # noqa: E402
import motion_parts  # noqa: E402
import sprockets  # noqa: E402


def rows() -> list[tuple]:
    """(how it is built, its name, what it is built from)"""
    out = [("example", f"{p.stem}_example", (p.stem, {})) for p in sorted((REPO / "examples/parts").glob("*.py"))]
    out += [("example", f"{kind}_{name}", (kind, sizes)) for table in (motion_parts.TABLE, makers_table.TABLE) for kind, list1 in table.items() for name, sizes, _right in list1]
    out += [("sprocket", f"sprocket_{r[0]}_{r[1]}{'_plate' if r[3].get('hub') == 'none' else ''}_{i}", r) for i, r in enumerate(sprockets.TABLE)]
    return out + [("gear", f"{r[0]}_{i}", (r[0], r[1])) for i, r in enumerate(gears.TABLE)]


def tools() -> list[dict]:
    text = (REPO / "linuxcnc/practice-machine/tool.tbl").read_text(encoding="utf-8")
    return [{"tool": int(m[1]), "diameter": float(m[2]), "comment": m[3]} for m in re.finditer(r"^T(\d+) .*?D([\d.]+).*?;(.*)$", text, re.M)]


def one(row: tuple) -> tuple[str, dict | str]:
    how, name, of = row
    try:
        if how == "sprocket":
            chain, teeth, bore, more = of
            return name, sprockets.job(name, sprockets.built({"chain": chain, "teeth": teeth, "bore": bore, **more})[1], [])[0]
        if how == "gear":
            return name, gears.job(name, gears.built(*of)[1], [])[0]
        return name, motion_parts.job(of[0], name, makers.built(*of)[1], [])[0]
    except Exception as e:  # noqa: BLE001 (said in the list, the others go on)
        return name, f"{type(e).__name__}: {e}"[:200]


def main(folder: str, jobs: str = "4") -> int:
    out, src = Path(folder), hashlib.sha1()
    for f in sorted([*(REPO / "examples").glob("*.py"), *(REPO / "examples/parts").glob("*.py"), *(REPO / "planner/python").glob("*.py"), REPO / "linuxcnc/practice-machine/tool.tbl", Path(__file__)]):
        src.update(f.read_bytes())
    if (out / "made_from").exists() and (out / "made_from").read_text() == src.hexdigest():
        print(f"{len(list(out.glob('*/job.json')))} parts are there already")
        return 0
    if out.exists() and any(out.iterdir()) and not (out / "made_from").exists():
        raise SystemExit(f"{out} has other things in it")
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    seen, bad, same = set(), 0, 0
    with ProcessPoolExecutor(int(jobs)) as pool:
        for name, r in pool.map(one, rows()):
            if isinstance(r, str):
                bad += 1
                print(f"{name}: NOT BUILT: {r}")
                continue
            r["options"].pop("name", None)
            key = hashlib.sha1(json.dumps([r["part"], {k: v for k, v in r["options"].items() if k != "tools"}], sort_keys=True).encode()).hexdigest()
            if key in seen:
                same += 1
                continue
            seen.add(key)
            r["options"].pop("tools", None)
            r["name"] = name
            (out / name).mkdir()
            (out / name / "job.json").write_text(json.dumps([r]))
    (out / "tools.json").write_text(json.dumps(tools()))
    (out / "made_from").write_text(src.hexdigest() if not bad else "")
    print(f"{len(seen)} parts, {same} like another one, {bad} not built")
    return 1 if bad else 0


if __name__ == "__main__":
    raise SystemExit(main(*sys.argv[1:3]))
