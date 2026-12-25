from build123d import *
from mill import *
units("inch")
part = Box(3, 3, 1, align=(Align.CENTER, Align.CENTER, Align.MAX))
bay = extrude(Polygon((-0.6, 1.8), (0.6, 1.8), (0, -0.2), align=None), 1, both=True)      # a bay that gets narrower towards its end, so that a thick cutter goes only some way in
part -= fillet(bay.edges().filter_by(Axis.Z).sort_by(Axis.Y)[0], 0.13)
setup(name="top", origin="center")
