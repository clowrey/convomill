"""In which order several programs take the least time in all: tools that stay in from one to the next, blocks that are held the same way, the first
side of a part before its second one, and what somebody pinned. Pure functions, no files and no machine (test_jobs_order.py holds them against
every order there is, for lists of up to 8). The list itself: jobs.py.

What counts, in minutes:
  tools     without a changer the spindle holds one tool: the last tool of a job is still in when the next one begins with it. With a changer of so many
            places a tool stays as long as there is room for it, and those that are needed again soonest are the ones that stay. What is put in by hand counts.
  set-ups   held another way than before: a whole set-up. Held the same way, but another block or another zero: half of one. All the same: none. Where nobody has
            said how a block is held it is the vise that is there, not clamps.
All else, such as cutting and changes in the middle of a program, takes as long in any order.

The rule: first whatever somebody wants by a time of day is late by as few minutes as can be, then the least time in all, then the same material one after the other
(the chips stay of one kind; it counts as a hundredth of a minute, so that it never costs a tool or a set-up), then the order in which they were put on the list. So the same list always gives the same answer. For up to EXACT jobs, and for more where few of them differ, it is the best order there is. Above that the
search keeps only the best beginnings of each length, and then tries every job at other places: good, not proven, and never slow.
Times are whole hundredths of a minute in here, so that two orders that take as long are really the same.
"""
from __future__ import annotations

from dataclasses import dataclass, field, replace

EXACT = 8               # jobs, for which every order that matters is looked at
WIDE = 1000             # beginnings of one length that are kept for a few jobs more, in the hope that none has to go
KEEP = 24000            # and for many jobs: so many in all, by the square of the jobs (never less than 24 of a length)
NEAR = 12               # places that a job is tried further up and down
ANY = 10 ** 9           # room without an end
CLAMPS = "with "         # how a block is held with clamps begins like that (page/today/jobs_facts.js)


def fine(minutes: float) -> int:
    return int(round(float(minutes or 0) * 100))


@dataclass(frozen=True)
class Shop:
    """What a change takes here, in hundredths of a minute. places: of the changer, 1: there is none."""
    places: int = 1
    load: int = 200         # to put one tool in by hand
    setup: int = 1500


@dataclass(frozen=True)
class Job:
    id: int
    tools: frozenset = frozenset()      # all it uses
    first: frozenset = frozenset()      # of these: what is no work when it is there already
    last: frozenset = frozenset()       # what can still be there after it
    loads: int = 0                      # tools put in by hand when nothing is there yet
    spare: int = ANY                    # places that it leaves to other tools
    takes: int = 0                      # whatever the order is
    hold: str = ""
    size: tuple = ()
    zero: str = ""
    stuff: str = ""                     # its material, "": not known
    after: int = 0                      # the id of its first side
    by: int | None = None               # from now


@dataclass(frozen=True)
class Before:
    """What is there now: the tools, and how the last block was held (None: nothing is set up)."""
    tools: frozenset = frozenset()
    held: tuple | None = None
    stuff: str | None = None            # the material that was cut last, None: nothing was


def row_of(seq) -> list[int]:
    """a program's tools in the order they come in, one after another only once"""
    return [t for i, t in enumerate(seq) if t > 0 and (not i or seq[i - 1] != t)]


def runs_of(seq: list[int], runs: int, places: int, start=()) -> tuple[int, list[int]]:
    """How many tools are put in by hand when a program with this row of tools is run so often, and what is there then. Out goes what is needed again last."""
    there, n = list(start), 0
    each = seq * runs
    nexts: dict[int, list[int]] = {}
    for i in range(len(each) - 1, -1, -1):
        nexts.setdefault(each[i], []).append(i)
    for t in each:
        nexts[t].pop()
        if t in there:
            continue
        n += 1
        while len(there) >= places:
            there.remove(max(there, key=lambda q: (nexts[q][-1] if nexts.get(q) else ANY, q)))
        there.append(t)
    return n, there


def job_of(id_: int, seq, runs: int, shop: Shop, **more) -> Job:
    seq = row_of(seq)
    runs, many = max(1, runs), frozenset(seq)
    if not seq:
        return Job(id_, **more)
    if len(many) <= shop.places and shop.places > 1:
        return Job(id_, many, many, many, len(many), shop.places - len(many), **more)
    few = min(runs, 3)
    n, there = runs_of(seq, few, shop.places)
    if runs > few:
        n += (runs - few) * (n - runs_of(seq, few - 1, shop.places)[0])
    return Job(id_, many, frozenset(list(dict.fromkeys(seq))[:shop.places]), frozenset(there), n, 0, **more)


