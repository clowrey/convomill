"""drive_status.py - servo drive and EtherCAT state for the STATUS page.

What the operator needs on the first day with real drives: is the bus in OP, what state each
drive is in, which alarm it reports, how much torque and following error it has, and why E-stop
is latched. server.py calls for_backend() from status_dict(); everything else is in this file.

Where the names come from (checked against the files, not guessed):
  lcec.0.link-up / all-op / slaves-responding           linuxcnc-ethercat src/lcec_main.c
  lcec.0.drive-x.slave-online / slave-oper              linuxcnc-ethercat src/lcec_main.c
  lcec.0.drive-x.error-code / actual-torque-pct / following-error / actual-velocity-rpm /
      neg-limit / pos-limit                             ../convomill-ethercat/ethercat-conf.xml
  cia-x.state / enabled / fault / warning / scale       ../components/cia402_csp.comp
  estop-or.in-00..04, estop-or.or                       ../convomill-ethercat/convomill-ethercat.hal
      (00 external E-stop, 01 bus not in OP, 02/03/04 drive X/Y/Z fault)
  joint.N.amp-enable-out / f-error / f-error-lim        LinuxCNC 2.9 motion(9)

Reading HAL: hal.get_value() of LinuxCNC's python module, and only through the module object the
backend already holds (LinuxCNCBackend._hal). get_value raises "Cannot call before creating
component" in a process that has no HAL component, and the backend's component (dp-tc-<pid>) can
fail to start; then _hal is None and this module reports "HAL not attached" instead of reading.
This module never creates a HAL component and never starts halcmd, so with no HAL (demo, mock
machine) it cannot block: it answers "no drives (demo)". A missing pin reads as None.

Alarm numbers: the drive sends the CiA 402 error code (object 603Fh), not its AL number. The
table below is section 12.5.2 "Alarm list" of the ASDA-B3 manual (2023-10-25), copied whole.
Many AL numbers share one code (7305h is 44 different alarms, most of them encoder alarms), so a code is
shown as one AL number only when the table has exactly one entry for it; otherwise the text
says to read the number on the drive's display. Not verified on a drive: whether the B3-E puts
WARN-class alarms (AL013 emergency stop, AL003 undervoltage, AL014/AL015 limits) into 603Fh
while it is not in the Fault state.

Torque and following-error peaks are sampled 10 times a second by this service, not every servo
cycle, so a short spike can be missed. They restart at each POWER on.
"""
from __future__ import annotations

import threading
import time
import weakref

EXPECTED_DRIVES = 3
SAMPLE_HZ = 10.0
# (axis letter, joint number, lcec slave name, cia402_csp instance, estop-or input)
AXES = (
    ("X", 0, "drive-x", "cia-x", "in-02"),
    ("Y", 1, "drive-y", "cia-y", "in-03"),
    ("Z", 2, "drive-z", "cia-z", "in-04"),
)
# cia402_csp "state" pin, 0..7
CIA_STATES = (
    "NOT READY TO SWITCH ON", "SWITCH ON DISABLED", "READY TO SWITCH ON", "SWITCHED ON",
    "OPERATION ENABLED", "QUICK STOP ACTIVE", "FAULT REACTION ACTIVE", "FAULT",
)
ST_OP_ENABLED, ST_FAULT_REACTION, ST_FAULT = 4, 6, 7

NOTE_DEMO = "no drives (demo)"
NOTE_DETACHED = ("HAL not attached: the console's HAL component did not start, so drive data "
                 "cannot be read. Restart the console; use halcmd show pin lcec in a terminal.")
READ_DISPLAY = "read the AL number on the drive display"

