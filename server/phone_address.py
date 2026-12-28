"""Where a phone finds the big view (/run): the address this console answers at in the shop's own network, or why there is none.

  GET /api/run/address   {"at": ["http://ADDRESS:8090"], "can": "" or why a phone can't open it}

A page that was opened at a name or a number of the network has its own address already and shows that one (page/run/next_run.js); this is for the page on the
machine's own screen, which is open at 127.0.0.1. Nothing is sent to find it out: a UDP socket that is only given a far address says which of the computer's
own it would use.
"""
from __future__ import annotations

import ipaddress
import socket
import sys

ONLY_HERE = "This console answers on its own computer only. For a phone set a password, and start it for the shop's network: DP_WEB_HOST=0.0.0.0 in front of the command (docs/security.md)"
IN_BROWSER = "This copy runs in your browser and has no machine. A phone that opens it gets a machine of its own"


def _own(far: str) -> str:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect((far, 9))
            return s.getsockname()[0]
    except OSError:
        return ""


def addresses(host: str, port: int, own=_own) -> dict:
    """host, port: what the console listens on"""
    if sys.platform == "emscripten":
        return {"at": [], "can": IN_BROWSER}
    if host in ("", "0.0.0.0", "::"):
        host = own("192.0.2.1")             # (an address that is nobody's: RFC 5737)
    try:
        ip = ipaddress.ip_address(host)
        here, name = ip.is_loopback or ip.is_unspecified, f"[{host}]" if ip.version == 6 else host
    except ValueError:
        here, name = host in ("", "localhost"), host
    return {"at": [], "can": ONLY_HERE} if here else {"at": [f"http://{name}:{port}"], "can": ""}
