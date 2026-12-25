# Drill gauge: holes from 1/8 to 1/2 inch in steps of 1/16, each with its size engraved, edges broken.
# block: 0.15 0.05 0.35 aluminum
# sides
from build123d import *
from mill import *

units("inch")

# Plate
length = 5.5            # Length
width = 1.5             # Width
thick = 0.1875          # Thickness

# Holes
first = 0.55            # First hole, from the left
row = 0.95              # Holes, from the front
letters = 0.125         # Figures, height

part = Pos(length / 2, width / 2, 0) * extrude(RectangleRounded(length, width, 0.2), -thick)
x = first
for n in range(2, 9):
    size = n / 16
    part -= Pos(x, row, 0) * Cylinder(size / 2, thick, align=(Align.CENTER, Align.CENTER, Align.MAX))
    top, low = n, 16
    while top % 2 == 0:
        top, low = top // 2, low // 2
    engrave(f"{top}/{low}", at=(x, 0.4), height=letters)
    x += 0.42 + n * 0.045

break_edges(0.008)
setup("top", origin="corner")
vise(jaws="Y", grip=0.25)
