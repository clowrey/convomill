# Built on the page from a few numbers
# form oo5qll: {"units":"inch","from":"corner","plate":{"form":"rect","w":"5","h":"4","r":"0.375","t":"0.5"},"shapes":[{"kind":"hole","lay":"corners","ix":"0.5","iy":"0.5","type":"cbore","screw":"1/4","hole":"0.266","head":"0.4375","sink":"0.26","deep":"through"},{"kind":"pocket","form":"round","dia":"2.25","x":"2.5","y":"2.1","deep":"depth","depth":"0.25"},{"kind":"hole","lay":"one","x":"2.5","y":"2.1","type":"drill","dia":"1.25","deep":"through"},{"kind":"hole","lay":"circle","n":"6","circle":"2.75","first":"0","x":"2.5","y":"2.1","type":"thread","thread":"#10-32","deep":"through"},{"kind":"slot","w":"1.5","h":"0.25","x":"2.5","y":"3.7","deep":"through"},{"kind":"text","text":"MOTOR ADAPTER","height":"0.16","x":"2.5","y":"0.32","depth":"0.006"}]}
from build123d import *
from mill import *
from math import cos, radians, sin

units("inch")

# Plate
length = 5              # Length, in X
width = 4               # Width, in Y
corner = 0.375          # Corner radius
thickness = 0.5         # Thickness

# 4 holes for a 1/4 screw, counterbored
hole_1_inset_x = 0.5    # In from left and right
hole_1_inset_y = 0.5    # In from front and back
hole_1_diameter = 0.266 # Hole, diameter
hole_1_head = 0.4375    # Head, diameter
hole_1_head_depth = 0.26 # Head, depth

# Pocket ⌀2.25
pocket_diameter = 2.25  # Diameter
pocket_x = 2.5          # Middle, X
pocket_y = 2.1          # Middle, Y
pocket_depth = 0.25     # Depth

# Hole ⌀1.25
hole_2_x = 2.5          # X
hole_2_y = 2.1          # Y
hole_2_diameter = 1.25  # Diameter

# 6 holes #10-32
hole_3_count = 6        # How many
hole_3_circle = 2.75    # Circle, diameter
hole_3_x = 2.5          # Middle, X
hole_3_y = 2.1          # Middle, Y

# Slot 1.5 × 0.25
slot_length = 1.5       # Length, overall
slot_width = 0.25       # Width
slot_x = 2.5            # Middle, X
slot_y = 3.7            # Middle, Y

# Text “MOTOR ADAPTER”
text_height = 0.16      # Height of the letters
text_x = 2.5            # Middle, X
text_y = 0.32           # Middle, Y
text_depth = 0.006      # Depth

# X0 Y0 is the plate's left front corner, Z0 its top
hole_1_at = [(hole_1_inset_x, hole_1_inset_y), (length - hole_1_inset_x, hole_1_inset_y), (length - hole_1_inset_x, width - hole_1_inset_y), (hole_1_inset_x, width - hole_1_inset_y)]
hole_2_at = [(hole_2_x, hole_2_y)]
hole_3_at = [(hole_3_x + hole_3_circle / 2 * cos(radians(a)), hole_3_y + hole_3_circle / 2 * sin(radians(a))) for a in [i * 360 / hole_3_count for i in range(hole_3_count)]]

part = extrude(RectangleRounded(length, width, corner, align=Align.MIN), -thickness)
part -= [Pos(x, y) * extrude(Circle(hole_1_head / 2), -hole_1_head_depth) for x, y in hole_1_at]
part -= [Pos(x, y) * extrude(Circle(hole_1_diameter / 2), -thickness) for x, y in hole_1_at]
part -= Pos(pocket_x, pocket_y) * extrude(Circle(pocket_diameter / 2), -pocket_depth)
part -= [Pos(x, y) * extrude(Circle(hole_2_diameter / 2), -thickness) for x, y in hole_2_at]
part -= tapped_hole("#10-32", at=hole_3_at)
part -= Pos(slot_x, slot_y) * extrude(SlotOverall(slot_length, slot_width), -thickness)
engrave("MOTOR ADAPTER", at=(text_x, text_y), height=text_height, depth=text_depth)
break_edges(0.01)

setup("top", origin="corner")
# title: Motor adapter, put together on the page with Build: change its numbers with Change the part.
# block: 0.25 0.075 0.05 aluminum
# sides
