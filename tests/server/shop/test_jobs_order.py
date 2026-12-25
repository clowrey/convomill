"""The order of today's jobs (jobs_order.py), held against every order there is: the tools are changed one by one here, in a changer that is simulated."""
from __future__ import annotations

import itertools
import random
import sys
import time
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)

from jobs_order import ANY, Before, Job, Shop, changer_plan, fine, job_of, plan_tools, quickest, setup_kind, walk  # noqa: E402


def by_hand(rows: list, places: int, there=()) -> int:
    """How many tools are put in by hand. rows: [(tools in their order, runs)]. Without a changer one after the other; with one all that a program needs are in
    before it starts. Out goes what is needed again last, or never."""
    there, n = list(there), 0
    if places == 1:
        asked = there + [t for seq, runs in rows for _ in range(runs) for t in seq]
        return sum(a != b for a, b in zip(asked, asked[1:])) + (not there and bool(asked))
    asked = [seq for seq, _runs in rows]
    for i, some in enumerate(asked):
        rest = [k for q in asked[i + 1:] for k in sorted(q)]
        for t in some:
            if t not in there:
                n += 1
                if len(there) >= places:
                    there.remove(max((q for q in there if q not in some), key=lambda q: rest.index(q) if q in rest else ANY))
                there.append(t)
    return n


