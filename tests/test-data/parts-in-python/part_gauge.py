# A plate with plain holes of six sizes right through, one of them twice, and one tapped: a drill for each, or one end mill for all?
from build123d import *
from mill import *

units("inch")
part = Box(4.5, 1.5, 0.1875, align=(Align.MIN, Align.MIN, Align.MAX))
for i, d in enumerate((0.1875, 0.25, 0.3125, 0.375, 0.4375, 0.5)):
    part -= Pos(0.4 + 0.65 * i, 1, 0) * Cylinder(d / 2, 1)
part -= Pos(0.4, 0.4, 0) * Cylinder(0.125, 1)
part -= Pos(2.5, 0.4, 0) * Cylinder(0.1005, 1)
thread_holes("1/4-20", 0.201)
setup("top", origin="corner")
vise(jaws="Y", grip=0.1)
