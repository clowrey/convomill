"""own_login.py - a password for the console's service in a check on a simulated LinuxCNC. The check brings a HAL component of its own, which the
console does not know to be harmless (server/hardware.py): so it takes the simulator for a real machine, and lets nobody run it who has not
logged in. The password is a new one each time, and is kept in the check's own temporary folder only (DP_WEB_LOGIN)."""
import json
import os
import secrets
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

PASSWORD = secrets.token_urlsafe(12)


def set_password(server: Path) -> None:
    if Path(tempfile.gettempdir()) not in Path(os.environ.get("DP_WEB_LOGIN", "/")).parents:
        sys.exit("DP_WEB_LOGIN has to be a file in a temporary folder: the script that starts this check says it")
    subprocess.run([sys.executable, "-B", str(server), "--set-password"], input=PASSWORD + "\n", text=True, check=True, stdout=subprocess.DEVNULL)


def log_in(port: int) -> str:
    """the cookie for all that follows"""
    r = urllib.request.Request(f"http://127.0.0.1:{port}/api/login", data=json.dumps({"action": "login", "password": PASSWORD}).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(r, timeout=30) as f:
        return str(f.headers.get("Set-Cookie") or "").split(";")[0]
