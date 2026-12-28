#!/usr/bin/env python3
"""try_install.py - inside a clean system: does what docs/running.md and docs/beside-your-linuxcnc.md say, with the commands and lines that stand there,
as somebody who has a LinuxCNC mill would, and looks whether it comes out as they say. try_install.sh starts it, in a container; LinuxCNC runs there without
realtime and on a screen that nobody sees, with configurations that it brings along itself. The page is asked and pressed as a browser does it, by its addresses.

    python3 try_install.py FOLDER_OF_CONVOMILL [TEST ...]        their names stand at the end; without any: all"""
import fcntl
import json
import os
import re
import secrets
import shutil
import signal
import subprocess
import sys
import termios
import threading
import time
import traceback
import urllib.error
import urllib.request
from pathlib import Path

REPO = Path(sys.argv[1]).resolve()
HOME = Path.home()
STOCK = Path("/usr/share/doc/linuxcnc/examples/sample-configs/sim")
OUT = Path(os.environ.get("TRY_OUT", "/tmp/try-out"))
FAILS = []
PORT = 8090
PASSWORD = secrets.token_urlsafe(12)

# what a small program from the page looks like: two tools, inch, the length of each out of the tool table
TWO = "G20 G17 G40 G80 G90 G94\nG54\nT1 M6 G43 H1\nS1000 M3\nG0 X0.2 Y0.2\nG0 Z0.2\nG1 Z0.1 F60\nG1 X0.6\nG0 Z0.3\nM5\nT2 M6 G43 H2\nS1200 M3\nG0 X0.4 Y0.4\nG1 Z0.1 F60\nG0 Z0.3\nM5\nM30\n"


def ok(name, cond, more=""):
    print(f"  {'ok  ' if cond else 'FAIL'} {name}{': ' + str(more) if more != '' else ''}", flush=True)
    if not cond:
        FAILS.append(name)
    return bool(cond)


def until(cond, seconds=20, step=0.1):
    end = time.time() + seconds
    while time.time() < end:
        try:
            if v := cond():
                return v
        except (OSError, ValueError, KeyError):
            pass
        time.sleep(step)
    return None


class Page:
    """what the browser asks and says"""

    def __init__(self):
        self.cookie = ""

    def ask(self, path, body=None):
        r = urllib.request.Request(f"http://127.0.0.1:{PORT}{path}", data=None if body is None else json.dumps(body).encode(), headers={"Content-Type": "application/json", "Cookie": self.cookie})
        try:
            with urllib.request.urlopen(r, timeout=30) as f:
                if path == "/api/login" and f.headers.get("Set-Cookie"):
                    self.cookie = f.headers["Set-Cookie"].split(";")[0]
                return json.loads(f.read())
        except urllib.error.HTTPError as e:
            return {"ok": False, "code": e.code, "message": e.read().decode(errors="replace")[:200]}

    def state(self):
        with urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{PORT}/api/events", headers={"Cookie": self.cookie}), timeout=10) as f:
            while True:
                line = f.readline()
                if line.startswith(b"data: {") and b'"program_file"' in line:
                    return json.loads(line[6:])

    def cmd(self, name, value=None):
        return self.ask("/api/cmd", {"cmd": name, "value": value})

    def there(self):
        with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/", timeout=3) as f:
            return "<title>ConvoMill</title>" in f.read().decode()

    def load(self, name):
        r = self.ask("/api/catalog", {"action": "load", "name": name})
        until(lambda: name.rsplit(".", 1)[0] in (q := self.state())["program_file"] and not q["pending_load"], 15)
        return r

    def start(self):
        r = self.cmd("cycle_start", {"prog_version": self.state()["prog_version"]})
        end = time.time() + 60
        while "still opening" in str(r.get("message")) and time.time() < end:        # (Axis draws it first)
            time.sleep(1)
            r = self.cmd("cycle_start", {"prog_version": self.state()["prog_version"]})
            r["message"] = f"{r.get('message')}, {time.time() - end + 60:.0f} s after the first press"
        if str(r.get("message")).endswith("Press again to start"):
            print(f"       asked before the start: {r['message']}", flush=True)
            time.sleep(1.2)
            r = self.cmd("cycle_start", {"prog_version": self.state()["prog_version"]})
        return r

    def ready(self):
        """power on, homed. What it answered"""
        said = []
        s = self.state()
        if s["estop"] or not s["machine_on"]:
            said.append(self.cmd("power"))
            until(lambda: self.state()["machine_on"], 10)
        r = self.cmd("home")
        said.append(r)
        if r.get("need_confirm"):
            said.append(self.cmd("home", {"confirm": True}))
        until(lambda: self.state()["all_homed"], 60)
        return said


