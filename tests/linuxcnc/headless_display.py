#!/usr/bin/env python3
"""headless_display.py - stands in for Axis in check runs (run-linuxcnc-check.sh) and drives a
running LinuxCNC through its Python API: E-stop reset, machine on, home, MDI moves, the E-stop
chain, and ConvoMill programs opened through the INI's [FILTER] the way Axis does it.

LinuxCNC starts it as the [DISPLAY] program:  headless_display.py -ini INIFILE
(working directory: the INI file's directory). Settings from the environment:
  DPCHECK_MODE      sim | ethercat   (ethercat: lcec_stub.py stands in for the bus)
  DPCHECK_DELTA     1: convomill-ethercat.hal is loaded (bench or mill INI): also test that one
                    drive dropping off the bus trips E-stop while lcec.0.all-op stays TRUE, and
                    that a feed move after M3 waits until the signal spindle-at-speed is TRUE.
  DPCHECK_MILL      1: the mill INI (convomill-mill.ini). Machine zero is the reference point at
                    the + end of every axis, so the test move goes to the negative side, moves
                    past a soft limit and MDI before homing must be refused, and the programs
                    run with a G54 offset in the middle of the travel.
  DPCHECK_PROGRAMS  programs to run, separated by ':' (.dp go through [FILTER])
  DPCHECK_RESULT    file that gets "PASS" or "FAIL n"
  DPCHECK_TIMEOUT   seconds per program (default 900)
"""

import os
import subprocess
import sys
import tempfile
import time

import linuxcnc

MODE = os.environ.get("DPCHECK_MODE", "sim")
MILL = os.environ.get("DPCHECK_MILL") == "1"
# convomill-ethercat.hal (bench and mill): per-drive bus check and the spindle-at-speed signal
DELTA = os.environ.get("DPCHECK_DELTA") == "1"
FAILS = []


def ok(msg):
    print(f"  ok   {msg}", flush=True)


def bad(msg):
    print(f"  FAIL {msg}", flush=True)
    FAILS.append(msg)


def halcmd(*args):
    r = subprocess.run(["halcmd", *args], capture_output=True, text=True)
    return r.stdout.strip()


def getp(pin):
    return halcmd("-s", "getp", pin).strip()


def wait(cond, timeout, step=0.05):
    end = time.time() + timeout
    while time.time() < end:
        if cond():
            return True
        time.sleep(step)
    return cond()


