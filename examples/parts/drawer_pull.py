# Drawer pull with a bowed grip: rounded along its edges, two M4 threads in its feet.
# block: 4 1 8 aluminum
# sides
# gcode
from build123d import *
from mill import *

units("mm")

# Pull
holes = 96              # Threads, apart
high = 32               # Height
thick = 12              # Width of the grip
round_edge = 2          # Edges, radius

# Grip
leg = 14                # Feet, length
bow = 12                # Bow of the grip
grip = 10               # Grip, height in the middle

# Inside corners
inner = 8               # Radius

half, side = (holes + leg) / 2, high - bow
outer = Polyline((-half, side), (-half, 0), (half, 0), (half, side)) + ThreePointArc((half, side), (0, high), (-half, side))
under = holes / 2 - leg / 2
low = side - grip + 2
hollow = Polyline((-under, low), (-under, -1), (under, -1), (under, low)) + ThreePointArc((under, low), (0, high - grip), (-under, low))
shape = make_face(outer)
shape = fillet(shape.vertices().group_by(Axis.Y)[-1], inner + 2)
room = make_face(hollow)
room = fillet(room.vertices().group_by(Axis.Y)[-1], inner)
part = extrude(shape - room, -thick)

# rounded on both sides, but not where the feet stand on the drawer
edges = [e for z in (0, -1) for e in part.edges().group_by(Axis.Z)[z] if e.center().Y > 0.01]
part = fillet(edges, round_edge)

part -= tapped_hole("M4", at=[(-holes / 2, 0, -thick / 2), (holes / 2, 0, -thick / 2)], depth=9, drill_depth=12, face="-Y", method="machine_tap")

setup("top", origin="center")
vise(jaws="Y", grip=6.35)
