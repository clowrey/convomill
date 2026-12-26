# Built on the page from a few numbers
# form 7vimb0: {"units":"inch","from":"corner","plate":{"form":"rect","w":"4.5","h":"4.5","r":"0.375","t":"0.75"},"shapes":[{"kind":"made","row":{"id":"nema-23","g":"motor","t":"motor","n":"NEMA 23 motor","u":"in","s":{"sq":1.856,"pd":1.5,"over":0.001,"room":0.002,"ph":0.13,"sh":0.25,"face":2.25,"sc":["M4","#8","M5","#10"],"th":"plate"},"f":"nema","w":"M4 and #8 fit every motor. M5 and #10 only go through motors with 5.1 mm holes."},"holes":"thread","screw":"#10","ring":"depth","depth":"0.15","x":"2.25","y":"2.25"},{"kind":"made","row":{"id":"R4A","g":"bearing","t":"bearing","n":"R4A bearing","u":"mm","s":{"bore":6.35,"out":19.05,"wide":5.55752,"under":16,"least":9.4,"r":0.1524,"sealed":7.14248,"say":"1/4 x 3/4 in"},"f":"bearing"},"fit":"slide","seal":"sealed","seat":"shoulder","depth":"0.2812","under":"0.5","x":"2.25","y":"2.25"},{"kind":"hole","lay":"corners","ix":"0.5","iy":"0.5","type":"cbore","screw":"1/4","hole":"0.266","head":"0.4375","sink":"0.26","deep":"through"},{"kind":"text","text":"NEMA 23","cut":"line","height":"0.16","x":"2.25","y":"0.45","depth":"0.006"}]}
from build123d import *
from mill import *
from math import cos, radians, sin

units("inch")

# Plate
length = 4.5            # Length, in X
width = 4.5             # Width, in Y
corner = 0.375          # Corner radius
thickness = 0.75        # Thickness

# NEMA 23 motor
motor_ring_depth = 0.15 # How deep
motor_x = 2.25          # Middle, X
motor_y = 2.25          # Middle, Y
motor = dict(holes_apart=1.856, ring_hole=1.501)      # NEMA 23 motor: holes 1.856 square, ring ⌀1.5 in

# R4A bearing, slide
bearing_depth = 0.2812  # How deep
bearing_under = 0.5     # Hole under it
bearing_x = 2.25        # Middle, X
bearing_y = 2.25        # Middle, Y
bearing = dict(outside=0.75)      # R4A bearing: 1/4 x 3/4 in

# 4 holes for a 1/4 screw, counterbored
hole_inset_x = 0.5      # In from left and right
hole_inset_y = 0.5      # In from front and back
hole_diameter = 0.266   # Hole, diameter
hole_head = 0.4375      # Head, diameter
hole_head_depth = 0.26  # Head, depth

# Text “NEMA 23”
text_height = 0.16      # Height of the letters
text_x = 2.25           # Middle, X
text_y = 0.45           # Middle, Y
text_depth = 0.006      # Depth

# X0 Y0 is the plate's left front corner, Z0 its top
def around(x, y, turned, places):   # places round a middle, all turned by so many degrees
    c, s = cos(radians(turned)), sin(radians(turned))
    return [(x + u * c - v * s, y + u * s + v * c) for u, v in places]

motor_at = around(motor_x, motor_y, 0, [(i * motor["holes_apart"] / 2, j * motor["holes_apart"] / 2) for i, j in [(-1, -1), (1, -1), (1, 1), (-1, 1)]])
hole_at = [(hole_inset_x, hole_inset_y), (length - hole_inset_x, hole_inset_y), (length - hole_inset_x, width - hole_inset_y), (hole_inset_x, width - hole_inset_y)]

part = extrude(RectangleRounded(length, width, corner, align=Align.MIN), -thickness)
part -= Pos(motor_x, motor_y) * extrude(Circle(motor["ring_hole"] / 2), -motor_ring_depth)
part -= tapped_hole("#10-32", at=motor_at)
hold_size("hole", motor["ring_hole"], tol(0, 0.002))
part -= Pos(bearing_x, bearing_y) * extrude(Circle(bearing["outside"] / 2), -(motor_ring_depth + bearing_depth))
part -= Pos(bearing_x, bearing_y) * extrude(Circle(bearing_under / 2), -thickness)
hold_size("hole", bearing["outside"], "H7")
part -= [Pos(x, y) * extrude(Circle(hole_head / 2), -hole_head_depth) for x, y in hole_at]
part -= [Pos(x, y) * extrude(Circle(hole_diameter / 2), -thickness) for x, y in hole_at]
engrave("NEMA 23", at=(text_x, text_y), height=text_height, depth=text_depth)
break_edges(0.01)

setup("top", origin="corner")
# title: Mounting plate for a NEMA 23 motor, put together with Ready-made: its ring and its screws, and a bearing for its shaft in the middle.
# block: 0.25 0.075 0.05 aluminum
# sides
