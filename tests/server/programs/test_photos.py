"""Photos of the clamped part (photos.py): what is cut out of a picture, the limits, the file beside the program, who may; and the address of the big view for a phone (phone_address.py)."""
from __future__ import annotations

import base64
import io
import json
import os
import sys
import tempfile
import unittest
import unittest.mock
from pathlib import Path

os.environ.setdefault("CONVOMILL_VOICE_CONFIG_DIR", tempfile.mkdtemp(prefix="dpweb-test-ai-"))

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)

import server  # noqa: E402  (it puts the folders on the path that photos.py needs)
import login  # noqa: E402
import phone_address  # noqa: E402
import photos  # noqa: E402
from lcnc_backend import make_backend  # noqa: E402

# 16 x 8, grey, with nothing in it but the picture
SMALL = base64.b64decode("/9j/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==")


def part(kind: int, body: bytes) -> bytes:
    return bytes((0xFF, kind)) + (len(body) + 2).to_bytes(2, "big") + body


def sized(w: int, h: int) -> bytes:
    i = SMALL.index(b"\xff\xc0")
    return SMALL[:i + 5] + h.to_bytes(2, "big") + w.to_bytes(2, "big") + SMALL[i + 9:]


def b64(raw: bytes) -> str:
    return base64.b64encode(raw).decode("ascii")


class Clean(unittest.TestCase):
    def test_only_what_draws_the_picture_stays(self):
        self.assertEqual(photos.clean(SMALL), (SMALL, 1, 1))
        full = SMALL[:2] + part(0xE0, b"JFIF\0" + bytes(9)) + part(0xE1, b"Exif\0\0GPS 12 34 N, a phone") + part(0xE2, b"MPF\0") + part(0xED, b"Photoshop") + part(0xFE, b"somebody's name") + SMALL[2:] + b"a film behind the end"
        got = photos.clean(full)
        self.assertEqual(got, (SMALL, 1, 1))
        i = SMALL.index(b"\xff\xda")            # and between two passes of a picture that comes in several
        twice = SMALL[:-2] + part(0xFE, b"hidden") + part(0xE1, b"GPS") + SMALL[i:]
        self.assertEqual(photos.clean(twice)[0], SMALL[:-2] + SMALL[i:])

    def test_a_real_picture_is_the_same_picture(self):
        try:
            from PIL import Image
        except ImportError:
            self.skipTest("needs PIL")
        im = Image.effect_noise((64, 48), 90).convert("RGB")
        exif = Image.Exif()
        exif[0x010F] = "SOMEPHONE"
        for more in ({}, {"progressive": True}, {"restart_marker_blocks": 2}):
            with self.subTest(more), io.BytesIO() as out:
                im.save(out, "JPEG", exif=exif, comment=b"SOMEPLACE", **more)
                body, w, h = photos.clean(out.getvalue())
                self.assertEqual((w, h), (64, 48))
                self.assertIn(b"SOMEPHONE", out.getvalue())
                self.assertFalse(b"SOMEPHONE" in body or b"SOMEPLACE" in body or b"Exif" in body)
                self.assertEqual(Image.open(io.BytesIO(body)).tobytes(), Image.open(io.BytesIO(out.getvalue())).tobytes())

    def test_what_is_none_is_refused(self):
        for raw in (b"", b"GIF89a", b"\xff\xd8", b"\xff\xd8\xff\xd9", SMALL[:-1], SMALL[:-2], SMALL[:60], b"\xff\xd8" + part(0xFE, b"x") + b"\xff\xd9", b"\xff\xd8\xff\xe1\x00\x01", b"<svg onload=1>"):
            with self.assertRaises(ValueError, msg=raw[:20]):
                photos.clean(raw)


