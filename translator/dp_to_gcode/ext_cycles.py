"""Single source of truth for Extended Conversational Cycles (Event X, G1..G19).

Both translator/dp_to_gcode/emit.py and another front end
(and the web console editor) read cycle definitions, per-letter labels, and
real blank defaults from this module. Presets hold example shop values and
are kept separate from blank defaults.

Pure Python standard library only (runs in Pyodide as well as desktop).
"""
from __future__ import annotations

import math
from dataclasses import dataclass

# Special field kinds handled outside the generic loop in emit.py:
#   "xy"       -> current X or Y position (0.0 if none active)
#   "feed"     -> modal active feed rate (need_feed)
#   "plunge"   -> max(0.5 * feed, 0.1 * u) when omitted
#   "tslot_x2" -> X + 3.0 * u when omitted
#   "tslot_y2" -> Y when omitted
_SPECIAL_EMIT_KINDS = frozenset({"xy", "feed", "plunge", "tslot_x2", "tslot_y2"})

CYCLE_GROUPS: tuple[str, ...] = (
    "Bowls & cones",
    "Slots & profiles",
    "Facing & bosses",
    "Holes, threads & edges",
)


def _fmt_default(v: float | int | None) -> str:
    if v is None:
        return ""
    if isinstance(v, int):
        return str(v)
    s = f"{v:.6f}".rstrip("0").rstrip(".")
    return "0" if s in ("", "-0") else s


@dataclass(frozen=True)
class CycleField:
    letter: str
    param: str
    word_key: str
    studio_key: str
    label: str
    kind: str
    default: float | int | None = None
    required: bool = False
    hint: str = ""
    hint_note: str = ""
    studio_kind: str = "len"
    choices: tuple[tuple[str, str], ...] = ()

    @property
    def blank_default_str(self) -> str:
        """Value to seed a standalone Studio form when not overridden by a preset."""
        return _fmt_default(self.default)


@dataclass(frozen=True)
class CyclePreset:
    name: str
    tool_num: int
    rpm: int
    values: dict[str, str]


@dataclass(frozen=True)
class ExtCycleSpec:
    g: int
    sub: str
    cycle_id: str
    name: str
    studio_title: str
    studio_category: str
    group: str
    summary: str
    tool: str
    default_tool: int
    default_rpm: int
    fields: tuple[CycleField, ...]
    presets: tuple[CyclePreset, ...]

    def field(self, letter: str) -> CycleField | None:
        u = letter.upper()
        for f in self.fields:
            if f.letter == u:
                return f
        return None


def _f(
    letter: str,
    param: str,
    word_key: str,
    studio_key: str,
    label: str,
    kind: str,
    default: float | int | None = None,
    *,
    required: bool = False,
    hint: str | None = None,
    hint_note: str = "",
    studio_kind: str = "len",
    choices: tuple[tuple[str, str], ...] = (),
) -> CycleField:
    if hint is None:
        hint = "" if required else _fmt_default(default)
    if not hint_note and not required and default is not None:
        hint_note = f"Blank: {_fmt_default(default)}"
    return CycleField(
        letter=letter,
        param=param,
        word_key=word_key,
        studio_key=studio_key,
        label=label,
        kind=kind,
        default=default,
        required=required,
        hint=hint,
        hint_note=hint_note,
        studio_kind=studio_kind,
        choices=choices,
    )


def _xy(letter: str, param: str, studio_key: str, label: str) -> CycleField:
    return _f(
        letter, param, letter.lower(), studio_key, label, "xy", None,
        hint="current", hint_note="Blank: stays at the current position (0 if none)",
        studio_kind="len",
    )


def _feed(studio_key: str = "feed", label: str = "Cut feed", note: str = "") -> CycleField:
    return _f(
        "F", "f", "feed", studio_key, label, "feed", None,
        hint="keep",
        hint_note=note or "Blank: keeps the active feed rate",
        studio_kind="feed",
    )


def _plunge(studio_key: str = "fp", label: str = "Plunge feed") -> CycleField:
    return _f(
        "Q", "fp", "q", studio_key, label, "plunge", None,
        hint="0.5 F",
        hint_note="Blank: half the cut feed F (at least 0.1 in/min)",
        studio_kind="feed",
    )


def _ff(label: str = "Finish feed") -> CycleField:
    return _f(
        "B", "ff", "b", "ff", label, "ff", 0.0,
        hint="0 (= F)",
        hint_note="Blank: 0 (finish pass runs at cut feed F)",
        studio_kind="feed",
    )


def _r1(default: float = 0.1, label: str = "Ref plane 1") -> CycleField:
    return _f(
        "R", "r1", "r", "r1", label, "z", default,
        hint_note=f"Blank: {_fmt_default(default)} approach Z plane",
        studio_kind="z",
    )


def _r2(default: float = 0.5, note: str = "") -> CycleField:
    return _f(
        "W", "r2", "w", "r2", "Clearance W", "z", default,
        hint_note=note or f"Blank: {_fmt_default(default)} retract clearance Z",
        studio_kind="z",
    )


def _dir(studio_key: str = "dir", default: int = 0) -> CycleField:
    return _f(
        "D", studio_key, "d", studio_key, "Direction (0 CW, 1 CCW)", "dir", default,
        hint_note="Blank: 0 (CW)",
        studio_kind="choice",
        choices=(("0", "0 - CW"), ("1", "1 - CCW")),
    )


def _hand() -> CycleField:
    return _f(
        "D", "hand", "d", "hand", "Thread hand (0 RH, 1 LH)", "int", 0,
        hint_note="Blank: 0 (right-hand thread)",
        studio_kind="choice",
        choices=(("0", "0 - Right-Hand"), ("1", "1 - Left-Hand")),
    )


def _step(default: float = 0.0, label: str = "XY stepover") -> CycleField:
    h = "0 (auto)" if default == 0.0 else _fmt_default(default)
    n = "Blank: 0 (auto stepover from tool diameter)" if default == 0.0 else f"Blank: {_fmt_default(default)}"
    return _f("P", "step", "p", "step", label, "len", default, hint=h, hint_note=n, studio_kind="len")


def _fin(default: float = 0.01, label: str = "Finish stock") -> CycleField:
    return _f(
        "U", "fin", "u", "fin", label, "len", default,
        hint_note=f"Blank: {_fmt_default(default)} finish allowance",
        studio_kind="len",
    )


def _fin_drill_words() -> tuple[CycleField, ...]:
    return (
        _f("M", "cyc", "m", "cyc", "Hole cycle (1,2,3,4,5,7,8)", "int", 1,
           hint_note="Blank: 1 (drill); 0=rapid, 2=dwell, 3=peck, 4/5/7=bore, 8=tap",
           studio_kind="choice",
           choices=(("1", "1 - Drill"), ("3", "3 - Peck"), ("2", "2 - Dwell"), ("4", "4 - Bore"), ("8", "8 - Tap"))),
        _feed("feed", "Drill feed", "Blank: active feed rate (10 in/min if G0/G8 tapping)"),
        _f("E", "dwell", "e", "dwell", "Dwell sec", "raw", 0.0,
           hint_note="Blank: 0 s dwell at bottom", studio_kind="raw"),
        _f("P", "peck", "p", "peck", "Peck depth", "zlen", 0.1,
           hint_note="Blank: 0.1 peck depth", studio_kind="len"),
        _f("U", "pclr", "u", "pclr", "Peck clear", "zlen", 0.02,
           hint_note="Blank: 0.02 peck retract clearance", studio_kind="len"),
        _f("V", "brk", "v", "brk", "Chip break (0 retract, 1 break)", "int", 0,
           hint_note="Blank: 0 (full retract between pecks)",
           studio_kind="choice",
           choices=(("0", "0 - Full Retract"), ("1", "1 - Chip Break"))),
        _f("K", "pitch", "k", "pitch", "Tap pitch", "zlen", 0.0,
           hint_note="Blank: 0 (set pitch for M8 rigid tap)", studio_kind="len"),
    )


