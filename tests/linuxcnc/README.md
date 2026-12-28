# On LinuxCNC with a pretend mill

LinuxCNC really runs, and a script presses the buttons of the page as an operator would. A `run-....sh` starts each; those without one of their own are started by `run-probe-check.sh` or `run-air-check.sh`, and say in their first lines how.

**Begin with** [run-probe-check.sh](run-probe-check.sh).

## Zero and tool lengths

| | |
|---|---|
| [run-probe-check.sh](run-probe-check.sh)<br>[probe_check.py](probe_check.py)<br>[probe_page.mjs](probe_page.mjs)<br>[probe_part.comp](probe_part.comp) | zero with a touch probe on a pretend block |
| [setter_check.py](setter_check.py)<br>[setter_page.mjs](setter_page.mjs) | tool lengths |
| [inspect_page.mjs](inspect_page.mjs) | finding a piece that was clamped anew |
| [tight_check.py](tight_check.py) | a tight size, with a cutter that isn't as wide as it says |

## Running

| | |
|---|---|
| [run-air-check.sh](run-air-check.sh)<br>[air_check.py](air_check.py)<br>[air_page.mjs](air_page.mjs) | in the air first |
| [run-calls-check.sh](run-calls-check.sh)<br>[calls_check.py](calls_check.py) | does the machine call? |
| [turn_check.py](turn_check.py)<br>[turn_page.mjs](turn_page.mjs)<br>[turn_probe_page.mjs](turn_probe_page.mjs)<br>[turned.dp](turned.dp)<br>[turned.ngc](turned.ngc) | turning the part |
| [jaws_check.py](jaws_check.py)<br>[jaws_page.mjs](jaws_page.mjs) | soft jaws |
| [through_check.py](through_check.py)<br>[through_page.mjs](through_page.mjs)<br>[through_check.hal](through_check.hal)<br>[way_against.mjs](way_against.mjs) | whole programs from the first press to the end: how far off the planned way, how fast behind a bend (`THROUGH_PLANNED`: the same programs with the feeds as they were planned, `AS_PLANNED=FOLDER examples/make_parts.py`), how long against the page's clock |
| [stops_check.py](stops_check.py) | stopped in the middle, slowed down, given up and started again: right line, right tool, right place, right log |
| [run-machine-check.sh](run-machine-check.sh)<br>[machine_check.py](machine_check.py)<br>[machine_page.mjs](machine_page.mjs)<br>[machine_faults.comp](machine_faults.comp) | checking a mill with known faults |
| [run-foreign-check.sh](run-foreign-check.sh)<br>[foreign_check.py](foreign_check.py)<br>[foreign_page.mjs](foreign_page.mjs)<br>[own_window.py](own_window.py) | beside somebody else's LinuxCNC: mm, machine Z 0 at the table, a tool table and a tool change of its own, a slow spindle; and nothing that moves on when the console is gone. The way up for a tool change: `FOREIGN_INI='EMCIO\|TOOL_CHANGE_QUILL_UP = 1'` with `quill_up`, `FOREIGN_INI='EMCIO\|TOOL_CHANGE_POSITION = 50 100 381'` with `place_said`. Joints that LinuxCNC's own "home all" passes over: `FOREIGN_NO=HOME_SEQUENCE` with `no_sequence` |
| [run-view-page.sh](run-view-page.sh)<br>[run_view_page.mjs](run_view_page.mjs) | the big view and the photos |
| [run-whole-page.sh](run-whole-page.sh)<br>[whole_page.mjs](whole_page.mjs) | a part from several sides |

## What they share

| | |
|---|---|
| [page_here.mjs](page_here.mjs)<br>[live_page.mjs](live_page.mjs) | the whole page without a browser |
| [headless_display.py](headless_display.py) | stands in for LinuxCNC's screen |
| [quick_clock.c](quick_clock.c) | LinuxCNC's own clock so many times as fast (`AIR_CHECK_HASTE`): nothing else about it changes |
| [own_login.py](own_login.py) | a password for the check only |

**Folders**

| | |
|---|---|
| [subroutines/](subroutines/) | The subroutines, run by LinuxCNC's own reader |
