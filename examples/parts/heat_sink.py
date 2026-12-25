# Heat sink: straight fins with slots between them, by its sizes or by the heat it has to carry off, with holes for usual parts
# block: 0 0 0 aluminum
# sides
# gcode
from math import ceil, log, sqrt

from build123d import *
from mill import *

units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)

# Sink
by = "its sizes"        # Made by: its sizes | the heat
typed_in = "inch"       # Lengths are typed in: inch | mm

# Heat, for by = the heat
watts = 15              # Watts
rise = 40               # Warmer than the air by, degrees C
air = "still air"       # Air: still air | fan, 1 m/s | fan, 2.5 m/s

# Body, for by = its sizes
length = 3              # Length
width = 2.5             # Width
high = 0.75             # Height

# Fins, for by = its sizes
slots = 5               # Slots between them
slot = 0.25             # Slots, width
slot_deep = 0.5         # Slots, depth

# On its flat side
holds = "nothing"       # Threads for: nothing | TO-220 | TO-247 | SOT-227 | solid state relay
how_many = 1            # So many

# Screws
screw = 0.201           # Holes at the ends, 0 for none
screw_in = 0.25         # From the ends

# typed_in is for: length, width, high, slot, slot_deep, screw, screw_in
# Rough: cubic centimetres for a degree and a watt, for sinks of about 150 and about 1000 cubic centimetres (one table, which two sources print)
AIR = {"still air": (500, 800), "fan, 1 m/s": (150, 250), "fan, 2.5 m/s": (80, 150)}
# mm: across the row, along the slots, its screws apart (0: one), their thread. Relay: 47.6 from two makers; SOT-227: from one source
PARTS = {"TO-220": (12, 18, 0, "M3"), "TO-247": (18, 24, 0, "M3"), "SOT-227": (27, 40, 30.2, "M4"), "solid state relay": (46, 60, 47.6, "M4")}
one, said, _ = typed(typed_in)
screw, screw_in = screw * one, screw_in * one
need(0 <= screw <= 0.8, f"0 for none, or up to {said(0.8)}", "screw")
need(not screw or 0.7 * screw <= screw_in <= 1.5, f"from {said(0.7 * screw)} to {said(1.5)}", "screw_in")


def much(volume):
    """cubic centimetres for a degree and a watt, for a sink of that volume"""
    a, b = AIR[air]
    return a + (b - a) * max(0, min(1, log(max(volume, 1) / 150) / log(1000 / 150)))


if by == "the heat":
    need(1 <= watts <= 500, "from 1 to 500 watts", "watts")
    need(5 <= rise <= 100, "from 5 to 100 degrees", "rise")
    volume = 150
    for _ in range(30):
        volume = much(volume) * watts / rise
    # slots as wide as an end mill that reaches down there, further apart where the air has to rise by itself
    slot = 0.375 if air == "still air" else 0.25
    fin = 0.125 if air == "still air" else 0.1
    slot_deep = max(0.3, min(3 * slot, 0.4 * (volume / 16.387) ** (1 / 3)))
    slot_deep = ceil(slot_deep * 16) / 16
    base = 0.25 if watts < 100 else 0.375
    high = base + slot_deep
    side = sqrt(volume / 16.387 / high)
    slots = max(2, round((side - fin) / (slot + fin)))
    width = slots * slot + (slots + 1) * fin
    length = ceil(volume / 16.387 / high / width * 8) / 8
    need(max(length, width) <= 12, "too much for a sink cut from one block: more air, or a higher temperature", "watts")
    if holds != "nothing":
        length = max(length, how_many * PARTS[holds][0] / 25.4 + 0.2)
