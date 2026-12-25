# Spur gear in any size: module or diametral pitch, hub, bore, keyway. Its mate, a sector or a pair too
# block: 0.1 0.05 0.3 steel
# sides
# gcode
from build123d import *
from mill import *

units("inch")

# Teeth
teeth = 20              # How many
size = "6 DP"           # Size: 4 DP | 5 DP | 6 DP | 8 DP | 10 DP | 12 DP | 16 DP | 20 DP | 24 DP | module 1 | module 1.25 | module 1.5 | module 2 | module 2.5 | module 3 | module 4 | module 5 | own
pressure = "20"         # Pressure angle: 14.5 | 20 | 25
typed_in = "inch"       # Lengths below are typed in: inch | mm
width = 0.5             # Width of the teeth
mate = 40               # Teeth of the gear it runs with
make = "this gear"      # Make: this gear | its mate

# Own size of teeth, for size = own
own_module = 2          # Module

# Bore
bore = 0.75             # Diameter, 0 for none
bore_fit = "H7"         # Fit: H7 | H8 | F7 | as it comes
keyway = "usual"        # Keyway: usual | none
screws = "none"         # Set screws: none | over the key | over the key and at 90 degrees

# Hub
hub = "usual"           # Hub on one side: usual | none | own

# Own hub, for hub = own
hub_wide = 1.5          # Diameter
hub_long = 1            # Length, with the teeth

# To save weight
web = "none"            # Between rim and hub: none | thinner
holes = "none"          # Holes: usual | none | bolt circle

# Bolt circle, for holes = bolt circle
hole_count = 6          # How many
hole_wide = 0.25        # Diameter
hole_circle = 2.25      # Circle, diameter

# More: How the teeth are made
cutter = "the biggest that fits"          # End mill for the spaces: the biggest that fits | 1/4 | 3/16 | 1/8 | 7/64 | 3/32 | 5/64 | 1/16 | 6 mm | 5 mm | 4 mm | 3 mm | 2.5 mm | 2 mm | 1.5 mm | 1 mm
tip = 0.01              # Bevel at the tips' corners, 0 for none
backlash = "usual"      # Play between the teeth: usual | none | own
shift = "by itself"     # Profile shift, against thin roots: by itself | none | own
kept = 0                # Only so many teeth, for a sector; 0 for all

# Own play and shift, for backlash = own
own_backlash = 0.004    # Play between the teeth

# Own shift, for shift = own
own_shift = 0.2         # Shift, in modules

# typed_in is for: width, own_backlash, tip, bore, hub_wide, hub_long, hole_wide, hole_circle

part = spur_gear(teeth, size, own_module, pressure, width, mate, make, shift, own_shift, backlash, own_backlash, tip, cutter, kept, typed_in,
                 bore=bore, bore_fit=bore_fit, keyway=keyway, screws=screws, hub=hub, hub_wide=hub_wide, hub_long=hub_long, web=web, holes=holes, hole_count=hole_count, hole_wide=hole_wide, hole_circle=hole_circle)
setup("top", origin="center")
