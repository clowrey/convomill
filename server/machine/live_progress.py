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

A program without subroutines is simpler: there motion_line is the line being cut, whatever the
position looks like. It is taken as it is (at_line), and the cursor stays among the moves of that line.
"""
from __future__ import annotations

from bisect import bisect_left

LOOKAHEAD_SEGS = 40        # segments searched ahead of the cursor per update
FAR_SEGS = 5000            # and when the tool is on none of them: tiny arcs are many segments, and a slow look comes late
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
        self.stale = None           # what LinuxCNC said first: the line of a run before this one, until it says another
        self.last_pos = None
        self.begun = False          # it was seen on the path since it began, or since it waited for a tool
        self.waited = 0             # the line where it waited for one last
        self.lost = 0.0             # path the tool may have covered since it was last seen on it

    def update(self, segs, pos, upper_line: int, *, key=None, moving: bool = True, first_line: int = 0, at_line: int = 0) -> int:
        """Advance on one machine position; returns the main-program G-code line being run.

        first_line: the run began there, not at the top (the rest of a program from a tool change).
        at_line: the line of the move that runs, by LinuxCNC itself; 0: it doesn't say."""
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
        if self.stale is None:
            self.stale = at_line
        elif at_line and at_line != self.stale:
            self.stale = -1
        if at_line == self.stale or at_line > max(upper_line, 0) or at_line < first_line:
            at_line = 0             # (one of before this run)
        if at_line and (int(segs[self.idx].line) > at_line or self.idx + 1 < n and int(segs[self.idx].line) < at_line):
            self.idx, self.frac = min(n - 1, bisect_left(segs, at_line, key=lambda s: int(s.line))), 0.0
        limit = at_line or upper_line
        travel = 0.0 if self.last_pos is None else sum((a - b) ** 2 for a, b in zip(pos, self.last_pos)) ** 0.5
        self.last_pos = pos
        # whole segments the tool can have passed since it was last on the path. A quick move down and up
        # between two looks leaves no trace of its length, so once under way it grows with every look. Before that
        # it comes from somewhere, and only as far as to its first cut: what lies further on it may cross on its way.
        self.lost = self.lost + 1.5 * travel + SKIP_SLACK if self.begun else 1.5 * travel + SKIP_SLACK
        budget = self.lost
        best, best_score, best_frac = -1, float("inf"), 0.0
        skipped, first_cut = 0.0, self.begun
        last_allowed = -1
        for i in range(self.idx, min(n, self.idx + FAR_SEGS)):
            if best >= 0 and i >= self.idx + LOOKAHEAD_SEGS:
                break
            s = segs[i]
            if limit > 0 and int(s.line) > limit and i > self.idx:
                break               # LinuxCNC hasn't reached this line yet
            if i > self.idx + 1:
                skipped += _length(segs[i - 1])
                if skipped > budget and first_cut:
                    break           # the tool can't have got this far along the path yet
            first_cut = first_cut or s.kind != "rapid"
            last_allowed = i
            d2, t = _project(s, pos)
            if d2 > ON_PATH * ON_PATH:
                continue            # not on this segment
            score = d2 + (i - self.idx) * 1e-6   # ties go to the earlier move
            if score < best_score - 1e-12:
                best, best_score, best_frac = i, score, t
        if best >= 0 and (best > self.idx or best_frac > self.frac + 1e-9 or not moving):
            self.lost, self.begun = 0.0, True
        if best >= self.idx:
            if best > self.idx or best_frac > self.frac:
                self.idx, self.frac = best, best_frac
        n_line = at_line or int(segs[self.idx].line)
        # every move up to LinuxCNC's line done and standing still: it is on that later line
        at_end = self.frac >= 0.999 or not moving
        if upper_line > n_line and at_end and self.idx >= last_allowed:
            nxt = self.idx + 1
            if nxt >= n or int(segs[nxt].line) > upper_line:
                self.line = upper_line
                return self.line
        self.line = min(n_line, upper_line) if upper_line > 0 else n_line
        return self.line

    def behind(self, first_line: int = 0) -> int:
        """The next tool change is at this line or after it: the last cut it was seen at. Before its first one a run stands at no line yet, whatever the first move's is."""
        return self.line if self.begun else max(self.waited, first_line)

    def reached(self, segs, line: int, key=None) -> None:
        """All before this line is done: the machine waits there for a tool. What comes next is not looked for behind it."""
        if key != self.key or not segs or not line or (line == self.waited and not self.begun):
            return
        self.waited, self.begun = line, False
        if line <= int(segs[self.idx].line):
            return
        while self.idx + 1 < len(segs) and int(segs[self.idx].line) < line:
            self.idx += 1
        self.frac, self.line, self.lost = 0.0, max(self.line, line), 0.0

    def seg(self) -> dict:
        return {"idx": int(self.idx), "t": round(float(self.frac), 4)}
