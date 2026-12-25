"""Classic: the original control's way of working, for classic/old-control-look/classic.html.

The core (console_core.py) still is that control's state machine: modes by number, seven soft keys,
events filled in one word at a time. This module lets a page press its keys and read its screen.

Many of the core's keys act on the machine directly (HOME ALL, LOAD TOOL, RUN MDI, RESET, which also
switches the servos on). None of those is passed on: each goes to the console's own command, with its
checks and its question before HOME. A key passes to the core only when it is listed here (_plain);
any other does nothing and says so. Starting and stopping the machine are the page's own buttons."""
from __future__ import annotations

import re

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all()
from console_core import AUTH_EVENT_BY_ID, AUTHENTIC_EVENTS, effective_field_defaults, ext_cycle_fields, format_block_seq

DIGITS, LETTERS = "0123456789", "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
TYPING = {*DIGITS, *LETTERS, ".", "-", "/", "INCR", "CLEAR", "ENTER"}
MODES = {"0": "JOG", "1": "AUTO", "2": "SINGLE", "3": "PROGRAM", "4": "EDIT", "5": "SETUP", "6": "TOOLS",
         "7": "LEARN", "C": "CATALOG", "D": "DELETE", "G": "GRAPHICS"}
NOT_HERE = "NOT USED ON THIS MACHINE"
# soft keys that have no meaning on LinuxCNC, or whose work the page's own buttons do
BLANK = {"ADVANCED FEATURES", "CUSTOMER SERVICE", "CYCLE START", "CONFIRM TOOL", "SET DATE", "SET TIME", "RUN CALC ASSIST",
         "I/O TABLES", "SYSTEM SETTINGS", "ESTOP RESET", "ZOOM +", "ZOOM -"}
WINDOW = 40            # program blocks sent each way from the current one


def _label(raw: str) -> str:
    return " ".join(str(raw or "").split())


def soft_labels(app) -> list[str]:
    out = []
    for raw in app.core.softkey_labels():
        text = _label(raw)
        out.append("" if text in BLANK or text.startswith("SELECT HW") else text)
    return (out + [""] * 7)[:7]


def _done(res: dict, core) -> dict:
    """A console command's answer, also on the screen's message line."""
    msg = str(res.get("message") or "")
    if msg and not res.get("need_confirm"):
        core.set_notice(msg.upper() if len(msg) < 90 else msg)
    return {k: res[k] for k in ("ok", "message", "need_confirm") if k in res}


def _plain(app, key: str) -> dict:
    """Pass a key to the core. A change of the program is one step for UNDO, as every other edit is,
    and goes to LinuxCNC when it can be translated (START does that again and says why if it can't)."""
    core = app.core
    with core._lock:
        text = core._current_dp_text()
        before = core.undo_state()
    core.press_key(key)
    _after_edit(app, text, before)
    return {"ok": True, "message": ""}


def _after_edit(app, text: str, before: tuple) -> None:
    core = app.core
    with core._lock:
        if core._current_dp_text() == text:
            return
        core.push_undo(before)
        notice = core.notice
    if app._machine_idle(app.backend.poll()):
        app.sync_program_to_backend()
        core.set_notice(notice)            # a half-typed event is no error yet
    else:
        app._pending_load = True


def _load(app, mode: str) -> dict:
    """The program into LinuxCNC, then MODE."""
    core = app.core
    if not app._machine_idle(app.backend.poll()):
        return {"ok": False, "message": "The machine is running: stop it first"}
    with core._lock:
        text = core._current_dp_text()
        before = core.undo_state()
        core._commit_edit_line() if core.mode == "EDIT" else core._commit_prog_field()
    _after_edit(app, text, before)
    ok, msg = app.sync_program_to_backend()
    if ok:
        with core._lock:
            core._set_mode(mode)
    return {"ok": ok, "message": msg if not ok else f"{core.prog_name} LOADED"}


def _catalog_file(app):
    files = app.backend.list_catalog()
    return files[max(0, min(app.core.cat_cursor, len(files) - 1))] if files else None


def _open(app, action: str, mode: str) -> dict:
    p = _catalog_file(app)
    if p is None:
        return {"ok": False, "message": "No programs in the catalog"}
    res = app.catalog_action({"action": action, "name": p.name})
    if res.get("ok"):
        with app.core._lock:
            app.core._set_mode(mode)
    return res


def _zero(app, axis: str) -> dict:
    return app.jog_action({"action": "zero_axis", "axis": axis})


def _home(app) -> dict:
    return app.command("home")


def _power(app) -> dict:
    st = app.backend.poll()
    if st.machine_on and not st.estop:
        return {"ok": True, "message": "Machine is on"}       # "power" would switch it off
    return app.command("power")