EXT_CYCLES: tuple[ExtCycleSpec, ...] = (
    # --- Group 1: Bowls & cones (G1..G4) ---
    ExtCycleSpec(
        g=1, sub="dp_oval_bowl", cycle_id="x_oval_bowl",
        name="OVAL BOWL", studio_title="Oval Ball-Endmill Bowl",
        studio_category="3D Bowls & Cones", group="Bowls & cones",
        summary="3D ellipsoidal oval bowl pocket cut in Z levels with a ball endmill.",
        tool="Ball endmill", default_tool=3, default_rpm=3600,
        fields=(
            _xy("X", "cx", "cx", "Center X"),
            _xy("Y", "cy", "cy", "Center Y"),
            _f("T", "ztop", "t", "ztop", "Top Z", "z", 0.0, hint_note="Blank: 0.0 top surface Z", studio_kind="z"),
            _f("Z", "zbot", "z", "zbot", "Bottom Z", "z", -0.3, required=True, studio_kind="z"),
            _f("L", "len_x", "l", "lx", "Oval length X", "len", 2.0, hint_note="Blank: 2.0 X length", studio_kind="len"),
            _f("H", "wid_y", "h", "wy", "Oval width Y", "len", 1.2, hint_note="Blank: 1.2 Y width", studio_kind="len"),
            _f("K", "dz", "k", "dz", "Z step", "zlen", 0.05, hint_note="Blank: 0.05 Z step", studio_kind="len"),
            _step(0.05, "XY stepover"),
            _f("A", "rot", "a", "rot", "Rotation deg", "rot", 0.0, hint_note="Blank: 0 deg rotation", studio_kind="deg"),
            _feed(),
            _plunge(),
            _r2(0.5, "Blank: 0.5 or top Z + 0.5, whichever is higher"),
            _dir(),
        ),
        presets=(
            CyclePreset("Shallow Oval Tray (3.2x1.8)", 3, 3600,
                        {"cx": "0", "cy": "0", "lx": "3.2", "wy": "1.8", "ztop": "0", "zbot": "-0.4", "dz": "0.05", "step": "0.05", "rot": "15", "feed": "16", "fp": "7", "r2": "0.5", "dir": "1"}),
            CyclePreset("Deep Ergonomic Dish (2.4x1.4)", 3, 4000,
                        {"cx": "0", "cy": "0", "lx": "2.4", "wy": "1.4", "ztop": "0", "zbot": "-0.65", "dz": "0.04", "step": "0.04", "rot": "0", "feed": "14", "fp": "6", "r2": "0.5", "dir": "1"}),
        ),
    ),
    ExtCycleSpec(
        g=2, sub="dp_stadium_bowl", cycle_id="x_stadium_bowl",
        name="STADIUM BOWL", studio_title="Half-Round Stadium Ball Trough",
        studio_category="3D Bowls & Cones", group="Bowls & cones",
        summary="Half-round capsule trough with spherical ends cut with a ball endmill.",
        tool="Ball endmill", default_tool=3, default_rpm=3600,
        fields=(
            _xy("X", "cx", "cx", "Center X"),
            _xy("Y", "cy", "cy", "Center Y"),
            _f("T", "ztop", "t", "ztop", "Top Z", "z", 0.0, hint_note="Blank: 0.0 top surface Z", studio_kind="z"),
            _f("Z", "zbot", "z", "zbot", "Bottom Z", "z", -0.35, required=True, studio_kind="z"),
            _f("L", "slen", "l", "slen", "Overall length", "len", 2.5, hint_note="Blank: 2.5 overall length", studio_kind="len"),
            _f("H", "wid", "h", "wid", "Channel width", "len", 1.0, hint_note="Blank: 1.0 channel width", studio_kind="len"),
            _f("K", "dz", "k", "dz", "Z step", "zlen", 0.05, hint_note="Blank: 0.05 Z step", studio_kind="len"),
            _step(0.05, "XY stepover"),
            _f("A", "rot", "a", "rot", "Rotation deg", "rot", 0.0, hint_note="Blank: 0 deg rotation", studio_kind="deg"),
            _feed(),
            _plunge(),
            _r2(0.5, "Blank: 0.5 or top Z + 0.5, whichever is higher"),
            _dir(),
        ),
        presets=(
            CyclePreset("Finger-Pull Capsule (3.2x1.1)", 3, 3600,
                        {"cx": "0", "cy": "0", "slen": "3.2", "wid": "1.1", "ztop": "0", "zbot": "-0.45", "dz": "0.05", "step": "0.04", "rot": "20", "feed": "16", "fp": "7", "r2": "0.5", "dir": "1"}),
            CyclePreset("Full Semicircle Channel (4.0x1.0)", 3, 3600,
                        {"cx": "0", "cy": "0", "slen": "4.0", "wid": "1.0", "ztop": "0", "zbot": "-0.5", "dz": "0.04", "step": "0.04", "rot": "0", "feed": "15", "fp": "6", "r2": "0.5", "dir": "1"}),
        ),
    ),
    ExtCycleSpec(
        g=3, sub="dp_dish_sphere", cycle_id="x_dish_sphere",
        name="DISH / DOME", studio_title="Spherical Dish / Convex Dome",
        studio_category="3D Bowls & Cones", group="Bowls & cones",
        summary="Circular concave spherical dish (M0) or convex dome island (M1).",
        tool="Ball endmill", default_tool=3, default_rpm=3500,
        fields=(
            _xy("X", "cx", "cx", "Center X"),
            _xy("Y", "cy", "cy", "Center Y"),
            _f("T", "ztop", "t", "ztop", "Top Z", "z", 0.0, hint_note="Blank: 0.0 top Z", studio_kind="z"),
            _f("Z", "zbot", "z", "zbot", "Bottom Z", "z", -0.25, required=True, studio_kind="z"),
            _f("L", "dia", "l", "dia", "Opening dia", "len", 2.0, hint_note="Blank: 2.0 opening diameter", studio_kind="len"),
            _f("K", "dz", "k", "dz", "Z step", "zlen", 0.05, hint_note="Blank: 0.05 Z step", studio_kind="len"),
            _step(0.05, "XY stepover"),
            _f("M", "mode", "m", "mode", "Shape (0 dish, 1 dome)", "int", 0,
               hint_note="Blank: 0 (concave dish); 1=convex dome", studio_kind="choice",
               choices=(("0", "0 - Concave Dish"), ("1", "1 - Convex Dome"))),
            _feed(),
            _plunge(),
            _r2(0.5, "Blank: 0.5 or top Z + 0.5, whichever is higher"),
            _dir(),
        ),
        presets=(
            CyclePreset("Concave Sphere Dish (2.2in)", 3, 3500,
                        {"cx": "0", "cy": "0", "dia": "2.2", "ztop": "0", "zbot": "-0.3", "mode": "0", "dz": "0.05", "step": "0.05", "feed": "14", "fp": "6", "r2": "0.5", "dir": "1"}),
            CyclePreset("Convex Sphere Dome (1.8in)", 3, 3500,
                        {"cx": "0", "cy": "0", "dia": "1.8", "ztop": "0", "zbot": "-0.25", "mode": "1", "dz": "0.05", "step": "0.05", "feed": "14", "fp": "6", "r2": "0.5", "dir": "1"}),
        ),
    ),
    ExtCycleSpec(
        g=4, sub="dp_cone_bore", cycle_id="x_cone_bore",
        name="CONE BORE", studio_title="Tapered Conical Bore",
        studio_category="3D Bowls & Cones", group="Bowls & cones",
        summary="Tapered conical bore stepped in Z with flat (M0) or ball endmill (M1).",
        tool="Flat or ball endmill", default_tool=3, default_rpm=3200,
        fields=(
            _xy("X", "cx", "cx", "Center X"),
            _xy("Y", "cy", "cy", "Center Y"),
            _f("T", "ztop", "t", "ztop", "Top Z", "z", 0.0, hint_note="Blank: 0.0 top Z", studio_kind="z"),
            _f("Z", "zbot", "z", "zbot", "Bottom Z", "z", -0.4, required=True, studio_kind="z"),
            _f("L", "tdia", "l", "tdia", "Top diameter", "len", 2.0, hint_note="Blank: 2.0 top diameter", studio_kind="len"),
            _f("H", "bdia", "h", "bdia", "Bottom diameter", "len", 0.8, hint_note="Blank: 0.8 bottom diameter", studio_kind="len"),
            _f("K", "dz", "k", "dz", "Z step", "zlen", 0.05, hint_note="Blank: 0.05 Z step", studio_kind="len"),
            _step(0.06, "XY stepover"),
            _f("M", "mode", "m", "mode", "Tool mode (0 flat, 1 ball)", "int", 1,
               hint_note="Blank: 1 (tangent ball endmill); 0=flat endmill", studio_kind="choice",
               choices=(("1", "1 - Ball Endmill"), ("0", "0 - Flat Endmill"))),
            _feed(),
            _plunge(),
            _r2(0.5, "Blank: 0.5 or top Z + 0.5, whichever is higher"),
            _dir(),
        ),
        presets=(
            CyclePreset("Ball-Endmill Smooth Cone", 3, 3200,
                        {"cx": "0", "cy": "0", "tdia": "2.4", "bdia": "0.9", "ztop": "0", "zbot": "-0.5", "mode": "1", "dz": "0.06", "step": "0.05", "feed": "14", "fp": "6", "r2": "0.5", "dir": "1"}),
            CyclePreset("Flat Rough Taper Bore", 3, 2800,
                        {"cx": "0", "cy": "0", "tdia": "2.0", "bdia": "0.8", "ztop": "0", "zbot": "-0.4", "mode": "0", "dz": "0.08", "step": "0.08", "feed": "12", "fp": "5", "r2": "0.5", "dir": "1"}),
        ),
    ),

    # --- Group 2: Slots & profiles (G5..G9) ---
    ExtCycleSpec(
        g=5, sub="dp_slot", cycle_id="x_slot",
        name="ROUNDED SLOT", studio_title="Straight Rounded Slot",
        studio_category="Slots & Profiles", group="Slots & profiles",
        summary="Angled obround flat-bottom slot with Z passes and wall finish pass.",
        tool="Flat endmill", default_tool=3, default_rpm=3000,
        fields=(
            _xy("X", "cx", "cx", "Center X"),
            _xy("Y", "cy", "cy", "Center Y"),
            _f("L", "length", "l", "length", "Overall length", "len", 2.5, hint_note="Blank: 2.5 overall length", studio_kind="len"),
            _f("H", "wid", "h", "wid", "Slot width", "len", 0.75, hint_note="Blank: 0.75 slot width", studio_kind="len"),
            _f("Z", "z", "z", "z", "Depth Z", "z", -0.25, required=True, studio_kind="z"),
            _r1(0.1),
            _r2(0.5),
            _f("A", "rot", "a", "rot", "Angle deg", "rot", 0.0, hint_note="Blank: 0 deg", studio_kind="deg"),
            _f("K", "dz", "k", "dz", "Z step", "zlen", 0.1, hint_note="Blank: 0.1 Z step", studio_kind="len"),
            _step(0.0, "XY stepover (0=auto)"),
            _fin(0.01, "Finish stock"),
            _feed(),
            _plunge(),
            _ff(),
            _dir(),
        ),
        presets=(
            CyclePreset("3.0 x 0.75 Mounting Slot", 3, 3000,
                        {"cx": "0", "cy": "0", "length": "3.0", "wid": "0.75", "z": "-0.25", "r1": "0.1", "r2": "0.5", "rot": "0", "dz": "0.1", "step": "0", "fin": "0.015", "feed": "15", "fp": "6", "ff": "10", "dir": "1"}),
            CyclePreset("Angled 45-Deg Alignment Slot", 3, 3000,
                        {"cx": "1.0", "cy": "0.5", "length": "2.2", "wid": "0.5", "z": "-0.3", "r1": "0.1", "r2": "0.5", "rot": "45", "dz": "0.1", "step": "0", "fin": "0.01", "feed": "14", "fp": "6", "ff": "10", "dir": "1"}),
        ),
    ),
    ExtCycleSpec(
        g=6, sub="dp_trochoid_slot", cycle_id="x_trochoid_slot",
        name="TROCHOID SLOT", studio_title="Trochoidal High-Speed Slot",
        studio_category="Slots & Profiles", group="Slots & profiles",
        summary="High-speed trochoidal loop slotting along a rotated axis.",
        tool="Flat endmill", default_tool=3, default_rpm=3600,
        fields=(
            _xy("X", "cx", "cx", "Center X"),
            _xy("Y", "cy", "cy", "Center Y"),
            _f("L", "length", "l", "length", "Overall length", "len", 2.5, hint_note="Blank: 2.5 overall length", studio_kind="len"),
            _f("H", "wid", "h", "wid", "Slot width", "len", 0.6, hint_note="Blank: 0.6 slot width", studio_kind="len"),
            _f("Z", "z", "z", "z", "Depth Z", "z", -0.25, required=True, studio_kind="z"),
            _r1(0.1),
            _r2(0.5),
            _f("A", "rot", "a", "rot", "Angle deg", "rot", 0.0, hint_note="Blank: 0 deg", studio_kind="deg"),
            _f("K", "dz", "k", "dz", "Z step", "zlen", 0.125, hint_note="Blank: 0.125 Z step", studio_kind="len"),
            _step(0.05, "Loop forward step"),
            _feed(),
            _plunge(),
            _dir(),
        ),
        presets=(
            CyclePreset("HSM Steel Slot (0.65in wide)", 3, 3600,
                        {"cx": "0", "cy": "0", "length": "3.0", "wid": "0.65", "z": "-0.25", "r1": "0.1", "r2": "0.5", "rot": "10", "dz": "0.125", "step": "0.06", "feed": "20", "fp": "6", "dir": "1"}),
            CyclePreset("Deep Full-Depth Trochoid", 3, 3800,
                        {"cx": "0", "cy": "0", "length": "2.5", "wid": "0.6", "z": "-0.35", "r1": "0.1", "r2": "0.5", "rot": "0", "dz": "0.35", "step": "0.045", "feed": "22", "fp": "6", "dir": "1"}),
        ),
    ),
    ExtCycleSpec(
        g=7, sub="dp_ellipse", cycle_id="x_ellipse",
        name="ELLIPSE", studio_title="Ellipse Pocket / Contour",
        studio_category="Slots & Profiles", group="Slots & profiles",
        summary="Rotated elliptical pocket (M0), inside contour (M1), or outside contour (M2).",
        tool="Flat endmill", default_tool=3, default_rpm=3000,
        fields=(
            _xy("X", "cx", "cx", "Center X"),
            _xy("Y", "cy", "cy", "Center Y"),
            _f("L", "len_x", "l", "lx", "Major dia L", "len", 2.4, hint_note="Blank: 2.4 major diameter", studio_kind="len"),
            _f("H", "wid_y", "h", "wy", "Minor dia H", "len", 1.4, hint_note="Blank: 1.4 minor diameter", studio_kind="len"),
            _f("Z", "z", "z", "z", "Depth Z", "z", -0.25, required=True, studio_kind="z"),
            _r1(0.1),
            _r2(0.5),
            _f("A", "rot", "a", "rot", "Angle deg", "rot", 0.0, hint_note="Blank: 0 deg", studio_kind="deg"),
            _f("M", "type", "m", "type", "Type (0 pock, 1 in, 2 out)", "int", 0,
               hint_note="Blank: 0 (pocket); 1=inside bore, 2=outside profile",
               studio_kind="choice",
               choices=(("0", "0 - Pocket"), ("1", "1 - Inside"), ("2", "2 - Outside"))),
            _f("K", "dz", "k", "dz", "Z step", "zlen", 0.1, hint_note="Blank: 0.1 Z step", studio_kind="len"),
            _step(0.0, "XY stepover (0=auto)"),
            _fin(0.01, "Finish stock"),
            _feed(),
            _plunge(),
            _ff(),
            _dir(),
        ),
        presets=(
            CyclePreset("Ellipse Pocket (2.6x1.6)", 3, 3000,
                        {"cx": "0", "cy": "0", "lx": "2.6", "wy": "1.6", "z": "-0.25", "r1": "0.1", "r2": "0.5", "rot": "15", "type": "0", "dz": "0.1", "step": "0", "fin": "0.015", "feed": "14", "fp": "6", "ff": "10", "dir": "1"}),
            CyclePreset("Ellipse Outside Profile", 3, 3000,
                        {"cx": "0", "cy": "0", "lx": "2.0", "wy": "1.2", "z": "-0.2", "r1": "0.1", "r2": "0.5", "rot": "0", "type": "2", "dz": "0.1", "step": "0", "fin": "0.01", "feed": "14", "fp": "6", "ff": "10", "dir": "1"}),
        ),
    ),
    ExtCycleSpec(
        g=8, sub="dp_polygon", cycle_id="x_polygon",
        name="POLYGON", studio_title="N-Sided Polygon Pocket / Boss",
        studio_category="Slots & Profiles", group="Slots & profiles",
        summary="Regular 3..24-sided polygon with G2/G3 corner radii (pocket, inside, outside).",
        tool="Flat endmill", default_tool=3, default_rpm=3000,
        fields=(
            _xy("X", "cx", "cx", "Center X"),
            _xy("Y", "cy", "cy", "Center Y"),
            _f("L", "fdia", "l", "fdia", "Across flats", "len", 1.5, hint_note="Blank: 1.5 across flats", studio_kind="len"),
            _f("S", "sides", "s", "sides", "Sides (3..24)", "int", 6, hint_note="Blank: 6 (hexagon)", studio_kind="int"),
            _f("C", "cr", "c", "cr", "Corner radius", "len", 0.0, hint_note="Blank: 0 (sharp corners)", studio_kind="len"),
            _f("Z", "z", "z", "z", "Depth Z", "z", -0.25, required=True, studio_kind="z"),
            _r1(0.1),
            _r2(0.5),
            _f("A", "rot", "a", "rot", "Rotation deg", "rot", 0.0, hint_note="Blank: 0 deg", studio_kind="deg"),
            _f("M", "type", "m", "type", "Type (0 pock, 1 in, 2 out)", "int", 0,
               hint_note="Blank: 0 (pocket); 1=inside socket, 2=outside boss",
               studio_kind="choice",
               choices=(("0", "0 - Pocket"), ("1", "1 - Inside"), ("2", "2 - Outside"))),
            _f("K", "dz", "k", "dz", "Z step", "zlen", 0.1, hint_note="Blank: 0.1 Z step", studio_kind="len"),
            _step(0.0, "XY stepover (0=auto)"),
            _fin(0.01, "Finish stock"),
            _feed(),
            _plunge(),
            _ff(),
            _dir(),
        ),
        presets=(
            CyclePreset("Rounded Hex Socket (6 sides)", 3, 3000,
                        {"cx": "0", "cy": "0", "fdia": "1.7", "sides": "6", "cr": "0.18", "z": "-0.25", "r1": "0.1", "r2": "0.5", "rot": "0", "type": "0", "dz": "0.1", "step": "0", "fin": "0.015", "feed": "14", "fp": "6", "ff": "10", "dir": "1"}),
            CyclePreset("Octagon Boss OD (8 sides)", 3, 3000,
                        {"cx": "0", "cy": "0", "fdia": "1.6", "sides": "8", "cr": "0.15", "z": "-0.25", "r1": "0.1", "r2": "0.5", "rot": "22.5", "type": "2", "dz": "0.125", "step": "0", "fin": "0.01", "feed": "14", "fp": "6", "ff": "10", "dir": "1"}),
        ),
    ),
    ExtCycleSpec(
        g=9, sub="dp_keyway", cycle_id="x_keyway",
        name="KEYWAY", studio_title="Open-End Keyway Channel",
        studio_category="Slots & Profiles", group="Slots & profiles",
        summary="Open-end keyway plunging outside the entry edge before slotting to width.",
        tool="Flat endmill", default_tool=3, default_rpm=2800,
        fields=(
            _xy("X", "sx", "sx", "Open start X"),
            _xy("Y", "sy", "sy", "Open start Y"),
            _f("L", "length", "l", "length", "Keyway length", "len", 1.5, hint_note="Blank: 1.5 length", studio_kind="len"),
            _f("H", "wid", "h", "wid", "Keyway width", "len", 0.375, hint_note="Blank: 0.375 width", studio_kind="len"),
            _f("Z", "z", "z", "z", "Depth Z", "z", -0.1875, required=True, studio_kind="z"),
            _r1(0.1),
            _r2(0.5),
            _f("A", "rot", "a", "rot", "Direction deg", "rot", 0.0, hint_note="Blank: 0 deg", studio_kind="deg"),
            _f("K", "dz", "k", "dz", "Z step", "zlen", 0.08, hint_note="Blank: 0.08 Z step", studio_kind="len"),
            _fin(0.01, "Finish stock"),
            _feed(),
            _plunge(),
            _ff(),
            _dir(),
        ),
        presets=(
            CyclePreset("0.45in Open Keyway (2.2L)", 3, 2800,
                        {"sx": "0", "sy": "0", "length": "2.2", "wid": "0.45", "z": "-0.22", "r1": "0.1", "r2": "0.5", "rot": "0", "dz": "0.08", "fin": "0.01", "feed": "12", "fp": "5", "ff": "9", "dir": "1"}),
            CyclePreset("Quarter-Inch Exact Keyway", 3, 3000,
                        {"sx": "0", "sy": "0", "length": "1.75", "wid": "0.25", "z": "-0.125", "r1": "0.1", "r2": "0.5", "rot": "0", "dz": "0.0625", "fin": "0", "feed": "11", "fp": "5", "ff": "11", "dir": "1"}),
        ),
    ),

    # --- Group 3: Facing & bosses (G10..G12) ---
    ExtCycleSpec(
        g=10, sub="dp_face_mill", cycle_id="x_face_mill",
        name="FACE MILL", studio_title="Zig-Zag Rectangular Face Mill",
        studio_category="Facing, Bosses & Pockets", group="Facing & bosses",
        summary="Bi-directional zig-zag rectangular face mill with overhang and skim pass.",
        tool="Face or flat endmill", default_tool=7, default_rpm=2600,
        fields=(
            _xy("X", "cx", "cx", "Center X"),
            _xy("Y", "cy", "cy", "Center Y"),
            _f("L", "w", "l", "w", "Stock width X", "len", 4.0, hint_note="Blank: 4.0 stock width", studio_kind="len"),
            _f("H", "h", "h", "h", "Stock height Y", "len", 3.0, hint_note="Blank: 3.0 stock height", studio_kind="len"),
            _f("Z", "z", "z", "z", "Final depth Z", "z", -0.05, required=True, studio_kind="z"),
            _r1(0.1),
            _r2(0.5),
            _f("A", "rot", "a", "rot", "Angle deg", "rot", 0.0, hint_note="Blank: 0 deg", studio_kind="deg"),
            _f("K", "dz", "k", "dz", "Z depth/pass", "zlen", 0.05, hint_note="Blank: 0.05 Z step", studio_kind="len"),
            _step(0.0, "XY stepover (0=auto)"),
            _f("V", "over", "v", "over", "Edge overhang", "len", 0.0, hint_note="Blank: 0 (no overhang beyond edge)", studio_kind="len"),
            _fin(0.01, "Finish skim stock"),
            _feed(),
            _plunge(),
            _ff(),
        ),
        presets=(
            CyclePreset("4.5x3.2 Skim Face (T7 0.5in)", 7, 2600,
                        {"cx": "0", "cy": "0", "w": "4.5", "h": "3.2", "z": "-0.06", "r1": "0.1", "r2": "0.5", "rot": "0", "dz": "0.03", "step": "0.32", "over": "0.15", "fin": "0.01", "feed": "18", "fp": "6", "ff": "14"}),
            CyclePreset("Heavy Stock Flatten (6x4)", 15, 1800,
                        {"cx": "0", "cy": "0", "w": "6.0", "h": "4.0", "z": "-0.1", "r1": "0.1", "r2": "0.5", "rot": "0", "dz": "0.05", "step": "0.65", "over": "0.25", "fin": "0.01", "feed": "20", "fp": "6", "ff": "15"}),
        ),
    ),
    ExtCycleSpec(
        g=11, sub="dp_rect_boss", cycle_id="x_rect_boss",
        name="RECT BOSS", studio_title="Rectangular Boss Island",
        studio_category="Facing, Bosses & Pockets", group="Facing & bosses",
        summary="Steps inward from rectangular outer stock to leave a rectangular boss.",
        tool="Flat endmill", default_tool=3, default_rpm=3000,
        fields=(
            _xy("X", "cx", "cx", "Center X"),
            _xy("Y", "cy", "cy", "Center Y"),
            _f("L", "bw", "l", "bw", "Boss width L", "len", 1.5, hint_note="Blank: 1.5 boss width", studio_kind="len"),
            _f("H", "bh", "h", "bh", "Boss height H", "len", 1.0, hint_note="Blank: 1.0 boss height", studio_kind="len"),
            _f("C", "cr", "c", "cr", "Corner radius", "len", 0.15, hint_note="Blank: 0.15 boss corner radius", studio_kind="len"),
            _f("I", "sw", "i", "sw", "Stock width I", "len", 3.0, hint_note="Blank: 3.0 stock width", studio_kind="len"),
            _f("J", "sh", "j", "sh", "Stock height J", "len", 2.2, hint_note="Blank: 2.2 stock height", studio_kind="len"),
            _f("Z", "z", "z", "z", "Floor Z", "z", -0.25, required=True, studio_kind="z"),
            _r1(0.1),
            _r2(0.5),
            _f("A", "rot", "a", "rot", "Rotation deg", "rot", 0.0, hint_note="Blank: 0 deg", studio_kind="deg"),
            _f("K", "dz", "k", "dz", "Z depth step", "zlen", 0.1, hint_note="Blank: 0.1 Z step", studio_kind="len"),
            _step(0.0, "XY stepover (0=auto)"),
            _fin(0.015, "Finish stock"),
            _feed(),
            _plunge(),
            _ff(),
            _dir(),
        ),
        presets=(
            CyclePreset("1.3x0.9 Boss from 2.4x1.9 Stock", 3, 3000,
                        {"cx": "0", "cy": "0", "bw": "1.3", "bh": "0.9", "cr": "0.15", "sw": "2.4", "sh": "1.9", "z": "-0.25", "r1": "0.1", "r2": "0.5", "rot": "0", "dz": "0.125", "step": "0", "fin": "0.015", "feed": "14", "fp": "6", "ff": "10", "dir": "1"}),
            CyclePreset("Rotated 25-Deg Flange Boss", 3, 3000,
                        {"cx": "0", "cy": "0", "bw": "1.0", "bh": "0.75", "cr": "0.1", "sw": "2.2", "sh": "1.6", "z": "-0.2", "r1": "0.1", "r2": "0.5", "rot": "25", "dz": "0.1", "step": "0", "fin": "0.01", "feed": "14", "fp": "6", "ff": "10", "dir": "1"}),
        ),
    ),
    ExtCycleSpec(
        g=12, sub="dp_circ_boss", cycle_id="x_circ_boss",
        name="CIRC BOSS", studio_title="Circular Boss Island",
        studio_category="Facing, Bosses & Pockets", group="Facing & bosses",
        summary="Steps inward from a round stock diameter to a cylindrical boss.",
        tool="Flat endmill", default_tool=3, default_rpm=3000,
        fields=(
            _xy("X", "cx", "cx", "Center X"),
            _xy("Y", "cy", "cy", "Center Y"),
            _f("L", "bdia", "l", "bdia", "Boss dia L", "len", 1.25, hint_note="Blank: 1.25 boss diameter", studio_kind="len"),
            _f("I", "sdia", "i", "sdia", "Stock dia I", "len", 2.5, hint_note="Blank: 2.5 outer stock diameter", studio_kind="len"),
            _f("Z", "z", "z", "z", "Floor Z", "z", -0.25, required=True, studio_kind="z"),
            _r1(0.1),
            _r2(0.5),
            _f("K", "dz", "k", "dz", "Z depth step", "zlen", 0.1, hint_note="Blank: 0.1 Z step", studio_kind="len"),
            _step(0.0, "XY stepover (0=auto)"),
            _fin(0.015, "Finish stock"),
            _feed(),
            _plunge(),
            _ff(),
            _dir(),
        ),
        presets=(
            CyclePreset("1.1in Boss from 2.2in Stock", 3, 3000,
                        {"cx": "0", "cy": "0", "bdia": "1.1", "sdia": "2.2", "z": "-0.25", "r1": "0.1", "r2": "0.5", "dz": "0.125", "step": "0", "fin": "0.015", "feed": "14", "fp": "6", "ff": "10", "dir": "1"}),
            CyclePreset("Precision Bearing Hub", 5, 2600,
                        {"cx": "0", "cy": "0", "bdia": "1.5", "sdia": "2.8", "z": "-0.3", "r1": "0.1", "r2": "0.5", "dz": "0.15", "step": "0.18", "fin": "0.01", "feed": "15", "fp": "6", "ff": "10", "dir": "1"}),
        ),
    ),

    # --- Group 4: Holes, threads & edges (G13..G19) ---
    ExtCycleSpec(
        g=13, sub="dp_helix_bore", cycle_id="x_helix_bore",
        name="HELIX BORE", studio_title="Helical Interpolated Bore",
        studio_category="Bores & Threads", group="Holes, threads & edges",
        summary="Continuous helical Z-ramping bore with floor cleanup and finish pass.",
        tool="Flat endmill", default_tool=3, default_rpm=2800,
        fields=(
            _xy("X", "cx", "cx", "Center X"),
            _xy("Y", "cy", "cy", "Center Y"),
            _f("L", "dia", "l", "dia", "Bore diameter", "len", 1.0, hint_note="Blank: 1.0 bore diameter", studio_kind="len"),
            _f("Z", "z", "z", "z", "Depth Z", "z", -0.5, required=True, studio_kind="z"),
            _r1(0.1),
            _r2(0.5),
            _f("K", "pitch", "k", "pitch", "Helix pitch/rev", "zlen", 0.08, hint_note="Blank: 0.08 Z step per turn", studio_kind="len"),
            _fin(0.01, "Finish stock"),
            _feed(),
            _plunge("fp", "Helix feed"),
            _ff(),
            _dir(),
        ),
        presets=(
            CyclePreset("1.0in Precision Bore", 3, 2800,
                        {"cx": "0", "cy": "0", "dia": "1.0", "z": "-0.5", "r1": "0.1", "r2": "0.5", "pitch": "0.08", "fin": "0.01", "feed": "12", "fp": "6", "ff": "8", "dir": "1"}),
            CyclePreset("Tight 0.625in Dowel Bore", 3, 3000,
                        {"cx": "0", "cy": "0", "dia": "0.625", "z": "-0.35", "r1": "0.1", "r2": "0.5", "pitch": "0.05", "fin": "0.005", "feed": "10", "fp": "5", "ff": "6", "dir": "1"}),
        ),
    ),
    ExtCycleSpec(
        g=14, sub="dp_thread_mill", cycle_id="x_thread_mill",
        name="THREAD MILL", studio_title="Helical Thread Milling",
        studio_category="Bores & Threads", group="Holes, threads & edges",
        summary="Bottom-up helical straight thread mill (internal/external, RH/LH).",
        tool="Single-point thread mill", default_tool=3, default_rpm=2800,
        fields=(
            _xy("X", "cx", "cx", "Center X"),
            _xy("Y", "cy", "cy", "Center Y"),
            _f("L", "mdia", "l", "mdia", "Major diameter", "len", 0.75, hint_note="Blank: 0.75 major diameter", studio_kind="len"),
            _f("K", "pitch", "k", "pitch", "Thread pitch", "zlen", 0.0625, hint_note="Blank: 0.0625 (16 TPI)", studio_kind="len"),
            _f("Z", "z", "z", "z", "Bottom Z", "z", -0.5, required=True, studio_kind="z"),
            _r1(0.1),
            _r2(0.5),
            _f("M", "mode", "m", "mode", "Type (0 int, 1 ext)", "int", 0,
               hint_note="Blank: 0 (internal thread); 1=external thread",
               studio_kind="choice",
               choices=(("0", "0 - Internal"), ("1", "1 - External"))),
            _hand(),
            _f("S", "passes", "s", "passes", "Radial passes", "int", 2, hint_note="Blank: 2 radial passes", studio_kind="int"),
            _feed(),
            _plunge(),
        ),
        presets=(
            CyclePreset("3/4-16 UNF Internal RH", 3, 2800,
                        {"cx": "0", "cy": "0", "mdia": "0.75", "pitch": "0.0625", "z": "-0.45", "r1": "0.1", "r2": "0.5", "mode": "0", "hand": "0", "passes": "2", "feed": "10", "fp": "10"}),
            CyclePreset("1.0-12 External Stud RH", 3, 2600,
                        {"cx": "0", "cy": "0", "mdia": "1.0", "pitch": "0.0833", "z": "-0.5", "r1": "0.1", "r2": "0.5", "mode": "1", "hand": "0", "passes": "3", "feed": "10", "fp": "10"}),
        ),
    ),
    ExtCycleSpec(
        g=15, sub="dp_hole_line", cycle_id="x_hole_line",
        name="HOLE LINE", studio_title="Linear Angled Hole Pattern",
        studio_category="Holes, Chamfers & Undercuts", group="Holes, threads & edges",
        summary="Straight line of holes at any angle using any drill, peck, bore, or tap cycle.",
        tool="Drill, bore bar, or tap", default_tool=3, default_rpm=2200,
        fields=(
            _xy("X", "sx", "sx", "First hole X"),
            _xy("Y", "sy", "sy", "First hole Y"),
            _f("I", "dx", "i", "dx", "Spacing pitch", "len", 0.75, hint_note="Blank: 0.75 hole spacing", studio_kind="len"),
            _f("A", "ang", "a", "ang", "Line angle deg", "rot", 0.0, hint_note="Blank: 0 deg", studio_kind="deg"),
            _f("N", "n", "n", "n", "Hole count", "int", 4, hint_note="Blank: 4 holes", studio_kind="int"),
            _f("S", "skip", "s", "skip", "Skip hole (0=none)", "int", 0, hint_note="Blank: 0 (no skipped hole)", studio_kind="int"),
            _f("Z", "z", "z", "z", "Depth Z", "z", -0.5, required=True, studio_kind="z"),
            _r1(0.1),
            _r2(0.5),
            *_fin_drill_words(),
        ),
        presets=(
            CyclePreset("4-Hole 15-Deg Flange Row", 3, 2200,
                        {"sx": "0", "sy": "0", "dx": "0.9", "ang": "15", "n": "4", "skip": "0", "z": "-0.45", "r1": "0.1", "r2": "0.5", "cyc": "1", "feed": "10", "dwell": "0", "peck": "0.1", "pclr": "0.02", "brk": "0", "pitch": "0"}),
            CyclePreset("6-Hole Deep Peck Skip #3", 3, 2200,
                        {"sx": "-2.0", "sy": "0", "dx": "0.8", "ang": "0", "n": "6", "skip": "3", "z": "-0.75", "r1": "0.1", "r2": "0.5", "cyc": "3", "feed": "8", "dwell": "0", "peck": "0.12", "pclr": "0.02", "brk": "0", "pitch": "0"}),
        ),
    ),
    ExtCycleSpec(
        g=16, sub="dp_hole_grid", cycle_id="x_hole_grid",
        name="HOLE GRID", studio_title="Serpentine XY Hole Matrix",
        studio_category="Holes, Chamfers & Undercuts", group="Holes, threads & edges",
        summary="Rotated XY matrix of holes with serpentine (S1) or row-reset (S0) order.",
        tool="Drill, bore bar, or tap", default_tool=3, default_rpm=2200,
        fields=(
            _xy("X", "sx", "sx", "Origin X"),
            _xy("Y", "sy", "sy", "Origin Y"),
            _f("I", "dx", "i", "dx", "X spacing I", "len", 0.75, hint_note="Blank: 0.75 X spacing", studio_kind="len"),
            _f("J", "dy", "j", "dy", "Y spacing J", "len", 0.75, hint_note="Blank: 0.75 Y spacing", studio_kind="len"),
            _f("N", "nx", "n", "nx", "X columns N", "int", 3, hint_note="Blank: 3 columns", studio_kind="int"),
            _f("H", "ny", "h", "ny", "Y rows H", "int", 2, hint_note="Blank: 2 rows", studio_kind="int"),
            _f("A", "rot", "a", "rot", "Grid angle deg", "rot", 0.0, hint_note="Blank: 0 deg", studio_kind="deg"),
            _f("S", "zig", "s", "zig", "Order (1 zig, 0 rows)", "int", 1,
               hint_note="Blank: 1 (serpentine); 0=row reset", studio_kind="choice",
               choices=(("1", "1 - Serpentine"), ("0", "0 - Row Reset"))),
            _f("Z", "z", "z", "z", "Depth Z", "z", -0.5, required=True, studio_kind="z"),
            _r1(0.1),
            _r2(0.5),
            *_fin_drill_words(),
        ),
        presets=(
            CyclePreset("4x3 Fixture Plate Matrix", 3, 2200,
                        {"sx": "-1.2", "sy": "-0.8", "dx": "0.8", "dy": "0.8", "nx": "4", "ny": "3", "rot": "0", "zig": "1", "z": "-0.45", "r1": "0.1", "r2": "0.5", "cyc": "3", "feed": "10", "dwell": "0", "peck": "0.12", "pclr": "0.02", "brk": "0", "pitch": "0"}),
            CyclePreset("2x3 Angled 15-Deg Plate", 3, 2200,
                        {"sx": "-0.5", "sy": "-0.5", "dx": "1.0", "dy": "0.75", "nx": "2", "ny": "3", "rot": "15", "zig": "1", "z": "-0.35", "r1": "0.1", "r2": "0.5", "cyc": "1", "feed": "10", "dwell": "0", "peck": "0.1", "pclr": "0.02", "brk": "0", "pitch": "0"}),
        ),
    ),
    ExtCycleSpec(
        g=17, sub="dp_chamfer", cycle_id="x_chamfer",
        name="CHAMFER", studio_title="Edge Chamfer / Countersink",
        studio_category="Holes, Chamfers & Undercuts", group="Holes, threads & edges",
        summary="Circular hole countersink (M0) or boss OD chamfer (M1) at computed tip depth.",
        tool="Chamfer mill / countersink", default_tool=7, default_rpm=2200,
        fields=(
            _xy("X", "cx", "cx", "Center X"),
            _xy("Y", "cy", "cy", "Center Y"),
            _f("L", "dia", "l", "dia", "Hole/boss dia", "len", 0.75, hint_note="Blank: 0.75 diameter", studio_kind="len"),
            _f("U", "cw", "u", "cw", "Chamfer width", "len", 0.05, hint_note="Blank: 0.05 chamfer width", studio_kind="len"),
            _f("A", "ang", "a", "ang", "Tool angle deg", "raw", 90.0, hint_note="Blank: 90 deg included angle", studio_kind="raw"),
            _f("T", "tipd", "t", "tipd", "Tool tip flat", "raw", 0.0, hint_note="Blank: 0 (sharp tip)", studio_kind="len"),
            _f("Z", "ztop", "z", "ztop", "Surface Z", "z", 0.0, required=True, studio_kind="z"),
            _r1(0.1),
            _r2(0.5),
            _f("M", "mode", "m", "mode", "Mode (0 hole, 1 boss)", "int", 0,
               hint_note="Blank: 0 (hole/countersink); 1=boss OD chamfer",
               studio_kind="choice",
               choices=(("0", "0 - Hole / Csink"), ("1", "1 - Boss OD"))),
            _feed(),
            _plunge(),
            _dir(),
        ),
        presets=(
            CyclePreset("90-Deg Hole Orbital Chamfer", 7, 2200,
                        {"cx": "0", "cy": "0", "dia": "0.95", "cw": "0.06", "ang": "90", "tipd": "0.04", "ztop": "0", "r1": "0.1", "r2": "0.5", "mode": "0", "feed": "12", "fp": "6", "dir": "1"}),
            CyclePreset("Boss 1.2in OD Chamfer", 7, 2200,
                        {"cx": "0", "cy": "0", "dia": "1.2", "cw": "0.05", "ang": "90", "tipd": "0", "ztop": "0", "r1": "0.1", "r2": "0.5", "mode": "1", "feed": "12", "fp": "6", "dir": "0"}),
        ),
    ),
    ExtCycleSpec(
        g=18, sub="dp_tslot", cycle_id="x_tslot",
        name="T-SLOT", studio_title="T-Slot Undercut Channel",
        studio_category="Holes, Chamfers & Undercuts", group="Holes, threads & edges",
        summary="T-slot undercut channel with open lead-in plunge and stepped side cuts.",
        tool="T-slot cutter", default_tool=7, default_rpm=1800,
        fields=(
            _xy("X", "x1", "x1", "Start X"),
            _xy("Y", "y1", "y1", "Start Y"),
            _f("I", "x2", "i", "x2", "End X", "tslot_x2", None,
               hint="X + 3", hint_note="Blank: Start X + 3", studio_kind="len"),
            _f("J", "y2", "j", "y2", "End Y", "tslot_y2", None,
               hint="= Y", hint_note="Blank: same as Start Y", studio_kind="len"),
            _f("L", "wid", "l", "wid", "Slot width L", "len", 0.625, hint_note="Blank: 0.625 slot width", studio_kind="len"),
            _f("Z", "zbot", "z", "zbot", "Floor Z", "z", -0.5, required=True, studio_kind="z"),
            _f("T", "ztop", "t", "ztop", "Ceiling Z", "z", -0.25, hint_note="Blank: -0.25 undercut ceiling Z", studio_kind="z"),
            _f("K", "thk", "k", "thk", "Cutter thick K", "zlen", 0.1875, hint_note="Blank: 0.1875 cutter thickness", studio_kind="len"),
            _r1(0.1),
            _r2(0.5),
            _f("U", "entry", "u", "entry", "Lead-in offset", "len", 0.4, hint_note="Blank: 0.4 lead-in clearance", studio_kind="len"),
            _step(0.0, "Side stepover (0=auto)"),
            _feed(),
            _plunge(),
            _ff(),
        ),
        presets=(
            CyclePreset("0.75in T-Slot Fixture Plate", 7, 1800,
                        {"x1": "-1.5", "y1": "0", "x2": "1.5", "y2": "0", "wid": "0.75", "zbot": "-0.45", "ztop": "-0.2", "thk": "0.15", "r1": "0.1", "r2": "0.5", "entry": "0.4", "step": "0.08", "feed": "10", "fp": "5", "ff": "7"}),
            CyclePreset("Single-Width 0.5in Key T-Slot", 7, 1800,
                        {"x1": "-1.0", "y1": "0", "x2": "1.0", "y2": "0", "wid": "0.5", "zbot": "-0.35", "ztop": "-0.2", "thk": "0.15", "r1": "0.1", "r2": "0.5", "entry": "0.35", "step": "0", "feed": "9", "fp": "5", "ff": "9"}),
        ),
    ),
    ExtCycleSpec(
        g=19, sub="dp_npt_thread_mill", cycle_id="x_npt_thread_mill",
        name="NPT THREAD", studio_title="NPT Tapered Thread Mill",
        studio_category="Bores & Threads", group="Holes, threads & edges",
        summary="Conical helical 1:16 NPT pipe thread mill (internal/external, multi-pass).",
        tool="Single-point thread mill", default_tool=7, default_rpm=2800,
        fields=(
            _xy("X", "cx", "cx", "Center X"),
            _xy("Y", "cy", "cy", "Center Y"),
            _f("L", "mdia", "l", "mdia", "Top major dia", "len", 0.8356, hint_note="Blank: 0.8356 (1/2-14 NPT)", studio_kind="len"),
            _f("K", "pitch", "k", "pitch", "Pitch (1/TPI)", "zlen", 0.07143, hint_note="Blank: 0.07143 (14 TPI)", studio_kind="len"),
            _f("T", "ztop", "t", "ztop", "Top face Z", "z", 0.0, hint_note="Blank: 0.0 gauge plane Z", studio_kind="z"),
            _f("Z", "z", "z", "z", "Bottom Z", "z", -0.625, required=True, studio_kind="z"),
            _r1(0.1),
            _r2(0.5),
            _f("A", "taper", "a", "taper", "Taper half-ang", "raw", 1.7899, hint_note="Blank: 1.7899 deg (1:16 NPT)", studio_kind="deg"),
            _f("M", "mode", "m", "mode", "Type (0 int, 1 ext)", "int", 0,
               hint_note="Blank: 0 (internal NPT); 1=external NPT",
               studio_kind="choice",
               choices=(("0", "0 - Internal NPT"), ("1", "1 - External NPT"))),
            _hand(),
            _f("S", "passes", "s", "passes", "Radial passes", "int", 2, hint_note="Blank: 2 radial passes", studio_kind="int"),
            _f("N", "spring", "n", "spring", "Spring passes", "int", 1, hint_note="Blank: 1 spring pass", studio_kind="int"),
            _feed(),
            _plunge(),
        ),
        presets=(
            CyclePreset("1/8-27 NPT Internal (T2 3/16\")", 2, 3600,
                        {"cx": "0", "cy": "0", "mdia": "0.4032", "pitch": "0.03704", "ztop": "0", "z": "-0.375", "r1": "0.1", "r2": "0.5", "taper": "1.7899", "mode": "0", "hand": "0", "passes": "2", "spring": "1", "feed": "8", "fp": "12"}),
            CyclePreset("1/4-18 NPT Internal (T3 1/4\")", 3, 3200,
                        {"cx": "0", "cy": "0", "mdia": "0.5361", "pitch": "0.05556", "ztop": "0", "z": "-0.500", "r1": "0.1", "r2": "0.5", "taper": "1.7899", "mode": "0", "hand": "0", "passes": "2", "spring": "1", "feed": "9", "fp": "12"}),
            CyclePreset("3/8-18 NPT Internal (T5 3/8\")", 5, 3000,
                        {"cx": "0", "cy": "0", "mdia": "0.6715", "pitch": "0.05556", "ztop": "0", "z": "-0.500", "r1": "0.1", "r2": "0.5", "taper": "1.7899", "mode": "0", "hand": "0", "passes": "2", "spring": "1", "feed": "10", "fp": "12"}),
            CyclePreset("1/2-14 NPT Internal (T7 1/2\")", 7, 2800,
                        {"cx": "0", "cy": "0", "mdia": "0.8356", "pitch": "0.07143", "ztop": "0", "z": "-0.625", "r1": "0.1", "r2": "0.5", "taper": "1.7899", "mode": "0", "hand": "0", "passes": "3", "spring": "1", "feed": "10", "fp": "12"}),
            CyclePreset("3/4-14 NPT Internal (T7 1/2\")", 7, 2600,
                        {"cx": "0", "cy": "0", "mdia": "1.0460", "pitch": "0.07143", "ztop": "0", "z": "-0.650", "r1": "0.1", "r2": "0.5", "taper": "1.7899", "mode": "0", "hand": "0", "passes": "3", "spring": "1", "feed": "11", "fp": "12"}),
            CyclePreset("1-11.5 NPT Internal (T11 3/4\")", 11, 2200,
                        {"cx": "0", "cy": "0", "mdia": "1.3082", "pitch": "0.08696", "ztop": "0", "z": "-0.750", "r1": "0.1", "r2": "0.5", "taper": "1.7899", "mode": "0", "hand": "0", "passes": "3", "spring": "1", "feed": "12", "fp": "12"}),
            CyclePreset("1/2-14 NPT External Pipe (T7 1/2\")", 7, 2800,
                        {"cx": "0", "cy": "0", "mdia": "0.8156", "pitch": "0.07143", "ztop": "0", "z": "-0.625", "r1": "0.1", "r2": "0.5", "taper": "1.7899", "mode": "1", "hand": "0", "passes": "3", "spring": "1", "feed": "10", "fp": "12"}),
        ),
    ),
)

