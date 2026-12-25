"""What is built and not shown for now, for the service: read out of page/switches.js, where each stands with what it is about."""
from __future__ import annotations

import re

import folders

_ON = dict(re.findall(r"^export const (\w+) = (true|false);", folders.page_file("switches.js").read_text(encoding="utf-8"), re.M))
DAY_LIST = _ON["DAY_LIST"] == "true"          # today's jobs (jobs.py)
