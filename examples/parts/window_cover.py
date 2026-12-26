# Built on the page from a few numbers
# form xkm1qi: {"units":"inch","from":"corner","plate":{"form":"round","dia":"5","t":"0.5"},"shapes":[{"kind":"made","row":{"id":"oring-229","g":"oring","t":"oring","n":"O-ring -229","u":"in","s":{"id":2.359,"idTol":0.02,"cord":0.139,"ct":0.004,"od":2.637,"odLess":0.026,"idUp":0.024,"deep":[0.101,0.107],"wide":[0.177,0.187],"gas":[0.158,0.164],"r":0.025},"f":"oring"},"side":"in","wide":"normal","x":"2.5","y":"2.5"},{"kind":"pocket","form":"round","dia":"2","x":"2.5","y":"2.5","deep":"through"},{"kind":"hole","lay":"circle","n":"6","circle":"4.25","x":"2.5","y":"2.5","type":"cbore","screw":"1/4","hole":"0.266","head":"0.4375","sink":"0.26","deep":"through"}]}
from build123d import *
from mill import *
from math import cos, radians, sin

units("inch")

# Plate
diameter = 5            # Diameter
thickness = 0.5         # Thickness

# O-ring -229
o_ring_x = 2.5          # Middle, X
o_ring_y = 2.5          # Middle, Y
o_ring = dict(depth=0.104, width=0.182, outside=2.624)      # O-ring -229: 2.359 inside, 0.139 thick, in

# Pocket ⌀2
pocket_diameter = 2     # Diameter
pocket_x = 2.5          # Middle, X
pocket_y = 2.5          # Middle, Y

# 6 holes for a 1/4 screw, counterbored
hole_count = 6          # How many
hole_circle = 4.25      # Circle, diameter
hole_x = 2.5            # Middle, X
hole_y = 2.5            # Middle, Y
hole_diameter = 0.266   # Hole, diameter
hole_head = 0.4375      # Head, diameter
hole_head_depth = 0.26  # Head, depth

# X0 Y0 is the plate's left front corner, Z0 its top
hole_at = [(hole_x + hole_circle / 2 * cos(radians(a)), hole_y + hole_circle / 2 * sin(radians(a))) for a in [i * 360 / hole_count for i in range(hole_count)]]

part = extrude(Pos(diameter / 2, diameter / 2) * Circle(diameter / 2), -thickness)
part -= Pos(o_ring_x, o_ring_y) * extrude(Circle(o_ring["outside"] / 2) - Circle(o_ring["outside"] / 2 - o_ring["width"]), -o_ring["depth"])
hold_size("pocket", o_ring["outside"], tol(-0.013, 0.013))
part -= Pos(pocket_x, pocket_y) * extrude(Circle(pocket_diameter / 2), -thickness)
part -= [Pos(x, y) * extrude(Circle(hole_head / 2), -hole_head_depth) for x, y in hole_at]
part -= [Pos(x, y) * extrude(Circle(hole_diameter / 2), -thickness) for x, y in hole_at]
break_edges(0.01)

setup("top", origin="corner")
# title: Round cover with a window, put together with Ready-made: an O-ring groove goes round the window, and six sunk screws hold it.
# block: 0.25 0.075 0.05 aluminum
# sides
