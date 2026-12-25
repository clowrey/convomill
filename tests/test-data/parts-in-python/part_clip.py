# part_clip: a 6202 bearing's seat (35 x 11 mm) with a groove for a circlip over it, in a plate of 60 x 60 x 22. The part of test_bore_groove.mjs: `mill.collect()` of it, edges left out
from build123d import *
from mill import *

units("mm")
part = extrude(Rectangle(60, 60, align=Align.MIN), -22)
part -= Pos(30, 30) * extrude(Circle(35 / 2), -15.67)
part -= Pos(30, 30) * extrude(Circle(30.8 / 2), -22)
part -= circlip_groove(35, 37.125, 1.67, at=(30, 30, -3))
hold_size("hole", 35, "H7")
setup("top", origin="corner")