# ASDA-B3 manual 12.5.2 "Alarm list": display, 16-bit error code (603Fh), alarm name.
# AL555 "System failure" has no code in the manual and is not listed.
ALARMS = (
    ("AL001", 0x2310, "Overcurrent"),
    ("AL002", 0x3110, "Overvoltage"),
    ("AL003", 0x3120, "Undervoltage"),
    ("AL004", 0x7122, "Motor combination error"),
    ("AL005", 0x3210, "Regeneration error"),
    ("AL006", 0x3230, "Overload"),
    ("AL007", 0x8400, "Excessive deviation of Speed command"),
    ("AL008", 0x8600, "Abnormal pulse command"),
    ("AL009", 0x8611, "Excessive deviation of Position command"),
    ("AL010", 0x3210, "Voltage error during regeneration"),
    ("AL011", 0x7305, "CN2 communication failed"),
    ("AL013", 0x5441, "Emergency stop"),
    ("AL014", 0x5443, "Negative limit error"),
    ("AL015", 0x5442, "Positive limit error"),
    ("AL016", 0x4210, "Abnormal IGBT temperature"),
    ("AL017", 0x5330, "EEPROM error"),
    ("AL018", 0x7306, "OA and OB output error"),
    ("AL020", 0x7520, "Serial communication timeout"),
    ("AL022", 0x3130, "RST power error"),
    ("AL023", 0x3231, "Early overload warning"),
    ("AL024", 0x7305, "Encoder initial magnetic field error"),
    ("AL025", 0x7305, "Encoder internal error"),
    ("AL026", 0x7305, "Encoder unreliable internal data"),
    ("AL027", 0x7305, "Encoder internal reset error"),
    ("AL028", 0x7305, "Battery voltage error or encoder internal error"),
    ("AL029", 0x7305, "Gray code error"),
    ("AL02A", 0x7305, "Number of revolutions of the encoder is in error"),
    ("AL02B", 0x7305, "Motor data error"),
    ("AL02C", 0x3230, "Servo drive overload"),
    ("AL02F", 0x0000, "Blocked rotor protection"),
    ("AL030", 0x7121, "Motor collision error"),
    ("AL031", 0x3300, "Motor power cable wiring error"),
    ("AL032", 0x7305, "Abnormal encoder vibration"),
    ("AL033", 0x7305, "Motor is in error"),
    ("AL034", 0x7305, "Encoder internal communication error"),
    ("AL035", 0x7305, "Encoder temperature exceeds the protective range"),
    ("AL036", 0x7305, "Encoder alarm status error"),
    ("AL042", 0xFF01, "Voltage input for analog Speed command is too high"),
    ("AL044", 0x6100, "Servo function operational warning"),
    ("AL045", 0x6320, "E-Gear ratio value error"),
    ("AL048", 0x7036, "OA and OB output error"),
    ("AL053", 0x0000, "Motor parameter error"),
    ("AL056", 0x0000, "Excessive motor speed"),
    ("AL05C", 0x0000, "Motor position feedback error"),
    ("AL060", 0x7305, "Absolute position is lost"),
    ("AL061", 0x7305, "Encoder undervoltage"),
    ("AL062", 0x7305, "Number of revolutions of the absolute encoder overflows (issued by encoder)"),
    ("AL064", 0x7305, "Encoder vibration warning"),
    ("AL066", 0x7305, "Number of revolutions of the absolute encoder overflows (issued by servo drive)"),
    ("AL067", 0x7305, "Encoder temperature warning"),
    ("AL068", 0x7305, "Absolute data transmitted by I/O is in error"),
    ("AL069", 0x0000, "Wrong motor type"),
    ("AL06A", 0x7305, "Absolute position is lost"),
    ("AL06B", 0x7305, "The error between the servo drive internal position and the encoder position is too large"),
    ("AL06E", 0x7305, "Encoder type is unidentifiable"),
    ("AL06F", 0x7305, "The absolute position is not established"),
    ("AL070", 0x7305, "Encoder did not complete the read / write procedure"),
    ("AL071", 0x7305, "Number of revolutions of the encoder is in error"),
    ("AL072", 0x7305, "Encoder overspeed"),
    ("AL073", 0x7305, "Encoder memory error"),
    ("AL074", 0x7305, "Encoder single-turn absolute position is in error"),
    ("AL075", 0x7305, "Encoder absolute number of revolutions is in error"),
    ("AL077", 0x7305, "Encoder internal error"),
    ("AL079", 0x7305, "Encoder parameter setting incomplete"),
    ("AL07A", 0x7305, "Encoder Z phase position is lost"),
    ("AL07B", 0x7305, "Encoder memory is busy"),
    ("AL07C", 0x7305, "Command to clear the absolute position is issued when the motor speed is over 200 rpm"),
    ("AL07D", 0x7305, "Motor stops operating when servo drive power is cycled before AL07C is cleared"),
    ("AL07E", 0x7305, "Error occurs when the encoder clears the procedure"),
    ("AL07F", 0x7305, "Encoder version error"),
    ("AL083", 0x2310, "Servo drive outputs excessive current"),
    ("AL085", 0x3210, "Regeneration setting error"),
    ("AL086", 0x3110, "Regenerative resistor overload"),
    ("AL088", 0x0000, "Servo function operational alarm"),
    ("AL089", 0x6100, "Current detection interference"),
    ("AL08A", 0x7305, "Auto tuning function - command error"),
    ("AL08B", 0x7305, "Auto tuning function - dwell time is too short"),
    ("AL08C", 0x7305, "Auto tuning function - inertia estimation error"),
    ("AL099", 0x5500, "DSP firmware error"),
    ("AL09C", 0x5500, "Parameter reset failed"),
    ("AL09F", 0x0000, "Capacitor charging error"),
    ("AL0A6", 0x7305, "Absolute positions of the servo drive and motor do not match"),
    ("AL111", 0x8110, "Buffer overflow occurs when SDO is received"),
    ("AL112", 0x8110, "Buffer overflow occurs when PDO is received"),
    ("AL113", 0x8110, "TxPDO transmission failed"),
    ("AL121", 0x8200, "Object's index does not exist when PDO is accessed"),
    ("AL122", 0x8200, "Object's sub-index does not exist when PDO is accessed"),
    ("AL123", 0x8200, "Data length error occurs when PDO is accessed"),
    ("AL124", 0x8200, "Data range error occurs when PDO is accessed"),
    ("AL125", 0x8200, "PDO object is read-only and write-protected"),
    ("AL126", 0x8200, "Specified object does not support PDO mapping"),
    ("AL127", 0x8200, "PDO object is write-protected when servo drive is on"),
    ("AL128", 0x8200, "Error occurs when PDO object is read from EEPROM"),
    ("AL129", 0x8200, "Error occurs when PDO object is written to EEPROM"),
    ("AL130", 0x8200, "Accessing address of EEPROM is out of range"),
    ("AL131", 0x8200, "EEPROM CRC calculation error"),
    ("AL132", 0x8200, "Parameter is write-protected"),
    ("AL170", 0x8130, "Bus communication timeout"),
    ("AL180", 0x8130, "Bus communication timeout"),
    ("AL185", 0x8120, "Bus hardware error"),
    ("AL186", 0x8100, "Bus data transmission error"),
    ("AL201", 0x6310, "Initialization error of object dictionary data"),
    ("AL207", 0x0207, "Parameter group of Type [8] PR is out of range"),
    ("AL209", 0x0209, "Parameter number of Type [8] PR is out of range"),
    ("AL211", 0x0211, "Parameter format setting of Type [8] PR is in error"),
    ("AL213", 0x0213, "Parameter setting of Type [8] PR is in error"),
    ("AL215", 0x0215, "Parameter written by Type [8] PR is read-only"),
    ("AL217", 0x0217, "Parameter written by Type [8] PR is write-protected when Servo On"),
    ("AL219", 0x0219, "Parameter written by Type [8] PR is write-protected"),
    ("AL231", 0x0231, "Monitoring variable code specified by Type [8] PR is out of range"),
    ("AL235", 0x0235, "Position counter overflow warning"),
    ("AL237", 0x0237, "Rotary axis position is undefined"),
    ("AL245", 0x0245, "PR positioning timeout"),
    ("AL249", 0x0249, "PR path number is out of range"),
    ("AL283", 0x5444, "Software positive limit"),
    ("AL285", 0x5445, "Software negative limit"),
    ("AL289", 0x7305, "Position counter overflows"),
    ("AL301", 0x6200, "CANopen synchronization failure"),
    ("AL302", 0x6200, "Synchronization signal of CANopen is sent too soon"),
    ("AL303", 0x6200, "CANopen synchronization signal timeout"),
    ("AL304", 0x6200, "Invalid interpolation mode command"),
    ("AL305", 0x6200, "SYNC period error"),
    ("AL35F", 0x6200, "Emergency stop during deceleration"),
    ("AL380", 0x6200, "Position offset alarm for DO.MC_OK"),
    ("AL3CF", 0x6200, "Emergency stop"),
    ("AL3E1", 0x6200, "Communication fails to synchronize"),
    ("AL3E2", 0x6200, "Communication synchronization signal is sent too soon"),
    ("AL3E3", 0x6200, "Communication synchronization signal timeout"),
    ("AL3F1", 0x6200, "Absolute position command of the communication type servo drive is in error"),
    ("AL400", 0xFF05, "Rotary axis position setting error"),
    ("AL401", 0x0000, "NMT reset command is received when servo is on"),
    ("AL404", 0xFF07, "PR special filter setting value is too great"),
    ("AL422", 0x0000, "Write-in failed caused by power supply cut-off"),
    ("AL500", 0x9000, "STO function is enabled"),
    ("AL501", 0x9000, "SF1 lost (signal loss or signal error)"),
    ("AL502", 0x9000, "SF2 lost (signal loss or signal error)"),
    ("AL503", 0x9000, "STO self-diagnostic error"),
    ("AL510", 0x0000, "Internal parameter update program of the servo drive is abnormal"),
    ("AL520", 0x0000, "Calculation program timeout"),
    ("AL521", 0x6100, "Vibration elimination parameter error"),
    ("AL809", 0x0000, "PR motion setting error or command decoding error"),
    ("ALC31", 0x3300, "Motor power cable disconnection"),
    ("ALCDB", 0x0000, "Servo drive model type error"),
)