EXT_CYCLE_BY_G: dict[int, ExtCycleSpec] = {c.g: c for c in EXT_CYCLES}
EXT_CYCLE_BY_ID: dict[str, ExtCycleSpec] = {c.cycle_id: c for c in EXT_CYCLES}


def emit_specs() -> dict[int, tuple[str, tuple[tuple[str, str, str, float | int], ...]]]:
    """Return {g: (sub_name, ((param, word_key, kind, default), ...))} for emit.py."""
    return {
        c.g: (
            c.sub,
            tuple(
                (f.param, f.word_key, f.kind, 0 if f.default is None else f.default)
                for f in c.fields
                if f.kind not in _SPECIAL_EMIT_KINDS
            ),
        )
        for c in EXT_CYCLES
    }


def _is_mm_units(units: str) -> bool:
    return str(units or "inch").strip().lower() in ("mm", "metric", "millimeter", "millimeters")


def _parse_finite(val: object) -> tuple[bool, float | None]:
    """Return (is_omitted, finite_float_or_None)."""
    if val is None:
        return True, None
    if isinstance(val, bool):
        return False, None
    if isinstance(val, (int, float)):
        num = float(val)
        return False, num if math.isfinite(num) else None
    if isinstance(val, str):
        s = val.strip()
        if not s:
            return True, None
        try:
            num = float(s)
        except ValueError:
            return False, None
        return False, num if math.isfinite(num) else None
    return False, None


