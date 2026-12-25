"""Does all of a program lie within the machine's travel, where its zeros are now? LinuxCNC only says so at the line that goes too far: in the middle of the run, after an hour perhaps, with the
second side in the vise. It is known before the start, and said then."""
from __future__ import annotations

from bisect import bisect_right

from ai_bridge import read_axis_limits
from air_run import marks_of

NEAR = 0.0005           # inches past the end that nobody holds against it: what zeros and lengths are rounded to


def places(gcode: str, segs, line: int = 0) -> dict[tuple, dict]:
    """{(work offset, 0: the one in use; length offset, None: the one in use): {axis: [lowest, its line, highest, its line]}}, inches, from this line on. Only what a move itself goes to counts:
    where the axes stand before the first one nobody knows"""
    marks, fixed = marks_of(gcode)
    at, out = [m[0] for m in marks], {}
    for q in segs:
        n = int(q.line or 0)
        if n < line or n in fixed or getattr(q, "is_machine", False):
            continue
        here = out.setdefault(marks[bisect_right(at, n) - 1][1:], {})
        for a, v0, v in (("X", q.x0, q.x1), ("Y", q.y0, q.y1), ("Z", q.z0, q.z1)):
            if v == v0:
                continue
            w = here.setdefault(a, [v, n, v, n])
            if v < w[0]:
                w[0], w[1] = v, n
            if v > w[2]:
                w[2], w[3] = v, n
    return out


def outside(app, st, line: int = 0) -> str:
    """Why the program can't be run from here: '' when all of it is within the travel, as far as that is known. app: server.WebConsole"""
    info = app.backend.program_info()
    k = 25.4 if getattr(app.backend, "ini_is_metric", False) else 1.0
    limits, zeros, lengths = read_axis_limits(getattr(app.backend, "ini_path", None)), app._read_wcs_table(st), {0: 0.0, **app._table_z()}
    known, holdings = set(app._lengths_state(st, info)["known"]), app.turns.found(info)
    open_ = {z for h in holdings if h["stop"] for z in app.turns._own(h) if app.turns._by(z) not in ("stop", "found")}
    mm, worst = str(st.program_units or "").lower().startswith("mm"), None
    for (wcs, h), axes in places(str(info.get("gcode") or ""), info.get("segments") or [], line).items():
        row = wcs or int(st.g5x_index or 1)
        if row > len(zeros) or f"G{53 + row}" in open_:
            continue                    # (it is found at the turn)
        for a, (low, n0, high, n1) in axes.items():
            if a == "Z" and h and h not in known:
                continue                # (it is measured when it comes)
            off = float(zeros[row - 1][a.lower()]) / k + ((float(st.tool_offset[2]) if h is None else lengths.get(h, 0.0)) / k if a == "Z" else 0.0)
            lo, hi = (float(v) / k for v in limits[a])
            for past, n, up in ((lo - (low + off), n0, False), (high + off - hi, n1, True)):
                if past > NEAR and (worst is None or past > worst[0]):
                    worst = (past, n, up, a, h, row)
    if worst is None:
        return ""
    past, n, up, a, h, row = worst
    turn = next((q for q in reversed(holdings) if q["line"] <= n), None) if len(holdings) > 1 else None
    holding = f", holding {turn['n']}" if turn else ""
    where = {"X": ("right", "left"), "Y": ("back", "front"), "Z": ("up", "down")}[a][0 if up else 1]
    do = {("Z", False): "Lay the part on something higher, or let the tool stick out more", ("Z", True): "Lay the part lower, or let the tool stick out less"}.get((a, up), f"Clamp the part further {'to the left' if where == 'right' else 'to the right' if where == 'left' else 'to the front' if where == 'back' else 'to the back'}")
    return (f"The machine can't go that far: line {n}{f', T{h}' if h and a == 'Z' else ''}{holding} goes {f'{past * 25.4:.1f} mm' if mm else f'{past:.2f} in'} past the end of {a}, {where}. "
            f"{do}, and set its zero again")
