# Intake flange for two oval ports: rounded entries, raised gasket faces, M8 studs.
# block: 3 1 8 aluminum
# sides
# gcode
from build123d import *
from mill import *

units("mm")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)

# Flange
length = 146            # Length
width = 72              # Width
thick = 14              # Thickness, over the gasket faces
corner = 11             # Corner radius

# Ports
apart = 74              # Apart
port_long = 42          # Length
port_wide = 30          # Width
blend = 4               # Radius of their entries

# Gasket faces
rim = 7                 # Width round a port
rim_high = 1            # Height

# Studs and bolts
stud_x = 27             # From the port's middle, along
row = 25                # From the middle, across
bolt = 8.5              # Bolt holes

part = extrude(RectangleRounded(length, width, corner), -thick)

# all round the gasket faces it is lower
low = Rectangle(length + 20, width + 20)
for x in (-apart / 2, apart / 2):
    low -= Pos(x, 0) * SlotOverall(port_long + 2 * rim, port_wide + 2 * rim)
part -= extrude(low, -rim_high)

# the ports, wider where the air goes in
for x in (-apart / 2, apart / 2):
    part -= Pos(x, 0, 0) * extrude(SlotOverall(port_long, port_wide), -thick)
part = fillet([e for e in part.edges().group_by(Axis.Z)[0] if abs(e.center().Y) < port_wide / 2 + 0.1 and abs(e.center().X) < apart / 2 + port_long / 2 + 0.1], blend)

# studs on one side of each port and on the other, bolts in between
studs = [(s * (apart / 2 + d * stud_x), d * row, -rim_high) for s in (-1, 1) for d in (-1, 1)]
part -= tapped_hole("M8", at=studs, method="machine_tap")
for x, y in [(-apart / 2 - stud_x, -row), (0, row), (apart / 2 + stud_x, -row)]:
    part -= Pos(x, y, 0) * Cylinder(bolt / 2, thick, align=TOP)

setup("top", origin="center")
vise(jaws="Y", grip=6.35)
