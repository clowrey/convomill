"""Whether anything can move behind this service: login.py asks, because nothing may move there before a password is set.

nothing_moves(backend) is True only for the mock machine and for a LinuxCNC whose whole configuration is known here to
drive nothing. Every doubt is a machine: a file that can't be read, a HAL component that isn't on the list below, a
line that isn't understood. A name alone is not enough: a mill's configuration is often a changed copy of a simulator's.
What somebody loads into HAL by hand afterwards (halcmd) is not seen."""
from __future__ import annotations

import os
import re
import time
from pathlib import Path

import folders

from run_log import is_simulator

# LinuxCNC's realtime components that only calculate, or only pretend. No driver of a card, a bus, a port or a pin is among them.
REALTIME = frozenset("""
    trivkins corexykins maxkins rotatekins genserkins genhexkins pumakins scarakins tripodkins lineardeltakins rotarydeltakins 5axiskins
    motmod homemod tpmod threads
    sim_axis_hardware sim_encoder sim_home_switch sim_matrix_kb sim_parport sim_spindle siggen
    abs abs_s32 and2 biquad blend charge_pump clarke2 clarke3 clarkeinv comp constant conv_bit_float conv_bit_s32 conv_bit_u32 conv_float_s32
    conv_float_u32 conv_s32_bit conv_s32_float conv_s32_u32 conv_u32_bit conv_u32_float conv_u32_s32 counter dbounce ddt deadzone debounce
    demux differential div2 edge encoder encoder_ratio enum estop_latch flipflop gearchange hypot ilowpass integ invert knob2float limit1 limit2
    limit3 limit_axis lincurve logic lowpass lut5 maj3 match8 minmax modmath moveoff mult2 multiclick multiswitch mux16 mux2 mux4 mux8
    mux_generic near not offset oneshot or2 pid sample_hold scale scaled_s32_sums select8 sphereprobe spindle spindle_monitor sum2 supply time
    timedelay timedelta toggle toggle2nist tof ton tristate_bit tristate_float updown wcomp weighted_sum xor2""".split())
# halcmd's other commands: they only join and set what is loaded. It puts in [SECTION]NAME and $NAME before it looks for the command, so a line that
# begins with one can be any of them: it is on no list
COMMANDS = frozenset("""
    addf alias delf delsig echo getp gets getsource linkpp linkps linksp list lock net newsig print ptype save setp sets show start status stop stype
    unalias unecho unlinkp unlock waitusr""".split())
PROGRAMS = frozenset({"hal_manualtoolchange", "lineardelta", "rotarydelta"})       # what loadusr may start
PRETEND = folders.REPO / "linuxcnc/practice-machine/pretend_probe.py"      # this simulator's touch probe and block
OWN_SCRIPTS = frozenset({"basic_sim.tcl"})      # LinuxCNC's own simulator in Tcl, which can't be read as lines: only from its own library
LIBRARY = Path("/usr/share/linuxcnc/hallib")
DEEP = 8                    # HAL files that load each other
AGAIN_S = 10.0              # the HAL files are read again after this long


def _library() -> list[Path]:
    said = os.environ.get("HALLIB_DIR", "")
    return [LIBRARY] + ([Path(said)] if said else [])


def _find(name: str, beside: Path) -> Path | None:
    """a HAL file as LinuxCNC finds it"""
    only = name.startswith("LIB:")
    name = name[4:] if only else name
    for d in ([] if only else [beside]) + _library():
        p = d / os.path.expanduser(name)
        if p.is_file():
            return p
    return None


def _pretends(line: str, words: dict[str, str], here: Path, depth: int) -> bool:
    """Whether this line of a HAL file brings in nothing that drives something."""
    part = line.split()
    if not part:
        return True
    if part[0] == "loadrt" and len(part) > 1:
        name = part[1]
        if name.startswith("["):
            name = words.get(name, "")
        return name in REALTIME
    if part[0] == "loadusr":
        rest = part[1:]
        while rest and rest[0].startswith("-"):
            rest = rest[2:] if rest[0].startswith("-Wn") else rest[1:]
        if len(rest) == 2 and rest[0] == "python3" and Path(rest[1]).name == rest[1] == PRETEND.name:
            p = here / rest[1]                      # (its name says nothing: only that very script pretends)
            return p.is_file() and p.read_bytes() == PRETEND.read_bytes()
        return bool(rest) and rest[0] in PROGRAMS
    if part[0] == "source":
        return len(part) == 2 and _harmless(part[1], here, words, depth + 1)
    return part[0] in COMMANDS and not re.search(r"\bload(rt|usr)\b", line)