_BY_CODE: dict[int, list[tuple[str, str]]] = {}
for _al, _code, _name in ALARMS:
    _BY_CODE.setdefault(_code, []).append((_al, _name))


def describe_code(code) -> dict | None:
    """603Fh error code -> what to show. None for no code (0 or unreadable).

    {"code": int, "hex": "8611h", "al": "AL009" or "" when not unique, "text": one line,
     "candidates": [AL numbers that share the code]}
    """
    try:
        code = int(code) & 0xFFFF
    except (TypeError, ValueError):
        return None
    if code == 0:
        return None
    hexs = f"{code:04X}h"
    cands = _BY_CODE.get(code, [])
    if not cands:
        return {"code": code, "hex": hexs, "al": "", "candidates": [],
                "text": f"error code {hexs} is not in the B3 manual's alarm list: {READ_DISPLAY}"}
    if len(cands) == 1:
        al, name = cands[0]
        return {"code": code, "hex": hexs, "al": al, "candidates": [al], "text": f"{al} {name}"}
    names = {n for _a, n in cands}
    als = [a for a, _n in cands]
    if len(names) == 1:
        text = f"{' or '.join(als)} {cands[0][1]}"
    elif len(cands) <= 3:
        text = " / ".join(f"{a} {n}" for a, n in cands) + f": {READ_DISPLAY}"
    else:
        text = (f"{hexs} is shared by {len(cands)} alarms ({', '.join(als[:4])}, ...): "
                f"{READ_DISPLAY}")
    return {"code": code, "hex": hexs, "al": "", "candidates": als, "text": text}


