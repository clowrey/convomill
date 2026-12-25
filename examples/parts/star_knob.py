# Star knob: lobes round the rim, a rounded top edge, a counterbore and a hole for a 3/8 screw.
# block: 0.15 0.05 0.3 aluminum
# sides
# gcode
from build123d import *
from mill import *

units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)

# Knob
across = 3              # Across
high = 0.75             # Height
lobes = 6               # Lobes
hollow = 0.9            # Hollows between them, diameter
edge = 0.125            # Top edge radius

# Screw
hole = 0.391            # Hole
head = 0.75             # Head, diameter
head_deep = 0.35        # Head, depth

part = Cylinder(across / 2, high, align=TOP)
part -= PolarLocations(across / 2 + 0.12, int(lobes)) * Cylinder(hollow / 2, high, align=TOP)
part = fillet(part.edges().filter_by(Axis.Z), 0.2)
part = fillet(part.faces().sort_by(Axis.Z)[-1].outer_wire().edges(), edge)
part -= Cylinder(hole / 2, high, align=TOP)
part -= Cylinder(head / 2, head_deep, align=TOP)

setup("top", origin="center")
vise(jaws="Y", grip=0.25)
