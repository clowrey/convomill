# Mounting plate for a NEMA 17 motor: pilot bore, motor screws with sunk heads, four holes to bolt it down.
# block: 3 1 8 aluminum
# sides
# gcode
from build123d import *
from mill import *

units("mm")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)

# Plate
size = 70               # Side
thick = 10              # Thickness
corner = 8              # Corner radius

# Motor
pilot = 22.5            # Pilot bore
spacing = 31            # Screws, apart
screw = 3.4             # Screws, hole
head = 6.5              # Screws, head
head_deep = 3.5         # Screws, head depth

# To the frame
mount = 56              # Holes, apart
mount_hole = 6.6        # Holes

part = extrude(RectangleRounded(size, size, corner), -thick)
part -= Cylinder(pilot / 2, thick, align=TOP)
part -= GridLocations(spacing, spacing, 2, 2) * Cylinder(screw / 2, thick, align=TOP)
part -= GridLocations(spacing, spacing, 2, 2) * Cylinder(head / 2, head_deep, align=TOP)
part -= GridLocations(mount, mount, 2, 2) * Cylinder(mount_hole / 2, thick, align=TOP)

setup("top", origin="center")
vise(jaws="Y", grip=6.35)