class Machine:
    def __init__(self, ini):
        self.ini = linuxcnc.ini(ini)
        self.s = linuxcnc.stat()
        self.c = linuxcnc.command()
        self.e = linuxcnc.error_channel()
        self.messages = []
        self.task = os.path.basename(self.ini.find("TASK", "TASK") or "milltask")
        self.task_checked = 0.0

    def task_alive(self):
        """The task process still runs. If it dies, stat() keeps returning its last state, so a
        program would look stuck instead of failed. Checked at most every 2 s."""
        if time.time() - self.task_checked < 2:
            return True
        self.task_checked = time.time()
        return subprocess.run(["pgrep", "-x", self.task[:15]], capture_output=True).returncode == 0

    def poll(self):
        self.s.poll()
        while True:
            m = self.e.poll()
            if not m:
                break
            kind, text = m
            err = kind in (linuxcnc.NML_ERROR, linuxcnc.OPERATOR_ERROR)
            print(f"    > [{'error' if err else 'message'}] {text}", flush=True)
            self.messages.append((err, text))
        return self.s

    def errors_since(self, n):
        return [t for err, t in self.messages[n:] if err]

    def state(self):
        return self.poll().task_state

    def machine_on(self, tries=3):
        """E-stop reset and machine on. A drive fault needs a second reset (the first one sends
        the fault reset), so try a few times."""
        for _ in range(tries):
            self.c.state(linuxcnc.STATE_ESTOP_RESET)
            wait(lambda: self.state() != linuxcnc.STATE_ESTOP, 0.5)
            if self.state() == linuxcnc.STATE_ESTOP:
                time.sleep(0.3)
                continue
            self.c.state(linuxcnc.STATE_ON)
            if wait(lambda: self.state() == linuxcnc.STATE_ON, 3):
                return True
        return False

    def home_all(self):
        self.c.mode(linuxcnc.MODE_MANUAL)
        self.c.wait_complete(2)
        self.c.teleop_enable(0)
        self.c.wait_complete(2)
        self.c.home(-1)
        self.c.wait_complete(2)
        njoints = self.poll().joints
        return wait(lambda: all(self.poll().homed[:njoints]), 10)

    def mdi(self, code, timeout=60):
        self.c.mode(linuxcnc.MODE_MDI)
        self.c.wait_complete(2)
        n = len(self.messages)
        self.c.mdi(code)
        r = self.c.wait_complete(timeout)
        wait(lambda: self.poll().interp_state == linuxcnc.INTERP_IDLE, timeout)
        errs = self.errors_since(n)
        return r != -1 and not errs, errs

    def run_program(self, path, timeout):
        ext = os.path.splitext(path)[1][1:]
        ngc = path
        if ext.lower() != "ngc":
            filt = self.ini.find("FILTER", ext)
            if not filt:
                return f"no [FILTER] {ext} in the INI"
            # same as Axis filter_program(): sh -c "FILTER 'file'" > temp.ngc, cwd = INI dir
            fd, ngc = tempfile.mkstemp(suffix=".ngc", prefix=os.path.basename(path) + "-")
            with os.fdopen(fd, "w") as out:
                p = subprocess.run(["sh", "-c", "%s '%s'" % (filt, path.replace("'", "'\\''"))],
                                   stdout=out, stderr=subprocess.PIPE, text=True)
            if p.returncode != 0:
                return f"filter '{filt}' exit {p.returncode}: {p.stderr.strip()[-300:]}"
            print(f"    > filter: {filt} -> {os.path.getsize(ngc)} bytes of G-code", flush=True)
        self.c.mode(linuxcnc.MODE_AUTO)
        self.c.wait_complete(2)
        n = len(self.messages)
        self.c.program_open(ngc)
        self.c.wait_complete(5)
        self.c.auto(linuxcnc.AUTO_RUN, 0)
        start = time.time()
        wait(lambda: self.poll().interp_state != linuxcnc.INTERP_IDLE, 5)
        done = wait(lambda: (self.poll().interp_state == linuxcnc.INTERP_IDLE
                             or self.errors_since(n) or not self.task_alive()), timeout, 0.2)
        errs = self.errors_since(n)
        if not self.task_alive():
            return (f"the task process ({self.task}) died; the kernel log (dmesg) says why. "
                    f"Another LinuxCNC or rs274 run by the same user replaces $HOME/.tool.mmap")
        if errs:
            self.c.abort()
            return "error: " + errs[0]
        if not done:
            self.c.abort()
            return f"not finished after {timeout} s"
        print(f"    > ran in {time.time() - start:.0f} s, ends at "
              f"{tuple(round(v, 4) for v in self.poll().actual_position[:3])}", flush=True)
        return None


