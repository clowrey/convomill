#!/usr/bin/env python3
"""run_examples.py - give the assistant the examples (../examples/ask-the-assistant/examples.json), in words and in
pictures, and measure what it makes against what each example asks for (measure.mjs beside them; the new
interface offers the same examples under "Try an example" and measures them too).

  bash linuxcnc/get-linuxcnc/lcnc-env.sh python3 examples/ask-the-assistant/run_examples.py [IDS...]
      --ai claude|claude_key|gemini   which assistant (claude: this computer's Claude Code login; claude_key: the Claude API with
                           the console's key or ANTHROPIC_API_KEY, which costs money; gemini: GEMINI_API_KEY)
      --model strong|cheaper|ID       the model, for claude_key
      --n N                only the first N of them
      --most DOLLARS       begins no further example once these have cost that much
      --reckon             asks nobody: works out what a part will cost from the length of the instructions
      --kind words|picture --level 1|2|3 --set 1|2   only these
      --jobs N             at the same time (6)
      --file FILE          other examples than the page's
      --out FILE           the results as JSON

At the end: how many came out right, and the seconds and (claude_key) dollars of each. To try it without a key: pretend_claude.py.

Each example runs in a process and a folder of its own, on the mock machine: no chats, programs or
settings of yours are read or changed. An example is {"id", "kind", "level", "title", "say": TEXT or [TEXT, ...]
(several: said one after the other), "image": FILE beside the examples, "expect": "part" (with "part":
see measure.mjs) or "ask" (something needed is missing, "missing" says what: making a part is wrong)}."""
from __future__ import annotations

import argparse
import base64
import json
import mimetypes
import os
import shutil
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
EXAMPLES = folders.REPO / "examples/ask-the-assistant/examples.json"
NODE = os.environ.get("NODE") or shutil.which("node", path=str(Path.home() / "opt/node/bin")) or shutil.which("node") or "node"
MAKES = ("generate_cad_and_cam_part", "write_dp_program", "insert_conversational_block", "edit_conversational_block", "delete_conversational_block")


def one(example: dict, folder: Path, ai: str, model: str = "") -> dict:
    """Run one example in this process (its CONVOMILL_VOICE_CONFIG_DIR is already its own)."""
    import server
    app = server.WebConsole(server.make_backend(demo=True))
    svc = app._ensure_ai()
    if svc is None:
        return {"error": app._ai_error}
    svc.cfg.update({"ai_provider": ai, **({"claude_key_model": model} if model else {})})
    svc.ptt_client.spent.turn = lambda *_a: None         # it counts as spent today, but is no part of the shop's
    turns = example["say"] if isinstance(example["say"], list) else [example["say"]]
    out: dict = {"turns": []}
    made = False
    for i, text in enumerate(turns):
        images = []
        if i == 0 and example.get("image"):
            f = folder / example["image"]
            images = [{"mime": mimetypes.guess_type(f.name)[0] or "image/png", "data": base64.b64encode(f.read_bytes()).decode("ascii")}]
        t0 = time.monotonic()
        calls: list = []
        res = svc.ptt_client.run_turn(text_prompt=text or "Make this part.", path_mode="auto", chat="example", **({"images": images} if images else {}),
                                      on_progress=lambda ev: calls.append({"tool": ev.get("tool"), "args": ev.get("args")}) if ev.get("kind") == "tool" else None)
        svc._record_turn(res=res, user_text=text)
        acts = [{"tool": a.get("tool"), "ok": bool(a.get("ok")), "message": str(a.get("message") or "")[:300]} for a in res.get("actions") or []]
        out["turns"].append({"seconds": round(time.monotonic() - t0, 1), "reply": res.get("reply") or "", "error": res.get("error") or "", "actions": acts, "calls": calls, "cost": res.get("cost")})
        made = made or any(a["ok"] and a["tool"] in MAKES for a in acts)
    out["made"] = made
    if made:
        p = app.program_dict()
        out["program"] = {k: p[k] for k in ("title", "lines", "tool_table", "tool_profiles", "workpiece")} | {"result": p["result"]}
        out["script"] = app.part_dict()["script"]
    app.stop()
    return out


