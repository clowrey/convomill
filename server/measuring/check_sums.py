"""Check the machine: the sums. What was read off an indicator, a probe, a rule or a tachometer goes in; how far the mill is out comes
out, how sure that is, a judgement in plain words, and what to change where. No machine and no page in here (check_machine.py has them).

Lengths are inches and slopes inches in an inch, whatever the operator reads. How a thing is counted:
  axis    + is the way the tool goes over the work, as everywhere in the console
  push    +1 or -1: the way of the axis that pushes the indicator in
  reading more is pushed in further than at 0
  lost    the machine stands short of where it says by half of the lost motion, on the side it came from
A value is only proposed from several readings that agree, and only when it is one that a sound mill can have: else it says what is to be
looked at with a spanner. It is always the operator who changes a file.
"""
from __future__ import annotations

import math

T95 = {1: 12.7, 2: 4.3, 3: 3.18, 4: 2.78, 5: 2.57, 6: 2.45, 7: 2.36, 8: 2.31, 9: 2.26}
FINE = {"indicator": 0.0005, "probe": 0.0002, "rule": 0.01}      # what can be read off it at best
FEWEST = 3                       # readings, before a value is proposed
# LinuxCNC's own backlash value is a crutch: from here on the mill is to be put right instead
LOST_GOOD, LOST_SOFT, LOST_MOST = 0.0005, 0.003, 0.010
SCALE_GOOD, SCALE_MOST = 0.0001, 0.02
AGAIN_GOOD, AGAIN_OK = 0.0005, 0.001
SQUARE_GOOD, SQUARE_OK = 0.001 / 12, 0.003 / 12
TRAM_GOOD, TRAM_OK = 0.0001, 0.0003
SPEED_GOOD, SPEED_OK, SPEED_MOST = 0.03, 0.06, 0.4
# a drive that is geared otherwise than the file says: (what it goes for each inch, in words)
ODD = [(25.4, "inches and millimetres are mixed up"), (1 / 25.4, "inches and millimetres are mixed up"), (2.0, "the belt or the screw is geared 2 to 1 otherwise"), (0.5, "the belt or the screw is geared 2 to 1 otherwise"),
       (0.8, "the screw has 5 turns to the inch and the file reckons with 4, or the like"), (1.25, "the screw has 4 turns to the inch and the file reckons with 5, or the like"),
       (5 / 5.08, "the screw is a metric one, 5 mm a turn, and the file reckons with 0.2 in"), (5.08 / 5, "the screw has 0.2 in a turn, and the file reckons with 5 mm")]


class Show:
    """Lengths as the operator reads them."""

    def __init__(self, mm: bool = False):
        self.mm = bool(mm)

    def len(self, v: float, places: int | None = None) -> str:
        p = (3 if self.mm else 4) if places is None else places
        t = f"{v * (25.4 if self.mm else 1):.{p}f}"
        return f"{'0' if float(t) == 0 else t} {'mm' if self.mm else 'in'}"

    def size(self, v: float) -> str:
        """a length that was typed: without the zeros behind"""
        return f"{v * (25.4 if self.mm else 1):.4f}".rstrip("0").rstrip(".") + (" mm" if self.mm else " in")

    def about(self, v: float) -> str:
        """so much or thereabouts"""
        return f"{round(v * 25.4) if v > 0.2 else round(v * 25.4, 1):g} mm" if self.mm else self.size(v)

    def slope(self, v: float) -> str:
        return f"{abs(v) * 300:.3f} mm in 300 mm" if self.mm else f"{abs(v) * 12:.4f} in in a foot"


def mean(v) -> float:
    return sum(v) / len(v)


def sure(v, fine: float = 0.0) -> float:
    """How far the mean of these may be off, in 95 of 100 cases; not less than half of what can be read off."""
    n = len(v)
    if n < 2:
        return math.inf
    m = mean(v)
    return max(T95.get(n - 1, 2.1) * math.sqrt(sum((x - m) ** 2 for x in v) / (n - 1) / n), fine / 2)


def wide(v) -> float:
    return max(v) - min(v)


def _out(value: float, off: float, n: int, good: str, text: str, change=(), do=(), more=(), **rest) -> dict:
    """good: good | ok | bad | unsure. change: [{what, old, new, why}]; do: what to look at on the mill itself; more: further lines"""
    return {"value": value, "off": off if math.isfinite(off) else None, "n": n, "good": good, "text": text, "change": list(change), "do": list(do), "more": list(more), **rest}