def every_order(rows: list, shop: Shop, start: Before, first=()):
    """The best (late, time that depends on the order, order) of all orders. rows: [(id, tools, runs, how it is held, minutes, first side, by)]"""
    best, ids = None, [r[0] for r in rows]
    counted = {(): 0}

    def loads(order: tuple) -> int:
        # (the tools up to here, as if nothing came after: each beginning takes as few as it can)
        if order not in counted:
            counted[order] = by_hand([(rows[k][1], rows[k][2]) for k in order], shop.places, start.tools)
        return counted[order]

    def go(order: tuple, late: int, extra: int, time_: int, was) -> None:
        nonlocal best
        if len(order) == len(rows):
            best = min(best, (late, extra, order)) if best else (late, extra, order)
        for k, r in enumerate(rows):
            if k in order or (len(order) < len(first) and first[len(order)] != r[0]) or (r[5] in ids and ids.index(r[5]) not in order):
                continue
            new = was is None or (was[0] != r[3][0] and sorted((was[0], r[3][0])) != ["", "vise"])
            more = (loads((*order, k)) - loads(order)) * shop.load + (shop.setup if new else 0 if was == r[3] else shop.setup // 2)
            then = time_ + more + r[4]
            go((*order, k), late + (max(0, then - r[6]) if r[6] is not None else 0), extra + more, then, r[3])
    go((), 0, 0, 0, start.held)
    return best[0], best[1], [ids[k] for k in best[2]]


def some_list(rnd: random.Random, n: int, places: int):
    """A shop's day: few tools that come up again and again, some blocks of the same size, second sides, a wish or two"""
    rows = []
    for i in range(1, n + 1):
        many = rnd.randint(1, min(places, 5) if places > 1 else 4)
        seq = rnd.sample(range(1, rnd.choice([5, 9, 14])), min(many, 4))
        if places == 1 and rnd.random() < 0.3:
            seq.append(seq[0])
        after = rnd.randint(1, i - 1) if i > 1 and rnd.random() < 0.2 else 0
        held_ = (rnd.choice(["vise", "vise", "with clamps", ""]), rnd.choice([(4, 3, 1), (2, 2, 1)]), rnd.choice(["corner", "corner", "middle"]))
        rows.append((i, [t for k, t in enumerate(seq) if not k or seq[k - 1] != t], rnd.randint(1, 3), held_, fine(rnd.randint(2, 40)), after, fine(rnd.randint(20, 120)) if rnd.random() < 0.15 else None))
    return rows


def jobs_of(rows: list, shop: Shop) -> list[Job]:
    return [job_of(i, seq, runs, shop, takes=takes, hold=h[0], size=h[1], zero=h[2], after=after, by=by) for i, seq, runs, h, takes, after, by in rows]


class OrderTests(unittest.TestCase):
    def check(self, seed: int, n: int, places: int, first=False, exact=True):
        rnd = random.Random(seed)
        shop = Shop(places, rnd.choice([100, 200, 400]), rnd.choice([0, 1000, 1500]))
        rows = some_list(rnd, n, places)
        front = [r[0] for r in rows if not r[5]][-1:] if first else []
        start = rnd.choice([Before(), Before(frozenset(rnd.sample(range(1, 9), min(places, 4))), ("vise", (4, 3, 1), "corner"))])
        order, sure = quickest(jobs_of(rows, shop), shop, start, front)
        self.assertEqual(sorted(order), [r[0] for r in rows])
        by = {j.id: j for j in jobs_of(rows, shop)}
        w = walk([by[i] for i in order], shop, start)
        late, extra, best = every_order(rows, shop, start, front)
        self.assertEqual((w.late, w.extra, order), (late, extra, best), f"seed {seed}, {n} jobs, {places} places: {rows}")
        self.assertTrue(sure)

    def test_no_order_is_better_without_a_changer(self):
        for seed in range(150):
            self.check(seed, 2 + seed % 6, 1, first=seed % 7 == 0)

    def test_no_order_is_better_with_a_changer(self):
        for seed in range(150):
            self.check(1000 + seed, 2 + seed % 5, 4 + seed % 5, first=seed % 7 == 0)

    def test_nor_in_a_list_of_8(self):
        for seed, places in ((1, 1), (2, 1), (3, 6), (4, 10)):
            self.check(5000 + seed, 8, places)

    def test_the_same_list_the_same_answer_and_never_slow(self):
        for n, places in ((8, 6), (8, 10), (10, 1), (12, 8), (20, 1), (30, 21), (60, 1), (60, 21)):
            rnd = random.Random(n * places)
            shop = Shop(places)
            rows = jobs_of(some_list(rnd, n, places), shop)
            t = time.process_time()
            order, _sure = quickest(rows, shop)
            self.assertLess(time.process_time() - t, 5.0, f"{n} jobs, {places} places")          # (some tenths of a second here)
            if n < 20:
                self.assertEqual(quickest(rows, shop)[0], order)
            by = {j.id: j for j in rows}
            place = {i: k for k, i in enumerate(order)}
            self.assertTrue(all(place[j.after] < place[j.id] for j in rows if j.after))
            # never worse than as they were put in, where that was possible
            if not any(j.by for j in rows):
                self.assertLessEqual(walk([by[i] for i in order], shop).extra, walk(rows, shop).extra)

    def test_a_long_list_is_close_to_the_best(self):
        """Eight, whose best order is known: the search as it is for a long list against the one that leaves nothing out"""
        import jobs_order
        more = []
        for seed in range(12):
            rnd = random.Random(seed)
            shop = Shop(1 if seed % 2 else 6)
            rows = [Job(**{**j.__dict__, "by": None}) for j in jobs_of(some_list(rnd, 8, shop.places), shop)]
            best = walk([{j.id: j for j in rows}[i] for i in quickest(rows, shop)[0]], shop).extra
            order, _ = jobs_order._search(jobs_order.sound(rows), shop, Before(), 0, 24)
            got = walk([jobs_order.sound(rows)[k] for k in jobs_order._better(order, jobs_order.sound(rows), shop, Before(), 0)], shop).extra
            more.append(got / best - 1)
        self.assertLess(sum(more) / len(more), 0.04)
        self.assertLess(max(more), 0.2)


def fewest(rows: list, places: int, start: dict) -> tuple[int, int]:
    """(tools that go in, how many of them after the day has begun) by trying everything: before the first job any tools go into any places, and before each job whatever
    it needs, into any place whose tool it does not need"""
    need = [tuple(dict.fromkeys(seq)) for _i, seq, _r in rows]
    asked = sorted({t for q in need for t in q})
    begins = {tuple(start.get(k, 0) for k in range(1, places + 1)): 0}
    for _ in range(places):                                      # (what goes in before the first job)
        for at, n in list(begins.items()):
            for k in range(places):
                for t in asked:
                    if t not in at:
                        new = (*at[:k], t, *at[k + 1:])
                        begins[new] = min(begins.get(new, 99), n + 1)
    # which place a tool is in makes no difference from here on
    layer: dict[frozenset, tuple] = {}
    for at, n in begins.items():
        k = frozenset(t for t in at if t)
        layer[k] = min(layer.get(k, (99, 99)), (n, 0))
    for q in need:
        nxt: dict[frozenset, tuple] = {}
        for at, (n, late) in layer.items():
            new = [t for t in q if t not in at]
            keep = sorted(at - set(q))
            room = places - len(q)
            for some in itertools.combinations(keep, min(room, len(keep))):
                k = frozenset((*q, *some))
                nxt[k] = min(nxt.get(k, (99, 99)), (n + len(new), late + len(new)))
        layer = nxt
    return min(layer.values())


class ChangerTests(unittest.TestCase):
    def test_nobody_can_put_in_fewer_or_more_of_them_in_the_morning(self):
        for seed in range(250):
            rnd = random.Random(seed)
            places, kinds = rnd.randint(2, 4), rnd.randint(4, 6)
            rows = [(i, rnd.sample(range(1, kinds + 1), rnd.randint(1, places)), 1) for i in range(1, rnd.randint(3, 6))]
            start = {k: t for k, t in zip(range(1, places + 1), rnd.sample(range(1, kinds + 3), places)) if rnd.random() < 0.6}
            plan, moves = changer_plan(rows, places, start)
            at, late = dict(start), 0
            for i, seq, _runs in rows:                           # done as it says, every job has its tools
                mine = [m for m in moves if m[3] == i]
                late += len(mine) if i != rows[0][0] else 0
                for place, tool, gone, _job in mine:
                    self.assertEqual(at.get(place, 0), gone, f"seed {seed}")
                    self.assertNotIn(tool, at.values())
                    at[place] = tool
                self.assertLessEqual(set(seq), set(at.values()), f"seed {seed}")
                self.assertEqual((plan[i]["put"], sorted(plan[i]["stay"])), ([m[1] for m in mine], sorted(t for t in seq if t not in plan[i]["put"])))
            n, best = fewest(rows, places, start)
            self.assertEqual((len(moves), late), (n, best), f"seed {seed}: {rows}, {start}")

    def test_it_says_where(self):
        plan, moves = changer_plan([(7, [1, 2], 1), (8, [3, 1], 2), (9, [4, 5], 1)], 4, {2: 9, 3: 2})
        self.assertEqual(moves, [[1, 1, 0, 7], [4, 3, 0, 7], [2, 4, 9, 7], [4, 5, 3, 9]])        # all but T5 before the first job, T9 comes out for it
        self.assertEqual((plan[7]["put"], plan[8]["put"], plan[9]), ([1, 3, 4], [], {"put": [5], "stay": [4], "out": [3], "over": False}))


class WordsTests(unittest.TestCase):
    """The rule in small examples that somebody can follow on paper"""

    def test_the_tool_that_stays_in(self):
        shop = Shop(1, 200, 0)
        rows = [job_of(1, [5, 7], 1, shop), job_of(2, [3, 5], 1, shop), job_of(3, [7, 3], 1, shop)]
        # 1 ends with T7, 3 begins with it and ends with T3, 2 begins with that: two changes less
        self.assertEqual(quickest(rows, shop), ([1, 3, 2], True))
        self.assertEqual((walk(rows, shop).loads, walk([rows[0], rows[2], rows[1]], shop).loads), (6, 4))

    def test_several_pieces_change_back_to_the_first_tool(self):
        self.assertEqual([job_of(1, [5, 7], n, Shop()).loads for n in (1, 2, 10)], [2, 4, 20])
        self.assertEqual([job_of(1, [5, 7, 5], n, Shop()).loads for n in (1, 2, 10)], [3, 5, 21])
        self.assertEqual([job_of(1, [5, 5], n, Shop()).loads for n in (1, 10)], [1, 1])
        self.assertEqual([job_of(1, [5, 7], n, Shop(21)).loads for n in (1, 10)], [2, 2])
        # more tools than places: some go in again for every piece
        self.assertEqual([job_of(1, [1, 2, 3], n, Shop(2)).loads for n in (1, 2, 3)], [3, 4, 6])

    def test_the_same_block_and_vise_after_each_other(self):
        shop = Shop(1, 0, 1000)
        a, b = {"hold": "vise", "size": (4, 3, 1), "zero": "corner"}, {"hold": "with clamps", "size": (4, 3, 1), "zero": "corner"}
        rows = [Job(1, **a), Job(2, **b), Job(3, **a), Job(4, **{**a, "size": (2, 2, 1)})]
        self.assertEqual(quickest(rows, shop)[0], [1, 3, 4, 2])
        self.assertEqual([k for _i, k, *_ in walk([rows[0], rows[2], rows[3], rows[1]], shop).steps], ["new", "same", "part", "new"])
        self.assertEqual(setup_kind(None, rows[0]), "new")
        # nobody has said how it is held: in the vise that is there
        self.assertEqual([setup_kind(("", (4, 3, 1), "corner"), j) for j in (rows[0], rows[1], Job(5, size=(4, 3, 1), zero="corner"))], ["part", "new", "same"])

    def test_first_sides_and_wishes(self):
        shop = Shop(1, 100, 1000)
        rows = [Job(1, after=3, takes=1000), Job(2, takes=3000), Job(3, takes=1000)]
        self.assertEqual(quickest(rows, shop)[0], [2, 3, 1])
        self.assertEqual(quickest(rows, shop, first=[1])[0], [3, 1, 2])             # its first side comes along
        rows[2] = Job(3, takes=1000, by=1500)
        self.assertEqual(quickest(rows, shop)[0], [3, 1, 2])
        # what can't be done in time comes as early as it can; two sides that wait for each other don't stop anything
        self.assertEqual(quickest([Job(1, takes=500), Job(2, takes=3000, by=100)], shop)[0], [2, 1])
        self.assertEqual(sorted(quickest([Job(1, after=2), Job(2, after=1), Job(3, after=9)], shop)[0]), [1, 2, 3])
        self.assertEqual(quickest([], shop), ([], True))

    def test_the_same_material_but_never_for_a_tool(self):
        rows = [Job(1, stuff="steel"), Job(2, stuff="brass"), Job(3, stuff="steel"), Job(4)]
        self.assertEqual(quickest(rows, Shop()), ([1, 3, 2, 4], True))
        self.assertEqual(quickest(rows, Shop(), Before(stuff="brass"))[0], [2, 1, 3, 4])
        tools = [job_of(i, seq, 1, Shop(1, 1, 0), stuff=stuff) for i, seq, stuff in ((1, [5, 7], "steel"), (2, [7, 5], "brass"), (3, [5, 9], "steel"))]
        w = walk([tools[k - 1] for k in quickest(tools, Shop(1, 100, 0))[0]], Shop(1, 100, 0))
        self.assertEqual(([s[0] for s in w.steps], w.cost, w.stuffs), ([1, 2, 3], 400, 2))

    def test_what_goes_into_the_changer(self):
        got = plan_tools([(1, [1, 2, 3], 1), (2, [4, 2], 5), (3, [1, 5], 1)], 3)
        self.assertEqual(got[1], {"put": [1, 2, 3], "stay": [], "out": [], "over": False})
        self.assertEqual(got[2], {"put": [4], "stay": [2], "out": [3], "over": False})          # T1 is needed again
        self.assertEqual((got[3]["put"], got[3]["stay"]), ([5], [1]))
        self.assertTrue(plan_tools([(1, [1, 2, 3, 4], 1)], 3)[1]["over"])
        self.assertEqual(plan_tools([(1, [5, 7], 2), (2, [7, 3], 1), (3, [], 1)], 1, [5]), {1: {"put": [], "stay": [5], "out": [], "over": False}, 2: {"put": [], "stay": [7], "out": [], "over": False}, 3: {"put": [], "stay": [], "out": [], "over": False}})

    def test_the_plan_puts_in_as_many_as_are_counted(self):
        for seed in range(120):
            rnd = random.Random(seed)
            places = rnd.randint(4, 9)
            shop = Shop(places)
            rows = some_list(rnd, 7, places)
            start = frozenset(rnd.sample(range(1, 12), rnd.randint(0, places)))
            plan = plan_tools([(r[0], r[1], r[2]) for r in rows], places, sorted(start))
            self.assertEqual(sum(len(p["put"]) for p in plan.values()), walk(jobs_of(rows, shop), shop, Before(start)).loads)


if __name__ == "__main__":
    unittest.main()