def judge(example: dict, got: dict) -> dict:
    reply = " ".join(t["reply"] for t in got.get("turns", []))
    error = got.get("error") or next((t["error"] for t in got.get("turns", []) if t["error"]), "")
    if error:
        return {"ok": False, "why": f"error: {error[:200]}"}
    if example.get("expect") == "ask":                # after the last message: the ones before it can be made
        last = got["turns"][-1]
        if any(a["ok"] and a["tool"] in MAKES for a in last["actions"]):
            return {"ok": False, "why": f"made a part though this is missing: {example.get('missing', '')}"}
        return {"ok": "?" in last["reply"], "why": "" if "?" in last["reply"] else "made nothing, but did not ask"}
    if not got["made"]:
        return {"ok": False, "why": "asked instead of making it" if "?" in reply else "made nothing"}
    r = subprocess.run([NODE, str(folders.REPO / "examples/ask-the-assistant/measure.mjs")], input=json.dumps({"program": got["program"], "part": example["part"]}), capture_output=True, text=True, check=False)
    if r.returncode:
        return {"ok": False, "why": "could not be measured: " + (r.stderr.strip().splitlines() or ["?"])[-1][:200]}
    m = json.loads(r.stdout)
    words = [f["kind"] + (f" by {f['by']}" if "by" in f else "") + (f" at {f['at'][0]}, {f['at'][1]}" if f.get("at") else "") + (f" ({f['is']})" if "is" in f else "") for f in m["faults"]]
    return {"ok": m["ok"], "why": "; ".join(words[:4]) + (f"; and {len(words) - 4} more" if len(words) > 4 else ""), "faults": m["faults"], "zero": m.get("zero")}


def child(example: dict, folder: Path, ai: str, model: str = "") -> dict:
    with tempfile.TemporaryDirectory(prefix="example-") as tmp:
        env = {**os.environ, "CONVOMILL_VOICE_CONFIG_DIR": tmp}
        t0 = time.monotonic()
        r = subprocess.run([sys.executable, __file__, "--one", "--ai", ai, "--model", model, "--folder", str(folder)], input=json.dumps(example), env=env, capture_output=True, text=True, check=False)
        line = next((x for x in reversed(r.stdout.splitlines()) if x.startswith("RESULT ")), "")
        got = json.loads(line[7:]) if line else {"error": (r.stderr.strip().splitlines() or ["no answer"])[-1]}
    res = {**{k: example.get(k) for k in ("id", "kind", "level", "title", "expect")}, **judge(example, got), "seconds": round(time.monotonic() - t0, 1)}
    paid = [t["cost"] for t in got.get("turns", []) if t.get("cost")]
    res["dollars"] = round(sum(c["usd"] for c in paid), 5) if paid else None
    res["tokens"] = {k: sum(c[k] for c in paid) for k in ("in", "out", "n")} if paid else None
    res["reply"] = " | ".join(t["reply"] for t in got.get("turns", []))
    res["actions"] = [a for t in got.get("turns", []) for a in t["actions"]]
    res["calls"] = [c for t in got.get("turns", []) for c in t["calls"]]
    res["lines"], res["script"] = (got.get("program") or {}).get("lines"), got.get("script")
    return res