# ---------------------------------------------------------------------- the same place again
def again(readings: list[float], push: int, show: Show, axis: str = "X", tool: str = "indicator") -> dict:
    """readings: at the same place, each time come to from the same side, one after the other"""
    n, w, m = len(readings), wide(readings), mean(readings)
    if n < 5:
        return _out(w, math.inf, n, "unsure", "That is too few: at least 5 times, better 10")
    mid = (n - 1) / 2
    creep = sum((i - mid) * (r - m) for i, r in enumerate(readings)) / sum((i - mid) ** 2 for i in range(n)) * (n - 1)
    text, do = f"{axis} came back to within {show.len(max(w, 0.0001))}, {n} times.", []
    good = "good" if w <= AGAIN_GOOD + 1e-9 else "ok" if w <= AGAIN_OK + 1e-9 else "bad"
    creeps = abs(creep) > max(AGAIN_GOOD, 0.7 * w)
    if creeps:
        text += f" It creeps one way, {show.len(abs(creep))} in all."
        do.append("Creeping one way is seldom the screw: the indicator's stand gives way, or the mill is still getting warm. Let it run for a while and do this once more.")
    elif good == "good":
        text += " That is as good as it gets on a mill like this."
    elif good == "ok":
        text += " That will do for most work."
    if good == "bad" and not creeps:
        text += " Something is loose, and no number in a file helps against that."
        do.append(f"First the indicator's own stand. Then the {axis} gib, the coupling or belt pulley on the motor, and the bearings at the end of the {axis} screw. Do this again before the other checks: they can't be better than this.")
    return _out(w, 0.0, n, good, text, do=do)


# ---------------------------------------------------------------------- lost motion
def lost(rounds: list[tuple[float, float]], push: int, show: Show, old: float | None = None, axis: str = "X", tool: str = "indicator", past: float = 0.04) -> dict:
    """rounds: (read after coming the + way, read after coming the - way), at the same place. old: what LinuxCNC takes off already, None: not known"""
    each = [push * (b - a) for a, b in rounds]
    return _lost(each, show, old, axis, tool, past)


def lost_probe(rounds: list[tuple[float, float]], push: int, show: Show, old: float | None = None, axis: str = "X") -> dict:
    """rounds: (where the probe touched, where it let go again on the way back), places of the machine, touching the way of push"""
    return _lost([push * (a - b) for a, b in rounds], show, old, axis, "probe", 0.05)


def _lost(each, show, old, axis, tool, past) -> dict:
    n, b, u = len(each), mean(each), sure(each, FINE[tool])
    has = float(old or 0)
    text = f"{axis} loses {show.len(max(b, 0))} when it turns round"
    more = [f"Each time: {', '.join(show.len(v) for v in each)}."]
    if tool == "probe":
        more.append("The probe's own play is in it, a few ten thousandths of an inch.")
    if n < FEWEST:
        return _out(b, u, n, "unsure", f"{text}, but that is too few readings to go by: at least {FEWEST} rounds.", more=more)
    if b > 0.6 * past:
        return _out(b, u, n, "bad", f"{text}, or more: it only went {show.len(past, 2 if show.mm else 3)} past the place. That much is no matter for a file.", more=more,
                    do=[_mend(axis)])
    if u > max(0.6 * abs(b), 0.0008):
        return _out(b, u, n, "unsure", f"The readings do not agree: they are {show.len(wide(each))} apart. Is the indicator's stand firm? Do it once more.", more=more)
    text += f", give or take {show.len(u)}."
    if b < -max(u, LOST_GOOD):
        if has > 0:
            new = max(0.0, has + b)
            return _out(b, u, n, "bad", f"{axis} goes {show.len(-b)} too far when it turns round: LinuxCNC takes off more than there is.", more=more, change=[_value("BACKLASH", old, new, "It is set too high")])
        return _out(b, u, n, "unsure", f"{axis} seems to go {show.len(-b)} too far when it turns round, which can't be. Was it the other button that pushes the indicator in?", more=more)
    if tool == "probe" and has > 0 and (b <= LOST_GOOD or b <= u):
        # taken off too much, the table jumps back at once when it turns round, and the probe lets go at once: that looks like nothing lost
        return _out(b, u, n, "ok", f"{axis} loses nothing more when it turns round. LinuxCNC takes off {show.len(has)}; a touch probe can't show whether that is too much.", more=more,
                    do=["Do this check with the dial indicator once: it shows both."])
    if b <= LOST_GOOD or b <= u:
        return _out(b, u, n, "good", f"{text} There is nothing to do.", more=more)
    if has + b > LOST_MOST:
        return _out(b, u, n, "bad", f"{text} That is too much for a file: the cutter pulls the table to and fro by it, whatever LinuxCNC reckons.", more=more, do=[_mend(axis)])
    good = "ok" if b <= LOST_SOFT else "bad"
    do = [] if good == "ok" else [_mend(axis), "The value below is a crutch until then."]
    more.append("LinuxCNC can take it off when it moves by itself. When you cut the way the feed pulls (climb milling), the cutter can still draw the table through it.")
    return _out(b, u, n, good, text, more=more, do=do, change=[_value("BACKLASH", old, has + b, "What it measured" if not has else "What it takes off now, and what was still left")])