else:
    length, width, high, slot, slot_deep = (v * one for v in (length, width, high, slot, slot_deep))
    need(0.5 <= length <= 16, f"from {said(0.5)} to {said(16)}", "length")
    need(0.5 <= width <= 12, f"from {said(0.5)} to {said(12)}", "width")
    need(0.2 <= high <= 4, f"from {said(0.2)} to {said(4)}", "high")
    need(1 <= slots <= 60 and slots == int(slots), "a whole number from 1 to 60", "slots")
    need(slot >= 0.06, f"at least {said(0.06)}: thinner needs a saw", "slot")
    need(0 < slot_deep <= min(high - 0.06, 5 * slot + 1e-6), f"at most {said(min(high - 0.06, 5 * slot))}: {'the base gets too thin' if high - 0.06 < 5 * slot else 'an end mill so thin reaches no deeper'}", "slot_deep")
pitch = width / (slots + 0.6) if by == "its sizes" else slot + fin
least = max(0.04, slot_deep / 12)
need(pitch - slot >= least, f"the fins get too thin: at most {int((width / (slot + least)) - 0.6)} slots of this width", "slots")

ends = 4 * screw_in if screw else 0
need(length > ends + 0.2, f"too short with the screws at its ends: at least {said(ends + 0.25)}", "length" if by == "its sizes" else "watts")
part = Pos(length / 2, width / 2, 0) * Box(length, width, high, align=TOP)
part -= Pos(length / 2, width / 2, 0) * GridLocations(1, pitch, 1, int(slots)) * Box(length + 1, slot, slot_deep, align=TOP)
if screw:
    for x in (0, length):                       # flat ends for the screws, whatever the slots are
        part -= Pos(x, width / 2, 0) * Box(4 * screw_in, width + 1, slot_deep, align=TOP)
    for x in (screw_in, length - screw_in):
        part -= Pos(x, width / 2, 0) * Cylinder(screw / 2, high, align=TOP)

if holds != "nothing":
    across, along, apart, thread = PARTS[holds]
    across, along, apart = across / 25.4, along / 25.4, apart / 25.4
    base = high - slot_deep
    deep = min(base - 0.04, 0.3)
    need(deep >= (0.14 if thread == "M3" else 0.19), f"the base is too thin for the {thread} threads: at least {said(0.18 if thread == 'M3' else 0.23)} under the slots", "slot_deep" if by == "its sizes" else "holds")
    fits = int((length - (2 * screw_in + screw if screw else 0)) / across + 1e-6)
    need(1 <= how_many <= max(1, fits) and how_many == int(how_many), f"from 1 to {fits} of them fit in a row", "how_many")
    need(fits, f"too short for it: at least {said(across + (2 * screw_in + screw if screw else 0))}", "length" if by == "its sizes" else "holds")
    need(width >= along, f"too narrow for it: at least {said(along)}", "width" if by == "its sizes" else "holds")
    turn = 0.02 if thread == "M3" else 0.028
    # one in the middle of the width: a single hole, or two in line across the slots
    places = [(length / 2 + (i - (how_many - 1) / 2) * max(across, min(length / how_many, 1.5 * across)), width / 2 + s * apart / 2, -high) for i in range(int(how_many)) for s in ((-1, 1) if apart else (0,))]
    part -= tapped_hole(thread, at=places, face="-Z", depth=deep - 1.5 * turn, drill_depth=deep, tip=False)
    say_note(f"{int(how_many)} x {holds}: {thread} screws. That side has to be flat and smooth; put heat paste under them.")
volume = length * width * high * 16.387
R = much(volume) / volume
if by == "the heat":
    say_note(f"Rough, by a table of volumes: {watts:g} W make it about {watts * R:.0f} C warmer than the {'air' if air == 'still air' else 'air of the fan'}. It can be a third more or less: measure it.")
else:
    say_note(f"Rough, by a table of volumes: in {air} about {40 * R ** -1:.0f} W make it 40 C warmer than the air.")
if slot_deep > 3.2 * slot:
    say_note("Slots so deep for their width take long: the end mill has to be thin and go slowly.")
setup("top", origin="corner")
vise(jaws="Y", grip=0.2)
if holds != "nothing":
    setup("bottom", "-Z", origin="corner")