class Run:
    """a program in a terminal of its own (LinuxCNC asks whether it has one); all it said is kept"""

    def __init__(self, name, *cmd, cwd=None, **env):
        OUT.mkdir(parents=True, exist_ok=True)
        self.log = OUT / f"{name}.txt"
        self.tty, other = os.openpty()
        self.p = subprocess.Popen(cmd, cwd=cwd, env={**os.environ, "TERM": "dumb", **env}, stdin=other, stdout=other, stderr=other, start_new_session=True,
                                  preexec_fn=lambda: fcntl.ioctl(0, termios.TIOCSCTTY, 0))
        os.close(other)
        threading.Thread(target=self._keep, daemon=True).start()

    def _keep(self):
        with self.log.open("wb", buffering=0) as f:
            try:
                while more := os.read(self.tty, 4096):
                    f.write(more)
            except OSError:         # (the last one with this terminal has gone)
                pass

    def said(self):
        return self.log.read_text(errors="replace")

    def ctrl_c(self, seconds=40):
        """Seconds until it had ended, or None"""
        t = time.time()
        try:
            os.write(self.tty, b"\x03")
        except OSError:
            pass
        try:
            self.p.wait(seconds)
        except subprocess.TimeoutExpired:
            os.killpg(self.p.pid, signal.SIGKILL)
            return None
        return time.time() - t


def alive(*names):
    return [n for n in names if subprocess.run(["pgrep", "-x", n], stdout=subprocess.DEVNULL).returncode == 0]


LCNC = ("milltask", "linuxcncsvr", "io", "rtapi_app")


def tail(text, n=25):
    print("".join(f"      | {q[:300]}\n" for q in text.strip().splitlines()[-n:]), end="", flush=True)


def demo():
    print("The demo, from the downloaded folder:", flush=True)
    r = Run("demo", "bash", "run.sh", "--demo", "--no-window", cwd=REPO)
    p = Page()
    if not ok("the page is there", until(p.there, 40)):
        return tail(r.said())
    p.ready()
    p.load("drill_row.dp")
    q = p.start()
    ok("a program loads and starts", q.get("ok"), q)
    ok("Ctrl+C ends it", (t := r.ctrl_c()) is not None, f"{t:.1f} s" if t else "")
    ok("and nothing answers any more", not until(p.there, 2))


def run_two(p, change, here=True):
    """the small program to its end. change(): answers the tool change, where the page can't"""
    faults = p.state()["fault_count"]
    r = p.start()
    if not ok("it starts", r.get("ok"), r.get("message")):
        return False
    first = int(p.state()["tool"])
    for t in (1, 2):
        if t == first:
            continue
        if not until(lambda: (q := p.state())["tool_change"] and q["tool_change_number"] == t, 30):
            return ok(f"it stops for tool {t}", False, p.state()["errors"])
        a = p.state()
        time.sleep(2)
        b = p.state()
        ok(f"it stops for tool {t} and waits", b["tool_change"] and a["pos_mach"] == b["pos_mach"], b["hint"])
        q = p.cmd("cycle_start", {"resume": True})
        if not here:
            ok("the page says where to answer, and it still waits", not q.get("ok") and p.state()["tool_change"], q.get("message"))
            change()
        ok(f"goes on with tool {t} in", until(lambda: p.state()["tool"] == t and not p.state()["tool_change"], 10))
    end = until(lambda: (q := p.state())["interp"] == "IDLE" and not q["moving"] and q, 60)
    ran = p.ask("/api/runs?program=try_two_tools.ngc").get("runs") or [{}]
    return ok("runs to its end without a fault", end and end["fault_count"] == faults and ran[0].get("ended") == "finished", end["errors"] if end["fault_count"] != faults else ran[0].get("ended") if end else p.state())