def _mend(axis: str) -> str:
    where = "the knee or quill screw and its gib" if axis == "Z" else f"the {axis} gib and the lock"
    return f"Put it right on the mill first: {where}, then the bearings at the end of the {axis} screw, then the nut (a ball screw's nut can be set tighter or changed; an old nut for hand wheels often has a screw to take up play)."


def _value(what: str, old: float | None, new: float, why: str) -> dict:
    """lengths in inches here; check_machine.py writes them in the file's own unit"""
    return {"what": what, "old": old, "new": new, "why": why}


# ---------------------------------------------------------------------- does it go as far as it says
def scale(rounds: list[tuple[float, float]], push: int, length: float, show: Show, axis: str = "X", before: list | None = None, at: float | None = None) -> dict:
    """With a block of a known length between the stop and the indicator. rounds: (read without the block, read with it and the machine moved
    back by just its length), always come to the same way. before: the last results of this axis {value, off, at}"""
    return _scale([(length - (b - a)) / length for a, b in rounds], length, "indicator", show, axis, before, at)


def scale_probe(rounds: list[tuple[float, float]], push: int, length: float, show: Show, axis: str = "X", before=None, at=None) -> dict:
    """rounds: (where the probe touched the stop, where it touched the block that lies against it), places of the machine"""
    return _scale([length / (push * (a - b)) for a, b in rounds], length, "probe", show, axis, before, at)


def scale_rule(rounds: list[tuple[float, float]], way: float, show: Show, axis: str = "X", before=None, at=None) -> dict:
    """rounds: (what the rule showed at the start, and after it went `way`)"""
    return _scale([(b - a) / way for a, b in rounds], abs(way), "rule", show, axis, before, at)


def _scale(each, length, tool, show, axis, before, at) -> dict:
    n, f, u = len(each), mean(each), sure(each, FINE[tool] / length)
    e, tell = f - 1, max(u if math.isfinite(u) else 1, SCALE_GOOD)
    text = f"{axis} goes {show.slope(e)} too {'far' if e > 0 else 'short'}, give or take {show.slope(u).split(' ')[0]}." if math.isfinite(u) else ""
    more = [f"Told to go {show.size(length)} it went {', '.join(show.len(v * length) for v in each)}."]
    rest = {"at": at, "over": length}
    if n < FEWEST:
        return _out(e, u, n, "unsure", f"That is too few readings to go by: at least {FEWEST} rounds.", more=more, **rest)
    if abs(e) > 0.004:
        odd = next((w for r, w in ODD if abs(f / r - 1) < max(0.004, 1.5 * u)), None)
        if odd:
            return _out(e, u, n, "bad", f"{text} That looks as if {odd}.", more=more, do=["Count the turns: how far does the axis go for one turn of the motor? With the true gearing in the file, SCALE is exact, and better than any measuring."], **rest)
    if abs(e) > SCALE_MOST:
        return _out(e, u, n, "bad", f"{axis} goes {abs(e) * 100:.1f} % too {'far' if e > 0 else 'short'}. That is no small error.", more=more,
                    do=["Is the length typed right, and did the block lie flat against the stop? If so, the gearing in the file is not the mill's: turns of the motor for each turn of the screw, and how far the screw goes in a turn."], **rest)
    if abs(e) <= tell:
        if u > 2.5 * SCALE_GOOD:
            return _out(e, u, n, "ok", f"No error that this could show: it would have shown {show.slope(u)} or more.", more=[*more, "A longer way or a finer tool shows more."], **rest)
        return _out(e, u, n, "good", f"{axis} goes as far as it says, to {show.slope(tell)}.", more=more, **rest)
    if u > 0.6 * abs(e):
        return _out(e, u, n, "unsure", f"The readings do not agree well enough. {text} Do it once more, over a longer way if you can.", more=more, **rest)
    # not the same everywhere on its way: no one number puts that right
    for b in before or []:
        if at is not None and b.get("at") is not None and abs(b["at"] - at) > max(2.0, length / 2) and abs(b["value"] - e) > 1.5 * (u + float(b.get("off") or 0)) and abs(b["value"] - e) > SCALE_GOOD:
            return _out(e, u, n, "bad", f"{text} Around {axis} {show.len(b['at'], 1)} it was {show.slope(b['value'])} too {'far' if b['value'] > 0 else 'short'}: the screw is not worn evenly, and one SCALE can't put that right.", more=more,
                        do=[f"Measure every few inches of its way. LinuxCNC takes such a list as a compensation file: COMP_FILE in the {axis} joint's section. A new screw does more."], **rest)
    good = "ok" if abs(e) * 12 <= 0.003 else "bad"
    return _out(e, u, n, good, text, more=more, change=[{"what": "SCALE", "by": 1 / f, "why": f"It goes {f:.5f} of what it is told"}], **rest)


