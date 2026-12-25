#!/usr/bin/env python3
"""python_tests.py - the Python tests, all of them in one go: python3 tests/python_tests.py [WORD ...]     (only the files with one of these words in their names, =test_x: just that one; -v: each test by its name)

They lie in the same folders as what they test. A single one runs by itself, too: python3 tests/server/test_login.py"""
import sys
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
words = [w for w in sys.argv[1:] if not w.startswith("-")]
files = [p for top in ("tests", "add-ons") for p in sorted((REPO / top).rglob("test_*.py")) if not words or any(p.stem == w[1:] if w.startswith("=") else w in p.stem for w in words)]
suite = unittest.defaultTestLoader.loadTestsFromNames([p.stem for p in files])
sys.exit(not unittest.TextTestRunner(verbosity=2 if "-v" in sys.argv else 1).run(suite).wasSuccessful())