# ------------------------------------------------------------------ readers
class DemoReader:
    """Mock machine: there is no HAL."""
    mode = "demo"

    def get(self, name):
        return None


class DetachedReader:
    """Real LinuxCNC, but this process has no HAL component (see the module text)."""
    mode = "detached"

    def get(self, name):
        return None


class HalReader:
    """hal.get_value through the module the backend holds. A missing pin, or any error of the
    HAL library, reads as None; nothing here can raise."""
    mode = "ok"

    def __init__(self, hal_module):
        self._hal = hal_module

    def get(self, name):
        try:
            return self._hal.get_value(name)
        except Exception:
            return None


def reader_for_backend(backend):
    """The reader for this backend. Tests pass their own object with .mode and .get(name)."""
    if type(backend).__name__ == "MockBackend" or not hasattr(backend, "_hal"):
        return DemoReader()
    hal_module = getattr(backend, "_hal", None)
    if hal_module is None or not hasattr(hal_module, "get_value"):
        return DetachedReader()
    return HalReader(hal_module)


def _num(v):
    try:
        return None if v is None else float(v)
    except (TypeError, ValueError):
        return None


def _bit(v):
    return None if v is None else bool(v)


def _int(v):
    try:
        return None if v is None else int(v)
    except (TypeError, ValueError):
        return None