def _is_whole(val: float) -> bool:
    return abs(val - round(val)) <= 1e-9


def _resolve_cycle_fields(
    spec: ExtCycleSpec,
    fields: dict | None,
    is_mm: bool,
) -> tuple[dict[str, float | None], set[str]]:
    """Resolve letter/word_key/studio_key/param inputs with emit.py blank defaults."""
    u = 25.4 if is_mm else 1.0
    raw_fields = fields if isinstance(fields, dict) else {}
    used_keys: set[str] = set()
    vals: dict[str, float | None] = {}
    provided: set[str] = set()
    for f in spec.fields:
        matched_key: str | None = None
        for k in (f.letter, f.word_key, f.studio_key, f.param):
            if k in raw_fields and k not in used_keys:
                matched_key = k
                break
        if matched_key is not None:
            used_keys.add(matched_key)
            omitted, num = _parse_finite(raw_fields[matched_key])
            if not omitted:
                vals[f.param] = num
                if num is not None:
                    provided.add(f.param)
                continue
        if f.required or f.default is None or f.kind in _SPECIAL_EMIT_KINDS:
            vals[f.param] = None
        else:
            vals[f.param] = float(f.default) * u if f.kind in ("z", "len", "zlen") else float(f.default)
    return vals, provided


def _check_int_choice(errors: list[str], label: str, val: float | None, allowed: tuple[int, ...]) -> int | None:
    if val is None:
        return None
    if not _is_whole(val) or int(round(val)) not in allowed:
        opts = ", ".join(str(x) for x in allowed)
        errors.append(f"{label} must be one of {{{opts}}}")
        return None
    return int(round(val))


