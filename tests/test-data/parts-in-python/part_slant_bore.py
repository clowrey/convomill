from build123d import *
from mill import *
units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
part = Box(2.2, 1.75, 1, align=(Align.CENTER, Align.MIN, Align.MAX))
part -= Plane((0, 1.15, 0), x_dir=(0, 1, 0), z_dir=(1, 0, 0)) * extrude(Polygon((-0.5, 0), (0.5, 0), (0, -0.5), align=None), 3, both=True)      # a V along it
part -= Pos(0, 0.937) * Cylinder(0.2656, 1, align=TOP)
part -= Pos(0, 0.937) * Cylinder(0.4063, 0.54, align=TOP)                          # the room for a screw's head: the V goes through its wall, so the wall's top slants
part = Pos(0, -0.875) * part
break_edges(0.015)
setup(name="top", origin="center")