def state_name(state) -> str:
    return CIA_STATES[state] if isinstance(state, int) and 0 <= state < len(CIA_STATES) else "UNKNOWN"


# ------------------------------------------------------------------ tracker
class DriveStatus:
    """Peaks and the reason for the last failed POWER, kept between STATUS requests."""

    # a drive that was asked to enable for this long without reaching Operation enabled, and
    # then lost the request, "did not enable" (cia402_csp gives up after 2000 cycles = 2 s)
    REFUSE_S = 1.0

    def __init__(self, clock=time.monotonic):
        self._clock = clock
        self._lock = threading.Lock()
        self._peak_torque = {ax[0]: None for ax in AXES}
        self._peak_ferr = {ax[0]: None for ax in AXES}
        self._req = {ax[0]: False for ax in AXES}
        self._req_since = {ax[0]: 0.0 for ax in AXES}
        self._reached = {ax[0]: False for ax in AXES}
        self._seen = {ax[0]: (None, None) for ax in AXES}   # (state, code) while requested
        self._events: dict[str, dict] = {}
        self._thread = None

    # -- sampling ---------------------------------------------------------------------------
    def sample(self, reader) -> None:
        """One look at the pins that need watching between page requests."""
        if getattr(reader, "mode", "") != "ok":
            return
        now = self._clock()
        rows = []
        for ax, joint, drive, cia, _inp in AXES:
            rows.append((
                ax,
                _bit(reader.get(f"joint.{joint}.amp-enable-out")),
                _bit(reader.get(f"{cia}.enabled")),
                _int(reader.get(f"{cia}.state")),
                _int(reader.get(f"lcec.0.{drive}.error-code")),
                _num(reader.get(f"lcec.0.{drive}.actual-torque-pct")),
                self._ferr_inches(reader, drive, cia),
            ))
        with self._lock:
            if any(req and not self._req[ax] for ax, req, *_r in rows):
                # a new POWER on: forget the last failure and restart the peaks
                self._events.clear()
                for ax, *_r in rows:
                    self._peak_torque[ax] = None
                    self._peak_ferr[ax] = None
            for ax, req, enabled, state, code, torque, ferr in rows:
                req = bool(req)
                if torque is not None and (self._peak_torque[ax] is None or abs(torque) > self._peak_torque[ax]):
                    self._peak_torque[ax] = abs(torque)
                if ferr is not None and (self._peak_ferr[ax] is None or abs(ferr) > self._peak_ferr[ax]):
                    self._peak_ferr[ax] = abs(ferr)
                if req and not self._req[ax]:
                    self._req_since[ax] = now
                    self._reached[ax] = False
                    self._seen[ax] = (state, code)
                if req:
                    if enabled:
                        self._reached[ax] = True
                    else:
                        last_state, last_code = self._seen[ax]
                        self._seen[ax] = (state if state is not None else last_state, code or last_code)
                elif self._req[ax]:
                    # the request has just dropped: why?
                    if not self._reached[ax] and now - self._req_since[ax] >= self.REFUSE_S:
                        seen_state, seen_code = self._seen[ax]
                        self._events[ax] = {"kind": "did_not_enable", "state": seen_state,
                                            "code": code or seen_code, "wall": time.time()}
                    elif self._reached[ax] and (state in (ST_FAULT, ST_FAULT_REACTION) or code):
                        self._events[ax] = {"kind": "dropped_out", "state": state, "code": code,
                                            "wall": time.time()}
                self._req[ax] = req

    @staticmethod
    def _ferr_inches(reader, drive, cia):
        """Drive following error (60F4h, drive position units) in machine units: divided by
        the cia402_csp scale pin, which the HAL file sets from [JOINT_n]SCALE."""
        raw = _num(reader.get(f"lcec.0.{drive}.following-error"))
        scale = _num(reader.get(f"{cia}.scale"))
        if raw is None or not scale:
            return None
        return raw / abs(scale)

    def start_sampler(self, backend) -> None:
        """Watch the drives 10 times a second while a real HAL is attached. A daemon thread that
        only calls hal.get_value; it ends with the process or when the backend is gone."""
        with self._lock:
            if self._thread is not None:
                return
            ref = weakref.ref(backend)
            self._thread = threading.Thread(target=self._run, args=(ref,), name="drive-status", daemon=True)
            self._thread.start()

    def _run(self, backend_ref) -> None:
        while True:
            time.sleep(1.0 / SAMPLE_HZ)
            backend = backend_ref()
            if backend is None:
                return
            try:
                self.sample(reader_for_backend(backend))
            except Exception:
                pass
            del backend

    # -- the STATUS data ----------------------------------------------------------------------
    def snapshot(self, reader, estop=False, homed=()) -> dict:
        mode = getattr(reader, "mode", "demo")
        if mode == "demo":
            return {"mode": "demo", "note": NOTE_DEMO, "axes": [], "estop_cause": ""}
        if mode != "ok":
            return {"mode": "detached", "note": NOTE_DETACHED, "axes": [],
                    "estop_cause": "HAL not attached: the cause cannot be read" if estop else ""}
        self.sample(reader)
        bus = {
            "link_up": _bit(reader.get("lcec.0.link-up")),
            "all_op": _bit(reader.get("lcec.0.all-op")),
            "slaves_responding": _int(reader.get("lcec.0.slaves-responding")),
            "expected": EXPECTED_DRIVES,
        }
        axes = []
        for i, (ax, joint, drive, cia, inp) in enumerate(AXES):
            state = _int(reader.get(f"{cia}.state"))
            with self._lock:
                peak_t, peak_f = self._peak_torque[ax], self._peak_ferr[ax]
                event = dict(self._events[ax]) if ax in self._events else None
            if event:
                event["state_name"] = state_name(event.get("state"))
                event["error"] = describe_code(event.get("code"))
            axes.append({
                "axis": ax,
                "online": _bit(reader.get(f"lcec.0.{drive}.slave-online")),
                "op": _bit(reader.get(f"lcec.0.{drive}.slave-oper")),
                "state": state,
                "state_name": state_name(state),
                "enabled": _bit(reader.get(f"{cia}.enabled")),
                "fault": _bit(reader.get(f"{cia}.fault")),
                "fault_input": _bit(reader.get(f"estop-or.{inp}")),
                "warning": _bit(reader.get(f"{cia}.warning")),
                "neg_limit": _bit(reader.get(f"lcec.0.{drive}.neg-limit")),
                "pos_limit": _bit(reader.get(f"lcec.0.{drive}.pos-limit")),
                "error": describe_code(reader.get(f"lcec.0.{drive}.error-code")),
                "torque_pct": _num(reader.get(f"lcec.0.{drive}.actual-torque-pct")),
                "torque_peak_pct": peak_t,
                "ferr_drive": self._ferr_inches(reader, drive, cia),
                "ferr_peak": peak_f,
                "ferr": _num(reader.get(f"joint.{joint}.f-error")),
                "ferr_lim": _num(reader.get(f"joint.{joint}.f-error-lim")),
                "rpm": _num(reader.get(f"lcec.0.{drive}.actual-velocity-rpm")),
                "homed": bool(homed[i]) if i < len(homed) else None,
                "last_power": event,
            })
        if bus["all_op"] is None and bus["link_up"] is None and all(a["state"] is None for a in axes):
            # HAL is there but this configuration has no lcec and no cia402_csp (a sim config)
            return {"mode": "absent", "note": "", "axes": [], "estop_cause": ""}
        ext = _bit(reader.get("estop-or.in-00"))
        lines = estop_cause_lines(bool(estop), bus, axes, ext)
        return {"mode": "ok", "note": "", "bus": bus, "axes": axes, "estop_ext": ext,
                "estop_cause": lines[0] if lines else "", "estop_lines": lines,
                "peak_note": f"peaks: sampled {SAMPLE_HZ:g}/s since POWER on"}


