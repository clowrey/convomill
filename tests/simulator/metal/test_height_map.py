#!/usr/bin/env python3
"""The map of heights that COMPARE and the card's "too deep" are read from (simulator/metal/stock_hd.js), drawn with the page's own shaders and no page: by
Mesa, in memory. A rounded edge that is cut right is right, and one that is really cut 0.007 in too deep, or 0.007 to a side where the round is
steep, is found. Skipped without node or without Mesa's EGL and GLES."""
from __future__ import annotations

import ctypes as c
import json
import os
import subprocess
import tempfile
import unittest
from array import array
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
from test_make_examples import NODE

PLATE = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]


class Screen:
    """as much of OpenGL as the map takes"""

    def __init__(self) -> None:
        os.environ.setdefault("LIBGL_ALWAYS_SOFTWARE", "1")
        egl, self.gl = c.CDLL("libEGL.so.1"), c.CDLL("libGLESv2.so.2")
        egl.eglGetPlatformDisplay.restype = egl.eglCreateContext.restype = c.c_void_p
        d = c.c_void_p(egl.eglGetPlatformDisplay(0x31DD, None, None))          # (no window anywhere)
        if not d or not egl.eglInitialize(d, None, None):
            raise OSError("no display in memory")
        egl.eglBindAPI(0x30A0)
        cfg, n = c.c_void_p(), c.c_int()
        egl.eglChooseConfig(d, (c.c_int * 3)(0x3040, 0x40, 0x3038), c.byref(cfg), 1, c.byref(n))
        ctx = c.c_void_p(egl.eglCreateContext(d, cfg, None, (c.c_int * 3)(0x3098, 3, 0x3038)))
        if not ctx or not egl.eglMakeCurrent(d, None, None, ctx):
            raise OSError("no OpenGL ES 3")
        self.gl.glClearDepthf.argtypes = [c.c_float]

    def one(self, make) -> int:
        v = c.c_uint()
        make(1, c.byref(v))
        return v.value

    def program(self, *texts: str) -> int:
        gl, p, ok, log = self.gl, self.gl.glCreateProgram(), c.c_int(), c.create_string_buffer(2000)
        for kind, text in zip((0x8B31, 0x8B30), texts):
            s, t = gl.glCreateShader(kind), c.c_char_p(text.encode())
            gl.glShaderSource(s, 1, c.byref(t), None)
            gl.glCompileShader(s)
            gl.glGetShaderiv(s, 0x8B81, c.byref(ok))
            if not ok.value:
                gl.glGetShaderInfoLog(s, 2000, None, log)
                raise AssertionError(log.value.decode())
            gl.glAttachShader(p, s)
        gl.glLinkProgram(p)
        gl.glGetProgramiv(p, 0x8B82, c.byref(ok))
        if not ok.value:
            gl.glGetProgramInfoLog(p, 2000, None, log)
            raise AssertionError(log.value.decode())
        return p

    def target(self, n: int, kind: int, place: int) -> int:
        gl, t = self.gl, self.one(self.gl.glGenTextures)
        gl.glBindTexture(0x0DE1, t)
        gl.glTexStorage2D(0x0DE1, 1, kind, n, n)
        for k in (0x2801, 0x2800):
            gl.glTexParameteri(0x0DE1, k, 0x2600)
        gl.glFramebufferTexture2D(0x8D40, place, 0x0DE1, t, 0)
        return t

    def buffer(self, values: list[float]) -> int:
        b, a = self.one(self.gl.glGenBuffers), array("f", values)
        self.gl.glBindBuffer(0x8892, b)
        self.gl.glBufferData(0x8892, c.c_ssize_t(4 * len(a)), (c.c_float * len(a)).from_buffer(a), 0x88E4)
        return b

    def give(self, p: int, name: str, size: int, stride: int, off: int, each: int) -> None:
        at = self.gl.glGetAttribLocation(p, name.encode())
        if at >= 0:
            self.gl.glEnableVertexAttribArray(at)
            self.gl.glVertexAttribPointer(at, size, 0x1406, 0, stride, c.c_void_p(off))
            self.gl.glVertexAttribDivisor(at, each)

    def heights(self, q: dict, cut: dict) -> bytes:
        gl, n = self.gl, q["n"]
        gl.glBindFramebuffer(0x8D40, self.one(gl.glGenFramebuffers))
        depth = self.target(n, 0x8CAC, 0x8D00)
        self.target(n, 0x8058, 0x8CE0)
        gl.glViewport(0, 0, n, n)
        gl.glEnable(0x0B71)
        gl.glDepthFunc(0x0201)
        gl.glClearDepthf(1.0)
        gl.glClear(0x4100)
        gl.glBindVertexArray(self.one(gl.glGenVertexArrays))
        moves = self.buffer(cut["data"])
        for vs, fs, base, (first, many) in (("VS_CAP", "FS_TAG", q["cap"], (0, cut["count"])), ("VS_BAND", "FS_TAG", q["band"], (0, cut["count"])), ("VS_HOLLOW", "FS_HOLLOW", PLATE, cut["hollow"])):
            p = self.program(q["shaders"][vs], q["shaders"][fs])
            gl.glUseProgram(p)
            for name in ("lo", "span"):
                gl.glUniform3fv(gl.glGetUniformLocation(p, f"u{name.capitalize()}".encode()), 1, (c.c_float * 3)(*q[name]))
            self.buffer(base)
            self.give(p, "aBase", 3, 12, 0, 0)
            gl.glBindBuffer(0x8892, moves)
            for name, size, off in (("iA", 3, 0), ("iB", 3, 3), ("iTool", 4, 6), ("iTag", 1, 10), ("iArc", 3, 11)):
                self.give(p, name, size, 4 * q["piece"], 4 * (first * q["piece"] + off), 1)
            gl.glDrawArraysInstanced(4, 0, len(base) // 3, many)
        # read back as numbers
        gl.glBindFramebuffer(0x8D40, self.one(gl.glGenFramebuffers))
        self.target(n, 0x822E, 0x8CE0)
        gl.glDisable(0x0B71)
        p = self.program("#version 300 es\nin vec3 aBase; void main() { gl_Position = vec4(aBase, 1.0); }",
                         "#version 300 es\nprecision highp float; uniform highp sampler2D uDepth; uniform vec2 uZ; out float z;\nvoid main() { z = uZ.x + uZ.y * texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r; }")
        gl.glUseProgram(p)
        gl.glUniform2fv(gl.glGetUniformLocation(p, b"uZ"), 1, (c.c_float * 2)(q["lo"][2], q["span"][2]))
        gl.glBindTexture(0x0DE1, depth)
        gl.glBindVertexArray(self.one(gl.glGenVertexArrays))
        self.buffer(PLATE)
        self.give(p, "aBase", 3, 12, 0, 0)
        gl.glDrawArrays(4, 0, 6)
        out = (c.c_float * (4 * n * n))()
        gl.glReadPixels(0, 0, n, n, 0x1908, 0x1406, out)
        assert gl.glGetError() == 0
        return array("f", out[::4]).tobytes()


@unittest.skipUnless(Path(NODE).exists(), "no node here")
class HeightMap(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        try:
            screen = Screen()
        except (OSError, AttributeError) as e:
            raise unittest.SkipTest(f"no Mesa here: {e}") from e
        fixture = str(folders.REPO / "tests/helpers/height_map.mjs")
        q = json.loads(subprocess.run([NODE, fixture], capture_output=True, check=True).stdout)
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "maps"
            f.write_bytes(b"".join(screen.heights(q, cut) for cut in q["cuts"]))
            cls.found = json.loads(subprocess.run([NODE, fixture, str(f)], capture_output=True, check=True).stdout)

    def test_a_rounded_edge_that_is_right_is_right(self) -> None:
        self.assertEqual((self.found["right"]["gouge"], self.found["right"]["left"]), (0, 0))

    def test_one_that_is_cut_into_is_found(self) -> None:
        for name in ("aside", "low", "near"):
            self.assertGreater(self.found[name]["gouge"], 0.005, name)
        # to a side: on that side, and where the round is steep
        x, y = self.found["aside"]["at"]
        self.assertLess(x, -0.8)
        self.assertGreater((x * x + y * y) ** 0.5, 0.97)

    def test_on_a_slope_and_down_a_helix(self) -> None:
        self.assertLess(abs(self.found["slope"]["off"]), 0.003)


if __name__ == "__main__":
    unittest.main()