def _harmless(name: str, beside: Path, words: dict[str, str], depth: int = 0) -> bool:
    p = _find(name, beside)
    if p is None or depth > DEEP:
        return False
    if p.name in OWN_SCRIPTS and p.parent.resolve() in {d.resolve() for d in _library()}:
        return True
    if p.suffix.lower() != ".hal":
        return False
    text = re.sub(r"\\\r?\n", " ", p.read_text(encoding="utf-8", errors="strict"))
    return all(_pretends(re.sub(r"#.*", "", ln), words, p.parent, depth) for ln in text.splitlines())


def simulated(ini) -> bool:
    """A configuration that says it is a simulator, and whose HAL files load nothing but what is listed above."""
    try:
        ini = Path(ini)
        if not is_simulator(ini):
            return False
        text = ini.read_text(encoding="utf-8", errors="strict")
        if re.search(r"^\s*#INCLUDE\b", text, re.M) or re.search(r"\\\s*$", text, re.M):
            return False                    # lines that are not all here to be read
        said = re.findall(r"^\s*(\w+)\s*=[ \t]*(.*?)\s*$", text, re.M)
        if any(k == "APP" for k, _v in said):
            return False                    # programs of somebody's own, started beside it
        if any(sum(k == name for k, _v in said) > 1 for name in ("KINEMATICS", "EMCMOT")):
            return False                    # which of them counts?
        of = {k: v.split()[0] for k, v in said if k in ("KINEMATICS", "EMCMOT") and v}
        words = {"[KINS]KINEMATICS": of.get("KINEMATICS", ""), "[KINS](KINEMATICS)": of.get("KINEMATICS", ""),
                 "[EMCMOT]EMCMOT": of.get("EMCMOT", ""), "[EMCMOT](EMCMOT)": of.get("EMCMOT", "")}
        files = [v for k, v in said if k in ("HALFILE", "POSTGUI_HALFILE") and v]
        lines = [v for k, v in said if k in ("HALCMD", "POSTGUI_HALCMD")]
        return (bool(files) and all(_harmless(v.split()[0], ini.parent, words) for v in files)
                and all(_pretends(re.sub(r"#.*", "", v), words, ini.parent, 0) for v in lines))
    except (OSError, ValueError, TypeError, IndexError):
        return False


class Hardware:
    """there(): whether something may move. Asked at every request while no password is set, so the answer is kept for some seconds while
    LinuxCNC runs the same unchanged INI file."""

    def __init__(self, backend):
        self.backend = backend
        try:
            self.mock = backend.poll().backend_name == "mock"
        except Exception:  # noqa: BLE001  no answer is no mock machine
            self.mock = False
        self._of: tuple = (None, True, 0.0)

    def in_doubt(self) -> bool:
        """It calls itself a simulator, and is taken for a machine all the same."""
        try:
            return self.there() and is_simulator(Path(str(self.backend.stat.ini_filename or "")))
        except (AttributeError, OSError, ValueError):
            return False

    def there(self) -> bool:
        if self.mock:
            return False
        try:
            # the INI that LinuxCNC itself says it runs: the one this service was started with may be another
            ini = Path(str(self.backend.stat.ini_filename or ""))
            at = ini.stat()
            key = (str(ini), at.st_mtime_ns, at.st_size, at.st_ino)
        except (AttributeError, OSError, ValueError):
            return True
        was, now = self._of, time.monotonic()
        if was[0] != key or now - was[2] > AGAIN_S:
            was = self._of = (key, not simulated(ini), now)
        return was[1]
