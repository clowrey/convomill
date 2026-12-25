# Rack for ER collets or end mills: as many rows and columns of pockets as you like.
# block: 0 0 0 plastic
from build123d import *
from mill import *

units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)

columns = 5             # Columns
rows = 2                # Rows
pocket = 0.8            # Pockets, diameter
deep = 0.6              # Pockets, depth
apart = 1.1             # Apart
high = 1                # Height

part = Box(columns * apart, rows * apart, high, align=TOP)
part -= GridLocations(apart, apart, int(columns), int(rows)) * Cylinder(pocket / 2, deep, align=TOP)

setup("top", origin="center")
vise(jaws="Y", grip=0.25)