class Kept(unittest.TestCase):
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
        (self.programs / "PLATE.ngc").write_text("G20\nT5 M6\n(FACE)\nG0 X0 Y0\nG1 Z-0.1 F20\nG1 X2\n(TURN THE PART OVER)\nM0\nT2 M6\nG1 X0\n(" + "X" * 300 + ")\nM1\nM30\n", encoding="utf-8")
        self.file = self.programs / "PLATE.photos.json"

    def add(self, n: int = 1, data: bytes = SMALL, **more) -> dict:
        return self.app.photos.action({"action": "add", "program": "PLATE.ngc", "holding": n, "when": "ready", "data": b64(data), **more})

    def test_kept_with_the_program_and_shown_again(self):
        self.assertEqual(self.app.photos.shown("PLATE.ngc"), {"ok": True, "program": "PLATE.ngc", "photos": []})
        r = self.add(2, when="turn")
        self.assertEqual((r["ok"], r["message"], [(q["id"], q["holding"], q["when"], q["same"], q["sheet"], q["w"]) for q in r["photos"]]), (True, "The photo is kept with the program", [(1, 2, "turn", True, False, 1)]))
        self.assertNotIn("data", r["photos"][0])
        self.assertEqual(server.WebConsole(self.be).photos.shown("PLATE.ngc", "1")["photo"]["data"], b64(SMALL))
        self.assertEqual(self.app.state_dict(self.be.poll())["photos_version"], 1)
        # the program was changed since
        (self.programs / "PLATE.ngc").write_text("G20\nT5 M6\nG1 X2 F20\nM30\n", encoding="utf-8")
        self.assertFalse(self.app.photos.shown("PLATE.ngc")["photos"][0]["same"])
        self.assertTrue(self.app.photos.action({"action": "sheet", "program": "PLATE.ngc", "id": 1, "on": True})["photos"][0]["sheet"])
        self.assertEqual(self.app.photos.action({"action": "drop", "program": "PLATE.ngc", "id": 1})["photos"], [])
        self.assertFalse(self.file.exists())
        self.assertFalse(self.app.photos.action({"action": "drop", "program": "PLATE.ngc", "id": 1})["ok"])

    def test_it_goes_with_the_program_when_that_is_deleted(self):
        self.add()
        self.assertTrue(self.app.catalog_action({"action": "delete", "name": "PLATE.ngc"})["ok"])
        self.assertFalse(self.file.exists())
        self.assertTrue((self.programs / ".deleted" / "PLATE.photos.json").is_file())

    def test_a_shared_program_has_none_in_it(self):
        self.add()
        self.assertEqual([f["name"] for f in self.app.catalog_pack("PLATE.ngc")["file"]["files"]], ["PLATE.ngc"])

    def test_the_limits(self):
        for bad in ({"holding": -1}, {"holding": True}, {"holding": 41}, {"holding": "1"}, {"when": "now"}, {"data": 5}, {"data": "no base64!"}, {"data": b64(b"text")}, {"data": b64(sized(1601, 10))}, {"data": b64(sized(0, 10))},
                    {"data": "A" * (photos.MOST_BYTES * 2)}, {"program": "../PLATE.ngc"}, {"program": "OTHER.ngc"}, {"program": None}):
            self.assertFalse(self.add(**{"n": 1, **bad} if "holding" not in bad else {"n": bad["holding"]})["ok"] if "data" not in bad else self.app.photos.action({"action": "add", "program": "PLATE.ngc", "holding": 1, "when": "ready", **bad})["ok"], bad)
        self.assertFalse(self.file.exists())
        self.assertTrue(self.add(data=sized(1600, 1200))["ok"])
        for i in range(photos.EACH - 1):
            self.assertNotIn("made room", self.add()["message"])
        r = self.add()
        self.assertIn("The oldest one made room", r["message"])
        self.assertEqual([q["id"] for q in r["photos"]], [5, 4, 3, 2])
        for n in range(2, 10):
            for _ in range(4):
                r = self.add(n)
        self.assertEqual(len(r["photos"]), photos.MOST)

    def test_a_file_that_makes_no_sense(self):
        for text in ("", "[]", '{"photos": 5}', '{"photos": [{"id": 1}, 7, {"id": "x"}]}', '{"photos": [{"id": 1, "holding": 1, "when": "ready", "at": 1, "w": 1, "h": 1, "data": 7}]}'):
            self.file.write_text(text, encoding="utf-8")
            self.assertEqual(self.app.photos.shown("PLATE.ngc")["photos"], [], text)
            self.assertEqual(self.app.photos.shown("PLATE.ngc", "1")["ok"], False)

    def test_the_program_says_where_it_waits(self):
        self.assertTrue(self.app.catalog_action({"action": "load", "name": "PLATE.ngc"})["ok"])
        self.assertEqual(self.app.program_dict()["stops"], [[8, "turn", False], [12, "stop", True]])

    def test_who_only_looks_sees_them_and_changes_nothing(self):
        self.assertEqual((login.need("GET", "/api/photos"), login.need("GET", "/run"), login.need("GET", "/api/run/address")), (login.LOOK,) * 3)
        self.assertEqual(login.need("POST", "/api/photos"), login.RUN)


class Address(unittest.TestCase):
    def test_where_a_phone_finds_it(self):
        at = lambda host, own="192.0.2.7": phone_address.addresses(host, 8090, own=lambda _far: own)  # noqa: E731
        self.assertEqual(at("0.0.0.0"), {"at": ["http://192.0.2.7:8090"], "can": ""})
        self.assertEqual(at("192.0.2.9")["at"], ["http://192.0.2.9:8090"])
        self.assertEqual(at("mill.example")["at"], ["http://mill.example:8090"])
        self.assertEqual(at("2001:db8::7")["at"], ["http://[2001:db8::7]:8090"])
        for here in (at("127.0.0.1"), at("localhost"), at("::1"), at("0.0.0.0", ""), at("0.0.0.0", "127.0.0.1")):
            self.assertEqual((here["at"], here["can"]), ([], phone_address.ONLY_HERE))
        with unittest.mock.patch.object(sys, "platform", "emscripten"):
            self.assertIn("in your browser", at("0.0.0.0")["can"])


if __name__ == "__main__":
    unittest.main()
