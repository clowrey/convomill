"""How much a visitor of the online copy waits for before the part is seen, and before the page is there: number, size and depth of the files. When one of these grows beyond what is said here,
something was put into the way of the first picture: look for what page/first_look.js or page/page.js imports now, and whether that can come later (page/later.js)."""
from __future__ import annotations

import gzip
import re
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)

import build  # noqa: E402
import by_version  # noqa: E402
from page_files import imports_of  # noqa: E402

# (a little above what it is: 17 files and 92 kB, 6 deep, 12 kB and 26 kB, 101 kB, 230 files and 1140 kB)
LOOK_FILES, LOOK_KB, LOOK_DEEP = 19, 100, 6
HEAD_KB, SHEET_KB, ANSWERS_KB = 14, 28, 112
ALL_FILES, ALL_KB = 240, 1200


class FirstChain(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls._tmp.cleanup)
        cls.out = Path(cls._tmp.name) / "site"
        build.build(cls.out)
        by_version.by_version(cls.out)
        cls.html = (cls.out / "index.html").read_text(encoding="utf-8")
        cls.links = [(m[1], m[0]) for m in re.finditer(r'<link [^>]*\bhref="([^"]+)"[^>]*>', cls.html)]

    def kb(self, names) -> float:
        return sum(len(gzip.compress((self.out / n).read_bytes(), 6)) for n in names) / 1024

    def chain(self, entry: str) -> dict[str, int]:
        """what this module needs before it runs, and how many steps away from it"""
        deep = {entry: 1}
        for n in (todo := [entry]):
            for q in imports_of(n, (self.out / n).read_text(encoding="utf-8")):
                if q not in deep:
                    deep[q] = deep[n] + 1
                    todo.append(q)
        return deep

    def test_the_part_is_seen_after_a_few_small_files(self):
        entry, = re.findall(r'<script type="module" src="([^"]+)">', self.html)
        self.assertTrue(entry.endswith("/page/first_look.js"))
        need = self.chain(entry)
        said = f"{len(need)} files, {self.kb(need):.0f} kB, {max(need.values())} deep: {sorted(n.split('/', 2)[2] for n in need)}"
        self.assertLessEqual(len(need), LOOK_FILES, said)
        self.assertLessEqual(self.kb(need), LOOK_KB, said)
        self.assertLessEqual(max(need.values()), LOOK_DEEP, said)
        self.assertEqual({n for n, tag in self.links if 'rel="modulepreload"' in tag and "fetchpriority" not in tag}, set(need), "all of them are asked for in the head, and nothing else as urgent")
        self.assertLessEqual(self.kb(["index.html"]), HEAD_KB)
        sheets = [n for n, tag in self.links if 'rel="stylesheet"' in tag]
        self.assertEqual(len(sheets), 1, "one style sheet")
        self.assertLessEqual(self.kb(sheets), SHEET_KB)
        first = [n for n, tag in self.links if "/first/" in n]
        self.assertEqual(len(first), 1)
        self.assertLessEqual(self.kb(first), ANSWERS_KB)

    def test_the_rest_of_the_page_comes_behind_it_in_one_go(self):
        look = next(n for n, tag in self.links if n.endswith("/first_look.js"))
        need = self.chain(look.replace("first_look.js", "page.js"))
        self.assertLessEqual(len(need), ALL_FILES)
        self.assertLessEqual(self.kb(need), ALL_KB, "part of it can come later: page/later.js")
        order = [n for n, _ in self.links]
        less = {n for n, tag in self.links if 'fetchpriority="low"' in tag}
        self.assertLessEqual(set(need) - set(self.chain(look)), less, "all of it is asked for in the head, as less urgent")
        self.assertLess(max(order.index(n) for n in order if "/v/" in f"/{n}" and n not in less), min(order.index(n) for n in less), "what is urgent stands first")
        self.assertIn('<script defer src="offline.js"', self.html, "the page is painted while its scripts come")

    def test_names_that_never_change_are_kept_and_all_others_are_asked_for(self):
        said = (self.out / "_headers").read_text(encoding="utf-8")
        self.assertEqual(said, "/v/*\n  Cache-Control: public, max-age=31536000, immutable\n")
        for n, _ in self.links:
            if not n.startswith(("data:", "https:")):
                self.assertTrue(n.startswith("v/") or n == "offline.js", n)


if __name__ == "__main__":
    unittest.main()
