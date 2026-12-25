# Two blind threads near the bottom: one drill's point just comes out underneath, the other's stays in.
from build123d import *
from mill import *

units("inch")
part = Box(3, 2, 0.5, align=(Align.MIN, Align.MIN, Align.MAX))
part -= tapped_hole("10-32", at=(1, 1), depth=0.375)
part -= tapped_hole("10-32", at=(2, 1), depth=0.25)
setup("top", origin="corner")