def sim():
    print("bash run.sh --no-window, with an installed LinuxCNC:", flush=True)
    r = Run("sim", "bash", "run.sh", "--no-window", cwd=REPO)
    p = Page()
    if not ok("the page is there", until(p.there, 60)):
        r.ctrl_c()
        return tail(r.said(), 40)
    s = p.state()
    ok("no password is asked of a simulated machine", not s["real"])
    p.ready()
    ok("on and homed", p.state()["all_homed"])
    r2 = p.load("drill_row.dp")
    ok("a conversational program loads", r2.get("ok"), r2.get("message"))
    p.ask("/api/mdi", {"action": "run", "cmd": "G20 G10 L2 P1 X-2 Y1 Z-1"})
    time.sleep(1)
    q = p.start()
    ok("and starts", q.get("ok"), q.get("message"))
    until(lambda: p.state()["interp"] != "IDLE", 10)
    n = 0
    while n < 8 and until(lambda: p.state()["tool_change"] or p.state()["interp"] == "IDLE", 240) and p.state()["tool_change"]:
        n += 1
        p.cmd("cycle_start", {"resume": True})
        until(lambda: not p.state()["tool_change"], 10)
    s = p.state()
    ok("runs to its end", s["interp"] == "IDLE" and not s["errors"], f"{n} tool changes, {s['errors'] or 'no fault'}")
    t = r.ctrl_c()
    ok("Ctrl+C ends it", t is not None, f"{t:.1f} s" if t else "")
    ok("and LinuxCNC with it", not until(lambda: False, 1) and not alive(*LCNC), alive(*LCNC))


def stock(folder):
    """what LinuxCNC's own chooser does: its sample configuration into ~/linuxcnc/configs. For the tests that is somebody's own one"""
    to = HOME / "linuxcnc/configs" / f"sim.{folder}"
    if not to.exists():
        shutil.copytree(STOCK / folder, to, ignore_dangling_symlinks=True)
        subprocess.run(["chmod", "-R", "u+w", str(to)], check=True)
    (HOME / "linuxcnc/nc_files").mkdir(exist_ok=True)
    return to


def written(word, kind="sh"):
    """the lines to copy in docs/beside-your-linuxcnc.md with this word in them"""
    blocks = re.findall(r"^ *```" + kind + r"\n(.*?)^ *```", (REPO / "docs/beside-your-linuxcnc.md").read_text(), re.M | re.S)
    return next("\n".join(q.strip() for q in b.splitlines()) for b in blocks if word in b)


def type_in(lines):
    return subprocess.run(["bash", "-ec", lines], cwd=HOME, check=True, capture_output=True, text=True).stdout


def as_the_page_says(ini, own_change):
    """a copy of the configuration's folder, and the lines in the copy's INI"""
    name = str(ini.parent.relative_to(HOME / "linuxcnc/configs"))
    type_in(written("cp -r").replace("my-mill", name))
    new = ini.parent.with_name(ini.parent.name + "-convomill") / ini.name
    prefix, subs = type_in(written("PROGRAM_PREFIX")).splitlines()
    t, n = re.subn(r"(?m)^\s*PROGRAM_PREFIX\s*=.*$", prefix, new.read_text(), count=1)
    if n == 0:
        t = t.replace("[DISPLAY]", f"[DISPLAY]\n{prefix}", 1)
    if re.search(r"(?m)^\s*SUBROUTINE_PATH\s*=", t):
        t = re.sub(r"(?m)^(\s*SUBROUTINE_PATH\s*=.*?)\s*$", lambda m: m[1] + ":" + subs.split("= ")[1], t, count=1)
    else:
        t = t.replace("[RS274NGC]", f"[RS274NGC]\n{subs}", 1)
    if own_change:      # nothing asks for the tool there, and the page is to do it
        t = re.sub(r"(?m)^\s*HALFILE\s*=.*axis_manualtoolchange\.hal\s*$", "", t)
        last = list(re.finditer(r"(?m)^\s*HALFILE\s*=.*$", t))[-1]
        t = t[:last.end()] + "\n" + written("convomill-toolchange", "ini").replace("/home/YOU", str(HOME)) + t[last.end():]
    new.write_text(t)
    return new