def main():
    ini = sys.argv[sys.argv.index("-ini") + 1]
    print(f"headless display: mode {MODE}, {ini}", flush=True)
    m = Machine(ini)
    # task_state is 0 until task has started
    if not wait(lambda: m.state() != 0, 30):
        bad("no task state from LinuxCNC")
        return
    scale = [float(m.ini.find(f"JOINT_{j}", "SCALE") or 0) for j in range(3)]

    if m.state() == linuxcnc.STATE_ESTOP:
        ok("starts in E-stop")
    else:
        bad(f"starts in task state {m.state()}, not E-stop")

    if MODE == "ethercat":
        if getp("lcec.0.all-op") == "TRUE":
            ok("bus stub in OP (lcec.0.all-op)")
        else:
            bad("lcec.0.all-op is not TRUE")
        halcmd("setp", "lcec.stub.bus-fault", "1")
        wait(lambda: getp("lcec.0.all-op") == "FALSE", 1)
        m.c.state(linuxcnc.STATE_ESTOP_RESET)
        time.sleep(0.5)
        if m.state() == linuxcnc.STATE_ESTOP:
            ok("E-stop cannot be reset while a slave is not in OP")
        else:
            bad("E-stop reset worked with the bus down")
        halcmd("setp", "lcec.stub.bus-fault", "0")

    if m.machine_on():
        ok("E-stop reset and machine on")
    else:
        bad(f"machine does not turn on (task state {m.state()})")
        return

    if MODE == "ethercat":
        for ax in "xyz":
            if wait(lambda: getp(f"cia-{ax}.state") == "4", 3) and getp(f"cia-{ax}.enabled") == "TRUE":
                ok(f"drive {ax.upper()}: Operation enabled (cia-{ax}.state 4)")
            else:
                bad(f"drive {ax.upper()}: cia-{ax}.state {getp(f'cia-{ax}.state')}, "
                    f"statusword {getp(f'lcec.0.drive-{ax}.statusword')}")

    if MILL:
        good, errs = m.mdi("G0 X-0.1", timeout=5)
        pos = m.poll().actual_position[:3]
        if not good and all(abs(v) < 1e-6 for v in pos):
            ok(f"MDI is refused before homing ({errs[0].strip() if errs else 'no move'})")
        else:
            bad(f"MDI before homing was accepted: position {pos}")

    if m.home_all():
        ok("all joints homed (home in place)")
    else:
        bad(f"homing did not finish: homed = {m.poll().homed[:3]}")
        return

    target = (-1, -1, -0.5) if MILL else (1, -1, -0.5)
    move = "G0 X%g Y%g Z%g" % target
    good, errs = m.mdi(move)
    pos = m.poll().actual_position[:3]
    if good and all(abs(a - b) < 1e-4 for a, b in zip(pos, target)):
        ok(f"MDI {move} reaches {tuple(round(v, 5) for v in pos)}")
    else:
        bad(f"MDI move: {errs} position {pos}")
    if MODE == "ethercat":
        for j, (ax, want) in enumerate(zip("xyz", target)):
            tp = getp(f"lcec.0.drive-{ax}.target-position")
            if tp and abs(int(tp) - round(want * scale[j])) <= 1:
                ok(f"drive {ax.upper()} target-position {tp} = {want} in x SCALE {scale[j]:g}")
            else:
                bad(f"drive {ax.upper()} target-position {tp}, expected {round(want * scale[j])}")

    if MILL:
        for move, what in (("G0 X1", "X +1.0 (limit +0.4)"), ("G0 Z-19.45", "Z -19.45 (limit -19.4)")):
            before = m.poll().actual_position[:3]
            good, errs = m.mdi(move, timeout=10)
            after = m.poll().actual_position[:3]
            if not good and all(abs(a - b) < 1e-6 for a, b in zip(before, after)):
                ok(f"soft limit: MDI {move} to {what} is refused without moving")
            else:
                bad(f"soft limit: MDI {move} to {what} was accepted, position {after}")

    if MODE == "sim":
        m.mdi("G0 Z0")
        halcmd("setp", "sim-probe.max", "-0.25")
        good, errs = m.mdi("o<dp_probe> call [4] [1] [1] [0] [0.5] [10] [1] [0.5] [0]")
        s = m.poll()
        if good and s.probe_tripped and abs(s.probed_position[2] + 0.25) < 0.01:
            ok(f"dp_probe Z touch (MDI o<dp_probe> call) finds the simulated surface at "
               f"Z {s.probed_position[2]:.4f}")
        else:
            bad(f"dp_probe Z touch: {errs} tripped {s.probe_tripped} at {s.probed_position[:3]}")
        halcmd("setp", "sim-probe.max", "-1000")

    halcmd("sets", "estop-ext-fault", "1")
    if wait(lambda: m.state() == linuxcnc.STATE_ESTOP, 2):
        ok("external E-stop signal (estop-ext-fault) stops the machine")
    else:
        bad("estop-ext-fault did not cause E-stop")
    halcmd("sets", "estop-ext-fault", "0")

    if MODE == "ethercat":
        if not m.machine_on():
            bad("machine does not turn on again after the external E-stop")
            return
        halcmd("setp", "lcec.stub.fault-drive-y", "1")
        if wait(lambda: m.state() == linuxcnc.STATE_ESTOP, 2):
            ok(f"drive Y fault -> E-stop (cia-y.fault {getp('cia-y.fault')})")
        else:
            bad("drive Y fault did not cause E-stop")
        halcmd("setp", "lcec.stub.fault-drive-y", "0")

    if DELTA:
        for ax in "zy":
            if not m.machine_on():
                bad(f"machine does not turn on before the drive {ax.upper()} bus-loss test")
                return
            halcmd("setp", f"lcec.stub.drop-drive-{ax}", "1")
            tripped = wait(lambda: m.state() == linuxcnc.STATE_ESTOP, 2)
            all_op = getp("lcec.0.all-op")
            if tripped and all_op == "TRUE":
                ok(f"drive {ax.upper()} off the bus -> E-stop, although lcec.0.all-op is still TRUE")
            else:
                bad(f"drive {ax.upper()} off the bus: E-stop {tripped}, lcec.0.all-op {all_op}")
            m.c.state(linuxcnc.STATE_ESTOP_RESET)
            time.sleep(0.5)
            if m.state() == linuxcnc.STATE_ESTOP:
                ok(f"E-stop cannot be reset while drive {ax.upper()} is off the bus")
            else:
                bad(f"E-stop reset worked with drive {ax.upper()} off the bus")
            halcmd("setp", f"lcec.stub.drop-drive-{ax}", "0")

    if m.machine_on() and m.home_all():
        ok("machine on and homed again after the E-stop tests")
    else:
        bad("machine does not come back after the E-stop tests")
        return

    if DELTA:
        # no VFD driver is loaded here, so nothing writes spindle-at-speed: it must be FALSE and
        # a feed move after M3 must wait for it
        at_speed = getp("spindle.0.at-speed")
        m.mdi("M3 S500")
        start = m.poll().actual_position[:3]
        m.c.mdi("G1 X-0.2 F30")
        time.sleep(1.5)
        held = m.poll().actual_position[:3]
        if at_speed == "FALSE" and all(abs(a - b) < 1e-6 for a, b in zip(start, held)):
            ok("M3 then G1: the feed move waits while spindle-at-speed is FALSE")
        else:
            bad(f"M3 then G1 did not wait: spindle.0.at-speed {at_speed}, moved {start} -> {held}")
        halcmd("sets", "spindle-at-speed", "1")
        moved = wait(lambda: abs(m.poll().actual_position[0] - (start[0] - 0.2)) < 1e-4, 10)
        wait(lambda: m.poll().interp_state == linuxcnc.INTERP_IDLE, 5)
        if moved:
            ok("the feed move runs once spindle-at-speed is set TRUE (left TRUE for the programs)")
        else:
            bad(f"feed move did not run with spindle-at-speed TRUE: {m.poll().actual_position[:3]}")
        m.mdi("M5")
        gear = halcmd("-s", "show", "sig", "spindle-gear-lo")
        if "FALSE" in gear:
            ok("signal spindle-gear-lo exists and starts FALSE (Hi gear scaling)")
        else:
            bad(f"signal spindle-gear-lo: {gear!r}")

    timeout = float(os.environ.get("DPCHECK_TIMEOUT", "900"))
    if MILL:
        # work zero in the middle of the travel, as after a touch-off on a part
        good, errs = m.mdi("G10 L2 P1 X-15 Y-10 Z-10")
        (ok if good else bad)(f"work offset G54 = X-15 Y-10 Z-10 for the programs {errs or ''}".rstrip())
    for prog in filter(None, os.environ.get("DPCHECK_PROGRAMS", "").split(":")):
        print(f"    > program {prog}", flush=True)
        m.mdi("G0 X0 Y0 Z0")
        err = m.run_program(os.path.abspath(prog), timeout)
        if err:
            bad(f"{os.path.basename(prog)}: {err}")
        else:
            ok(f"{os.path.basename(prog)} ran to the end without errors")
        if m.state() != linuxcnc.STATE_ON:
            m.machine_on()
            m.home_all()


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:  # report, then let LinuxCNC shut down
        bad(f"exception: {exc!r}")
    result = "PASS" if not FAILS else f"FAIL {len(FAILS)}"
    print(f"headless display: {result}", flush=True)
    if os.environ.get("DPCHECK_RESULT"):
        with open(os.environ["DPCHECK_RESULT"], "w") as f:
            f.write(result + "\n")
