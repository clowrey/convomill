#!/usr/bin/env python3
"""The 3D view shows what a T-slot, dovetail or key seat cutter takes away under the metal (simulator/metal/stock_hd.js, HEADS): drawn with the page's own ray tracer and
no page, by Mesa, in memory, and every ray held against the cutter's formula (tests/helpers/under_metal.mjs). Skipped without node or without Mesa's EGL and GLES."""
from __future__ import annotations

import ctypes as c
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
from test_height_map import PLATE, Screen
from test_make_examples import NODE

KINDS = {"float": (0x8814, 0x1908, 0x1406), "uint4": (0x8D70, 0x8D99, 0x1405), "uint2": (0x823C, 0x8228, 0x1405)}


def draw(screen: Screen, folder: Path) -> None:
    gl, q, data = screen.gl, json.loads((folder / "scenes.json").read_text()), (folder / "data.bin").read_bytes()
    n, out = q["n"], []
    programs = {k: screen.program(v["vs"], v["fs"]) for k, v in q["shaders"].items()}
    gl.glClearDepthf(1.0)
    show = screen.program("#version 300 es\nin vec3 aBase; void main() { gl_Position = vec4(aBase, 1.0); }",
                          "#version 300 es\nprecision highp float; uniform highp sampler2D uDepth, uCol; out vec4 o;\nvoid main() { ivec2 p = ivec2(gl_FragCoord.xy); o = vec4(texelFetch(uDepth, p, 0).r, texelFetch(uCol, p, 0).rgb); }")
    for s in q["scenes"]:
        p = programs[s["kind"]]
        at = lambda name: gl.glGetUniformLocation(p, name.encode())
        gl.glBindFramebuffer(0x8D40, screen.one(gl.glGenFramebuffers))
        depth, colour = screen.target(n, 0x8CAC, 0x8D00), screen.target(n, 0x8058, 0x8CE0)
        gl.glViewport(0, 0, n, n)
        gl.glEnable(0x0B71)
        gl.glDepthFunc(0x0203)
        gl.glClear(0x4100)
        gl.glUseProgram(p)
        for unit, name in enumerate(("uPieces", "uBins", "uList", "uFinish", "uPieces2", "uBins2", "uList2")):
            gl.glUniform1i(at(name), unit)
            gl.glActiveTexture(0x84C0 + unit)
            t = s["textures"].get(name)
            gl.glBindTexture(0x0DE1, screen.one(gl.glGenTextures) if t else 0)
            if t:
                inside, fmt, kind = KINDS[t["kind"]]
                gl.glTexImage2D(0x0DE1, 0, inside, t["w"], t["h"], 0, fmt, kind, data[t["from"]:t["from"] + t["size"]])
                for k in (0x2801, 0x2800):
                    gl.glTexParameteri(0x0DE1, k, 0x2600)
        for name, (kind, v) in s["values"].items():
            whole = kind[1] == "i"
            a = ((c.c_int if whole else c.c_float) * len(v))(*v)
            if kind[0] == "m":
                k = int(kind[1])
                getattr(gl, f"glUniformMatrix{k}fv")(at(name), len(v) // (k * k), 0, a)
            else:
                getattr(gl, f"glUniform{kind}v")(at(name), len(v) // int(kind[0]), a)
        gl.glBindVertexArray(screen.one(gl.glGenVertexArrays))
        screen.buffer([v for i, v in enumerate(PLATE) if i % 3 < 2])
        screen.give(p, "aP", 2, 8, 0, 0)
        gl.glDrawArrays(4, 0, 6)
        # read back as numbers: how far, and which colour
        gl.glBindFramebuffer(0x8D40, screen.one(gl.glGenFramebuffers))
        screen.target(n, 0x8814, 0x8CE0)
        gl.glDisable(0x0B71)
        gl.glUseProgram(show)
        for unit, (name, t) in enumerate((("uDepth", depth), ("uCol", colour))):
            gl.glUniform1i(gl.glGetUniformLocation(show, name.encode()), unit)
            gl.glActiveTexture(0x84C0 + unit)
            gl.glBindTexture(0x0DE1, t)
        gl.glBindVertexArray(screen.one(gl.glGenVertexArrays))
        screen.buffer(PLATE)
        screen.give(show, "aBase", 3, 12, 0, 0)
        gl.glDrawArrays(4, 0, 6)
        got = (c.c_float * (4 * n * n))()
        gl.glReadPixels(0, 0, n, n, 0x1908, 0x1406, got)
        assert gl.glGetError() == 0, s["name"]
        gl.glActiveTexture(0x84C0)
        out.append(bytes(got))
    (folder / "drawn.bin").write_bytes(b"".join(out))


@unittest.skipUnless(Path(NODE).exists(), "no node here")
class UnderMetal(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        try:
            screen = Screen()
        except (OSError, AttributeError) as e:
            raise unittest.SkipTest(f"no Mesa here: {e}") from e
        fixture = str(folders.REPO / "tests/helpers/under_metal.mjs")
        with tempfile.TemporaryDirectory() as d:
            subprocess.run([NODE, fixture, d], check=True)
            draw(screen, Path(d))
            cls.found = json.loads(subprocess.run([NODE, fixture, d, "judge"], capture_output=True, check=True).stdout)

    def test_every_ray_ends_where_the_cutters_leave_metal(self) -> None:
        # (a few run along an edge, where the formula looks only every 0.004 in)
        for name, views in self.found.items():
            for view, r in views.items():
                self.assertGreater(r["rays"], 100, (name, view))
                self.assertLess(r["wrong"], 0.02 * r["rays"], (name, view, r))

    def test_after_a_turn_with_every_kind_that_the_page_draws_it_with(self) -> None:
        # (which those are the page's own code says: kindsFor() in simulator/metal/stock_hd.js)
        for name in ("turned", "now", "both", "third", "plain", "plain, drawn by 'heads before'", "alone", "alone, drawn by 'heads before'", "tee, drawn by 'heads before'", "turnedMarks"):
            self.assertIn(name, self.found)
        # turned over, the T lies the other way up: over its floor at half height the metal stands, under it the head has been
        for name in ("turned", "turnedMarks", "both", "third"):
            at = self.found[name]["side"]["at"]
            self.assertEqual((at["over"], at["below"]), (-1, None), name)
        self.assertEqual(self.found["plain"]["side"]["at"]["below"], None)

    def test_through_the_open_end_a_t_is_seen(self) -> None:
        at = self.found["tee"]["side"]["at"]
        self.assertEqual((at["under"], at["mouth"]), (None, None))              # nothing in the way, from end to end
        self.assertEqual((at["over"], at["below"]), (-1, -1))                     # the ledge over the head stands, and what is under its floor
        self.assertEqual(self.found["marks"]["side"]["at"], at)
        for name in ("tee", "marks"):
            for view, r in self.found[name].items():
                self.assertEqual(r["red"], 0, (name, view))                      # on its way out at rapid it touches nothing

    def test_a_head_that_is_not_there_yet_has_not_cut(self) -> None:
        self.assertEqual(self.found["before"]["side"]["at"]["under"], -1)
        # halfway: as far as the front of its head, half its width before its middle at 0
        self.assertAlmostEqual(self.found["half"]["side"]["at"]["under"], (0.45 ** 2 - 0.36 ** 2) ** 0.5, delta=0.03)
        self.assertEqual(self.found["half"]["side"]["at"]["over"], -1)

    def test_a_dovetail_is_wide_at_its_foot_only(self) -> None:
        at = self.found["dovetail"]["side"]["at"]
        self.assertEqual((at["foot"], at["mouth"], at["up"], at["below"]), (None, None, -1, -1))


if __name__ == "__main__":
    unittest.main()