def shop_mill():
    """a configuration that is somebody's own mill as far as anybody can see: no word of a simulator, and the driver of a card is loaded"""
    top = HOME / "linuxcnc/configs/shop-mill"
    top.mkdir(parents=True)
    (HOME / "linuxcnc/nc_files").mkdir(exist_ok=True)
    lib = Path("/usr/share/linuxcnc/hallib")
    hal = [(lib / q).read_text() for q in ("core_sim.hal", "sim_spindle_encoder.hal", "axis_manualtoolchange.hal", "simulated_home.hal")]
    (top / "shop.hal").write_text("loadrt hostmot2\n" + "\n".join(hal))
    t = (STOCK / "axis/axis_mm.ini").read_text().replace("LinuxCNC-HAL-SIM-AXIS", "Shop mill").replace("sim_mm", "shop")
    t = re.sub(r"(?m)^HALFILE = core_sim\.hal$", "HALFILE = shop.hal", t)
    t = re.sub(r"(?m)^HALFILE = (?!shop).*\n", "", t)
    (top / "shop.ini").write_text(t)
    shutil.copy(STOCK / "axis/sim_mm.tbl", top / "shop.tbl")
    return top / "shop.ini"


def gmoccapys_own_change(top):
    """gmoccapy's own window asks for the tool. (In the sample nothing waits.)"""
    p = top / "gmoccapy_postgui.hal"
    t, n = re.subn(r"(?m)^net tool-change-loop.*$", lambda _m: written("gmoccapy.toolchange", "hal"), p.read_text())
    ok("the line that lets nothing wait was there", n == 1)
    p.write_text(t)


class Mill:
    """LinuxCNC as always, on a screen that nobody sees"""

    def __init__(self, name, ini):
        self.name, self.ini = name, ini
        self.r = Run(f"{name}-linuxcnc", "linuxcnc", str(ini))
        self.up = until(lambda: alive("milltask"), 60) and until(lambda: subprocess.run(["halcmd", "show", "pin", "iocontrol.0.tool-change"], capture_output=True).returncode == 0, 20)
        time.sleep(10)       # (its own screen comes after that)
        self.up = bool(self.up and alive("milltask") and self.r.p.poll() is None)

    def end(self):
        # as if its window was closed: the screen's program ends, and LinuxCNC's own start script clears up
        for sign in ("-TERM", "-KILL"):
            subprocess.run(["pkill", sign, "-u", str(os.getuid()), "-f", r"/usr/bin/(axis|gmoccapy|qtvcp)( |$)"])
            try:
                self.r.p.wait(15)
                break
            except subprocess.TimeoutExpired:
                pass
        else:
            self.r.ctrl_c()
        return not until(lambda: not alive(*LCNC), 5) is None


def axis_change():
    """Continue in the window of Axis and QtDragon"""
    halset("hal_manualtoolchange.change_button")


def gmoccapy_change():
    halset("gmoccapy.toolchange-confirm")


def halset(pin):
    for v in "10":
        subprocess.run(["halcmd", "setp", pin, v], check=True)
        time.sleep(0.5)


