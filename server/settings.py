"""Where a shop's settings are: ~/.config/convomill-web (tools, zeros, the shop, the login) and ~/.config/convomill-voice (the assistant), and what the environment says.
With CONVOMILL_DATA set the first of them is in that folder (home/.config/convomill-web), except for the login: DP_WEB_LOGIN says where that is.

Both had another name before. Where the old folder is there, it goes on as it is until the new one has the file .taken-over in it: so a trial that left something in
the new one hides nobody's keys, tools or zeros, and never is something read from one and written to the other. Nothing is moved here: whoever wants the new name copies the
folder, with cp -an, and then makes that file.
"""
from __future__ import annotations

import os
from pathlib import Path

NAMES = {"web": ("convomill-web", "convomill-web"), "voice": ("convomill-voice", "convomill-voice")}
TAKEN = ".taken-over"


def account_home() -> Path:
    """The home folder of the account the service runs under. Not $HOME: a simulated machine is started with another one"""
    try:
        import pwd
        return Path(pwd.getpwuid(os.getuid()).pw_dir)
    except (ImportError, KeyError, AttributeError):
        return Path.home()


def env(name: str) -> str:
    """CONVOMILL_NAME, or the same under its name from before"""
    return next((v for v in ((os.environ.get(first + name) or "").strip() for first in ("CONVOMILL_", "CONVOMILL_")) if v), "")


def _home() -> Path:
    """$HOME. With CONVOMILL_DATA set and the account's own $HOME: the one in that folder, which run.sh gives LinuxCNC and the service too"""
    home, data = Path.home(), os.environ.get("CONVOMILL_DATA")
    return Path(data) / "home" if data and home == account_home() else home


def folder(which: str, home: Path | None = None) -> Path:
    new, old = ((home or _home()) / ".config" / n for n in NAMES[which])
    return new if (new / TAKEN).is_file() or not old.is_dir() else old


def voice() -> Path:
    """the assistant's folder: CONVOMILL_VOICE_CONFIG_DIR, or the account's own"""
    said = env("VOICE_CONFIG_DIR")
    return Path(said).expanduser() if said else folder("voice", account_home())
