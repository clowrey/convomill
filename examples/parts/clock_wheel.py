# Clock wheel, or the pinion it drives, with cycloidal teeth of BS 978: any count, module and bore
# block: 0.6 0.02 0 brass
# gcode
from build123d import *
from mill import *

units("inch")

# Teeth
teeth = 60              # Teeth of the wheel
mate = 8                # Leaves of the pinion
own_module = 1.5        # Module
make = "the wheel"      # Make: the wheel | the pinion

# Body
typed_in = "mm"         # Lengths below are typed in: mm | inch
width = 3               # Width of the teeth
bore = 6                # Bore, diameter, 0 for none
holes = "none"          # Holes that save weight: usual | none

# More: How the teeth are made
cutter = "the biggest that fits"          # End mill for the spaces: the biggest that fits | 3 mm | 2.5 mm | 2 mm | 1.5 mm | 1 mm | 0.8 mm | 0.5 mm | 1/8 | 7/64 | 3/32 | 5/64 | 1/16 | 1/32

# typed_in is for: width, bore

part = clock_wheel(teeth, own_module, mate, make, width, cutter, typed_in, bore=bore, holes=holes)
setup("top", origin="center")