# ---------------------------------------------------------------------- X and Y at right angles
def square(places: list[dict], show: Show, tool: str = "indicator", trusted: bool = False) -> dict:
    """places: the square as it lies first, then turned over left to right: {front: [(slope)...], side: [(slope)...]}: front: how its front edge
    runs along X (Y for each inch of X), side: how its side edge runs along Y (X for each inch of Y). trusted: a good square, not turned over.
    value > 0: Y leans to the left as it goes to the back"""
    seen = [mean(p["side"]) + mean(p["front"]) for p in places]
    off = [math.hypot(*(max(wide(v) / 2, p.get("fine", 0)) for v in (p["side"], p["front"]))) for p in places]
    n = min(len(v) for p in places for v in (p["side"], p["front"]))
    if len(places) > 1:
        a, u, own = (seen[0] + seen[1]) / 2, math.hypot(*off) / 2, (seen[1] - seen[0]) / 2
        more = [f"The square or block itself is {show.slope(own)} out. That is taken off here, since it was turned over."]
    else:
        a, u, own, more = seen[0], off[0], None, ["The square was not turned over: its own error is in this."]
    if u > max(0.6 * abs(a), 0.002 / 12):
        return _out(a, u, n, "unsure", f"The readings do not agree: they leave {show.slope(u)} open. Is the square clamped, and the indicator's stand firm?", more=more, own=own)
    good = "good" if abs(a) <= SQUARE_GOOD + 1e-9 else "ok" if abs(a) <= SQUARE_OK else "bad"
    lean = f"Y leans to the {'left' if a > 0 else 'right'} as it goes to the back: {show.slope(a)}, give or take {show.slope(u).split(' ')[0]}."
    text = f"X and Y are square to {show.slope(max(abs(a), u))}." if good == "good" else lean
    if good != "good":
        more.append(f"A plate of {show.size(300 / 25.4 if show.mm else 12)} each way comes out {show.len(abs(a) * (300 / 25.4 if show.mm else 12))} out of square.")
    do = [] if good != "bad" else ["Set the gibs of the saddle and the table first and measure again: loose ones let the table turn. What is then left is in the ways themselves: scraping work. LinuxCNC's file has no number for it."]
    return _out(a, u, n, good, text, do=do, more=more, own=own)