def z_zero_at_the_table():
    """Room for the tool change, on a mill whose machine Z 0 is the table: what LinuxCNC itself does with TOOL_CHANGE_QUILL_UP there, that the console refuses it, and the line that the page
    gives instead. Its spindle turns 1100 rpm at most, too"""
    print("\nA mill whose machine Z 0 is the table, with TOOL_CHANGE_QUILL_UP:", flush=True)
    top = HOME / "linuxcnc/configs/table-mill"
    top.mkdir(parents=True)
    (HOME / "linuxcnc/nc_files").mkdir(exist_ok=True)
    for q in ("sim_mm.tbl", "cooling.hal"):
        shutil.copy(STOCK / "axis" / q, top)
    base = (STOCK / "axis/axis_mm.ini").read_text()

    def z_up(m):
        body = re.sub(r"(?m)^MIN_LIMIT\s*=.*$", "MIN_LIMIT = 0", re.sub(r"(?m)^MAX_LIMIT\s*=.*$", "MAX_LIMIT = 400", m[0]))
        body = re.sub(r"(?m)^HOME_(?:SEARCH_VEL|LATCH_VEL|OFFSET|SEQUENCE|USE_INDEX|IGNORE_LIMITS)\s*=.*\n|^HOME\s*=.*\n", "", body)
        return body.rstrip("\n") + ("\nHOME = 390\nHOME_OFFSET = 390\nHOME_SEQUENCE = 0\n\n" if "JOINT" in m[0].split("]")[0] else "\n\n")
    base = re.sub(r"(?ms)^\[(?:AXIS_Z|JOINT_2)\].*?(?=^\[|\Z)", z_up, base)
    base = re.sub(r"(?m)^(?:TOOL_CHANGE_POSITION|POSITION_FILE)\b.*\n", "", base)
    if "[SPINDLE_0]" not in base:
        base += "\n[SPINDLE_0]\n"
    base = base.replace("[SPINDLE_0]\n", "[SPINDLE_0]\nMAX_FORWARD_VELOCITY = 1100\n", 1)
    line = next(q.strip() for q in (REPO / "docs/beside-your-linuxcnc.md").read_text().splitlines() if q.strip().startswith("TOOL_CHANGE_POSITION"))
    ini, folder = top / "table.ini", HOME / "linuxcnc/nc_files"
    slow = TWO.replace("S1200", "S900").replace("S1000", "S900")
    for name, said in (("table", "TOOL_CHANGE_QUILL_UP = 1"), ("table-place", line)):
        ini.write_text(base.replace("[EMCIO]", f"[EMCIO]\n{said}", 1))
        m = Mill(name, ini)
        if not ok(f"LinuxCNC starts with {said}", m.up):
            m.end()
            return tail(m.r.said(), 40)
        r, p = Run(f"{name}-console", "bash", "server/run-web.sh", "--attach", "--no-window", cwd=REPO), Page()
        if ok("the console starts beside it", until(p.there, 60)):
            p.ready()
            time.sleep(1.5)
            z = lambda: p.state()["pos_mach"][2]  # noqa: E731
            ok("homed at the top, where Z 0 is the table", p.state()["all_homed"] and abs(z() - 390) < 0.01, z())
            ok("it knows how fast the spindle turns", p.ask("/api/tools").get("max_rpm") == 1100)
            p.ask("/api/mdi", {"action": "run", "cmd": "G21 G10 L2 P1 X20 Y20 Z150"})
            time.sleep(1)
            (folder / "fast.ngc").write_text(TWO)
            (folder / "try_two_tools.ngc").write_text(slow)
            p.load("fast.ngc")
            q = p.start()
            ok("a program that is too fast for the spindle is refused", "this spindle turns 1100 at most" in q["message"], q["message"])
            p.load("try_two_tools.ngc")
            q = p.start()
            if name == "table":
                ok("the console starts no program that would be driven into the table", "drive the tool into the table" in q["message"], q["message"])
                subprocess.run([sys.executable, "-c", "import linuxcnc as l; c = l.command(); c.mode(l.MODE_MDI); c.wait_complete(5); c.mdi('T1 M6')"], check=True)
                until(lambda: p.state()["tool_change"], 60)
                ok("and LinuxCNC by itself does go down to the table", z() < 0.01, z())
                axis_change()
            else:
                want = float(line.split("=")[1].split()[2])
                for t in (1, 2):
                    s = until(lambda: (w := p.state())["tool_change"] and w["tool_change_number"] == t and w, 60)
                    ok(f"T{t} is changed at the place of the page's line", q.get("ok") and s and abs(s["pos_mach"][2] - want) < 0.01, s and s["pos_mach"])
                    ok("the page says who can answer", s and s["change_there"] and "LINUXCNC'S OWN WINDOW" in s["hint"], s and s["hint"])
                    axis_change()
                    until(lambda: not p.state()["tool_change"], 10)
                s = until(lambda: (w := p.state())["interp"] == "IDLE" and not w["moving"] and w, 60)
                ok("and it runs to its end", s and not s["errors"], s and s["errors"])
            for q in ("fast.ngc", "try_two_tools.ngc"):
                (folder / q).unlink()
        r.ctrl_c()
        ok("LinuxCNC ends as always", m.end(), alive(*LCNC))


