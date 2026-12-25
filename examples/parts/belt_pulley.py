# Toothed belt pulley: GT2, HTD, T5, T10, XL and L, any number of teeth, with screws for its flanges
# block: 2.5 1.5 8 aluminum
# sides
# gcode
from build123d import *
from mill import *

units("mm")

# Teeth
belt = "HTD 5M"         # Belt: GT2 2 mm | HTD 3M | HTD 5M | HTD 8M | T5 | T10 | XL | L
teeth = 32              # How many
belt_wide = 9           # Width of the belt, mm
flanges = "as rings of their own"         # Flanges: as rings of their own | none
make = "the pulley"     # Make: the pulley | a flange

# Bore
typed_in = "mm"         # Bore, hub and holes are typed in: mm | inch
bore = 12               # Diameter
bore_fit = "H7"         # Fit: H7 | H8 | F7 | as it comes
keyway = "usual"        # Keyway: usual | none
screws = "none"         # Set screws: none | over the key | over the key and at 90 degrees

# Hub
hub = "none"            # Hub on one side: usual | none | own

# Own hub, for hub = own
hub_wide = 24           # Diameter
hub_long = 20           # Length, with the teeth

# To save weight
holes = "none"          # Holes: usual | none | bolt circle

# Bolt circle, for holes = bolt circle
hole_count = 6          # How many
hole_wide = 5           # Diameter
hole_circle = 30        # Circle, diameter

# More: How the grooves are made
cutter = "the biggest that fits"          # End mill for the grooves: the biggest that fits | 6 mm | 5 mm | 4 mm | 3 mm | 2.5 mm | 2 mm | 1.5 mm | 1 mm | 1/4 | 3/16 | 1/8 | 7/64 | 3/32 | 5/64 | 1/16

# typed_in is for: bore, hub_wide, hub_long, hole_wide, hole_circle

part = belt_pulley(teeth, belt, belt_wide, cutter, flanges, typed_in, make=make,
                   bore=bore, bore_fit=bore_fit, keyway=keyway, screws=screws, hub=hub, hub_wide=hub_wide, hub_long=hub_long, holes=holes, hole_count=hole_count, hole_wide=hole_wide, hole_circle=hole_circle)
setup("top", origin="center")