def reckon() -> int:
    """What a part will cost with each model, from the length of what is sent today. The real prices are in ai_costs.py; how many tokens a text
    makes and how long Claude thinks are guesses, so a low and a high one."""
    with tempfile.TemporaryDirectory(prefix="example-") as tmp:
        os.environ["CONVOMILL_VOICE_CONFIG_DIR"] = tmp
        import server
        import ai_costs
        import claude_client as cc
        import claude_key as ck
        import voice_assistant as va
        app = server.WebConsole(server.make_backend(demo=True))
        told = va.build_system_instruction(app._ensure_ai().proxy.get_context(), path_mode="auto")
        app.stop()
    body = ck.request_body(ck.MODEL, ck.EFFORT, ck.HOW + cc.RULES + told, [cc._plain(d) for d in va.GEMINI_TOOL_DECLARATIONS], "", [])
    kept = len(json.dumps(body["tools"])) + sum(len(x["text"]) for x in body["system"][:2])
    raw = json.loads(EXAMPLES.read_text(encoding="utf-8"))["examples"]
    size = lambda xs: sum(xs) / max(1, len(xs))  # noqa: E731
    said = size([len(json.dumps(x["say"])) for x in raw])
    part = size([len(json.dumps(x["part"])) for x in raw if x.get("part")]) + 150
    print(f"What a part will cost with a key: worked out, not measured. Prices of {ai_costs.PRICES_OF}.")
    print(f"Sent each time: {kept:,} characters of tools, instructions and tool table (kept in the cache for an hour) and about {len(body['system'][-1]['text']) + said:,.0f} of program and request. The answer: about {part:,.0f} characters as a list of features, up to 5,000 as Python.")
    print("Reckoned with 2.5 to 3.5 characters a token, 1,000 to 6,000 tokens of thinking, two requests a part (it is made, then said), a picture of 1,600 to 5,000 tokens.")
    print(f"{'':<20} {'first in an hour':>18} {'the next ones':>18} {'with a picture':>18}")
    for m in ck.MODELS:
        cells = []
        for first, picture in ((True, False), (False, False), (False, True)):
            ends = []
            for per, think, pic, long in ((3.5, 1000, 1600, part), (2.5, 6000, 5000, 5000)):
                k, new, out = kept / per, (len(body["system"][-1]["text"]) + said) / per + (pic if picture else 0), think + long / per
                a = {"cache_creation_input_tokens": new + (k if first else 0), "cache_creation": {"ephemeral_1h_input_tokens": k if first else 0}, "cache_read_input_tokens": 0 if first else k, "output_tokens": out}
                b = {"cache_read_input_tokens": k + new, "cache_creation_input_tokens": out + 100, "output_tokens": 150}
                ends.append(ai_costs.dollars(m, a) + ai_costs.dollars(m, b))
            cells.append(f"${ends[0]:.3f} to ${ends[1]:.3f}")
        print(f"{m:<20} " + " ".join(f"{c:>18}" for c in cells))
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("ids", nargs="*")
    ap.add_argument("--ai", choices=("claude", "claude_key", "gemini"), default="claude")
    ap.add_argument("--model", default="")
    ap.add_argument("--n", type=int)
    ap.add_argument("--most", type=float)
    ap.add_argument("--reckon", action="store_true")
    ap.add_argument("--kind", choices=("words", "picture"))
    ap.add_argument("--level", type=int)
    ap.add_argument("--set", type=int, help="1: the ones the part maker was put right with; 2: written after that")
    ap.add_argument("--jobs", type=int, default=6)
    ap.add_argument("--file", type=Path, default=EXAMPLES)
    ap.add_argument("--folder", type=Path)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--one", action="store_true", help=argparse.SUPPRESS)
    a = ap.parse_args()
    if a.reckon:
        return reckon()
    if a.ai == "claude_key" and not a.one:
        import server  # noqa: F401  (its paths)
        from claude_key import MODELS
        a.model = {"": list(MODELS)[0], "strong": list(MODELS)[0], "cheaper": list(MODELS)[1]}.get(a.model, a.model)
        if a.model not in MODELS:
            print(f"No such model here. There are: {', '.join(MODELS)}")
            return 2
    if a.one:
        print("RESULT " + json.dumps(one(json.loads(sys.stdin.read()), a.folder, a.ai, a.model)))
        sys.stdout.flush()
        os._exit(0)                              # the console's threads need no goodbye
    raw = json.loads(a.file.read_text(encoding="utf-8"))
    todo = [x for x in (raw["examples"] if isinstance(raw, dict) else raw)
            if (not a.ids or x["id"] in a.ids) and (not a.kind or x["kind"] == a.kind) and (not a.level or x.get("level") == a.level) and (not a.set or x.get("set") == a.set)]
    todo = todo[:a.n] if a.n else todo
    if not todo:
        print("No such example")
        return 2
    t0 = time.monotonic()
    results: list[dict] = []
    paid = lambda: sum(r.get("dollars") or 0 for r in results)  # noqa: E731

    def turn(x: dict) -> dict | None:                    # (what runs already goes on: so it can cost a little more)
        if a.most is not None and paid() >= a.most:
            return None
        r = child(x, a.file.parent, a.ai, a.model)
        results.append(r)
        print(f"{'ok  ' if r['ok'] else 'FAIL'} {r['id']:<28} {r['seconds']:>5.1f} s  {'' if r['dollars'] is None else format(r['dollars'], '.4f') + ' $  '}{r['why']}", flush=True)
        return r
    with ThreadPoolExecutor(max(1, a.jobs)) as pool:
        results = [r for r in list(pool.map(turn, todo)) if r]          # in the order of the examples again
    good = sum(r["ok"] for r in results)
    each = f", {sum(r['seconds'] for r in results) / max(1, len(results)):.0f} s each"
    money = f", ${paid():.3f} in all, ${paid() / max(1, len(results)):.4f} each" if a.ai == "claude_key" else ""
    print(f"{good} of {len(results)} right with {a.ai}{f' ({a.model})' if a.model else ''}, {time.monotonic() - t0:.0f} s{each}{money}")
    if len(results) < len(todo):
        print(f"{len(todo) - len(results)} were not begun: ${a.most:g} is spent")
    if a.out:
        a.out.write_text(json.dumps({"ai": a.ai, "model": a.model, "dollars": round(paid(), 5), "right": good, "of": len(results), "results": results}, indent=1), encoding="utf-8")
    return 0 if good == len(results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
