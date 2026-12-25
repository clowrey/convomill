# a cone on a plate, its foot a sharp corner, and a slope down between two walls: for what a round-cornered end mill and a small ball do there
from build123d import *
from mill import *
units("inch")
part = Box(4, 2.4, 0.6, align=(Align.CENTER, Align.CENTER, Align.MAX))
part -= Pos(-0.7, 0, 0) * Box(2.6, 2.4, 0.3, align=(Align.CENTER, Align.CENTER, Align.MAX))
part += Pos(-0.7, 0, -0.3) * Cone(0.75, 0.45, 0.3, align=(Align.CENTER, Align.CENTER, Align.MIN))
wedge = Polyline((1, 0), (1.6, 0), (1.6, -0.3), (1, 0))
part -= extrude(Plane.XZ * make_face(wedge), 0.2, both=True)
setup("top", "+Z")
