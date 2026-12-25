# Programs that fault on a real classic control

These programs reproduce faults that owners reported on a real classic control. They were written for
this repository in the style of the programs that faulted, and are kept apart from `examples/programs/`
so that the "every program translates and runs" checks (`tests/run_e2e.sh`)
leave them out. `ControlQuirkTests` in `tests/translator/test_translator.py` checks what the translator does with
each one.

| File | What the control did with a program like it | What the translator does |
|---|---|---|
| `incremental_centres.dp` | CAM output with incremental arc centres: the control cut the straight moves, then stopped at the first arc with FAULT 021 START RADIUS <> END RADIUS. With absolute centres the program ran. | Stops at the first arc (line 13, N13) with an error that names FAULT 021 and absolute centres. It also warns that G64 is ignored and that line N1 has several G codes. |
| `d_first_arc.dp` | An arc block with `D0` before X and Y, like the line blamed for a FORMAT ERROR 133 (the cause was never settled). | Translates it with no error: the arc is a clean 90° helix about X0 Y0. The translator cannot reproduce this fault. |

`d_first_arc.dp` is only the start of a program, so it has no `E` line. `incremental_centres.dp` has no
`(NAME)` line, like the CAM output it imitates.