def held_jog():
    """the terminal of the console is closed, or it crashes, while a jog button is held"""
    print("\nThe console is gone while a jog button is held:", flush=True)
    m = Mill("jog", stock("axis") / "axis.ini")
    for sign in (signal.SIGHUP, signal.SIGKILL):
        r, p = Run("jog-console", "bash", "server/run-web.sh", "--attach", "--no-window", cwd=REPO), Page()
        if not ok("the console starts", m.up and until(p.there, 60)):
            break
        p.ready()
        time.sleep(1.5)
        q = p.ask("/api/jog", {"action": "cont_start", "axis": "X", "dir": 1, "rate": 0.2})
        for _ in range(3):
            time.sleep(0.1)
            p.ask("/api/jog", {"action": "cont_hold", "axis": "X"})
        ours = subprocess.run(["pgrep", "-f", "server/server.py"], capture_output=True, text=True).stdout.split()
        for n in ours:
            os.kill(int(n), sign)
        where = lambda: float(subprocess.run(["halcmd", "getp", "joint.0.motor-pos-cmd"], capture_output=True, text=True).stdout)  # noqa: E731
        time.sleep(1.5)
        a = where()
        time.sleep(1)
        ok(f"{sign.name}: the axis stands", q.get("ok") and ours and abs(where() - a) < 1e-5, (q.get("message"), a, where()))
        r.ctrl_c()
    ok("LinuxCNC ends as always", m.end(), alive(*LCNC))


def set_password():
    """typed in twice, at the command of the page"""
    r = Run("password", sys.executable, "server/server.py", "--set-password", cwd=REPO)
    for n in (1, 2):
        until(lambda: r.said().count(":") >= n, 10)
        time.sleep(0.5)
        os.write(r.tty, PASSWORD.encode() + b"\n")
    r.p.wait(20)
    time.sleep(0.2)
    ok("the password is set with the command of the page", r.p.returncode == 0 and PASSWORD not in r.said(), " / ".join(r.said().split("\n")).strip())