def held(j: Job) -> tuple:
    return j.hold, j.size, j.zero


def _alike(a: str, b: str) -> bool:
    return a == b or (not (a and b) and not (a or b).startswith(CLAMPS))


def setup_kind(was: tuple | None, j: Job) -> str:
    """same | part: another block or zero, held the same way | new"""
    return "new" if was is None or not _alike(was[0], j.hold) else "same" if was == held(j) else "part"


def _setup(was: tuple | None, j: Job, shop: Shop) -> int:
    kind = setup_kind(was, j)
    return 0 if kind == "same" else shop.setup if kind == "new" else shop.setup // 2


def _other(stuff: str | None, j: Job) -> int:
    """1: another material than before"""
    return int(stuff is not None and stuff != j.stuff)


def _next(groups: tuple, j: Job, need) -> tuple[int, tuple]:
    """(how many tools of j are still there, what can still be there after it). need: tools of the jobs that are to come. groups: ((room, tools), ...), what was
    put in and can still be there, the newest first. room: so many of them can have been kept from there until now; each one that was takes a place
    from all that are kept over the same time. Taking each tool that can have stayed, job by job, comes to the fewest there can be."""
    room = [g[0] for g in groups]
    hits = 0
    for t in sorted(j.first):
        g = next((i for i, (_r, some) in enumerate(groups) if t in some), None)
        if g is None or room[g] < 1:
            continue
        hits += 1
        for i in range(len(room)):
            if i > g:
                room[i] = min(room[i], room[g])
            elif room[i] < ANY:
                room[i] -= 1
    out: list[tuple[int, frozenset]] = [(ANY, j.last & need)] if j.last & need else []
    for r, (_was, some) in zip(room, groups):
        r, some = min(r, j.spare), (some - j.tools) & need
        if r < 1 or not some:
            continue
        if out and out[-1][0] == r:
            out[-1] = (r, out[-1][1] | some)
        else:
            out.append((r, some))
    return hits, tuple(out)


@dataclass
class Walk:
    late: int = 0
    extra: int = 0              # what depends on the order: tools and set-ups
    loads: int = 0
    setups: int = 0             # that are not the same as before
    stuffs: int = 0             # times that another material comes
    time: int = 0
    steps: list = field(default_factory=list)       # [(id, setup kind, begins, ends, late)]

    @property
    def worth(self) -> tuple:
        return self.late, self.extra

    @property
    def cost(self) -> int:
        """what depends on the order in real time: without the word for the material"""
        return self.extra - self.stuffs


def walk(jobs: list[Job], shop: Shop, start: Before = Before()) -> Walk:
    """What this order takes"""
    w, was, stuff = Walk(), start.held, start.stuff
    needs, need = [], frozenset()
    for j in reversed(jobs):
        needs.append(need)
        need |= j.tools
    groups = ((ANY, start.tools),) if start.tools else ()
    for j, need in zip(jobs, reversed(needs)):
        kind, begins = setup_kind(was, j), w.time
        hits, groups = _next(groups, j, need)
        other = _other(stuff, j)
        more = _setup(was, j, shop) + (j.loads - hits) * shop.load + other
        w.extra += more
        w.stuffs += other
        w.loads += j.loads - hits
        w.setups += kind != "same"
        w.time += more + j.takes
        late = max(0, w.time - j.by) if j.by is not None else 0
        w.late += late
        w.steps.append((j.id, kind, begins, w.time, late))
        was, stuff = held(j), j.stuff
    return w


def plan_tools(rows: list[tuple], places: int, start=()) -> dict[int, dict]:
    """Which tools to put in for each job, which stay in, which come out for them. rows: [(id, its row of tools, runs)] in their order; start: the tools that are there, or {place: tool}. Without a
    changer (places 1) that is the first tool of a job; the program asks for the others itself. over: it needs more tools than there are places"""
    if places > 1:
        return changer_plan(rows, places, start)[0]
    there, out = list(start)[:places], {}
    for id_, seq, runs in rows:
        begins = row_of(seq)[:1]
        out[id_] = {"put": [t for t in begins if t not in there], "stay": [t for t in begins if t in there], "out": [t for t in there if t not in begins] if begins else [], "over": False}
        there = runs_of(row_of(seq), min(runs, 3), places, there)[1]
    return out


