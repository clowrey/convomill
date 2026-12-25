# curved faces: a rounded top edge, a pocket with a fillet round its floor, a groove as round as a 1/4 ball, a slope
from build123d import *
from mill import *
units("inch")
part = Box(4, 2, 0.6, align=(Align.CENTER, Align.CENTER, Align.MAX))
part = fillet(part.edges().filter_by(Axis.Z), 0.375)
part = fillet(part.edges().group_by(Axis.Z)[-1], 0.125)
pocket = Pos(-0.8, 0, 0) * Box(1.4, 1, 0.35, align=(Align.CENTER, Align.CENTER, Align.MAX))
pocket = fillet(pocket.edges().filter_by(Axis.Z), 0.25)
part -= fillet(pocket.edges().group_by(Axis.Z)[0], 0.125)
part -= Pos(0.4, 0, 0) * Rot(90, 0, 0) * Cylinder(0.125, 1.2)
wedge = Polyline((0.8, 0), (1.5, 0), (1.5, -0.25), (0.8, 0))
part -= extrude(Plane.XZ * make_face(wedge), 0.5, both=True)
setup("top", "+Z")
