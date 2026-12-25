# Strap clamp for the mill table: a long slot for the stud, a step for the nose, rounded ends.
# block: 0.125 0.05 0.3 steel
# sides
from build123d import *
from mill import *

units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)

# Bar
length = 4              # Length
width = 1.25            # Width
high = 0.625            # Height
corner = 0.25           # Corner radius

# Slot
slot = 0.5625           # Width
slot_long = 1.75        # Overall length
slot_at = 2.4           # Its middle, from the nose

# Nose
nose = 0.75             # Length
nose_down = 0.2         # Lower by

part = Pos(length / 2, width / 2, 0) * extrude(RectangleRounded(length, width, corner), -high)
part -= Pos(slot_at, width / 2, 0) * extrude(SlotOverall(slot_long, slot), -high)
part -= Box(nose, width, nose_down, align=(Align.MIN, Align.MIN, Align.MAX))

setup("top", origin="corner")
vise(jaws="Y", grip=0.25)
