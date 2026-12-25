# Bicycle stem, made lying on its side: a clamp with a split and two screws for the steerer tube, a half round seat for the handlebar, a window that saves weight.
# block: 3 1 6 aluminum
# sides
# gcode
from build123d import *
from mill import *

units("mm")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
MID = (Align.CENTER, Align.CENTER, Align.CENTER)

# Stem
reach = 60              # Steerer to handlebar, middle to middle
high = 54               # Along the steerer
wide = 40               # Along the handlebar
corner = 10             # Outside corners, radius

# Steerer tube
steerer = 28.6          # Bore, diameter
split = 5               # Split, width
clamp_screws = 28       # Its two screws, apart

# Handlebar
bar = 31.8              # Seat, diameter
bar_screws = 26         # Screws of its cap, apart

# Window between them
window = 14             # Length
window_high = 30        # Height

back = -steerer / 2 - 13        # behind the clamp's screws
front = reach - 1               # a gap of 1 for the cap over the handlebar
half = wide / 2

# seen from the side: a block with round corners behind, the handlebar's seat in front
shape = Pos((back + front) / 2, 0) * Rectangle(front - back, high)
shape = fillet(shape.vertices().group_by(Axis.X)[0], corner)
shape = fillet(shape.vertices().group_by(Axis.X)[-1], 3)
shape -= Pos(reach, 0) * Circle(bar / 2)
window_x = (steerer / 2 + reach - bar / 2) / 2
shape -= Pos(window_x, 0) * RectangleRounded(window, window_high, 5)
part = extrude(shape, -wide)

# the steerer's bore runs from front to back, the split opens it behind
part -= Pos(0, 0, -half) * Rotation(90, 0, 0) * Cylinder(steerer / 2, 2 * high, align=MID)
part -= Pos(back, 0, -half) * Box(-back, 2 * high, split, align=(Align.MIN, Align.CENTER, Align.CENTER))

# two M5 screws pull it together: their heads are sunk, the threads are under the split
clamps = [(back + 6.5, y) for y in (-clamp_screws / 2, clamp_screws / 2)]
for x, y in clamps:
    part -= Pos(x, y, 0) * Cylinder(2.75, half, align=TOP)
    part -= Pos(x, y, 0) * Cylinder(4.75, 6, align=TOP)
part -= tapped_hole("M5", at=[(x, y, -wide) for x, y in clamps], face="-Z", depth=half - split / 2, drill_depth=half - split / 2 + 0.5, tip=False)

# four M5 threads hold the handlebar's cap
rows = bar / 2 + 5
part -= tapped_hole("M5", at=[(front, y, -half + z) for y in (-rows, rows) for z in (-bar_screws / 2, bar_screws / 2)], depth=11, drill_depth=16, face="+X", method="machine_tap")

setup("top", origin="corner")
