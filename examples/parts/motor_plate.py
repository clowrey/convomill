# Motor plate or bracket for NEMA 17, 23, 34 and servo motors, with slots to tighten a belt
# block: 3 1.3 8 aluminum
# sides
# gcode
from math import ceil, sqrt

from build123d import *
from mill import *

units("mm")

# Motor
motor = "NEMA 23"       # Motor: NEMA 17 | NEMA 23 | NEMA 34 | servo 40 mm | servo 60 mm | servo 80 mm | own
travel = 6              # The motor can be moved by, 0 for round holes
make = "flat plate"     # Make: flat plate | bracket with a foot
sizes = "usual"         # Its sizes: usual | own
typed_in = "mm"         # Lengths are typed in: mm | inch

# Own sizes, for sizes = own
own_wide = 100          # Plate, width
own_long = 120          # Plate, length along the slots
own_thick = 10          # Thickness
own_foot = 60           # Foot, length

# Own motor, for motor = own
m_ring = 38.1           # Its ring, diameter
m_apart = 47.14         # Its screws in a square, apart
m_screw = 5             # Its screws, thickness
m_face = 57             # Its face, side

# mm: how far its screws are apart in a square, or their circle, the ring and how much bigger it may be, face, the screw that fits it, its hole, its head across, the ring's height
MOTORS = {"NEMA 17": (31, 0, 22, 0.05, 42.3, "M3", 3.4, 6.5, 2.3), "NEMA 23": (47.142, 0, 38.1, 0.075, 57.15, "M5", 5.5, 10, 3.3), "NEMA 34": (69.596, 0, 73.025, 0.1, 86.1, "M5", 5.5, 10, 3.3),
          "servo 40 mm": (0, 46, 30, 0.05, 40, "M4", 4.5, 8, 2.5), "servo 60 mm": (0, 70, 50, 0.05, 60, "M5", 5.5, 10, 3), "servo 80 mm": (0, 90, 70, 0.05, 80, "M6", 6.6, 11, 3)}
one = 25.4 if typed_in == "inch" else 1
said = lambda v: f"{v / one:.4g} in" if one > 1 else f"{v:.4g} mm"          # noqa: E731
move = travel * one
need(0 <= move <= 60, f"from 0 to {said(60)}", "travel")
if motor == "own":
    pitch, circle, pilot, over, face, d = m_apart * one, 0, m_ring * one, 0.05, m_face * one, m_screw * one
    need(2 <= d <= 12, f"from {said(2)} to {said(12)}", "m_screw")
    screw, hole, head, tall = f"{d:.3g} mm", 1.08 * d + 0.15, 1.8 * d + 0.7, 3
    need(10 <= pilot <= 150, f"from {said(10)} to {said(150)}", "m_ring")
    need(pitch * sqrt(2) >= pilot + hole + 2, f"the screws run into the ring: at least {said((pilot + hole + 2) / sqrt(2))}", "m_apart")
    need(face >= pitch, "the motor's face is smaller than its screws", "m_face")
else:
    pitch, circle, pilot, over, face, screw, hole, head, tall = MOTORS[motor]
pitch = pitch or circle / sqrt(2)                    # (four on a circle are a square, too)
ring = pilot + over + 0.05                           # the ring goes in with a little play
apart = (ring + hole) / 2 + 1.5                      # as far has a screw's slot to stay from the ring's
free = pitch / 2 - sqrt(max(0, apart ** 2 - pitch ** 2 / 4)) if apart > pitch / 2 else 60
need(move <= free, f"the slots of its screws would run into the ring's: at most {said(int(free * 10) / 10)} for this motor", "travel")
bolt, bolt_head = ("M5", 10) if face < 50 else ("M6", 11) if face < 70 else ("M8", 15)          # to the machine
bolt_hole = {"M5": 5.5, "M6": 6.6, "M8": 9}[bolt]
foot_kind = make != "flat plate"

