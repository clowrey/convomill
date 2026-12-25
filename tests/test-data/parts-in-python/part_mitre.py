# a plate with sharp corners and its top edge rounded all the way round: the four rounds meet in mitres
from build123d import *
from mill import *
part = Box(80, 50, 20, align=(Align.MIN, Align.MIN, Align.MAX))
part = fillet(part.faces().sort_by(Axis.Z)[-1].outer_wire().edges(), 4)
setup("top", "+Z", origin="corner")
