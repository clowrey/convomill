# Step block for the mill's table, and the strap clamp whose heel stands on it: stairs that hold a clamp at any height
# block: 0.1 0.05 0.3 steel
# sides
# gcode
from math import floor

from build123d import *
from mill import *

units("inch")

# What
make = "step block"     # Make: step block | clamp
size = "for 1/2 in studs"               # Size: for 3/8 in studs | for 1/2 in studs | for 5/8 in studs | for M10 studs | for M12 studs | for M16 studs | own

# Own size, for size = own
o_wide = 1.25           # Width
o_step = 0.25           # Steps, height: the same for block and clamp
o_high = 2              # Block, height
o_long = 4.5            # Clamp, length
o_thick = 0.625         # Clamp, thickness
o_stud = 0.5            # Stud, thickness

# width, height of a step, the block's height, the clamp's length and thickness, the stud: our own sizes, about as clamping sets have them
SETS = {"for 3/8 in studs": (1, 0.25, 1.5, 4, 0.5, 0.375), "for 1/2 in studs": (1.25, 0.25, 2, 4.5, 0.625, 0.5), "for 5/8 in studs": (1.5, 0.25, 2.5, 6, 0.75, 0.625),
        "for M10 studs": (1, 0.25, 1.5, 4, 0.5, 0.3937), "for M12 studs": (1.25, 0.25, 2, 4.5, 0.625, 0.4724), "for M16 studs": (1.5, 0.25, 2.5, 6, 0.75, 0.63)}
wide, step, high, long, thick, stud = SETS[size] if size != "own" else (o_wide, o_step, o_high, o_long, o_thick, o_stud)
need(0.5 <= wide <= 3, "from 0.5 to 3 in", "o_wide")
need(0.08 <= step <= 0.5, "from 0.08 to 0.5 in", "o_step")
need(4 * step <= high <= 5, f"from {4 * step:.3g} to 5 in", "o_high")
r = min(0.1, 0.45 * step)                           # as round as a cutter leaves that is stout enough to go all along, in the steps' inside corners: the outside ones are bevelled a little more, so that they go right in
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
bevel = 1.05 * r


def stairs(n, up=1):
    """the corners of n steps that go up to the right, from (0, 0) to (n steps, n steps), their outside corners bevelled"""
    out = [(0, 0)]
    for i in range(n):
        x, y = i * step, (i + 1) * step
        out += [(x, y - bevel), (x + bevel, y), (x + step, y)]
    return out


if make == "step block":
    # it lies on its side: its steps go up to the right, its foot is at the front
    n = floor(high / step + 1e-6) - 2
    first = high - n * step                         # the lowest step
    back = 2 * step                                 # the top's landing
    line = [(x, y + first) for x, y in stairs(n)]
    x1 = n * step + back
    flat = [(x, y) for x, y in line[1:]]
    shape = Polygon((-step, 0), (x1, 0), (x1, high), *reversed(flat), (0, first), (-step, first), align=None)
    inside = [v for v in shape.vertices() if any(abs(v.X - i * step) < 1e-4 and abs(v.Y - first - i * step) < 1e-4 for i in range(n))]
    shape = fillet(inside, r)
    part = Pos(step - x1 / 2 - step / 2, -high / 2) * extrude(shape, -wide)
    say_note("Two of them, one on the other with their steps together, make a block of any height. It holds the heel of a clamp a little higher than the part.")
else:
    need(long >= 6 * stud, f"at least {6 * stud:.3g} in for this stud", "o_long")
    need(long <= 12, "at most 12 in", "o_long")
    need(wide >= 2 * stud, f"too narrow for this stud: at least {2 * stud:.3g} in", "o_wide")
    need(0.75 * stud <= thick <= 2, f"from {0.75 * stud:.3g} to 2 in", "o_thick")
    # it lies on its back: X from its nose to its heel, its underside is up
    n = floor(0.8 * thick / step + 1e-6)
    need(n >= 1, f"no room for a step: at least {1.25 * step:.3g} in", "o_thick")
    slot, slot_long, middle = stud + 0.0625, min(0.4 * long, long - 3 * step - 3 * stud), 0.47 * long
    # seen from the side: its nose is thinner, its heel has steps that hang on those of a block
    line = [(long - x, y - n * step) for x, y in stairs(n)]
    shape = Polygon((0, -thick), (0, -0.25 * thick), (0.1 * long, 0), (long - n * step, 0), *[(x, y) for x, y in reversed(line[1:])], (long, -n * step), (long, -thick), align=None)
    shape = make_face(shape.wire()) if not shape.faces() else shape
    inside = [v for v in shape.vertices() if any(abs(v.X - (long - i * step)) < 1e-4 and abs(v.Y - (i - n) * step) < 1e-4 for i in range(1, n))]
    shape = fillet(inside, r) if inside else shape
    part = Pos(-long / 2, 0, -wide / 2) * extrude(shape, wide / 2, both=True)
    part -= Pos(middle - long / 2, 0, -wide / 2) * Rot(90, 0, 0) * extrude(SlotOverall(slot_long, slot), 2 * thick, both=True)
    say_note("Set the stud near the part, not near the block, and the heel a little higher than the nose.")
part = part.solids()[0]
break_edges(0.01)
setup("top", origin="center")
