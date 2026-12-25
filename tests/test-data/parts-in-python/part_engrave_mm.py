from build123d import *
from mill import *
units("mm")
part = Box(80, 40, 15, align=(Align.CENTER, Align.CENTER, Align.MAX))
part = chamfer(part.faces().sort_by(Axis.Z)[-1].edges(), 1)
engrave("M6×1  ⌀5.0 H7", at=(0, 8))
engrave("Prüfmaß 25 mm".replace("ü", "u").replace("ß", "ss"), at=(0, -8), height=5, depth=0.3)
engrave_lines([[(i, 0), (i, 3 if i % 5 else 5)] for i in range(41)], at=(-20, 0), depth=0.1)
setup("top", origin="corner")