def beside(name, ini, *, recipe=False, own_change=False, change=axis_change, mm=False, real=False, waits=True, cycle=True):
    """change: who says that the tool is in, where the page doesn't"""
    print(f"\n{name}: beside {ini.relative_to(HOME)}{', a copy with the lines of the page' if recipe else ', nothing changed in it'}{' and its tool change' if own_change else ''}", flush=True)
    before = {q: q.read_bytes() for q in HOME.rglob("*") if q.is_file() and not q.is_symlink() and REPO not in q.parents}
    if recipe:
        ini = as_the_page_says(ini, own_change)
    folder = HOME / ("linuxcnc/nc_files/convomill" if recipe else "linuxcnc/nc_files")
    m = Mill(name, ini)
    if not ok("LinuxCNC starts", m.up):
        m.end()
        return tail(m.r.said(), 40)
    r = Run(f"{name}-console", "bash", "server/run-web.sh", "--attach", "--no-window", cwd=REPO)
    p = Page()
    if not ok("the console starts beside it", until(p.there, 60)):
        r.ctrl_c()
        m.end()
        return tail(r.said())
    try:
        at_the_page(p, name, ini, folder, own_change, change, mm, real, waits, recipe)
    finally:
        t = r.ctrl_c()
        ok("Ctrl+C ends the console", t is not None, f"{t:.1f} s" if t is not None else "")
        ok("and LinuxCNC goes on without it", alive("milltask"))
        left = until(lambda: not subprocess.run(["pgrep", "-af", "convomill/server"], capture_output=True).stdout, 5)
        ok("nothing of the console is left", left, "" if left else subprocess.run(["pgrep", "-af", "convomill/server"], capture_output=True, text=True).stdout)
        ok("LinuxCNC ends as always", m.end(), alive(*LCNC))
        tail(r.said(), 8)
    if any(w in r.said() for w in ("Traceback", "Exception")):
        ok("the console had no fault of its own", False)
    for q in ("try_two_tools.ngc", "drill_row.dp"):
        (folder / q).unlink(missing_ok=True)
    if recipe:      # "Going back": all of it but ConvoMill's folder, which the next test needs
        back = written("rm -rf ~/convomill ").replace("my-mill", str(ini.parent.relative_to(HOME / "linuxcnc/configs")).removesuffix("-convomill"))
        type_in(back.split("\n", 1)[1])
    else:
        type_in(written("rm -rf ~/convomill ").split("\n", 2)[2])
    now = {q for q in HOME.rglob("*") if q.is_file() and not q.is_symlink() and REPO not in q.parents}
    changed = sorted(str(q.relative_to(HOME)) for q, b in before.items() if q.is_relative_to(HOME / "linuxcnc") and (q not in now or q.read_bytes() != b))
    new = sorted(n for q in now - set(before) if not (n := str(q.relative_to(HOME))).startswith(".cache"))
    if recipe:
        ok("after going back, the old configuration is as it was", not changed, changed)
    print(f"       left in the home folder: {new[:20]}{', changed: ' + str(changed) if changed else ''}", flush=True)


def at_the_page(p, name, ini, folder, own_change, change, mm, real, waits, recipe):
    s = p.state()
    ok(f"it is taken for {'a real' if real else 'a simulated'} machine", s["real"] == real)
    ok("it knows the machine's units", s["machine_metric"] == mm, "mm" if s["machine_metric"] else "inch")
    if real:
        for what, q in (("power", p.cmd("power")), ("home", p.cmd("home", {"confirm": True})), ("cycle start", p.start()), ("a jog", p.ask("/api/jog", {"action": "step", "axis": "X", "dir": 1, "inc": 1}))):
            ok(f"no {what} before a password is set", not q.get("ok"), q.get("message"))
        ok("and LinuxCNC stands as it did", not p.state()["machine_on"])
        set_password()
        ok("a wrong one is refused", not p.ask("/api/login", {"action": "login", "password": "wrong-one"}).get("ok"))
        q = p.cmd("power")
        ok("and nothing goes without logging in", not q.get("ok"), q.get("message"))
        p.ask("/api/login", {"action": "login", "password": PASSWORD})
        ok("the right one opens it", p.cookie)
    said = p.ready()
    ok("on and homed from the page", p.state()["all_homed"], [q.get("message") for q in said])
    time.sleep(1.5)     # (some screens change the mode themselves after homing)
    rows = p.ask("/api/tools").get("tools") or []
    table = [q for q in (ini.parent / re.search(r"(?m)^\s*TOOL_TABLE\s*=\s*(\S+)", ini.read_text())[1]).read_text().splitlines() if re.match(r"\s*T\d+", q)]
    ok("its tool table is on the page", len(rows) == len(table) > 0, f"{len(rows)} of {len(table)}")
    (folder / "try_two_tools.ngc").write_text(TWO)
    shutil.copy(REPO / "examples/programs/drill_row.dp", folder)
    ok("programs in its folder are in the library", "try_two_tools.ngc" in json.dumps(p.ask("/api/catalog")))
    x = float(p.state()["pos_mach"][0])
    q = p.ask("/api/jog", {"action": "step", "axis": "X", "dir": 1, "inc": 1.0})
    ok("a jog of 1 in the machine's units", q.get("ok") and until(lambda: abs(p.state()["pos_mach"][0] - x - 1) < 1e-3, 10), q.get("message") or p.state()["pos_mach"])
    q = p.ask("/api/mdi", {"action": "run", "cmd": "G20 G10 L2 P1 X1 Y1 Z-1.5"})
    ok("a zero in the middle of the travel, typed in", q.get("ok"), q.get("message"))
    until(lambda: p.state()["interp"] == "IDLE" and not p.state()["moving"], 5)
    q = p.load("drill_row.dp")
    subs = "" if q.get("ok") else str(q.get("message"))
    if recipe:
        ok("a conversational program loads", q.get("ok"), subs)
    else:
        ok("a conversational program is refused, with what to add to the INI", "SUBROUTINE_PATH" in subs, subs or q)
    q = p.load("try_two_tools.ngc")
    ok("a small program in G-code loads", q.get("ok"), q.get("message"))
    if not waits:
        q = p.start()
        return ok("a machine that does not wait at a tool change gets no program with two tools", "does not wait at a tool change" in q.get("message", ""), q.get("message"))
    if not run_two(p, change, own_change):
        return None
    ok("starts once more", p.start().get("ok"))
    until(lambda: p.state()["interp"] != "IDLE", 5)
    p.cmd("reset")
    ok("Stop ends a run", until(lambda: p.state()["interp"] == "IDLE" and not p.state()["moving"], 10))
    p.cmd("estop")
    ok("E-stop on the page is LinuxCNC's E-stop", until(lambda: p.state()["estop"], 5))
    return None


