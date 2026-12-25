# a plate with one bore that is held, where the pretend block of tests/linuxcnc/probe_part.comp has its hole: part_tight_bore.json is mill.collect() of it (tests/linuxcnc/tight_check.py)
from build123d import *
from mill import *
units("inch")
part = Pos(1.5, 1, -0.25) * Box(3, 2, 0.5) - Pos(2.2, 1, -0.25) * Cylinder(0.375, 0.5)
hold_size("hole", 0.75, "H7")