def _through(rows: list[tuple], places: int, there) -> tuple[list[int], list[list[int]]]:
    """The day in a changer that begins with these tools and has room besides: ([tools that went into free room], [[tool, the one that came out for it, for which job of rows]])"""
    at, fills, swaps = list(there), [], []
    for i, (_id, seq, runs) in enumerate(rows):
        some, later = list(dict.fromkeys(row_of(seq))), {}
        for k, (_i, s, _r) in enumerate(rows[i + 1:]):
            for t in s:
                later.setdefault(t, k)
        for t in some[:places]:
            if t in at:
                continue
            if len(at) < places:
                fills.append(t)
            else:
                gone = max((q for q in at if q not in some[:places]), key=lambda q: (later.get(q, ANY), q))
                at.remove(gone)
                swaps.append([t, gone, i])
            at.append(t)
        if len(some) > places:                  # it changes them on its way: what is there then is only roughly known
            at = runs_of(row_of(seq), min(runs, 3), places, at)[1]
    return fills, swaps


def changer_plan(rows: list[tuple], places: int, start=()) -> tuple[dict[int, dict], list[list[int]]]:
    """(plan_tools() for a changer, the same with the places: [[place, the tool that goes in, the one that comes out or 0, the job it is done before]] in their order).
    As few tools go in as can be, and of these as many as can be before the first job, when somebody stands at the changer anyway: a tool for a later job goes in then
    when nothing needs its place until it comes. Out goes what is needed again last. What is not needed at all today makes room first; it can also be quicker to take out in
    the morning what is needed late in the day, so each number of those is tried (test_jobs_order.py tries everything)"""
    at = {int(k): t for k, t in start.items() if 0 < int(k) <= places} if isinstance(start, dict) else dict(enumerate(list(start)[:places], 1))
    asked = list(dict.fromkeys(t for _i, seq, _r in rows for t in seq if t > 0))
    useful = sorted((t for t in at.values() if t in asked), key=asked.index)            # those that are needed first, first
    best = None
    for n in range(len(useful), -1, -1):
        fills, swaps = _through(rows, places, useful[:n])
        new = [t for t in fills if t not in useful]
        worth = (len(new) + len(swaps), len(swaps))
        if best is None or worth < best[0]:
            best = (worth, new, swaps, {*useful[:n], *fills})
    if best is None or not rows:
        return {}, []
    _worth, new, swaps, morning = best
    moves, first = [], rows[0][0]
    for t in new:
        free = [k for k in range(1, places + 1) if k not in at]
        k = free[0] if free else max((k for k in at if at[k] not in morning), key=lambda k: (at[k] not in useful, -k))
        moves.append([k, t, at.get(k, 0), first])
        at[k] = t
    gone_to = {t: k for k, t in at.items()}
    for t, gone, i in swaps:
        # (a job that needs more than there is room for has changed some itself: then it is said by the place that is left)
        k = gone_to.pop(gone, None) or next((k for q, k in gone_to.items() if q not in rows[i][1]), 1)
        gone_to = {q: j for q, j in gone_to.items() if j != k}
        gone_to[t] = k
        moves.append([k, t, gone, rows[i][0]])
    out = {}
    for id_, seq, _runs in rows:
        some, mine = list(dict.fromkeys(row_of(seq))), [m for m in moves if m[3] == id_]
        put = [m[1] for m in mine]
        out[id_] = {"put": put, "stay": [t for t in some[:places] if t not in put], "out": [m[2] for m in mine if m[2]], "over": len(some) > places}
    return out, moves


def pinned(jobs: list[Job], first) -> list[Job]:
    """Those that have to be at the front, each with the side that comes before it"""
    by, out = {j.id: j for j in jobs}, []

    def put(j):
        if j.after in by:
            put(by[j.after])
        if j not in out:
            out.append(j)
    for i in first:
        if i in by:
            put(by[i])
    return out


def sound(jobs: list[Job]) -> list[Job]:
    """without a first side that is not on the list, or that would wait for its own second one"""
    by = {j.id: j for j in jobs}

    def ring(j):
        seen = set()
        while j.after in by and j.id not in seen:
            seen.add(j.id)
            j = by[j.after]
        return j.id in seen
    return [replace(j, after=0) if j.after and (j.after not in by or ring(j)) else j for j in jobs]


def _least(jobs: list[Job], shop: Shop, start: Before) -> list[int]:
    """for each job the least that it can take of what depends on the order, wherever it stands"""
    out = []
    for i, j in enumerate(jobs):
        others = [(q.last, held(q)) for k, q in enumerate(jobs) if k != i] + [(start.tools, start.held)]
        if shop.places == 1:
            out.append(min(_setup(h, j, shop) + (j.loads - len(j.first & last)) * shop.load for last, h in others))
        else:
            out.append(min(_setup(h, j, shop) for _l, h in others) + (j.loads - len(j.first & frozenset().union(*(last for last, _h in others)))) * shop.load)
    return out