def _mdi(app) -> dict:
    core = app.core
    line = core.mdi_buf.strip()
    if not line:
        return {"ok": False, "message": "Type a line first"}
    res = app.mdi_action({"action": "run", "cmd": line})
    with core._lock:
        core.mdi_history = (core.mdi_history + [f"{line} -> {'OK' if res.get('ok') else res.get('message')}"])[-50:]
        if res.get("ok"):
            core.mdi_buf = ""
    return res


def _tool_load(app) -> dict:
    core = app.core
    tools = app.backend.read_tool_table()
    num = int(core.tool_num_buf) if core.tool_num_buf else (tools[min(core.tool_cursor, len(tools) - 1)].tool if tools else 0)
    with core._lock:
        core.tool_num_buf = ""
    return app.tools_action({"action": "load", "tool": num})


def _setup_code(app) -> dict:
    core = app.core
    with core._lock:
        code, core.setup_buf = core.setup_buf, ""
    m = re.fullmatch(r"P([XY])([+-]?(?:\d+\.?\d*|\.\d+))", code)
    if m:
        return app.setup_action({"action": "set_offset", "index": int(app.backend.poll().g5x_index or 1), m[1].lower(): float(m[2])})
    if re.fullmatch(r"(MX|MY|AA)[01]", code):
        return {"ok": False, "message": NOT_HERE}
    return app.setup_action({"action": "code", "code": f"E{code}" if re.fullmatch(r"[1-9]", code) else code})


def _save(app) -> dict:
    core = app.core
    with core._lock:
        core._commit_prog_field()
    res = app._save_program(getattr(app, "_classic_sure", "") == core.prog_name)
    app._classic_sure = core.prog_name if res.get("exists") else ""
    if res.get("exists"):
        return {"ok": False, "message": f"{res['message']}: press again to replace it"}
    return res


def _delete_file(app) -> dict:
    p = _catalog_file(app)
    with app.core._lock:
        app.core.delete_confirm = False
        app.core.cat_cursor = max(0, app.core.cat_cursor - 1)
    return app.catalog_action({"action": "delete", "name": p.name}) if p else {"ok": False, "message": "No programs in the catalog"}


def _new(app) -> dict:
    res = app.edit({"action": "new", "name": "NEW"})
    if res.get("ok"):
        with app.core._lock:
            app.core._set_mode("PROGRAM")
    return res


def _wcs(app, index: int) -> dict:
    return app.setup_action({"action": "select_wcs", "index": index})


def _soft(app, key: str) -> dict:
    core = app.core
    mode = core.mode
    i = {"SOFT LEFT": -1, "SOFT RIGHT": -1}.get(key, int(key[5:]) - 1 if key[5:].isdigit() else 99)
    if i == -1:
        return _plain(app, key) if mode in ("AUTO", "SINGLE", "PROGRAM", "EDIT", "TOOLS", "CATALOG", "DELETE") else {"ok": True, "message": ""}
    label = soft_labels(app)[i] if 0 <= i < 7 else ""
    if not label:
        return {"ok": False, "message": ""}
    offsets = mode == "TOOLS" and core.tool_subview == "E"
    act = {
        "MACHINE ON": lambda: _power(app), "HOME ALL": lambda: _home(app), "RUN MDI": lambda: _mdi(app),
        "LOAD TO CNC": lambda: _load(app, "AUTO"), "FRONT END GRAPHICS": lambda: _load(app, "GRAPHICS"), "COPY/ STORE": lambda: _save(app),
        "LOAD PART": lambda: _open(app, "load", "AUTO"), "EDIT PART": lambda: _open(app, "edit", "PROGRAM"), "NEW PART": lambda: _new(app),
        "ABORT EVENT": lambda: app.command("reset"), "LOAD TOOL": lambda: _tool_load(app), "CONFIRM DELETE": lambda: _delete_file(app),
        "NEXT WCS": lambda: _wcs(app, int(app.backend.poll().g5x_index or 1) % 6 + 1), "SELECT WCS": lambda: _wcs(app, core.wcs_cursor + 1),
        "G43 ON": lambda: app.mdi_action({"action": "run", "cmd": "G43"}), "G49 OFF": lambda: app.mdi_action({"action": "run", "cmd": "G49"}),
        "CLEAR FAULTS": lambda: app.status_action({"action": "clear_errors"}),
    }.get(label)
    if label == "GRAPHICS" and mode == "CATALOG":
        act = lambda: _open(app, "load", "GRAPHICS")  # noqa: E731
    if label.startswith("ZERO ") and label[5:] in ("X", "Y", "Z"):
        act = (lambda: app.setup_action({"action": "zero_axis", "axis": label[5:], "index": core.wcs_cursor + 1})) if offsets else (lambda: _zero(app, label[5:]))
    if act:
        return act()
    return _plain(app, key) if label in PLAIN_SOFT.get(mode, ()) or label.startswith(("OPTIONAL STOP", "BLOCK DEL", "VIEW ")) else {"ok": False, "message": NOT_HERE}


