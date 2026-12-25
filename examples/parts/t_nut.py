# T-nut for the slots of a mill's table: 7/16 to 13/16 in, and 8 to 22 mm (DIN 508), with its thread
# block: 0.1 0.05 0.3 steel
# sides
# gcode
from build123d import *
from mill import *

units("inch")

# Slot
slot = "5/8 in"         # Slot in the table: 7/16 in | 9/16 in | 5/8 in | 11/16 in | 13/16 in | 8 mm | 10 mm | 12 mm | 14 mm | 18 mm | 22 mm | own
thread = "usual"        # Thread: usual | 1/4-20 | 5/16-18 | 3/8-16 | 7/16-14 | 1/2-13 | 5/8-11 | M6 | M8 | M10 | M12 | M16
long = 1                # So many times as long as a usual one

# Own slot, for slot = own
typed_in = "inch"       # Lengths are typed in: inch | mm
s_mouth = 0.625         # Slot, width at the top
s_wide = 1.1            # Slot, width underneath
s_high = 0.4            # Slot, height underneath
s_deep = 0.75           # Slot, depth from the table's top

# The nut: neck, foot, height of the foot, all of it, length, thread. Inches: ASME B5.1 (from one source; what makers sell is within 0.05 of it), 5/8 as two makers have it, that standard has no such slot
INCH = {"7/16": (0.413, 0.672, 0.242, 0.375, 0.688, "5/16-18"), "9/16": (0.538, 0.86, 0.304, 0.531, 0.875, "3/8-16"), "5/8": (0.605, 1, 0.344, 0.625, 1, "1/2-13"),
        "11/16": (0.663, 1.11, 0.398, 0.625, 1.125, "1/2-13"), "13/16": (0.778, 1.297, 0.515, 0.781, 1.312, "5/8-11")}
# millimetres: DIN 508, the neck 0.4 under the slot, from three makers' tables
MM = {"8": (7.6, 13, 6, 10, 13, "M6"), "10": (9.6, 15, 6, 12, 15, "M8"), "12": (11.6, 18, 7, 14, 18, "M10"), "14": (13.6, 22, 8, 16, 22, "M12"), "18": (17.6, 28, 10, 20, 28, "M16"), "22": (21.6, 35, 14, 28, 35, "M20")}
name, _, unit = slot.partition(" ")
if slot == "own":
    one = 1 / 25.4 if typed_in == "mm" else 1
    said = lambda v: f"{v / one:.4g} mm" if one < 1 else f"{v:.4g} in"          # noqa: E731
    mouth, under, high, deep = (v * one for v in (s_mouth, s_wide, s_high, s_deep))
    need(0.25 <= mouth <= 1.5, f"from {said(0.25)} to {said(1.5)}", "s_mouth")
    need(under >= mouth + 0.12, f"wider than its mouth: at least {said(mouth + 0.12)}", "s_wide")
    need(under <= 3 * mouth, f"at most {said(3 * mouth)}", "s_wide")
    need(high >= 0.14, f"at least {said(0.14)}", "s_high")
    need(high <= 2 * mouth, f"at most {said(2 * mouth)}", "s_high")
    need(deep >= high + 0.1, f"deeper than the wide part is high: at least {said(high + 0.1)}", "s_deep")
    # room all round: a little beside the neck, more round the foot, and the nut's top stays under the table's
    neck, foot, low = mouth - max(0.015, 0.03 * mouth), under - max(0.05, 0.08 * under), high - max(0.03, 0.1 * high)
    all_high = min(low + 0.6 * mouth, deep - 0.06)
    L, usual = foot, next((t for w, t in ((0.4, "1/4-20"), (0.5, "5/16-18"), (0.6, "3/8-16"), (0.75, "1/2-13"), (9, "5/8-11")) if mouth <= w))
else:
    k = 25.4 if unit == "mm" else 1
    neck, foot, low, all_high, L, usual = (MM if unit == "mm" else INCH)[name]
    neck, foot, low, all_high, L = (v / k for v in (neck, foot, low, all_high, L))
need(1 <= long <= 6, "from 1 to 6", "long")
L *= long
screw = usual if thread == "usual" else thread
major = float(screw[1:]) / 25.4 if screw[0] == "M" else sum(int(a) / int(b) for a, b in [screw.split("-")[0].split("/")])
need(major <= 0.93 * neck, f"too thick for this slot: its neck is only {neck:.3f} in ({neck * 25.4:.1f} mm) wide", "thread")

part = Pos(0, 0, -all_high) * Box(L, foot, low, align=(Align.CENTER, Align.CENTER, Align.MIN))
part += Box(L, neck, all_high - low / 2, align=(Align.CENTER, Align.CENTER, Align.MAX))
part -= tapped_hole(screw, at=[(0, 0)])
part = part.solids()[0]
break_edges(0.01)
say_note("Peen the last turn of the thread at the bottom: then no stud can be screwed through and lift itself off the table.")
if long > 1.5:
    say_note("A long nut spreads the pull, but the slot has to be clean all along it.")
setup("top", origin="center")
vise(jaws="Y", grip=0.25)