# ---------------------------------------------------------------- how big
edge = bolt_head / 2 + 2                             # a screw's middle is no nearer to an edge
thick = 8 if face < 50 else 10 if face < 70 else 12
if sizes == "own":
    wide, long, thick = own_wide * one, own_long * one, own_thick * one
    need(5 <= thick <= 40, f"from {said(5)} to {said(40)}", "own_thick")
else:
    wide = ceil(max(face, pitch + head + 6) / 5) * 5
    long = ceil((max(face, ring + 10) + move + (4 * edge if not foot_kind else 8)) / 5) * 5
need(wide >= max(pitch + head + 1, ring + 6), f"too narrow for this motor: at least {said(max(pitch + head + 1, ring + 6))}", "own_wide")
least = max(pitch + head, ring + 4) + move + (4 * edge - 4 if not foot_kind else 4)
need(long >= least, f"too short for this motor and its way: at least {said(ceil(least * 10) / 10)}", "own_long" if sizes == "own" else "travel")
need(max(wide, long) <= 300, f"at most {said(300)}", "own_long" if long > wide else "own_wide")
slot = lambda x, y, d: Pos(x, y) * (SlotCenterToCenter(move, d) if move >= 0.5 else Circle(d / 2))          # noqa: E731

# ---------------------------------------------------------------- the plate lies on its back, the motor under it: its shaft comes up at X0 Y0
TOP, LOW = (Align.CENTER, Align.CENTER, Align.MAX), (Align.CENTER, Align.CENTER, Align.MIN)
if foot_kind:
    # an L that lies on its side: the motor's leg along X, its foot across at the left
    depth = own_foot * one if sizes == "own" else ceil((face * 0.75 + 10) / 5) * 5
    need(depth >= thick + bolt_head + 6, f"no room for its screws: at least {said(thick + bolt_head + 6)}", "own_foot")
    need(depth <= 200, f"at most {said(200)}", "own_foot")
cut = slot(0, 0, ring)
for x in (-pitch / 2, pitch / 2):
    for y in (-pitch / 2, pitch / 2):
        cut += slot(x, y, hole)
if not foot_kind:
    part = extrude(RectangleRounded(long, wide, min(8, edge)), -thick)
    part -= GridLocations(long - 2 * edge, wide - 2 * edge, 2, 2) * Cylinder(bolt_hole / 2, thick, align=TOP)
    part -= extrude(cut, -thick)
else:
    all_long = long + thick
    angle = Polygon((0, 0), (all_long, 0), (all_long, thick), (thick, thick), (thick, depth), (0, depth), align=None)
    inner = min(6, thick * 0.6)
    angle = fillet(angle.vertices().sort_by_distance((thick, thick))[0], inner)
    part = extrude(angle, -wide)
    # the motor's holes go through the leg, from its outside
    middle = all_long - (max(pitch + head, ring + 4) + move) / 2 - 3
    look = Pos(middle, 0, -wide / 2) * Rot(-90, 0, 0)
    part -= look * extrude(cut, thick)
    # the foot's screws, in a row or two
    rows = [thick + inner + bolt_head / 2 + 1, depth - edge]
    rows = rows if rows[1] - rows[0] >= bolt_head + 2 else [(thick + inner + depth) / 2]
    for y in rows:
        for z in (-edge, edge - wide):
            part -= Pos(0, y, z) * Rot(0, 90, 0) * Cylinder(bolt_hole / 2, thick, align=LOW)
part = part.solids()[0]
if move < 0.5:
    hold_size("hole", ring, tol(0, 0.05))
break_edges(0.3)
say_note(f"The motor: four {screw} screws. To the machine: {bolt} screws.")
if thick < tall + 1:
    say_note("The motor's ring is nearly as high as the plate is thick.")
if move >= 0.5:
    say_note("The slots hold the motor in line across them only. Tighten the belt, then the screws.")
setup("top", origin="center" if not foot_kind else "corner")