# the soft keys that only change the screen or the program
PLAIN_SOFT = {
    "START": ("MODE MENU", "CATALOG"),
    "MENU": ("0 JOG", "1 AUTO", "2 SINGLE", "3 PROG", "5 SET UP", "C CAT", "6 TOOLS"),
    "JOG": ("PART ZERO SHIFT", "FIXTURE OFFSETS", "TOOL LENGTH"),
    "AUTO": ("GRAPHICS DISPLAY", "POSITION DISPLAY", "COORDINATE SELECTION", "SINGLE EVENT MODE", "CATALOG"),
    "SINGLE": ("GRAPHICS DISPLAY", "POSITION DISPLAY", "COORDINATE SELECTION", "AUTO MODE", "CATALOG"),
    "PROGRAM": ("DELETE EVENT", "INSERT EVENT", "EDIT MODE"),
    "EDIT": ("NEXT LINE", "NEXT CHARACTER", "/", "DELETE CHARACTER", "DELETE EVENT", "CANCEL LAST ENTRY"),
    "SETUP": ("TOOL TABLES",),
    "TOOLS": ("H TOOL LENGTH", "D CUTTER DIAMETER", "E FIXTURE OFFSETS", "EXIT DISPLAY"),
    "LEARN": ("CLEAR LINE", "TEACH POS", "AUTO"),
    "CATALOG": ("SCROLL KEYS", "DELETE PROGRAM", "AUTO"),
    "DELETE": ("DELETE PROGRAM", "DELETE EVENTS", "CANCEL", "START DELETE", "DELETE FILE", "CATALOG", "EXIT DISPLAY"),
    "GRAPHICS": ("XY VIEW", "XZ VIEW", "YZ VIEW", "ISO VIEW", "EXIT DISPLAY"),
    "FAULT": ("STATUS DISPLAY", "FAULTS DISPLAY", "EXIT DISPLAY"),
}


def _go(app, n: int) -> dict:
    """A row of the screen was touched: go to it."""
    core = app.core
    mode = core.mode
    if mode in ("PROGRAM", "EDIT"):
        with core._lock:
            text = core._current_dp_text()
            before = core.undo_state()
            core._commit_edit_line() if mode == "EDIT" else core._commit_prog_field()
            core.prog_idx = max(0, min(n, len(core.prog_blocks) - 1))
            core.event_picker = False
            core._sync_edit_buf()
            core._bump()
        _after_edit(app, text, before)
    elif mode in ("CATALOG", "DELETE", "TOOLS"):
        with core._lock:
            if mode == "TOOLS" and core.tool_subview == "E":
                core.wcs_cursor = max(0, min(n, 8))
            elif mode == "TOOLS":
                core.tool_cursor, core.tool_num_buf = max(0, n), ""
            else:
                core.cat_cursor, core.cat_num_buf, core.delete_confirm = max(0, n), "", False
            core._bump()
    core.notify_change()
    return {"ok": True, "message": ""}


def press(app, key) -> dict:
    """One key. {"ok", "message"}, or "need_confirm" when HOME asks first (the page then sends the home
    command with the answer, as the other pages do)."""
    core = app.core
    key = str(key or "").upper().strip()
    mode = core.mode
    if re.fullmatch(r"GO \d{1,5}", key):
        return _go(app, int(key[3:]))
    if key == "RESET":
        with core._lock:
            core.setup_buf = core.mdi_buf = core.prog_val = core.prog_letter = core.tool_num_buf = ""
            core.iso_assist = core.jog_zero_set = core.ref_mode = core.delete_confirm = False
        return _done(app.command("reset"), core)
    if key in ("MODE SELECT", "FAULT/STATUS"):
        return _plain(app, key)
    if key.startswith("SOFT "):
        return _done(_soft(app, key), core)
    if key not in TYPING and key not in ("NEXT EVENT", "EVENT TYPE"):
        return {"ok": False, "message": ""}
    if mode in ("START", "MENU"):
        if key in MODES:
            return _plain(app, key)
        return _done({"ok": False, "message": NOT_HERE if key in ("8", "T") else ""}, core)
    if mode == "JOG":
        if key == "R" or (key == "H" and not app.backend.poll().all_homed):
            return _done(_home(app), core)
        if key == "H":
            return _done(app.jog_action({"action": "go_home"}), core)
        if core.jog_zero_set and key in ("X", "Y", "Z", "ENTER"):
            res = _zero(app, "XY" if key == "ENTER" else key)
            with core._lock:
                core.jog_zero_set = False
                core.jog_selected_item = core.jog_step_key or core.jog_rate_key
            return _done(res, core)
        return _plain(app, key) if key in DIGITS or key in ("M", "CLEAR") else {"ok": False, "message": ""}
    if key == "ENTER":
        run = {"LEARN": _mdi, "SETUP": _setup_code}.get(mode)
        if mode == "TOOLS":
            run = (lambda a: _wcs(a, core.wcs_cursor + 1)) if core.tool_subview == "E" else _tool_load
        if mode == "CATALOG":
            p = _catalog_file(app)
            run = (lambda a: _open(a, "edit", "PROGRAM")) if p is not None and p.suffix.lower() == ".dp" else (lambda a: _open(a, "load", "AUTO"))
        if run:
            return _done(run(app), core)
    if mode in ("AUTO", "SINGLE") and key not in ("G", "CLEAR"):
        return {"ok": False, "message": ""}
    if mode == "FAULT":
        return _done(app.status_action({"action": "clear_errors"}), core) if key == "CLEAR" else {"ok": False, "message": ""}
    return _plain(app, key)