def _check_int_min_max(
    errors: list[str],
    label: str,
    val: float | None,
    *,
    min_val: int | None = None,
    max_val: int | None = None,
) -> int | None:
    if val is None:
        return None
    if not _is_whole(val):
        errors.append(f"{label} must be an integer")
        return None
    iv = int(round(val))
    if min_val is not None and iv < min_val:
        errors.append(f"{label} must be >= {min_val}")
        return None
    if max_val is not None and iv > max_val:
        errors.append(f"{label} must be <= {max_val}")
        return None
    return iv


def _check_common_rates(
    errors: list[str],
    sub: str,
    vals: dict[str, float | None],
    *,
    dz_gt_zero: bool = False,
    step_gt_zero: bool = False,
    has_dz: bool = True,
    has_step: bool = True,
    has_fin: bool = True,
    has_ff: bool = True,
) -> None:
    if has_dz and vals.get("dz") is not None:
        dz = vals["dz"]
        if dz_gt_zero and dz <= 0:
            errors.append(f"{sub}: Z step K must be > 0")
        elif not dz_gt_zero and dz < 0:
            errors.append(f"{sub}: Z step K must be >= 0")
    if has_step and vals.get("step") is not None:
        step = vals["step"]
        if step_gt_zero and step <= 0:
            errors.append(f"{sub}: stepover P must be > 0")
        elif not step_gt_zero and step < 0:
            errors.append(f"{sub}: stepover P must be >= 0")
    if has_fin and vals.get("fin") is not None and vals["fin"] < 0:
        errors.append(f"{sub}: finish stock U must be >= 0")
    if has_ff and vals.get("ff") is not None and vals["ff"] < 0:
        errors.append(f"{sub}: finish feed B must be >= 0")
    if vals.get("f") is not None and vals["f"] <= 0:
        errors.append(f"{sub}: feed F must be > 0")
    if vals.get("fp") is not None and vals["fp"] <= 0:
        errors.append(f"{sub}: plunge feed Q must be > 0")


