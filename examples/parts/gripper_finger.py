# Finger for a robot's gripper: a V across its tip, two steps, a slot and two counterbored holes, a key slot underneath.
# block: 0.125 0.05 0.25 aluminum
# sides
from build123d import *
from mill import *

units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
UP = (Align.CENTER, Align.CENTER, Align.MIN)

# Finger
length = 4.5            # Length
width = 1.25            # Width
height = 1              # Height at the tip

# Steps
tip = 1.25              # Tip, length
waist = 0.5             # Between tip and foot, height
foot = 1.625            # Foot, length
foot_high = 0.75        # Foot, height

# V for round parts
vee = 0.5               # V, width

# Screws
screw = 0.266           # Hole
head = 0.4375           # Head, diameter
head_deep = 0.25        # Head, depth
apart = 0.9             # Screws, apart

# Key slot underneath
key = 0.375             # Width
key_deep = 0.125        # Depth

blank = Box(length, width, height, align=(Align.MIN, Align.MIN, Align.MAX))
part = fillet(blank.edges().filter_by(Axis.Z), 0.1875)

# from the tip on the left: its pad, the waist, the foot
part -= Pos(tip, -1, -(height - waist)) * Box(length - tip - foot, width + 2, height, align=Align.MIN)
part -= Pos(length - foot, -1, -(height - foot_high)) * Box(foot + 1, width + 2, height, align=Align.MIN)

# a 90 degree V holds round parts, a slot through the waist lets the air line pass
part -= extrude(Plane.XZ * Pos(tip / 2, 0) * Polygon((-vee / 2, 0), (vee / 2, 0), (0, -vee / 2), align=None), width, both=True)
middle = (tip + length - foot) / 2
part -= Pos(middle, width / 2, 0) * extrude(SlotOverall(length - tip - foot - 0.5, 0.375), -height)

# two 1/4 cap screws in the foot, and a key slot under it that takes the load
for x in (length - foot / 2 - apart / 2, length - foot / 2 + apart / 2):
    part -= Pos(x, width / 2, 0) * Cylinder(screw / 2, height, align=TOP)
    part -= Pos(x, width / 2, -(height - foot_high)) * Cylinder(head / 2, head_deep, align=TOP)
part -= Pos(length - foot / 2 - key / 2, -1, -height) * Box(key, width + 2, key_deep, align=Align.MIN)

setup("top", origin="corner")
