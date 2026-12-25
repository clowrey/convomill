# Gear rack with holes to screw it on; its ends meet the next rack tooth for tooth
# block: 0.1 0.05 0.3 steel
# sides
# gcode
from build123d import *
from mill import *

units("inch")

# Teeth
teeth = 10              # How many
size = "8 DP"           # Size: 4 DP | 5 DP | 6 DP | 8 DP | 10 DP | 12 DP | 16 DP | 20 DP | 24 DP | module 1 | module 1.25 | module 1.5 | module 2 | module 2.5 | module 3 | module 4 | module 5 | own
pressure = "20"         # Pressure angle: 14.5 | 20 | 25
typed_in = "inch"       # Lengths below are typed in: inch | mm
width = 0.375           # Width of the teeth
high = 0.875            # Height, back to the tips

# Own size of teeth, for size = own
own_module = 2          # Module

# Screws through its side
hole_count = 2          # How many
hole_wide = 0.201       # Hole, diameter, 0 for none
head_wide = 0.375       # Head, diameter, 0 for none
head_deep = 0.2         # Head, depth

# More: How the teeth are made
cutter = "the biggest that fits"          # End mill for the spaces: the biggest that fits | 1/4 | 3/16 | 1/8 | 7/64 | 3/32 | 5/64 | 1/16 | 6 mm | 5 mm | 4 mm | 3 mm | 2.5 mm | 2 mm | 1.5 mm | 1 mm
backlash = "usual"      # Play between the teeth: usual | none | own

# Own play, for backlash = own
own_backlash = 0.004    # Play between the teeth

# typed_in is for: width, high, hole_wide, head_wide, head_deep, own_backlash

part = gear_rack(teeth, size, own_module, pressure, width, high, backlash, own_backlash, cutter, hole_count, hole_wide, head_wide, head_deep, typed_in)
setup("top", origin="corner")
