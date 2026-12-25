"""A G-code program as the service gives it to the page (moves, tool changes, block), for the tests of add-ons/programs-from-elsewhere, and no_hole.js, in node:
python3 served_moves.py < program, with {"T": diameter in inches} as its argument. One JSON object comes out."""
import json
import sys
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import server  # noqa: E402

text = sys.stdin.read()
table = {int(k): float(v) for k, v in json.loads(sys.argv[1] if len(sys.argv) > 1 else "{}").items()}
changes = server.tool_changes(text)
got = server._segments_result(server.parse_gcode_segments(text, tool_diameters=table), changes=changes, gcode=text)
used = {t for _, t in changes}
margin = max([table.get(t, 0.0) for t in used] or [0.0]) / 2
json.dump({"gcode": text, "is_dp": False, "tool_changes": changes, "tool_table": {str(k): v for k, v in table.items()}, "tool_profiles": {}, "units": server.units_at_first_move(text),
           "workpiece": server.workpiece_for(None, got["segments"], margin), "result": got}, sys.stdout)
