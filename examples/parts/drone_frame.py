# Drone frame from 3 mm plate: four arms with windows and motor mounts, held by tabs in a ring.
# block: 28 0 0 aluminum
# gcode
from build123d import *
from mill import *

units("mm")

# Arms
reach = 80              # Middle to motor
arm = 16                # Width
thick = 3               # Thickness
window = 24             # Windows, length
window_wide = 6         # Windows, width

# Motors
pad = 26                # Mount, diameter
motor = 16              # Screw circle
motor_hole = 3.2        # Screw holes
shaft = 6.5             # Hole in the middle

# Body
body = 50               # Size, square
controller = 30.5       # Controller holes, apart
middle = 18             # Opening, diameter
strap = 20              # Slots for the strap, length

arms = PolarLocations(0, 4, 45)
ends = PolarLocations(reach, 4, 45)
shape = RectangleRounded(body, body, 6)
shape += [a * Pos(reach / 2, 0) * Rectangle(reach, arm) for a in arms]
shape += ends * Circle(pad / 2)
corners = [v for v in shape.vertices() if abs(v.X) + abs(v.Y) > body / 2 + 1]
shape = fillet(corners, 4)

# lighter: a window in every arm, and an opening in the middle
between = (body / 2 ** 0.5 + reach - pad / 2) / 2 + 1
shape -= PolarLocations(between, 4, 45) * SlotOverall(window, window_wide)
shape -= Circle(middle / 2)
shape -= [Pos(x, 0) * Rot(0, 0, 90) * SlotOverall(strap, 3.5) for x in (-body / 2 + 5.5, body / 2 - 5.5)]

# screws
shape -= [e * a * Circle(motor_hole / 2) for e in ends for a in PolarLocations(motor / 2, 4)]
shape -= ends * Circle(shaft / 2)
shape -= GridLocations(controller, controller, 2, 2) * Circle(1.6)
part = extrude(shape, -thick)

setup("top", origin="center")
out = reach / 2 ** 0.5 + pad / 2 + 16
clamp(at=(-out, 0, 0), size=(24, 30, 15))
clamp(at=(out, 0, 0), size=(24, 30, 15))
clamp(at=(0, -out, 0), size=(30, 24, 15))
clamp(at=(0, out, 0), size=(30, 24, 15))