# ---------------------------------------------------------------------- the head
def tram(sweeps: list[dict], across: float, show: Show, cutter: float = 3.0) -> dict:
    """sweeps: what the indicator read as it was swept round, {front, right, back, left, front2}; more: the table is nearer there. across: over which width"""
    lr, fb = [s["left"] - s["right"] for s in sweeps], [(s["front"] + s["front2"]) / 2 - s["back"] for s in sweeps]
    slip = max(abs(s["front2"] - s["front"]) for s in sweeps)
    a, b, worst = mean(lr), mean(fb), max(abs(mean(lr)), abs(mean(fb)))
    u, n = max(wide(lr) / 2, wide(fb) / 2, FINE["indicator"] / 2), len(sweeps)
    if slip > max(0.001, 0.4 * worst):
        return _out(worst / across, u / across, n, "unsure", f"At the front it read {show.len(slip)} differently after going round: the indicator or its holder moved, or the table is not even there. Do it once more, over a flat plate.", lr=a, fb=b, across=across)
    if n > 1 and u > max(0.001, 0.5 * worst):
        return _out(worst / across, u / across, n, "unsure", "The two rounds do not agree. Is the quill locked, and the indicator tight in the spindle? Do it once more.", lr=a, fb=b, across=across)
    w = show.size(across)
    side = lambda v, one, other: f"{one} is {show.len(abs(v))} {'nearer' if v > 0 else 'further'} than {other}"  # noqa: E731
    text = f"Over {w}: {side(a, 'the left', 'the right')}, {side(b, 'the front', 'the back')}."
    s = worst / across
    good = "good" if s <= TRAM_GOOD else "ok" if s <= TRAM_OK else "bad"
    more, do = [], []
    hollow_x, step_x, hollow_y, step_y = abs(a) / across * cutter / 2, abs(b) / across * cutter * 0.7, abs(b) / across * cutter / 2, abs(a) / across * cutter * 0.7
    more.append(f"What a {show.size(cutter)} face mill leaves: along X each pass is hollow by {show.len(hollow_x)}, with steps of {show.len(step_x)} between the passes; along Y {show.len(hollow_y)} and {show.len(step_y)}.")
    if good == "good":
        text += " That is well set."
    else:
        if abs(a) / across > TRAM_GOOD:
            do.append(f"Turn the head {'clockwise' if a > 0 else 'anticlockwise'}, seen from the front, until left and right read the same: the {'left' if a > 0 else 'right'} has to come up by half of {show.len(abs(a))}, the other side goes down as much.")
        if abs(b) / across > TRAM_GOOD:
            do.append(f"Tilt the head until front and back read the same: the {'front' if b > 0 else 'back'} has to come up by half of {show.len(abs(b))}. A head that can't be tilted that way gets thin sheet under it, or it is the knee: look whether its gib is loose.")
        do.append("Tighten the head's bolts a little at a time and sweep once more: it moves as they are tightened.")
    return _out(s, u / across, n, good, text, do=do, more=more, lr=a, fb=b, across=across)


# ---------------------------------------------------------------------- the spindle's speed
def spindle(rows: list[dict], gears: dict | None = None) -> dict:
    """rows: {gear: "" | "high" | "low", asked, got}. gears: {high: Hz for a turn a minute, low: ...} as the machine's file has them, None: it has none"""
    out, change, do, worst, text, more = {}, [], [], 0.0, [], []
    for g in dict.fromkeys(r["gear"] for r in rows):
        mine = [r for r in rows if r["gear"] == g]
        each = [r["got"] / r["asked"] for r in mine]
        f, w, name = mean(each), wide(each), {"high": "In the high gear", "low": "In the low gear"}.get(g, "The spindle")
        out[g or "one"] = f
        more.append(f"{name}: {', '.join(f'''{r['asked']:.0f} asked, {r['got']:.0f} measured''' for r in mine)}.")
        off = max(abs(v - 1) for v in each)
        worst = max(worst, off)
        verb = "it turns" if g else "turns"
        if off <= SPEED_GOOD:
            text.append(f"{name} {verb} as fast as it is told, within {off * 100:.0f} %.")
            continue
        both = {k: v for k, v in (gears or {}).items() if v}
        ratio = both["low"] / both["high"] if len(both) == 2 else 0
        if ratio and (abs(f * ratio - 1) < 0.15 or abs(f / ratio - 1) < 0.15):
            text.append(f"{name} {verb} {f:.2f} times as fast as it is told: that is the other gear. Where was the lever, and which gear did LinuxCNC think it was?")
            continue
        if len(each) >= FEWEST and w <= 0.03 * f:
            text.append(f"{name} {verb} {abs(f - 1) * 100:.0f} % too {'fast' if f > 1 else 'slow'}, at each speed alike.")
            if abs(f - 1) <= SPEED_MOST:
                change.append({"what": "HZ_PER_RPM_" + ("LO" if g == "low" else "HI"), "gear": g, "old": both.get(g or "high"), "new": both[g or "high"] / f if both.get(g or "high") else None, "by": 1 / f, "why": f"It turns {f:.3f} times as fast as it is told"})
            else:
                do.append("That much is no matter of setting: are the belt on the right pulleys and the lever home? Is the motor's rated speed in the inverter the one on its plate?")
        elif len(each) >= FEWEST:
            text.append(f"{name} {verb} wrong by a different share at each speed: from {min(each) * 100:.0f} % to {max(each) * 100:.0f} % of what is asked.")
            do.append("No one number puts that right. Usual reasons: the inverter's lowest or highest frequency cuts it off, a belt slips, or the speed goes over an analogue wire whose zero is not at zero.")
        else:
            text.append(f"{name} {verb} up to {off * 100:.0f} % wrong. Too few speeds to say why: three in each gear.")
    good = "good" if worst <= SPEED_GOOD else "ok" if worst <= SPEED_OK else "bad"
    return _out(worst, 0.0, len(rows), good, " ".join(text), change=change, do=do, more=more, gears=out)