def _check_bowl_common(
    errors: list[str],
    sub: str,
    vals: dict[str, float | None],
    provided: set[str],
) -> None:
    ztop, zbot = vals["ztop"], vals["zbot"]
    if ztop is not None and zbot is not None and (ztop - zbot) <= 0:
        errors.append(f"{sub}: bottom Z must be below top Z")
    if "r2" in provided and ztop is not None and vals["r2"] is not None and vals["r2"] < ztop:
        errors.append(f"{sub}: clearance W must not be below top Z")
    _check_common_rates(errors, sub, vals, dz_gt_zero=True, has_fin=False, has_ff=False)
    _check_int_choice(errors, f"{sub}: direction D", vals["dir"], (0, 1))


def _check_below_r1(errors: list[str], sub: str, vals: dict[str, float | None], label: str = "depth Z") -> None:
    z, r1 = vals.get("z"), vals.get("r1")
    if z is not None and r1 is not None and z >= r1:
        errors.append(f"{sub}: {label} must be below ref plane R")


def _validate_g1_oval_bowl(
    errors: list[str], sub: str, vals: dict[str, float | None], provided: set[str], tr: float | None, _u: float, _mm: bool
) -> None:
    lx, wy = vals["len_x"], vals["wid_y"]
    if lx is not None and lx <= 0:
        errors.append(f"{sub}: oval length L must be > 0")
    if wy is not None and wy <= 0:
        errors.append(f"{sub}: oval width H must be > 0")
    _check_bowl_common(errors, sub, vals, provided)
    if lx is not None and wy is not None and lx > 0 and wy > 0 and tr is not None:
        min_ab = min(lx, wy) / 2.0
        if min_ab <= tr:
            errors.append(f"{sub}: oval half-axes must be larger than ball radius")
        ztop, zbot = vals["ztop"], vals["zbot"]
        if ztop is not None and zbot is not None and (ztop - zbot) > 0:
            depth = ztop - zbot
            if (min_ab * min_ab / depth) < (tr - 0.0001):
                errors.append(f"{sub}: bottom curvature radius min_ab^2/depth is smaller than ball radius")


def _validate_g2_stadium_bowl(
    errors: list[str], sub: str, vals: dict[str, float | None], provided: set[str], tr: float | None, _u: float, _mm: bool
) -> None:
    slen, wid = vals["slen"], vals["wid"]
    if slen is not None and slen <= 0:
        errors.append(f"{sub}: overall length L must be > 0")
    if wid is not None and wid <= 0:
        errors.append(f"{sub}: channel width H must be > 0")
    if slen is not None and wid is not None and slen > 0 and wid > 0 and slen < (wid - 0.0001):
        errors.append(f"{sub}: overall length L must be >= channel width H")
    if wid is not None and wid > 0 and tr is not None and (wid / 2.0) <= tr:
        errors.append(f"{sub}: channel width H must be larger than ball diameter")
    ztop, zbot = vals["ztop"], vals["zbot"]
    if ztop is not None and zbot is not None and wid is not None and wid > 0:
        depth = ztop - zbot
        if depth > 0 and depth > (wid / 2.0 + 0.0001):
            errors.append(f"{sub}: depth must not exceed channel radius H/2")
    _check_bowl_common(errors, sub, vals, provided)


def _validate_g3_dish_sphere(
    errors: list[str], sub: str, vals: dict[str, float | None], provided: set[str], tr: float | None, _u: float, _mm: bool
) -> None:
    dia = vals["dia"]
    if dia is not None and dia <= 0:
        errors.append(f"{sub}: opening diameter L must be > 0")
    mode = _check_int_choice(errors, f"{sub}: mode M", vals["mode"], (0, 1))
    _check_bowl_common(errors, sub, vals, provided)
    ztop, zbot = vals["ztop"], vals["zbot"]
    if ztop is not None and zbot is not None and dia is not None and dia > 0:
        h = ztop - zbot
        r_open = dia / 2.0
        if h > 0:
            if h > (r_open + 0.0001):
                errors.append(f"{sub}: depth must not exceed opening radius L/2")
            elif mode == 0 and tr is not None:
                rs = (r_open * r_open + h * h) / (2.0 * h)
                if rs <= tr:
                    errors.append(f"{sub}: dish sphere radius must exceed ball radius")


def _validate_g4_cone_bore(
    errors: list[str], sub: str, vals: dict[str, float | None], provided: set[str], tr: float | None, _u: float, _mm: bool
) -> None:
    tdia, bdia = vals["tdia"], vals["bdia"]
    if tdia is not None and tdia <= 0:
        errors.append(f"{sub}: top diameter L must be > 0")
    if bdia is not None and bdia < 0:
        errors.append(f"{sub}: bottom diameter H must be >= 0")
    if tdia is not None and bdia is not None and tdia > 0 and bdia >= 0 and tdia < bdia:
        errors.append(f"{sub}: top diameter L must be >= bottom diameter H")
    mode = _check_int_choice(errors, f"{sub}: mode M", vals["mode"], (0, 1))
    _check_bowl_common(errors, sub, vals, provided)
    if tr is not None and tdia is not None and tdia > 0:
        rt = tdia / 2.0
        if rt <= tr:
            errors.append(f"{sub}: top radius L/2 must exceed tool radius")
        ztop, zbot = vals["ztop"], vals["zbot"]
        if (
            mode is not None
            and bdia is not None
            and tdia >= bdia >= 0
            and ztop is not None
            and zbot is not None
            and (ztop - zbot) > 0
        ):
            rb = bdia / 2.0
            h = ztop - zbot
            dr = rt - rb
            ball_extra = (tr * (math.hypot(dr, h) - dr) / h) if mode == 1 else tr
            if rb < (ball_extra - 0.0001):
                errors.append(f"{sub}: bottom diameter H is too small for tool without overcut")


def _validate_g5_slot(
    errors: list[str], sub: str, vals: dict[str, float | None], _provided: set[str], tr: float | None, _u: float, _mm: bool
) -> None:
    length, wid = vals["length"], vals["wid"]
    if length is not None and length <= 0:
        errors.append(f"{sub}: length L must be > 0")
    if wid is not None and wid <= 0:
        errors.append(f"{sub}: slot width H must be > 0")
    if length is not None and wid is not None and length > 0 and wid > 0 and length < wid:
        errors.append(f"{sub}: length L must be >= width H")
    if tr is not None and wid is not None and wid > 0 and (wid / 2.0) < tr:
        errors.append(f"{sub}: slot width H is narrower than tool diameter")
    _check_below_r1(errors, sub, vals)
    _check_common_rates(errors, sub, vals)
    _check_int_choice(errors, f"{sub}: direction D", vals["dir"], (0, 1))


