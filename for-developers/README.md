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
| [side_parts.py](side_parts.py) | parts with work on several sides, for these two |
| [dp_moves.py](dp_moves.py) | the moves of a conversational program |

## Measuring

| | |
|---|---|
| [measure_page.mjs](measure_page.mjs) | what the page costs to open |
| [measure_states.mjs](measure_states.mjs) | what each state of the machine costs the page |
| [measure_service.py](measure_service.py) | how long the server keeps anybody waiting |

## Before something goes out

| | |
|---|---|
| [privacy_check.py](privacy_check.py) | is anything private in the files? |
| [make_sign_fonts.mjs](make_sign_fonts.mjs) | makes the letters for carving out of font files |
| [first_lines.mjs](first_lines.mjs) | which file doesn't say what it is for? |
