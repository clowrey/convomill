# Round flange with a raised hub, a bore through it and a ring of screw holes.
# block: 0.15 0.05 0.3 aluminum
# sides
from build123d import *
from mill import *

units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)

# Flange
flange = 4              # Diameter
flange_high = 0.375     # Thickness

# Hub
hub = 2                 # Diameter
hub_high = 0.5          # Height over the flange
bore = 1                # Bore, diameter

# Screws
screws = 6              # How many
circle = 3              # Circle, diameter
screw = 0.266           # Holes

part = Pos(0, 0, -hub_high) * Cylinder(flange / 2, flange_high, align=TOP)
part += Cylinder(hub / 2, hub_high, align=TOP)
part -= Cylinder(bore / 2, 5, align=TOP)
part -= Pos(0, 0, -hub_high) * PolarLocations(circle / 2, int(screws)) * Cylinder(screw / 2, 1, align=TOP)

setup("top", origin="center")
vise(jaws="Y", grip=0.25)