def none_runs():
    print("\nIn the wrong order:", flush=True)
    r = Run("wrong", "bash", "server/run-web.sh", "--attach", "--no-window", cwd=REPO)
    r.p.wait(30)
    time.sleep(0.2)
    ok("without a LinuxCNC the console says to start it first", r.p.returncode == 2 and "Start your LinuxCNC first" in r.said(), r.said().strip())


def gantry():
    ini = stock("axis") / "gantry/gantry.ini"
    print("\nA gantry, for which it is not made:", flush=True)
    m = Mill("gantry", ini)
    r = Run("gantry-console", "bash", "server/run-web.sh", "--attach", "--no-window", cwd=REPO)
    until(lambda: r.p.poll() is not None, 40)
    time.sleep(0.2)
    ok("is refused in words", m.up and r.p.poll() is not None and "not for this machine" in r.said(), r.said().strip())
    r.ctrl_c()
    m.end()


def gmoccapy(own):
    top = stock("gmoccapy")
    shutil.copy(STOCK / "gmoccapy/gmoccapy_postgui.hal", top)
    if own:
        gmoccapys_own_change(top)
    beside("gmoccapy-asks" if own else "gmoccapy", top / "gmoccapy.ini", mm=True, waits=own, recipe=own, change=gmoccapy_change)


TESTS = {
    "demo": demo,
    "sim": sim,
    "wrong": none_runs,
    "axis": lambda: beside("axis", stock("axis") / "axis.ini"),
    "axis_mm": lambda: beside("axis_mm", stock("axis") / "axis_mm.ini", mm=True, recipe=True),
    "own_change": lambda: beside("own_change", stock("axis") / "axis.ini", recipe=True, own_change=True),
    "mill": lambda: beside("mill", shop_mill(), mm=True, real=True, recipe=True),
    "gmoccapy": lambda: gmoccapy(False),
    "gmoccapy_asks": lambda: gmoccapy(True),
    "qtdragon": lambda: beside("qtdragon", stock("qtdragon") / "qtdragon_xyz/qtdragon_inch.ini", recipe=True),
    "gantry": gantry,
    "table": z_zero_at_the_table,
    "jog": held_jog,
}

for name in sys.argv[2:] or TESTS:
    try:
        TESTS[name]()
    except Exception as e:  # noqa: BLE001  the other tests are run all the same
        traceback.print_exc()
        ok(f"{name} was carried out", False, repr(e))
print("try_install:", "PASS" if not FAILS else f"FAIL {len(FAILS)}: {FAILS}", flush=True)
sys.exit(bool(FAILS))
