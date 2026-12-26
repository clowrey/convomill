"""The API keys of the assistants: where each is kept, and that none of them ever shows.

  claude   the shop's own key for the Claude API: ANTHROPIC_API_KEY, else the file claude_api_key beside the login file
  gemini   GEMINI_API_KEY or GOOGLE_API_KEY, else the file api_key in the voice assistant's folder

A key from the environment comes first, and can't be changed from the page. A file is its owner's alone from its first
moment (600). What leaves this module about a key is whether there is one, where it comes from and its last four
characters. hide() takes keys out of any text; whatever is kept, logged or shown goes through it.

  python3 ai_keys.py            asks for the shop's Claude key, unseen, and keeps it. --remove takes it out

The console need not be started again after it."""
from __future__ import annotations

import os
import re
import secrets
import stat
import sys
from pathlib import Path
from typing import Any


sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import folders  # noqa: E402

folders.import_all()
import settings  # noqa: E402

ENV = {"claude": ("ANTHROPIC_API_KEY",), "gemini": ("GEMINI_API_KEY", "GOOGLE_API_KEY")}
HIDDEN = "[REDACTED_KEY]"
_SHAPES = re.compile(r"sk-ant-[A-Za-z0-9_-]{6,}|AIza[0-9A-Za-z_-]{20,}")
_seen: set[str] = set()             # keys this process has held, whatever they look like


def settings_dir() -> Path:
    """The folder of the login file (login.py, login_file()): DP_WEB_LOGIN's, else in the home of the account the service runs under."""
    said = os.environ.get("DP_WEB_LOGIN", "").strip()
    if said:
        return Path(said).parent
    return settings.folder("web", settings.account_home())


def empty_folder() -> Path:
    """An empty folder to start another program in, so that nobody's files go along. Not in /tmp: a console in a room of its own has a /tmp that
    Windows does not see, and from WSL no Windows program starts in a folder that is not there for it ("Invalid argument")."""
    at = settings_dir() / "empty"
    at.mkdir(parents=True, exist_ok=True)
    return at


def claude_key_file() -> Path:
    return settings_dir() / "claude_api_key"


def read_private(path: Path) -> str:
    """What the file holds, or "". One that others can read is closed to them again; one that isn't ours is not used."""
    try:
        fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0))
    except OSError:
        return ""
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or hasattr(os, "getuid") and st.st_uid not in (os.getuid(), 0):
            return ""
        if st.st_mode & 0o077 and hasattr(os, "fchmod") and st.st_uid == os.getuid():
            os.fchmod(fd, 0o600)
        return os.read(fd, 4000).decode("utf-8", "replace").strip()
    except OSError:
        return ""
    finally:
        os.close(fd)


def write_private(path: Path, text: str) -> None:
    """A new file in the place of the old one, nobody else's to read at any moment."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{secrets.token_hex(6)}")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise


def from_env(which: str) -> str:
    return next((v for v in ((os.environ.get(n) or "").strip() for n in ENV[which]) if v), "")


def _note(key: str) -> str:
    if len(key) >= 12:
        _seen.add(key)
    return key


def claude_key() -> str:
    return _note(from_env("claude") or read_private(claude_key_file()))


def save_claude_key(key: str) -> None:
    """"" takes it out."""
    if key:
        write_private(claude_key_file(), _note(key) + "\n")
    else:
        claude_key_file().unlink(missing_ok=True)


def why_not(which: str, key: Any) -> str:
    """Why this can't be such a key, in words without a piece of it; "" when it may be one."""
    if not isinstance(key, str) or not re.fullmatch(r"[!-~]{20,300}", key):
        return "That is no key: copy the whole of it, without spaces"
    if which == "claude" and key.startswith("AIza"):
        return "That is a Gemini key: it goes in the other field"
    if which == "gemini" and key.startswith("sk-ant-"):
        return "That is a Claude key: it goes in the other field"
    if key.startswith("sk-ant-admin"):
        return "That is an admin key, which can't be used to make parts. Take an ordinary API key"
    if key.startswith("sk-ant-oat"):
        return "That belongs to a login, it is no API key"
    return ""


def says(which: str, key: str) -> dict:
    """What the page is told about it."""
    return {"set": bool(key), "ends": key[-4:] if len(key) >= 20 else "", "fixed": bool(from_env(which))}


def has_key(text: Any) -> bool:
    t = str(text or "")
    return bool(_SHAPES.search(t)) or any(k in t for k in _seen)


def hide(text: str) -> str:
    out = _SHAPES.sub(HIDDEN, str(text))
    for k in _seen:
        out = out.replace(k, HIDDEN)
    return out


def hide_in(v: Any) -> Any:
    """hide() on every text in lists and dicts; nothing is copied that has none."""
    if isinstance(v, str):
        return hide(v) if has_key(v) else v
    if isinstance(v, dict):
        new = {k: hide_in(x) for k, x in v.items()}
        return new if any(new[k] is not v[k] for k in v) else v
    if isinstance(v, list):
        new_list = [hide_in(x) for x in v]
        return new_list if any(a is not b for a, b in zip(new_list, v)) else v
    return v


def main(words: list[str]) -> int:
    """At the console's own computer, where the page can't be used for it: a browser elsewhere may not change a key without a password."""
    if words == ["--remove"]:
        save_claude_key("")
        print("The key is taken out.")
        return 0
    if words:                       # (a key as an argument would be seen by every user of the computer)
        print("python3 ai_keys.py asks for the key; nothing goes behind it but --remove", file=sys.stderr)
        return 2
    if sys.stdin.isatty():
        import getpass
        key = getpass.getpass("Claude API key (it isn't shown): ").strip()
    else:
        key = sys.stdin.readline().strip()
    wrong = why_not("claude", key)
    if wrong:
        print(f"{wrong}. Nothing was changed.", file=sys.stderr)
        return 1
    save_claude_key(key)
    print(f"Kept. It ends in ...{key[-4:]}. On the page: Claude, with your own key.")
    if from_env("claude"):
        print("ANTHROPIC_API_KEY is set here too: a console started with it uses that one.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
