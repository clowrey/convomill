# Dished tray: a round hollow like the inside of a ball, a rounded rim, cut with a ball end mill.
# block: 0.125 0.05 0.3 aluminum
# sides
# gcode
from build123d import *
from mill import *

units("inch")

# Tray
side = 3.5              # Side
high = 0.625            # Height
corner = 0.6            # Corner radius
rim = 0.125             # Top edge radius

# Hollow
dish = 2.7              # Diameter at the top
dish_deep = 0.35        # Depth

part = extrude(RectangleRounded(side, side, corner), -high)
part = fillet(part.faces().sort_by(Axis.Z)[-1].edges(), rim)
ball = ((dish / 2) ** 2 + dish_deep ** 2) / (2 * dish_deep)
part -= Pos(0, 0, ball - dish_deep) * Sphere(ball)

setup("top", origin="center")
vise(jaws="Y", grip=0.25)