def _alarm_text(err) -> str:
    return f"{err['text']} (603Fh = {err['hex']})" if err else f"no error code: {READ_DISPLAY}"


def estop_cause_lines(estop: bool, bus: dict, axes: list, ext) -> list[str]:
    """Why E-stop is latched, most important first. Empty when not in E-stop."""
    if not estop:
        return []
    lines = []
    if bus.get("all_op") is False:
        if bus.get("link_up") is False:
            lines.append("EtherCAT bus not in OP: no link on the master's port (cable, drive control power)")
        else:
            n = bus.get("slaves_responding")
            down = [a["axis"] for a in axes if a.get("op") is False]
            txt = f"EtherCAT bus not in OP: {'?' if n is None else n} of {bus.get('expected', EXPECTED_DRIVES)} drives answering"
            if down:
                txt += f" (not operational: {', '.join(down)})"
            lines.append(txt)
    for a in axes:
        if a.get("state") in (ST_FAULT, ST_FAULT_REACTION):
            lines.append(f"Drive {a['axis']} in fault: {_alarm_text(a.get('error'))}. "
                         "Clear the cause, then press POWER (twice after a drive fault).")
        elif a.get("fault") or a.get("fault_input"):
            lines.append(f"Drive {a['axis']} fault signal is on (state {a['state_name']}): {_alarm_text(a.get('error'))}")
    if ext:
        lines.append("External E-stop input is on (estop-ext-fault)")
    if lines:
        return lines
    # nothing holds the latch now: say what stopped the last POWER, if a drive did
    for a in axes:
        ev = a.get("last_power")
        if ev and ev.get("kind") == "did_not_enable":
            lines.append(f"Drive {a['axis']} did not enable at the last POWER "
                         f"(stayed in {ev['state_name']}): {_alarm_text(ev.get('error'))}")
        elif ev:
            lines.append(f"Drive {a['axis']} dropped out of Operation enabled: {_alarm_text(ev.get('error'))}")
    for a in axes:
        if not a.get("last_power") and a.get("error"):
            lines.append(f"Drive {a['axis']} reports {_alarm_text(a['error'])} (state {a['state_name']})")
    if not lines:
        lines.append("No fault input is active: E-stop is latched (E-STOP key, or a fault that has cleared). Press POWER.")
    return lines


# ------------------------------------------------------------------ the hook for server.py
_TRACKER_ATTR = "_drive_status_tracker"


def for_backend(backend, st=None) -> dict:
    """The "drives" entry of /api/status. Never raises."""
    try:
        tracker = getattr(backend, _TRACKER_ATTR, None)
        if tracker is None:
            tracker = DriveStatus()
            setattr(backend, _TRACKER_ATTR, tracker)
        reader = reader_for_backend(backend)
        if reader.mode == "ok":
            tracker.start_sampler(backend)
        return tracker.snapshot(reader, estop=bool(getattr(st, "estop", False)),
                                homed=tuple(getattr(st, "homed", ()) or ()))
    except Exception as exc:   # the STATUS page must still load
        return {"mode": "detached", "note": f"drive status failed: {exc}", "axes": [], "estop_cause": ""}
