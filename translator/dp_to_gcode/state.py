"""Modal state the translator tracks while it walks a ConvoMill program."""

from __future__ import annotations

from dataclasses import dataclass, field

from .geometry import Xform, compose

MM_PER_INCH = 25.4


@dataclass
class Cycle:
    """Position-event cycle (G word) and its modal words, in program coordinates."""
    cyc: int = 0               # ConvoMill cycle 0-8; 0 = off
    z: float | None = None     # final depth
    r1: float | None = None    # 1st reference plane (W)
    r2: float | None = None    # 2nd reference plane
    dwell: float = 0.0
    peck: float = 0.0
    brk: int = 0               # chip break (K.../)
    pclr: float | None = None  # peck clearance (None = default for the units)

    def convert(self, f):
        for name in ("z", "r1", "r2", "peck", "pclr"):
            v = getattr(self, name)
            if v is not None:
                setattr(self, name, v * f)


@dataclass
class State:
    units: str = "inch"            # "inch" | "mm"
    plane: int = 0                 # ConvoMill P: 0 XY, 1 YZ, 2 XZ
    feed: float | None = None      # modal feed, program units per minute
    rpm: float | None = None
    spindle: int | None = None     # 3, 4, 5 (None = unknown, assumed M3 for directions)
    tool: int | None = None        # tool in the spindle (None = unknown)
    selected_tool: int | None = None  # EIA T word without M6
    selected_off: int | None = None   # EIA offset pair from pre-staged T word
    h_offset: int | None = None    # active G43 H
    d_offset: int | None = None    # D number for G41/G42
    work_offset: int | None = None
    cycle: Cycle = field(default_factory=Cycle)
    crc: int = 0                   # 0 off, 1 left (G41), 2 right (G42)
    arc_dir: int | None = None     # last Arc Mill D (0 CW, 1 CCW)
    # positions: [x, y, z]; None = unknown
    prog: list = field(default_factory=lambda: [None, None, None])  # ConvoMill coordinates
    out: list = field(default_factory=lambda: [None, None, None])   # LinuxCNC program coordinates
    # transform stack (outermost first): Set Up, Rotate, then Repeat layers (innermost last)
    setup: Xform = field(default_factory=Xform)
    setup_sx: float = 0.0
    setup_sy: float = 0.0
    setup_scale_xy: float = 1.0
    setup_scale_z: float = 1.0
    setup_mirx: bool = False
    setup_miry: bool = False
    rotate: Xform = field(default_factory=Xform)
    inner: list = field(default_factory=list)
    # what the emitted G-code currently has in effect
    out_feed: float | None = None
    out_plane: str = "G17"
    # Rotate event: angle (degrees) and centre, remembered for C/ and for Repeat C steps
    rot_angle: float = 0.0
    rot_center: tuple = (0.0, 0.0)
    rot_center_set: bool = False
    bc_center: tuple | None = None  # last Bolt Circle centre (program XY)
    # EIA modal state
    eia_motion: int | None = None
    eia_incremental: bool = False
    eia_cycle: int | None = None   # active EIA canned cycle (81-85), None = G80
    eia_cyc: Cycle = field(default_factory=Cycle)  # its words (cyc = ConvoMill cycle number)
    eia_retract: int = 98          # G98 initial-Z retract (default) or G99 R-plane retract
    eia_init_z: float | None = None
    ended: bool = False
    moved_without_tool: bool = False

    def xform(self) -> Xform:
        return compose([self.setup, self.rotate] + self.inner)

    def set_units(self, units):
        """Switch units; tracked positions and values are converted like LinuxCNC does."""
        if units == self.units:
            return False
        f = MM_PER_INCH if units == "mm" else 1.0 / MM_PER_INCH
        self.prog = [None if v is None else v * f for v in self.prog]
        self.out = [None if v is None else v * f for v in self.out]
        if self.feed is not None:
            self.feed *= f
        self.out_feed = None
        self.cycle.convert(f)
        self.eia_cyc.convert(f)
        if self.eia_init_z is not None:
            self.eia_init_z *= f
        self.setup_sx *= f
        self.setup_sy *= f
        self.setup = Xform(self.setup.a, self.setup.b, self.setup.c, self.setup.d,
                           self.setup.tx * f, self.setup.ty * f, self.setup.sz, self.setup.tz * f)
        r = self.rotate
        self.rotate = Xform(r.a, r.b, r.c, r.d, r.tx * f, r.ty * f, r.sz, r.tz * f)
        self.inner = [
            Xform(x.a, x.b, x.c, x.d, x.tx * f, x.ty * f, x.sz, x.tz * f)
            for x in self.inner
        ]
        self.rot_center = (self.rot_center[0] * f, self.rot_center[1] * f)
        if self.bc_center is not None:
            self.bc_center = (self.bc_center[0] * f, self.bc_center[1] * f)
        self.units = units
        return True

    def resync(self):
        """After the transform changed: programmed position = inverse transform of the tool
        position, so omitted axes do not move and incremental values start from the tool."""
        self.prog[:] = _map_point(self.xform().inverse(), self.out)

    def logical_out(self):
        """Where the programmed position puts the tool under the current transform (None per
        unknown axis). Equal to out except at the start of a stepped Repeat pass (see stale_axes)."""
        return _map_point(self.xform(), self.prog)

    def stale_axes(self, tol=1e-7):
        """Axes on which the tool is not where the programmed position says. A Repeat with a
        step carries the programmed position into the next pass's shifted frame, so the tool
        is one step away from it until a move brings it there."""
        lo = self.logical_out()
        return [lo[i] is not None and self.out[i] is not None and abs(lo[i] - self.out[i]) > tol
                for i in range(3)]

    def fill_unknown(self):
        """Programmed axes that are unknown take the tool position (as resync does)."""
        r = _map_point(self.xform().inverse(), self.out)
        for i in range(3):
            if self.prog[i] is None:
                self.prog[i] = r[i]

    def forget_position(self, xy=True, z=True):
        if xy:
            self.prog[0] = self.prog[1] = None
            self.out[0] = self.out[1] = None
            self.bc_center = None
        if z:
            self.prog[2] = None
            self.out[2] = None
            self.eia_init_z = None


def _map_point(xf, pos):
    """[x, y, z] through xf, None per unknown axis (both X and Y unknown when xf mixes them)."""
    x, y, z = pos
    out = [None, None, None]
    if x is not None and y is not None:
        out[0], out[1] = xf.apply_xy(x, y)
    elif not xf.mixes_xy:
        out[0] = None if x is None else xf.a * x + xf.tx
        out[1] = None if y is None else xf.d * y + xf.ty
    out[2] = None if z is None else xf.apply_z(z)
    return out
