"""The small pictures of the parts (small_pictures.py): what is taken from a page, under which mark, when one goes, who may; and those of the examples."""
from __future__ import annotations

import base64
import json
import struct
import subprocess
import sys
import tempfile
import unittest
import unittest.mock
import zlib
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import server  # noqa: E402  (it puts the folders on the path)
import login  # noqa: E402
import small_pictures as sp  # noqa: E402
from lcnc_backend import make_backend  # noqa: E402


def drawn(shade: int = 1, *, wide: int = sp.WIDE, high: int = sp.HIGH, more: bytes = b"", colours: int = 4) -> bytes:
    rows = b"".join(b"\0" + bytes([shade]) * wide for _ in range(high))
    head = struct.pack(">IIBBBBB", wide, high, 8, 3, 0, 0, 0)
    return sp._SIGN + sp._chunk(b"IHDR", head) + sp._chunk(b"PLTE", bytes(3 * colours)) + more + sp._chunk(b"IDAT", zlib.compress(rows)) + sp._chunk(b"IEND", b"")


b64 = lambda b: base64.b64encode(b).decode()  # noqa: E731
CUT = "G20\nT5 M6\nG0 X0 Y0\nG1 Z-0.1 F20\nG1 X2\nM30\n"


class Pictures(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        for name in ("TOOLS_OUT_FILE", "LENGTHS_FILE", "ZEROS_FILE"):
            p = unittest.mock.patch.object(server, name, Path(self.dir.name) / "set" / f"{name}.json")
            p.start()
            self.addCleanup(p.stop)
        self.programs = Path(self.dir.name) / "programs"
        self.programs.mkdir()
        self.be = make_backend(demo=True)
        self.be._explicit_program_dir = self.programs
        self.app = server.WebConsole(self.be)
        self.addCleanup(self.app.stop)
        (self.programs / "PLATE.ngc").write_text(CUT, encoding="utf-8")
        self.part("part = Box(1, 1, 1)")
        self.file = self.programs / "PLATE.ngc.small.png"

    def part(self, script: str, setup: str = "top", **more) -> None:
        (self.programs / "PLATE.cad.json").write_text(json.dumps({"part_script": script, "part_setup": setup, "stock_bbox": {"x": [0, 1]}, **more}), encoding="utf-8")

    def listed(self) -> str:
        return next(f for f in self.app.catalog_list()["items"] if f["name"] == "PLATE.ngc")["small"]

    def put(self, data: bytes | None = None, v: str | None = None, name: str = "PLATE.ngc") -> dict:
        v = self.app.small.asked("PLATE.ngc")["v"] if v is None else v
        return self.app.catalog_action({"action": "small", "name": name, "v": v, "data": b64(drawn() if data is None else data)})

    def test_kept_beside_the_program_under_its_mark(self):
        said = self.app.small.asked("PLATE.ngc")
        self.assertEqual((said["ok"], said["of"], said["there"], said["draw"], self.listed()), (True, "part", False, True, ""))
        before = {p.name: p.read_bytes() for p in self.programs.iterdir()}
        self.assertTrue(self.put()["ok"])
        self.assertEqual({p.name: p.read_bytes() for p in self.programs.iterdir() if p != self.file}, before)          # nothing else was written
        self.assertEqual(self.listed(), said["v"])
        self.assertEqual(self.app.small.picture("PLATE.ngc", said["v"]), sp.clean(drawn(), said["v"]))
        self.assertIsNone(self.app.small.picture("PLATE.ngc", "0" * 16))
        again = self.app.small.asked("PLATE.ngc")
        self.assertEqual((again["there"], again["draw"]), (True, False))
        self.assertEqual(server.WebConsole(self.be).small.listed(self.programs / "PLATE.ngc"), said["v"])               # after a new start

    def test_the_mark_the_page_gets_with_the_part_is_the_same(self):
        self.assertTrue(self.app.catalog_action({"action": "load", "name": "PLATE.ngc"})["ok"])
        self.assertEqual(self.app.part_dict()["small"], self.app.small.asked("PLATE.ngc")["v"])

    def test_one_of_an_older_part_is_never_shown(self):
        v = self.app.small.asked("PLATE.ngc")["v"]
        self.put()
        marks = {v}
        for more in ({"script": "part = Box(1, 1, 2)"}, {"script": "part = Box(1, 1, 1)", "setup": "bottom"}, {"script": "part = Box(1, 1, 1)", "part_step": {"name": "a.step", "mark": "12"}},
                     {"script": "part = Box(1, 1, 1)", "part_cam": {"nest": {"places": [1]}}}):
            self.part(**more)
            now = self.app.small.asked("PLATE.ngc")
            self.assertEqual((self.listed(), now["there"], now["draw"]), ("", False, True), more)
            self.assertFalse(self.put(v=v)["ok"])               # one that was still drawn for the part before
            marks.add(now["v"])
        self.assertEqual(len(marks), 5)
        self.app.small.made(self.programs / "PLATE.ngc")        # made anew: it goes
        self.assertFalse(self.file.exists())
        self.part("part = Box(1, 1, 1)", part_cam={"material": "steel"}, material="steel")
        self.assertEqual(self.app.small.asked("PLATE.ngc")["v"], v)          # what does not change its shape does not ask for a new one

    def test_without_a_part_it_is_of_the_cut_block(self):
        (self.programs / "PLATE.cad.json").unlink()
        said = self.app.small.asked("PLATE.ngc")
        self.assertEqual((said["of"], said["draw"]), ("cut", True))
        self.assertTrue(self.put()["ok"])
        self.assertEqual(self.listed(), said["v"])
        (self.programs / "PLATE.ngc").write_text(CUT.replace("X2", "X3"), encoding="utf-8")
        self.assertEqual(self.listed(), "")
        # one with changes that are in no file: what is seen is not what the file cuts
        self.assertTrue(self.app.catalog_action({"action": "load", "name": "PLATE.ngc"})["ok"])
        with unittest.mock.patch.object(self.app, "_unsaved_edit", return_value="changed"):
            self.assertFalse(self.app.small.asked("PLATE.ngc")["draw"])
            self.assertFalse(self.put()["ok"])
        self.assertTrue(self.put()["ok"])

    def test_what_is_taken(self):
        text = sp._chunk(b"tEXt", b"a\0b")
        for bad in (b"", b"\xff\xd8\xff" + bytes(50), drawn(wide=117), drawn(high=2000), drawn(more=text), drawn() + b"behind", drawn()[:-3], drawn(9), drawn()[:60] + b"x" + drawn()[61:], drawn() + bytes(sp.MOST), drawn(colours=300)):
            self.assertFalse(self.put(bad)["ok"], bad[:80])
        for bad in ({"data": 5}, {"data": None}, {"data": "no base64!"}, {"v": None}, {"v": 7}):
            self.assertFalse(self.app.catalog_action({"action": "small", "name": "PLATE.ngc", "v": self.app.small.asked("PLATE.ngc")["v"], "data": b64(drawn()), **bad})["ok"], bad)
        for name in ("../PLATE.ngc", "OTHER.ngc", "PLATE.cad.json", ""):
            self.assertFalse(self.put(name=name)["ok"], name)
        self.assertFalse(self.file.exists())

    def test_it_goes_with_the_program(self):
        self.put()
        self.assertEqual([f["name"] for f in self.app.catalog_pack("PLATE.ngc")["file"]["files"]], ["PLATE.ngc", "PLATE.cad.json"])
        self.assertTrue(self.app.catalog_action({"action": "delete", "name": "PLATE.ngc"})["ok"])
        self.assertFalse(self.file.exists())
        self.assertTrue((self.programs / ".deleted" / self.file.name).is_file())

    def test_a_file_that_makes_no_sense(self):
        for body in (b"", b"x" * 40, drawn()):
            self.file.write_bytes(body)
            self.assertEqual((self.listed(), self.app.small.asked("PLATE.ngc")["draw"]), ("", True))

    def test_over_the_net(self):
        class Asked(server.make_handler(self.app)):
            def __init__(self, path):  # noqa: D107 (no connection)
                self.path, self.headers, self.got = path, {}, None

            def _send(self, code, ctype, body, keep="no-store", **more):
                self.got = (code, ctype, body, keep)

            def _json(self, obj, code=200, short=False):
                self.got = (code, "json", obj, "")
        v = self.put()["v"]

        def get(q):
            h = Asked("/api/catalog/small?" + q)
            with unittest.mock.patch.object(login.Gate, "admit", create=True, return_value=True):
                h.do_GET()
            return h.got
        code, kind, body, keep = get(f"name=PLATE.ngc&v={v}")
        self.assertEqual((code, kind, sp.mark_in(body)), (200, "image/png", v))
        self.assertIn("immutable", keep)
        self.assertEqual(get("name=PLATE.ngc&v=0")[0], 404)
        self.assertEqual(get("name=PLATE.ngc")[2]["v"], v)

    def test_who_only_looks_sees_them_and_writes_none(self):
        self.assertEqual((login.need("GET", "/api/catalog/small"), login.need("POST", "/api/catalog")), (login.LOOK, login.RUN))


class Examples(unittest.TestCase):
    def test_each_example_has_one_for_its_part_as_it_is(self):
        # (after a change: ~/build123d-venv/bin/python examples/example_pictures.py)
        r = subprocess.run([sys.executable, str(folders.REPO / "examples/example_pictures.py"), "--check"], capture_output=True, text=True, check=False)
        self.assertEqual((r.returncode, r.stdout.strip()), (0, "all there"), r.stderr[-500:])
        self.assertLess(sp.EXAMPLES.stat().st_size, 150_000)
        for mark, data in json.loads(sp.EXAMPLES.read_text(encoding="utf-8")).items():
            self.assertTrue(sp.clean(base64.b64decode(data), mark))

    def test_a_program_with_the_part_of_an_example_has_it_too(self):
        app = server.WebConsole(make_backend(demo=True))
        self.addCleanup(app.stop)
        mark = app.small.listed(app._catalog_path("heat_sink.dp") or app._catalog_path("heat_sink.ngc"))
        self.assertIn(mark, app.small.examples())


if __name__ == "__main__":
    unittest.main()
