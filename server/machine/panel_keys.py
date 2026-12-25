"""The operator keypad the console core reads: logical key name -> (row, bit) in the 8x8 key
matrix, the jog buttons' masks, and the override switches' ranges."""
from __future__ import annotations

KEYS = {
    'SOFT 1': (5, 7), 'SOFT 2': (0, 7), 'SOFT 3': (1, 7), 'SOFT 4': (2, 7),
    'SOFT 5': (3, 7), 'SOFT 6': (4, 7), 'SOFT 7': (3, 6),
    'SOFT LEFT': (5, 6), 'SOFT RIGHT': (4, 6),
    'NEXT EVENT': (0, 0), 'FAULT/STATUS': (2, 6), 'ISO ASSIST': (7, 6), 'RESET': (6, 6),
    'MODE SELECT': (4, 0), 'ENTER': (4, 2), 'CLEAR': (1, 1), 'EVENT TYPE': (3, 3),
    'INCR': (5, 2),
}
CHARACTER_KEYS = {
    '0': (6, 1), '1': (2, 2), '2': (5, 1), '3': (7, 0), '4': (1, 2), '5': (4, 1), '6': (6, 0), '7': (0, 2),
    '8': (3, 1), '9': (5, 0), 'A': (3, 4), 'B': (4, 3), 'C': (6, 2), 'D': (3, 5), 'E': (4, 4), 'F': (5, 3),
    'G': (7, 2), 'H': (4, 5), 'I': (5, 4), 'J': (6, 3), 'K': (0, 3), 'L': (5, 5), 'M': (6, 4), 'N': (2, 5),
    'O': (7, 3), 'P': (1, 3), 'Q': (6, 5), 'R': (7, 4), 'S': (0, 4), 'T': (2, 3), 'U': (7, 5), 'V': (0, 5),
    'W': (1, 4), 'X': (0, 6), 'Y': (1, 5), 'Z': (2, 4), '.': (3, 2), '-': (0, 1), 'SPACE': (5, 2),
}
KEYS.update(CHARACTER_KEYS)

# Jog buttons: X+ X- Y+ Y- Z+ Z- masks.
JOG = {'X+': 0x01, 'X-': 0x02, 'Y+': 0x04, 'Y-': 0x08, 'Z+': 0x10, 'Z-': 0x20}

# Override switch ranges in percent.
FEED_OVERRIDE_MAX = 150
SPINDLE_OVERRIDE_RANGE = (50, 120)


def spindle_percent(percent):
    """A spindle override clamped to the switch's range."""
    lo, hi = SPINDLE_OVERRIDE_RANGE
    return max(lo, min(hi, percent))


OVERRIDE_CLAMP = {'feed': lambda v: max(0, min(FEED_OVERRIDE_MAX, v)), 'spindle': spindle_percent}