# ---------------------------------------------------------------------- the test ring
ANGLES = (22.5, 67.5, 112.5, 157.5)      # where it is measured across, from X+ towards Y+: beside the four places where an axis turns round


def ring_sizes(dia: float, turn: int, ex: float = 0, ey: float = 0, lean: float = 0, bx: float = 0, by: float = 0, plus: float = 0, cutter: float = 0.5) -> list[float]:
    """What a ring measures at ANGLES on a mill with these faults: the other way round, for the tests. turn: 1 cut clockwise, -1 anticlockwise"""
    out, goes = [], dia + cutter                 # (the cutter's middle goes round further out: that is the way that a scale stretches)
    for deg in ANGLES:
        c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
        up, over = math.copysign(1, s), math.copysign(1, c)
        # clockwise round the outside X moves the way of sin, Y against cos; the table lags half its lost motion behind
        out.append(dia + plus + goes * (ex * c * c + ey * s * s - lean * s * c) + turn * (-bx * up * c + by * over * s))
    return out


def ring(upper: list[float], lower: list[float] | None, dia: float, show: Show, dia2: float | None = None, cutter: float = 0.5) -> dict:
    """upper, lower: measured across at ANGLES, the band cut clockwise and the one cut anticlockwise (None: not measured). cutter: across"""
    goes, goes2 = dia + cutter, (dia2 or dia) + cutter
    k = math.cos(math.radians(22.5)) ** 2 - 0.5             # 0.3536
    c, s = math.cos(math.radians(22.5)), math.sin(math.radians(22.5))

    def parts(v):
        a, b, d, e = v
        return (a + b + d + e) / 4, (a - b - d + e) / 4, (-a - b + d + e) / 4, (-a + b - d + e) / 4
    m1, stretch1, lean1, lag1 = parts(upper)
    more = [f"Upper band: {', '.join(show.len(v) for v in upper)}."]
    out = max(wide(upper), wide(lower) if lower else 0)
    good = "good" if out <= 0.001 else "ok" if out <= 0.003 else "bad"
    text = f"The ring is round to {show.len(out)}."
    why, res = [], {"mean": m1}
    if lower:
        m2, stretch2, lean2, lag2 = parts(lower)
        more.append(f"Lower band: {', '.join(show.len(v) for v in lower)}.")
        stretch, lean = (stretch1 / goes + stretch2 / goes2) / 2 / k, (lean1 / goes + lean2 / goes2) / 2 / k
        both, differ = (lag1 - lag2) / 2 / (c - s), (lean1 - lean2) / 2 / (c + s)       # half of bx + by, half of bx - by
        bx, by = both + differ, both - differ
        res.update(stretch=stretch, lean=lean, bx=bx, by=by)
        least = 0.0006                                       # what a micrometer in somebody's hand can tell
        if abs(stretch) * goes * k > least / 2:
            why.append(f"It is an oval along {'X' if stretch > 0 else 'Y'}: one of the two goes further for the same number, {show.slope(stretch)}. Check the scale of X and Y.")
        if abs(lean) * goes * k > least / 2:
            why.append(f"It is an oval along a corner, in both bands alike: Y leans to the {'left' if lean > 0 else 'right'}, {show.slope(lean)}. Check that X and Y are square.")
        for axis, v in (("X", bx), ("Y", by)):
            if v > least:
                why.append(f"{axis} loses about {show.len(v)} when it turns round. Look also for a step in the wall where {axis} turns, at the {'front and the back' if axis == 'Y' else 'left and the right'}.")
            elif v < -least:
                why.append(f"{axis} goes about {show.len(-v)} too far when it turns round: BACKLASH may be set too high.")
        if not why and good != "good":
            why.append("Its errors follow no pattern: the cutter gave way or chattered, the piece moved, or something is loose.")
    else:
        why.append("With the lower band measured too it can tell lost motion from X and Y out of square: in one band alone they look alike.")
    if abs(m1 - dia) > 0.002:
        more.append(f"All of it is {show.len(abs(m1 - dia))} too {'big' if m1 > dia else 'small'}: that is the cutter's true size, not the machine.")
    return _out(out, 0.0, 4 + (4 if lower else 0), good, text, do=why, more=more, **res)
