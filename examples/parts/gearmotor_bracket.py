# Bracket for a 37 mm gear motor, milled from a thick bar, with slots to tighten the belt.
# block: 0 1 0 aluminum
# sides
from build123d import *
from mill import *

units("mm")
LOW = (Align.CENTER, Align.MIN, Align.MIN)

# Bracket
length = 90             # Length
deep = 50               # Front to back
high = 56               # Height
foot = 10               # Foot, thickness
wall = 10               # Wall, thickness
corner = 12             # Its upper corners, radius

# Motor
motor = 37.4            # Recess, diameter
motor_up = 31           # Middle, over the bottom
circle = 31             # Screw circle
screw = 3.4             # Screw holes
boss = 13               # Hole for its shaft
offset_z = 7            # Shaft, below the middle

# Slots for M5 screws
slot = 5.5              # Width
travel = 16             # Travel of the belt

part = Box(length, deep, high, align=LOW)
part -= Box(length, deep - wall, high - foot, align=LOW).moved(Pos(0, 0, foot))
part = fillet(part.edges().filter_by(Axis.Y).group_by(Axis.Z)[-1], corner)

# all of the motor's holes are cut from behind
back = Pos(0, deep, motor_up) * Rot(90, 0, 0)
part -= back * Cylinder(motor / 2, 3, align=(Align.CENTER, Align.CENTER, Align.MIN))
part -= back * PolarLocations(circle / 2, 6) * Cylinder(screw / 2, wall, align=(Align.CENTER, Align.CENTER, Align.MIN))
part -= Pos(0, deep, motor_up - offset_z) * Rot(90, 0, 0) * Cylinder(boss / 2, wall, align=(Align.CENTER, Align.CENTER, Align.MIN))

front = (deep - wall) / 2
for x in (-length / 4 - 4, length / 4 + 4):
    for y in (front - 9, front + 9):
        part -= Pos(x, y, 0) * extrude(SlotOverall(slot + travel, slot), foot)

# it is made lying on its back, so that no cutter has to reach down beside the wall
part = Rot(-90, 0, 0) * part

break_edges(0.3)
setup("top", origin="corner")