def _validate_g6_trochoid_slot(
    errors: list[str], sub: str, vals: dict[str, float | None], _provided: set[str], tr: float | None, _u: float, _mm: bool
) -> None:
    length, wid = vals["length"], vals["wid"]
    if length is not None and length <= 0:
        errors.append(f"{sub}: length L must be > 0")
    if wid is not None and wid <= 0:
        errors.append(f"{sub}: slot width H must be > 0")
    if length is not None and wid is not None and length > 0 and wid > 0 and length < wid:
        errors.append(f"{sub}: length L must be >= width H")
    if tr is not None and wid is not None and wid > 0 and (wid / 2.0 - tr) <= 0.005:
        errors.append(f"{sub}: slot width H must exceed tool diameter for trochoidal loops")
    _check_below_r1(errors, sub, vals)
    _check_common_rates(errors, sub, vals, step_gt_zero=True, has_fin=False, has_ff=False)
    _check_int_choice(errors, f"{sub}: direction D", vals["dir"], (0, 1))


def _validate_g7_ellipse(
    errors: list[str], sub: str, vals: dict[str, float | None], _provided: set[str], tr: float | None, _u: float, _mm: bool
) -> None:
    lx, wy = vals["len_x"], vals["wid_y"]
    if lx is not None and lx <= 0:
        errors.append(f"{sub}: major diameter L must be > 0")
    if wy is not None and wy <= 0:
        errors.append(f"{sub}: minor diameter H must be > 0")
    ptype = _check_int_choice(errors, f"{sub}: type M", vals["type"], (0, 1, 2))
    _check_below_r1(errors, sub, vals)
    _check_common_rates(errors, sub, vals)
    _check_int_choice(errors, f"{sub}: direction D", vals["dir"], (0, 1))
    if tr is not None and ptype in (0, 1) and lx is not None and wy is not None and lx > 0 and wy > 0:
        if min(lx, wy) / 2.0 <= tr:
            errors.append(f"{sub}: ellipse half-axes must exceed tool radius")


def _validate_g8_polygon(
    errors: list[str], sub: str, vals: dict[str, float | None], _provided: set[str], tr: float | None, _u: float, _mm: bool
) -> None:
    _check_int_min_max(errors, f"{sub}: sides S", vals["sides"], min_val=3, max_val=24)
    fdia, cr = vals["fdia"], vals["cr"]
    if fdia is not None and fdia <= 0:
        errors.append(f"{sub}: across-flats size L must be > 0")
    if cr is not None and cr < 0:
        errors.append(f"{sub}: corner radius C must be >= 0")
    if fdia is not None and cr is not None and fdia > 0 and cr >= (fdia / 2.0):
        errors.append(f"{sub}: corner radius C must be < half flat size L/2")
    ptype = _check_int_choice(errors, f"{sub}: type M", vals["type"], (0, 1, 2))
    _check_below_r1(errors, sub, vals)
    _check_common_rates(errors, sub, vals)
    _check_int_choice(errors, f"{sub}: direction D", vals["dir"], (0, 1))
    if tr is not None and ptype in (0, 1) and fdia is not None and fdia > 0 and (fdia / 2.0) <= tr:
        errors.append(f"{sub}: inscribed radius L/2 must exceed tool radius")


def _validate_g9_keyway(
    errors: list[str], sub: str, vals: dict[str, float | None], _provided: set[str], tr: float | None, _u: float, _mm: bool
) -> None:
    length, wid = vals["length"], vals["wid"]
    if length is not None and length <= 0:
        errors.append(f"{sub}: keyway length L must be > 0")
    if wid is not None and wid <= 0:
        errors.append(f"{sub}: keyway width H must be > 0")
    if tr is not None and wid is not None and wid > 0 and (wid / 2.0) < tr:
        errors.append(f"{sub}: keyway width H must be >= tool diameter")
    if tr is not None and length is not None and length > 0 and length < tr:
        errors.append(f"{sub}: keyway length L must be >= tool radius")
    _check_below_r1(errors, sub, vals)
    _check_common_rates(errors, sub, vals, has_step=False)
    _check_int_choice(errors, f"{sub}: direction D", vals["dir"], (0, 1))


def _validate_g10_face_mill(
    errors: list[str], sub: str, vals: dict[str, float | None], _provided: set[str], _tr: float | None, _u: float, _mm: bool
) -> None:
    if vals["w"] is not None and vals["w"] <= 0:
        errors.append(f"{sub}: stock width L must be > 0")
    if vals["h"] is not None and vals["h"] <= 0:
        errors.append(f"{sub}: stock height H must be > 0")
    if vals["over"] is not None and vals["over"] < 0:
        errors.append(f"{sub}: edge overhang V must be >= 0")
    _check_below_r1(errors, sub, vals)
    _check_common_rates(errors, sub, vals)


def _validate_g11_rect_boss(
    errors: list[str], sub: str, vals: dict[str, float | None], _provided: set[str], _tr: float | None, _u: float, _mm: bool
) -> None:
    bw, bh, cr, sw, sh = vals["bw"], vals["bh"], vals["cr"], vals["sw"], vals["sh"]
    if bw is not None and bw <= 0:
        errors.append(f"{sub}: boss width L must be > 0")
    if bh is not None and bh <= 0:
        errors.append(f"{sub}: boss height H must be > 0")
    if bw is not None and sw is not None and bw > 0 and sw <= bw:
        errors.append(f"{sub}: stock width I must be larger than boss width L")
    if bh is not None and sh is not None and bh > 0 and sh <= bh:
        errors.append(f"{sub}: stock height J must be larger than boss height H")
    if cr is not None:
        if cr < 0:
            errors.append(f"{sub}: corner radius C must be >= 0")
        elif (bw is not None and bw > 0 and cr > bw / 2.0) or (bh is not None and bh > 0 and cr > bh / 2.0):
            errors.append(f"{sub}: corner radius C exceeds half boss size")
    _check_below_r1(errors, sub, vals, label="floor Z")
    _check_common_rates(errors, sub, vals)
    _check_int_choice(errors, f"{sub}: direction D", vals["dir"], (0, 1))
    fin = vals["fin"]
    if (
        fin is not None
        and fin >= 0
        and bw is not None
        and bh is not None
        and sw is not None
        and sh is not None
        and sw > bw > 0
        and sh > bh > 0
    ):
        if ((sw - bw) / 2.0 - fin) < 0 or ((sh - bh) / 2.0 - fin) < 0:
            errors.append(f"{sub}: finish stock U exceeds stock-to-boss allowance")


def _validate_g12_circ_boss(
    errors: list[str], sub: str, vals: dict[str, float | None], _provided: set[str], _tr: float | None, _u: float, _mm: bool
) -> None:
    bdia, sdia, fin = vals["bdia"], vals["sdia"], vals["fin"]
    if bdia is not None and bdia <= 0:
        errors.append(f"{sub}: boss diameter L must be > 0")
    if bdia is not None and sdia is not None and bdia > 0 and sdia <= bdia:
        errors.append(f"{sub}: stock diameter I must exceed boss diameter L")
    _check_below_r1(errors, sub, vals, label="floor Z")
    _check_common_rates(errors, sub, vals)
    _check_int_choice(errors, f"{sub}: direction D", vals["dir"], (0, 1))
    if fin is not None and fin >= 0 and bdia is not None and sdia is not None and sdia > bdia > 0:
        if ((sdia - bdia) / 2.0 - fin) < 0:
            errors.append(f"{sub}: finish stock U exceeds stock-to-boss radial allowance")


def _validate_g13_helix_bore(
    errors: list[str], sub: str, vals: dict[str, float | None], _provided: set[str], tr: float | None, _u: float, _mm: bool
) -> None:
    dia = vals["dia"]
    if dia is not None and dia <= 0:
        errors.append(f"{sub}: bore diameter L must be > 0")
    if tr is not None and dia is not None and dia > 0 and (dia / 2.0 - tr) <= 0.001:
        errors.append(f"{sub}: bore diameter L must exceed tool diameter")
    _check_below_r1(errors, sub, vals)
    if vals["pitch"] is not None and vals["pitch"] <= 0:
        errors.append(f"{sub}: helix pitch K must be > 0")
    _check_common_rates(errors, sub, vals, has_dz=False, has_step=False)
    _check_int_choice(errors, f"{sub}: direction D", vals["dir"], (0, 1))


def _validate_g14_thread_mill(
    errors: list[str], sub: str, vals: dict[str, float | None], _provided: set[str], tr: float | None, _u: float, _mm: bool
) -> None:
    mdia, pitch = vals["mdia"], vals["pitch"]
    if mdia is not None and mdia <= 0:
        errors.append(f"{sub}: major diameter L must be > 0")
    if pitch is not None and pitch <= 0:
        errors.append(f"{sub}: thread pitch K must be > 0")
    _check_below_r1(errors, sub, vals, label="thread bottom Z")
    mode = _check_int_choice(errors, f"{sub}: mode M", vals["mode"], (0, 1))
    _check_int_choice(errors, f"{sub}: hand D", vals["hand"], (0, 1))
    _check_int_min_max(errors, f"{sub}: passes S", vals["passes"], min_val=1)
    _check_common_rates(errors, sub, vals, has_dz=False, has_step=False, has_fin=False, has_ff=False)
    if mdia is not None and pitch is not None and mdia > 0 and pitch > 0:
        r_minor = mdia / 2.0 - 0.6134 * pitch
        if mode == 0:
            if tr is not None and r_minor <= (tr + 0.001):
                errors.append(f"{sub}: cutter radius exceeds internal thread minor radius")
            elif tr is None and r_minor <= 0:
                errors.append(f"{sub}: pitch K is too coarse for internal thread diameter L")
        elif mode == 1 and r_minor <= 0:
            errors.append(f"{sub}: pitch K is too coarse for external thread diameter L")


def _validate_hole_common(errors: list[str], sub: str, vals: dict[str, float | None]) -> None:
    cyc = vals["cyc"]
    if cyc is None:
        return
    if _is_whole(cyc) and int(round(cyc)) == 6:
        errors.append(f"{sub}: cycle M=6 is ConvoMill load position, not a hole cycle")
        return
    cyc_i = _check_int_choice(errors, f"{sub}: hole cycle M", cyc, (0, 1, 2, 3, 4, 5, 7, 8))
    if cyc_i is None:
        return
    if cyc_i != 0:
        _check_below_r1(errors, sub, vals)
        if cyc_i != 8 and vals["f"] is not None and vals["f"] <= 0:
            errors.append(f"{sub}: drill feed F must be > 0")
        if vals["dwell"] is not None and vals["dwell"] < 0:
            errors.append(f"{sub}: dwell E must be >= 0")
    if cyc_i == 3:
        if vals["peck"] is not None and vals["peck"] < 0:
            errors.append(f"{sub}: peck depth P must be >= 0")
        if vals["pclr"] is not None and vals["pclr"] < 0:
            errors.append(f"{sub}: peck clearance U must be >= 0")
    if cyc_i == 8 and vals["pitch"] is not None:
        if vals["pitch"] < 0:
            errors.append(f"{sub}: tap pitch K must be >= 0")
        elif vals["pitch"] == 0 and vals["f"] is not None and vals["f"] <= 0:
            errors.append(f"{sub}: drill feed F must be > 0 when tap pitch K is 0")


