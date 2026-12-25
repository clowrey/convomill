# Ring gear with teeth inside, and holes to screw it down: any size, module or diametral pitch
# block: 0.1 0.05 0.3 aluminum
# sides
# gcode
from build123d import *
from mill import *

units("inch")

# Teeth
teeth = 48              # How many
size = "12 DP"          # Size: 4 DP | 5 DP | 6 DP | 8 DP | 10 DP | 12 DP | 16 DP | 20 DP | 24 DP | module 1 | module 1.25 | module 1.5 | module 2 | module 2.5 | module 3 | module 4 | module 5 | own
pressure = "20"         # Pressure angle: 14.5 | 20 | 25
typed_in = "inch"       # Lengths below are typed in: inch | mm
width = 0.25            # Width of the teeth
mate = 18               # Teeth of the gear that runs in it

# Own size of teeth, for size = own
own_module = 2          # Module

# Ring
outside = 0             # Outside diameter, 0 for one that has room
hole_count = 6          # Screw holes, how many
hole_wide = 0.201       # Screw holes, diameter, 0 for none
hole_circle = 0         # Their circle, 0 for the middle

# More: How the teeth are made
cutter = "the biggest that fits"          # End mill for the spaces: the biggest that fits | 1/4 | 3/16 | 1/8 | 7/64 | 3/32 | 5/64 | 1/16 | 6 mm | 5 mm | 4 mm | 3 mm | 2.5 mm | 2 mm | 1.5 mm | 1 mm
backlash = "usual"      # Play between the teeth: usual | none | own

# Own play, for backlash = own
own_backlash = 0.004    # Play between the teeth

# typed_in is for: width, outside, hole_wide, hole_circle, own_backlash

part = ring_gear(teeth, size, own_module, pressure, width, mate, outside, backlash, own_backlash, cutter, hole_count, hole_wide, hole_circle, typed_in)
setup("top", origin="center")
