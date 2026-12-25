"""Where a LIVE run really is in the loaded program.

LinuxCNC's current_line runs ahead of the motion: task queues moves to motion in advance, so it
can name a line whose moves haven't started (it named the line after a whole frame mill while the
tool was still rapiding to the frame's first corner). motion_line counts lines of whichever file
the move came from, so inside a dp_*.ngc subroutine it is a line of that file. Neither says which
main-program move is being cut.

So the move being cut is found from the machine position on the program's preview segments (the
same list the page draws, in the same order). The cursor only goes forward along the path: it
moves to a segment only when the tool is on it (within ON_PATH), and it can pass over whole
segments only as far as the tool really travelled since the last update. A tool that starts the
run parked on a later part of the path (where a reset or an earlier run left it) therefore
doesn't count everything before that as cut. It never goes past the main line LinuxCNC reports
(an upper bound). When every move up to that line
is done and the machine stands still, the control is on that later non-motion line (M6, M0, a
dwell), so that line is reported.
"""
from __future__ import annotations

LOOKAHEAD_SEGS = 40        # segments searched ahead of the cursor per update
ON_PATH = 0.05             # the tool counts as on a segment within this distance (inch)
SKIP_SLACK = 0.1           # path that may be passed over beyond the travel since the last update


def _project(seg, p) -> tuple[float, float]:
    """(squared distance, fraction 0..1 along the segment) of point p on segment seg."""
    ax, ay, az = float(seg.x0), float(seg.y0), float(seg.z0)
    dx, dy, dz = float(seg.x1) - ax, float(seg.y1) - ay, float(seg.z1) - az
    ll = dx * dx + dy * dy + dz * dz
    if ll <= 1e-18:
        t = 1.0
    else:
        t = ((p[0] - ax) * dx + (p[1] - ay) * dy + (p[2] - az) * dz) / ll
        t = 0.0 if t < 0.0 else (1.0 if t > 1.0 else t)
    qx, qy, qz = ax + dx * t - p[0], ay + dy * t - p[1], az + dz * t - p[2]
    return qx * qx + qy * qy + qz * qz, t


def _length(seg) -> float:
    return ((float(seg.x1) - float(seg.x0)) ** 2 + (float(seg.y1) - float(seg.y0)) ** 2
            + (float(seg.z1) - float(seg.z0)) ** 2) ** 0.5


class LiveProgress:
    """Forward-only cursor over a program's segments, driven by the machine position."""

    def __init__(self) -> None:
        self.key = None
        self.reset()

    def reset(self) -> None:
        self.idx = 0
        self.frac = 0.0
        self.line = 0
        self.last_pos = None
        self.lost = 0.0             # path the tool may have covered since it was last seen on it

    def update(self, segs, pos, upper_line: int, *, key=None, moving: bool = True, first_line: int = 0) -> int:
        """Advance on one machine position; returns the main-program G-code line being run.

        first_line: the run began there, not at the top (the rest of a program from a tool change)."""
        if key != self.key:
            self.key = key
            self.reset()
        upper_line = int(upper_line or 0)
        if not segs or pos is None:
            self.line = upper_line
            return self.line
        n = len(segs)
        pos = (float(pos[0]), float(pos[1]), float(pos[2]))
        if self.last_pos is None and first_line > 0:
            self.idx = next((i for i, s in enumerate(segs) if int(s.line) >= first_line), 0)
        travel = 0.0 if self.last_pos is None else sum((a - b) ** 2 for a, b in zip(pos, self.last_pos)) ** 0.5
        self.last_pos = pos
        # whole segments the tool can have passed since it was last on the path. A quick move down and up
        # between two looks leaves no trace of its length, so once under way it grows with every look.
        self.lost = self.lost + 1.5 * travel + SKIP_SLACK if self.idx or self.frac else 1.5 * travel + SKIP_SLACK
        budget = self.lost
        best, best_score, best_frac = -1, float("inf"), 0.0
        skipped = 0.0
        last_allowed = -1
        for i in range(self.idx, min(n, self.idx + LOOKAHEAD_SEGS)):
            s = segs[i]
            if upper_line > 0 and int(s.line) > upper_line and i > self.idx:
                break               # LinuxCNC hasn't reached this line yet
            if i > self.idx + 1:
                skipped += _length(segs[i - 1])
                if skipped > budget:
                    break           # the tool can't have got this far along the path yet
            last_allowed = i
            d2, t = _project(s, pos)
            if d2 > ON_PATH * ON_PATH:
                continue            # not on this segment
            score = d2 + (i - self.idx) * 1e-6   # ties go to the earlier move
            if score < best_score - 1e-12:
                best, best_score, best_frac = i, score, t
        if best >= 0 and (best > self.idx or best_frac > self.frac + 1e-9 or not moving):
            self.lost = 0.0
        if best >= self.idx:
            if best > self.idx or best_frac > self.frac:
                self.idx, self.frac = best, best_frac
        n_line = int(segs[self.idx].line)
        # every move up to LinuxCNC's line done and standing still: it is on that later line
        at_end = self.frac >= 0.999 or not moving
        if upper_line > n_line and at_end and self.idx >= last_allowed:
            nxt = self.idx + 1
            if nxt >= n or int(segs[nxt].line) > upper_line:
                self.line = upper_line
                return self.line
        self.line = min(n_line, upper_line) if upper_line > 0 else n_line
        return self.line

    def seg(self) -> dict:
        return {"idx": int(self.idx), "t": round(float(self.frac), 4)}