def _validate_g15_hole_line(
    errors: list[str], sub: str, vals: dict[str, float | None], _provided: set[str], _tr: float | None, _u: float, _mm: bool
) -> None:
    n_i = _check_int_min_max(errors, f"{sub}: hole count N", vals["n"], min_val=1)
    if n_i is not None and n_i > 1 and vals["dx"] is not None and vals["dx"] == 0:
        errors.append(f"{sub}: spacing I cannot be 0 when hole count N > 1")
    skip_i = _check_int_min_max(errors, f"{sub}: skip hole S", vals["skip"], min_val=0)
    if skip_i is not None and n_i is not None:
        if skip_i > n_i:
            errors.append(f"{sub}: skip hole S ({skip_i}) exceeds hole count N ({n_i})")
        elif n_i == 1 and skip_i == 1:
            errors.append(f"{sub}: cannot skip sole hole (N=1, S=1)")
    _validate_hole_common(errors, sub, vals)


def _validate_g16_hole_grid(
    errors: list[str], sub: str, vals: dict[str, float | None], _provided: set[str], _tr: float | None, _u: float, _mm: bool
) -> None:
    nx_i = _check_int_min_max(errors, f"{sub}: X columns N", vals["nx"], min_val=1)
    ny_i = _check_int_min_max(errors, f"{sub}: Y rows H", vals["ny"], min_val=1)
    if nx_i is not None and nx_i > 1 and vals["dx"] is not None and vals["dx"] == 0:
        errors.append(f"{sub}: X spacing I cannot be 0 when columns N > 1")
    if ny_i is not None and ny_i > 1 and vals["dy"] is not None and vals["dy"] == 0:
        errors.append(f"{sub}: Y spacing J cannot be 0 when rows H > 1")
    _check_int_choice(errors, f"{sub}: order S", vals["zig"], (0, 1))
    _validate_hole_common(errors, sub, vals)


def _validate_g17_chamfer(
    errors: list[str], sub: str, vals: dict[str, float | None], _provided: set[str], tr: float | None, _u: float, is_mm: bool
) -> None:
    dia, cw, tipd, ang = vals["dia"], vals["cw"], vals["tipd"], vals["ang"]
    if dia is not None and dia <= 0:
        errors.append(f"{sub}: hole/boss diameter L must be > 0")
    if cw is not None and cw <= 0:
        errors.append(f"{sub}: chamfer width U must be > 0")
    if tipd is not None and tipd < 0:
        errors.append(f"{sub}: tool tip flat T must be >= 0")
    if tr is not None and tipd is not None and tipd >= (2.0 * tr):
        errors.append(f"{sub}: tool tip diameter T must be smaller than tool diameter")
    if ang is not None and (ang < 10.0 or ang > 170.0):
        errors.append(f"{sub}: tool included angle A must be in 10..170 deg")
    mode = _check_int_choice(errors, f"{sub}: mode M", vals["mode"], (0, 1))
    ztop, r1 = vals["ztop"], vals["r1"]
    if ztop is not None and r1 is not None and ztop >= r1:
        errors.append(f"{sub}: top surface Z must be below ref plane R")
    _check_common_rates(errors, sub, vals, has_dz=False, has_step=False, has_fin=False, has_ff=False)
    _check_int_choice(errors, f"{sub}: direction D", vals["dir"], (0, 1))
    mrg = 0.05 if is_mm else 0.002
    if tr is not None and cw is not None and tipd is not None and cw > 0 and 0 <= tipd < (2.0 * tr):
        flute_w = tr - tipd / 2.0
        if cw >= (flute_w - 2.0 * mrg):
            errors.append(f"{sub}: chamfer width U exceeds conical flute radial width")
    if dia is not None and dia > 0:
        r_part = dia / 2.0
        if mode == 0 and tipd is not None and tipd >= 0 and r_part < (tipd / 2.0):
            errors.append(f"{sub}: hole radius L/2 is smaller than tool tip radius T/2")
        if mode == 1 and cw is not None and cw > 0 and cw >= r_part:
            errors.append(f"{sub}: chamfer width U exceeds boss radius L/2")


def _validate_g18_tslot(
    errors: list[str], sub: str, vals: dict[str, float | None], _provided: set[str], tr: float | None, u: float, _mm: bool
) -> None:
    x1, y1, x2, y2 = vals["x1"], vals["y1"], vals["x2"], vals["y2"]
    if x1 is not None and y1 is not None:
        x2_eff = x2 if x2 is not None else x1 + 3.0 * u
        y2_eff = y2 if y2 is not None else y1
        if math.hypot(x2_eff - x1, y2_eff - y1) <= 0.001:
            errors.append(f"{sub}: start (X, Y) and end (I, J) points must differ")
    elif x1 is not None and x2 is not None and y1 is None and y2 is None:
        if abs(x2 - x1) <= 0.001:
            errors.append(f"{sub}: start X and end I points must differ")
    wid, thk = vals["wid"], vals["thk"]
    if wid is not None and wid <= 0:
        errors.append(f"{sub}: slot width L must be > 0")
    if thk is not None and thk <= 0:
        errors.append(f"{sub}: cutter thickness K must be > 0")
    if tr is not None and wid is not None and wid > 0 and wid < (2.0 * tr - 0.0005):
        errors.append(f"{sub}: slot width L must be >= tool diameter")
    zbot, ztop, r1 = vals["zbot"], vals["ztop"], vals["r1"]
    if ztop is not None and r1 is not None and ztop >= r1:
        errors.append(f"{sub}: ceiling T must be below ref plane R")
    if zbot is not None and ztop is not None:
        if zbot >= ztop:
            errors.append(f"{sub}: floor Z must be below ceiling T")
        elif thk is not None and thk > 0 and (ztop - zbot) < (thk - 0.0005):
            errors.append(f"{sub}: undercut height (T - Z) is thinner than cutter thickness K")
    entry = vals["entry"]
    if entry is not None:
        if entry <= 0 or (tr is not None and entry <= (tr + 0.0005)):
            errors.append(f"{sub}: lead-in offset U must exceed cutter radius")
    _check_common_rates(errors, sub, vals, has_dz=False, has_fin=False)


def _validate_g19_npt_thread_mill(
    errors: list[str], sub: str, vals: dict[str, float | None], _provided: set[str], tr: float | None, _u: float, is_mm: bool
) -> None:
    mdia, pitch = vals["mdia"], vals["pitch"]
    if mdia is not None and mdia <= 0:
        errors.append(f"{sub}: top major diameter L must be > 0")
    if pitch is not None and pitch <= 0:
        errors.append(f"{sub}: thread pitch K must be > 0")
    ztop, z, r1, taper = vals["ztop"], vals["z"], vals["r1"], vals["taper"]
    if ztop is not None and z is not None and z >= ztop:
        errors.append(f"{sub}: thread bottom Z must be below top face T")
    if ztop is not None and r1 is not None and r1 < ztop:
        errors.append(f"{sub}: ref plane R must not be below top face T")
    if taper is not None and (taper < 0.0 or taper >= 45.0):
        errors.append(f"{sub}: taper half-angle A must be in [0, 45) deg")
    mode = _check_int_choice(errors, f"{sub}: mode M", vals["mode"], (0, 1))
    _check_int_choice(errors, f"{sub}: hand D", vals["hand"], (0, 1))
    _check_int_min_max(errors, f"{sub}: passes S", vals["passes"], min_val=1)
    _check_int_min_max(errors, f"{sub}: spring passes N", vals["spring"], min_val=0)
    _check_common_rates(errors, sub, vals, has_dz=False, has_step=False, has_fin=False, has_ff=False)
    min_clr = 0.025 if is_mm else 0.001
    if mdia is not None and pitch is not None and mdia > 0 and pitch > 0:
        th_h = 0.800 * pitch
        if mode == 1 and (mdia / 2.0 - th_h) <= 0:
            errors.append(f"{sub}: pitch K is too coarse for external NPT diameter L")
        elif (
            mode == 0
            and ztop is not None
            and z is not None
            and z < ztop
            and taper is not None
            and 0.0 <= taper < 45.0
        ):
            depth = ztop - z
            r_maj_bot = mdia / 2.0 - math.tan(math.radians(taper)) * depth
            r_minor_bot = r_maj_bot - th_h
            if tr is not None and r_minor_bot <= (tr + min_clr):
                errors.append(f"{sub}: cutter radius exceeds internal NPT minor radius at bottom Z")
            elif tr is None and r_minor_bot <= 0:
                errors.append(f"{sub}: pitch K or taper A leaves no internal NPT minor radius at bottom Z")


_CYCLE_VALIDATORS = {
    1: _validate_g1_oval_bowl,
    2: _validate_g2_stadium_bowl,
    3: _validate_g3_dish_sphere,
    4: _validate_g4_cone_bore,
    5: _validate_g5_slot,
    6: _validate_g6_trochoid_slot,
    7: _validate_g7_ellipse,
    8: _validate_g8_polygon,
    9: _validate_g9_keyway,
    10: _validate_g10_face_mill,
    11: _validate_g11_rect_boss,
    12: _validate_g12_circ_boss,
    13: _validate_g13_helix_bore,
    14: _validate_g14_thread_mill,
    15: _validate_g15_hole_line,
    16: _validate_g16_hole_grid,
    17: _validate_g17_chamfer,
    18: _validate_g18_tslot,
    19: _validate_g19_npt_thread_mill,
}


def validate_cycle_geometry(
    g: int,
    fields: dict,
    tool_dia: float | None = None,
    units: str = "inch",
) -> list[str]:
    """Validate Event (X) cycle geometry against linuxcnc/subroutines/dp_*.ngc (abort, ...) rules.

    Args:
        g: Extended cycle G number (1..19).
        fields: Mapping keyed by ConvoMill letter (``"L"``), ``studio_key``
            (``"lx"``), ``param`` (``"len_x"``), or ``word_key`` (``"l"``).
            Omitted/None/empty optional fields use their real blank defaults
            (scaled by 25.4 in ``mm`` mode for Z/length fields); omitted
            required fields (such as ``Z``) or non-finite values skip the
            checks that depend on them. In G1..G4, omitted ``W`` (``r2``) is
            auto-raised by ``emit.py`` above ``ztop`` and therefore skipped.
        tool_dia: Active tool diameter in ``units``. When ``None``, non-finite,
            or ``<= 0`` (e.g., ``0`` when no tool is loaded or diameter is
            unset), tool-diameter-dependent checks (including the subroutine
            tool-table ``#5410 > 0`` requirement) are skipped cleanly so valid
            geometry is not rejected before a tool is selected.
        units: ``"inch"`` (default) or ``"mm"``. ``dp_chamfer`` (G17) and
            ``dp_npt_thread_mill`` (G19) scale their ``#<_metric>`` clearances
            accordingly, while subroutines using literal tolerances in
            ``linuxcnc/subroutines/dp_*.ngc`` are matched directly.

    Returns:
        List of diagnostic error strings (empty when valid).
    """
    spec = EXT_CYCLE_BY_G.get(g)
    if spec is None:
        return [f"unknown extended cycle G{g} (valid G1..G19)"]
    is_mm = _is_mm_units(units)
    u = 25.4 if is_mm else 1.0
    vals, provided = _resolve_cycle_fields(spec, fields, is_mm)
    _omitted_td, parsed_td = _parse_finite(tool_dia)
    tr = (parsed_td / 2.0) if (parsed_td is not None and parsed_td > 0.0) else None
    errors: list[str] = []
    _CYCLE_VALIDATORS[g](errors, spec.sub, vals, provided, tr, u, is_mm)
    return errors