def _search(jobs: list[Job], shop: Shop, start: Before, front: int, wide: int | None, most: tuple | None = None) -> tuple[list[int], bool]:
    """(the order as places in jobs, whether nothing was left out). front: so many of them stand at the front already; wide: so many beginnings of a length are
    kept, None: all; most: (late, extra) of an order that is known: what comes to more than that is not followed"""
    n, least = len(jobs), _least(jobs, shop, start)
    place = {j.id: k for k, j in enumerate(jobs)}
    after = [1 << place[j.after] if j.after else 0 for j in jobs]
    need_of: dict[int, frozenset] = {}

    def need(mask: int) -> frozenset:
        if mask not in need_of:
            need_of[mask] = frozenset().union(*(jobs[k].tools for k in range(n) if not mask >> k & 1))
        return need_of[mask]
    whole = True
    # a beginning is (late, extra, order, time so far, the least that is still to come), by which jobs are done, the last of them and what can still be there
    layer = {(0, -1, ((ANY, start.tools),) if start.tools else ()): [(0, 0, (), 0, sum(least))]}
    for at in range(n):
        longer: dict[tuple, list] = {}
        for (mask, last, groups), some in layer.items():
            was, stuff = (held(jobs[last]), jobs[last].stuff) if last >= 0 else (start.held, start.stuff)
            for k in range(n) if at >= front else (at,):
                if mask >> k & 1 or after[k] & ~mask:
                    continue
                j, now = jobs[k], mask | 1 << k
                hits, left = _next(groups, j, need(now))
                more = _setup(was, j, shop) + (j.loads - hits) * shop.load + _other(stuff, j)
                rows = longer.setdefault((now, k, left), [])
                for late, extra, seq, time, low in some:
                    t = time + more + j.takes
                    new = (late + (max(0, t - j.by) if j.by is not None else 0), extra + more, (*seq, k), t, low - least[k])
                    if most and (new[0], new[1] + new[4]) > most:
                        continue
                    # two beginnings of the same jobs that leave the same behind go on alike: one that is better in nothing is not followed
                    if any(r[0] <= new[0] and r[1] <= new[1] and (r[:2] != new[:2] or r[2] < new[2]) for r in rows):
                        continue
                    rows[:] = [r for r in rows if not (new[0] <= r[0] and new[1] <= r[1])] + [new]
        flat = [(r[0], r[1] + r[4], r[2], key, r) for key, rows in longer.items() for r in rows]
        if wide and len(flat) > wide:
            whole = False
            flat = sorted(flat, key=lambda q: q[:3])[:wide]
        layer = {}
        for *_q, key, r in flat:
            layer.setdefault(key, []).append(r)
    ends = [r for rows in layer.values() for r in rows]
    return (list(min(ends)[2]) if ends else []), whole


def _better(order: list[int], jobs: list[Job], shop: Shop, start: Before, front: int) -> list[int]:
    """Every job at the places near its own, as long as that helps"""
    place = {j.id: k for k, j in enumerate(jobs)}
    before = [(place[j.after], k) for k, j in enumerate(jobs) if j.after]

    def worth(seq):
        return (*walk([jobs[k] for k in seq], shop, start).worth, seq)
    best = worth(order)
    for _ in range(max(1, 60 // len(jobs))):
        found = best
        for i in range(front, len(order)):
            rest = best[2][:i] + best[2][i + 1:]
            for at in range(max(front, i - NEAR), min(len(order), i + NEAR + 1)):
                seq = [*rest[:at], best[2][i], *rest[at:]]
                if at != i and all(seq.index(a) < seq.index(b) for a, b in before):
                    found = min(found, worth(seq))
        if found == best:
            break
        best = found
    return best[2]


def quickest(jobs: list[Job], shop: Shop, start: Before = Before(), first=()) -> tuple[list[int], bool]:
    """(ids in the order that takes the least time, whether that is certain). jobs: as they were put on the list; first: ids that have to be at the front, in that
    order"""
    jobs = sound(jobs)
    if not jobs:
        return [], True
    head = pinned(jobs, first)
    some = head + [j for j in jobs if j not in head]
    n, front = len(some), len(head)
    order, whole = _search(some, shop, start, front, 200 if n <= EXACT else max(24, KEEP // (n * n)))
    if not whole and n <= EXACT + 2:
        known = walk([some[k] for k in order], shop, start).worth
        exact, whole = _search(some, shop, start, front, None if n <= EXACT else WIDE, known)
        order = exact if whole else order
    if not whole:
        order = _better(order, some, shop, start, front)
    return [some[k].id for k in order], whole
