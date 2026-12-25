"""Writes tests/test-data/shops.json: the shops that test_part_levels.mjs plans for. Two short lists over one long list of tools.
    python3 tests/test-data/shops.py TOOLS.json > tests/test-data/shops.json        (TOOLS.json: [{tool, diameter, comment}, ...], in inches)"""
import json, re, sys

HERE = [7, 5, 3, 1, 212, 223, 24, 315, 319, 323, 312, 244]          # a job shop's usual dozen, changed by hand
CHANGER = [7, 5, 3, 1, 2, 11, 212, 223, 24, 23, 315, 319, 323, 331, 311, 307, 244, 30, 26, 27, 29]
RESERVE = [4, 9, 15, 6, 101, 103, 105, 107, 108, 111, 117, 145, 147, 149, 151, 163, 166, 31, 167, 168, 194, 196, 198, 199, 211, 213, 214, 221, 222, 22, 241, 242,
           243, 245, 246, 28, 257, 260, 303, 305, 309, 313, 317, 321, 327, 335, 339, 347, 25, 467, 463, 471, 475, 479, 487, 32, 514, 516, 517, 519]
tools = [[t["tool"], t["diameter"], re.sub(r",? ?sim tool.*$", "", t["comment"])] for t in json.load(open(sys.argv[1]))]
known = {t[0] for t in tools}
assert known >= {*HERE, *CHANGER, *RESERVE} and len(HERE) == 12 and len(CHANGER) == 21 and len(RESERVE) == 60
rows = ",\n  ".join(json.dumps(t) for t in tools)
print('{"shops": ' + json.dumps({"by hand": {"here": HERE, "machine": {"change": 2}}, "changer": {"here": CHANGER, "reserve": RESERVE, "machine": {"change": 0.2, "places": 21}}, "none": {}}) + ',\n "tools": [\n  ' + rows + "\n]}")
