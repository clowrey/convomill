# For developers

Nothing here is needed to use ConvoMill. **To start it:** [run.sh](../run.sh) at the top, see [docs/running.md](../docs/running.md). To run the tests: [tests/check.sh](../tests/check.sh).

**Begin with** [make_program.mjs](make_program.mjs).

## Trying the planner

| | |
|---|---|
| [make_program.mjs](make_program.mjs) | parts in, programs out, from a command line |
| [check_sides.mjs](check_sides.mjs) | cuts the programs of a part in a model, and holds that against the part |
| [check_load.mjs](check_load.mjs) | would a machinist let this program run? |
| [load_table.mjs](load_table.mjs) | where do the minutes of the examples go: in the air, light work, at the limit |
| [check_ribs.mjs](check_ribs.mjs) | does a cutter come down at rapid where a thin rib still stands, or go over it at a feed for the air? |
| [check_rounds.mjs](check_rounds.mjs) | are there notches along a rounded edge? From the program alone |
| [check_all.mjs](check_all.mjs) | every maker in all its sizes and every example, whole parts, through the first three of these: what is dangerous first |
| [all_parts.py](all_parts.py) | builds the parts for that |
| [cut_free.mjs](cut_free.mjs) | what is no longer there when a part has been sawn out of its block, for these checks |
| [side_parts.py](side_parts.py) | parts with work on several sides, for these two |
| [odd_parts.py](odd_parts.py) | ordinary shapes put together at random, for check_all.mjs: one in twelve found a fault the first time |
| [dp_moves.py](dp_moves.py) | the moves of a conversational program |

**After a change to the planner or to a maker**, all of it (some 330 parts) in two runs, each under 15 minutes with 10 threads:

    ~/build123d-venv/bin/python for-developers/all_parts.py /tmp/parts
    HALF=1 JOBS=10 node for-developers/check_all.mjs /tmp/parts
    HALF=2 JOBS=10 node for-developers/check_all.mjs /tmp/parts

With names after it only those: `check_all.mjs /tmp/parts brake_disc spur_gear`. Without HALF the quick ones, 11 minutes long. It ends with 1 when anything is dangerous or wrong, and says what there was no time for. The tests look at one side or at an example's own sizes; this looks at the rest.

## Measuring

| | |
|---|---|
| [measure_page.mjs](measure_page.mjs) | what the page costs to open |
| [measure_states.mjs](measure_states.mjs) | what each state of the machine costs the page |
| [measure_service.py](measure_service.py) | how long the server keeps anybody waiting |

## Before something goes out

| | |
|---|---|
| [try_install.sh](try_install.sh)<br>[try_install.py](try_install.py) | does it start on a clean Debian 12, Debian 13 and Ubuntu 24.04, with the commands of the docs, beside LinuxCNC as linuxcnc.org installs it? Needs Docker |
| [privacy_check.py](privacy_check.py) | is anything private in the files? |
| [make_sign_fonts.mjs](make_sign_fonts.mjs) | makes the letters for carving out of font files |
| [first_lines.mjs](first_lines.mjs) | which file doesn't say what it is for? |