def _words(core, blk) -> list[dict]:
    spec = AUTH_EVENT_BY_ID.get(blk.event_id)
    if spec is None:
        return []
    defaults = effective_field_defaults(core.prog_blocks, core.prog_idx)
    out = []
    for f in ext_cycle_fields(spec, blk):
        on = f.letter == core.prog_letter
        val = core.prog_val if on and core.prog_val != "" else str(blk.fields.get(f.letter, ""))
        out.append({"l": f.letter, "text": f.desc, "val": val, "def": str(defaults.get(f.letter, "") or ""), "on": on})
    return out


def screen(app) -> dict:
    """What the screen of the current mode shows; the page draws it."""
    core = app.core
    st = app.backend.poll()
    with core._lock:
        mode = core.mode
        out = {"version": core.screen_version, "mode": mode, "soft": soft_labels(app), "notice": str(core.notice or ""),
               "coord": core.coord_view, "name": core.prog_name}
        n = len(core.prog_blocks)
        at = max(0, min(core.prog_idx, n - 1))
        if mode in ("PROGRAM", "EDIT", "DELETE", "LEARN"):
            lo, hi = max(0, at - WINDOW), min(n, at + WINDOW + 1)
            out.update(count=n, at=at, first=lo, blocks=[core.prog_blocks[i].format(i + 1) for i in range(lo, hi)])
        if mode in ("PROGRAM", "EDIT") and n:
            blk = core.prog_blocks[at]
            spec = AUTH_EVENT_BY_ID.get(blk.event_id)
            out.update(seq=str(format_block_seq(blk, at)), event=blk.event_id, title=spec.screen_title if spec else blk.event_id)
            if mode == "PROGRAM":
                words = _words(core, blk)
                out.update(picker=bool(core.event_picker), words=words, events=[[e.event_id, e.menu_label] for e in AUTHENTIC_EVENTS],
                           letters="".join(e.event_id for e in AUTHENTIC_EVENTS) if core.event_picker
                           else "" if blk.event_id in ("T", "E") else "".join(w["l"] for w in words))
            else:
                out.update(buf=core.edit_line_buf, cur=core.edit_char_idx)
        elif mode == "JOG":
            pos = st.pos_work if core.coord_view == "WORK" else st.pos_mach
            out.update(rate=core.jog_rate_key, step=core.jog_step_key, zero=bool(core.jog_zero_set),
                       origin=[round(float(v), 4) for v in core.jog_origin], pos=[round(float(v), 4) for v in pos])
        elif mode in ("AUTO", "SINGLE"):
            out.update(big=core.auto_subview == "POSITION")
        elif mode == "SETUP":
            out.update(buf=core.setup_buf)
        elif mode == "TOOLS":
            out.update(view=core.tool_subview, cursor=core.tool_cursor, num=core.tool_num_buf, wcs=core.wcs_cursor)
        elif mode == "LEARN":
            out.update(buf=core.mdi_buf, history=core.mdi_history[-12:])
        elif mode == "GRAPHICS":
            out.update(view=core.gfx_view)
        elif mode == "FAULT":
            out.update(view=core.fault_subview)
        if mode in ("CATALOG", "DELETE"):
            out.update(cursor=core.cat_cursor, num=core.cat_num_buf, events=core.delete_mode == "EVENTS", confirm=bool(core.delete_confirm),
                       span=[core.delete_first_n, core.delete_last_n, core.delete_field])
    if mode in ("CATALOG", "DELETE"):
        out["files"] = [[p.stem, p.suffix.lower().lstrip("."), p.stat().st_size] for p in app.backend.list_catalog()]
    return out
