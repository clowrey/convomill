# Pump cover: O-ring groove round a shallow chamber, and screw holes on a circle.
# block: 0.15 0.05 0.3 aluminum
# sides
# gcode
from build123d import *
from mill import *

units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)

# Cover
across = 4.5            # Diameter
thick = 0.5             # Thickness

# Chamber
chamber = 2             # Diameter
chamber_deep = 0.25     # Depth

# O-ring
ring = 2.75             # Groove, middle diameter
ring_wide = 0.1875      # Groove, width
ring_deep = 0.1         # Groove, depth

# Screws
screws = 8              # How many
circle = 3.8            # Circle, diameter
screw = 0.201           # Holes

part = Cylinder(across / 2, thick, align=TOP)
part -= Cylinder(chamber / 2, chamber_deep, align=TOP)
part -= Cylinder((ring + ring_wide) / 2, ring_deep, align=TOP) - Cylinder((ring - ring_wide) / 2, ring_deep, align=TOP)
part -= PolarLocations(circle / 2, int(screws)) * Cylinder(screw / 2, thick, align=TOP)

setup("top", origin="center")
vise(jaws="Y", grip=0.25)
