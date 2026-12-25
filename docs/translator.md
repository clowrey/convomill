# convomill: ConvoMill conversational programs to LinuxCNC G-code

`convomill` translates ConvoMill conversational programs (`N1(0)X1.Y2.$`) to LinuxCNC
G-code. The milling events (Frame, Circle, Bolt Circle, Cavity, Probe and the drill cycles)
become calls to the subroutines in `linuxcnc/subroutines/`.

- `convomill/` is a Python package that uses only the standard library. It runs on Python 3.10+
  and in Pyodide (3.12) for the browser.
- `dp2ngc.py` is a thin command-line front end. It also works as a LinuxCNC `[FILTER]` program.

The original control's manual was not available. The block format and most letters come from real
programs, CAM post output and forum posts (the format research notes (not in this repository)). Some meanings are
guesses. The table below marks each one **[guess]**, and the translator warns once per program
whenever a guessed letter is used. Check those warnings against the machine or its manual before
cutting.

## Contents

- [LinuxCNC filter setup](#linuxcnc-filter-setup)
- [Command line](#command-line)
- [Python and Pyodide API](#python-and-pyodide-api)
- [What the output looks like](#what-the-output-looks-like)
- [Accepted program format](#accepted-program-format)
- [Events](#events)
- [Words](#words)
- [Guesses](#guesses)
- [Open questions](#open-questions)
- [Differences from the original control](#differences-from-the-original-control)
- [Architecture](#architecture)
- [Tests](#tests)

## LinuxCNC filter setup

In the machine's INI file:

```ini
[FILTER]
PROGRAM_EXTENSION = .dp ConvoMill conversational program
dp = python3 /path/to/convomill/translator/dp2ngc.py

[RS274NGC]
# the translated programs call o<dp_hole>, o<dp_frame>, ... from linuxcnc/subroutines/
SUBROUTINE_PATH = /path/to/convomill/linuxcnc/subroutines
```

LinuxCNC runs the filter with the program's path. It reads the G-code from stdout and the
`FILTER_PROGRESS=n` progress lines from stderr. If the program cannot be translated, the filter
exits with status 1 and a one-line reason on stderr (`PART.DP: line 12 (N0011): ...`), which the
GUI shows.

**File names.** The `[FILTER]` lookup goes by extension.

- **`.DNC`, `.DP` or other extensions:** add one pair of lines per extension, e.g.
  `PROGRAM_EXTENSION = .dnc ConvoMill program` and `dnc = python3 /path/to/dp2ngc.py`.
- **Upper-case extensions:** ConvoMill PCs often save names in upper case. Whether your GUI
  matches the extension case-sensitively is not checked here. If `.DP` files are not
  translated, add a `DP = ...` line as well.
- **No extension:** files saved straight from the control's serial port often have no
  extension. A filter cannot select those. Rename them (add `.dp`), or translate them first:
  `python3 dp2ngc.py PART -o PART.ngc`.

## Command line

```
python3 dp2ngc.py PROGRAM [-o OUT.ngc] [--units inch|mm] [--block-delete] [--text-msg]
                  [--offset E10=X,Y,Z ...] [--force] [--no-progress] [-v] [--version]
```

| Option | Meaning |
|---|---|
| `-o FILE` | write the G-code to FILE instead of stdout |
| `--units inch\|mm` | units at program start (default inch). The control's units are a machine setting, not in the file; `(S)P0`/`P1` in the program switches them. |
| `--block-delete` | block-delete switch on: blocks starting with `/` are skipped (a comment marks each one) |
| `--text-msg` | Text events become `(MSG, ...)` operator messages instead of comments |
| `--offset E10=X,Y,Z` | values for fixture offsets E10..E14. LinuxCNC has nine work offsets, so a used E10..E14 is loaded into G59.3 with `G10 L2 P9` and then selected. Without the option, a program that uses one is an error. |
| `--force` | write the G-code even when there are errors (exit status stays 1) |
| `--no-progress` | no `FILTER_PROGRESS` lines |
| `-v` | print every error, warning and note on stderr |

Exit status: 0 translated; 1 the program cannot be translated (one line on stderr); 2 the file
cannot be read or the options are wrong.

## Python and Pyodide API

```python
from convomill import translate, Options

res = translate(text, Options(units="inch", name="PART.DP"))
res.ok          # no errors
res.gcode       # str, LF line endings, ends with M2 (or the program's own M2/M30)
res.errors      # [Message]: .line (source line, 1-based), .seq (N number), .text
res.warnings    # [Message]
res.notes       # [Message]
res.source_map  # source_map[i] = SourceRef(line, seq, context) for output line i + 1, or None
res.to_dict()   # the same as plain dicts and lists (JSON, or a JavaScript object via Pyodide)
```

`translate` never raises on bad input. Every problem is a message with its line number.
A `SourceRef.context` says where a line came from when blocks are expanded more than once:
`"rep 2"` (second extra pass of a Repeat), `"sub from N40"` (a Subroutine called at N40), or
both, e.g. `"rep 1 > sub from N4"`.

Other `Options` fields: `block_delete`, `text_msg`, `extra_offsets` (`{10: (x, y, z)}`),
`messages_in_output` (copy errors and warnings as comments near the top, default on),
`max_depth` (Repeat/Subroutine nesting, 16), `max_blocks` (runaway guard, 200000), and
`progress` (a callback taking 0..100).

## What the output looks like

```
(ConvoMill program PART.DP, translated by convomill 0.1.0)
(warning: line 7 <N6>: ...)                   errors and warnings, < > for ( )
G17 G40 G49 G80 G90 G91.1 G94
G20
(program name PART)
(DP N1 <9>M6T3)                               every ConvoMill block, as a comment
T3 M6 G43 H3
...
M2
```

- **Arcs.** G91.1 stays modal for the whole program, because the `linuxcnc/subroutines/` subroutines assume
  incremental arc centres and don't set it. The original control's arc centres are absolute; they are written
  as incremental `I J K` (centre minus start point). The translator works out the start point,
  so an arc needs a known position before it.
- **Tool length.** Each tool change is `T<n> M6 G43 H<n>` (or the offset number from `T0202`
  or `H`). The preamble cancels length offsets with G49.
- **Cutter compensation.** `C1`/`C2` become `G41`/`G42 D<n>` on the move that turns it on;
  `C0` becomes `G40` on the move that turns it off. It is also turned off before the program
  ends.
- **Milling events.** These are `o<dp_...> call [..]` lines. Pocket stepover is passed as the
  expression `[#5410-J]`: the active tool's diameter minus the overlap J. The subroutines read
  `#5410`, so a tool must be selected (T and M6) before a Frame, Circle or Cavity. If none was,
  the translator warns.
- **Repeat and Subroutine.** These events are expanded inline. Every expanded block is
  translated again with its own transform, so the output can be long. LinuxCNC has no equivalent
  of the ConvoMill block-range call.
- **Set Up, Rotate and Repeat steps.** Shift, mirror and rotation are applied by the translator.
  The output is plain machine coordinates; no G52, G51 or G68.

## Accepted program format

| Feature | Handling | Source |
|---|---|---|
| Block: `N<seq>(<event>)<words>$` | parsed; `$` or `#` ends the block, the rest of the line is ignored with a note | [real] |
| Event codes `0`-`9`, `T`, `E`, `S`, `R`, `C`, `P`, `M`, `G` | see [Events](#events) | [handoff] |
| Decimal sequence numbers `N0-N9999.999` | `N10.5` is its own block. Repeat F, Subroutine F and L refer to blocks by the N value: `N0003` = `N3` = `N3.000`. | [handoff] |
| Duplicate N | warning; references go to the first one | |
| Trailing `/` on a value (`X.5/`) | incremental from the current position | [handoff] |
| `K.../` in Position and Bolt Circle | chip break, not incremental | [handoff] |
| `Z.../` in Frame and Circle | depth measured from W | [guess] |
| `C.../` in Rotate | added to the previous angle | [stated] |
| Incremental move when the position is unknown | written as `G91 G0/G1 ...` then `G90` (Position, Linear, EIA). Mixing absolute and unknown-incremental axes in one move is an error. | |
| Header words E H D T S F on any event | applied before the event; the event's own letters win. `T0202` = tool 2, offset 2. | [handoff] |
| Lower case, spaces between words | accepted | [handoff] [real] |
| `(NAME)` first line, `$` optional | program name, copied to a comment; over 8 characters gives a note | [real] |
| `C` line before the name line | ignored (open question 1) | [real] |
| other `( ... )` lines before the first block | ignored with a warning | |
| `END`, `E`, `End` line with no N | end of the program; later lines draw one warning | [real] |
| `#` block ending | as `$` (open question 2) | [real] |
| `(0/)` | Position, with a warning: its meaning is unknown (open question 3) | [real] |
| line with N but no event (`N13X.5/#`, `N2M3S2500Z.05`) | an EIA block; line feed ends it | [real] |
| block delete `/N5(0)...` | skipped with `--block-delete`, else run | [post] |
| `%`, `O1001` header and blank lines | ignored (note) | |
| block with no N | translated, with one warning | |

## Events

| Event | Status | Translated to |
|---|---|---|
| (0) Position [real] | done | G0 (Z up first when rising, down last when falling [guess, open question 4]). While a cycle G1-G8 is active, each position calls `o<dp_hole>`. G6 (load position) becomes G92. |
| (1) Linear Mill [real] | done | G1; G41/G42 D on the move that turns compensation on, G40 on the one that turns it off. A compensation start with no motion (`X0/C1`) gives G41/G42 on its own line. Polar, inverse-time and auto corner radius are not translated (letters unknown). |
| (2) Arc Mill [real] | done | G2/G3 in G17/G19/G18, incremental centres, helix when Z changes. The A/B angle form is computed to an end point [guess]; more than one turn uses `P<turns>`. |
| (3) Frame Mill [snippet] | guess | `o<dp_frame>`. The start corner is the position before the event; X/Y are width and height. The XY position is unknown afterwards. |
| (4) Circle Mill [real] | partial | `o<dp_circle>`. The tool returns to the XY it started from [handoff]. |
| (5) Bolt Circle [real] | partial | `o<dp_bolt_circle>`, then G0 back to the centre [guess]. |
| (6) Repeat [real] | done | expanded inline |
| (7) Subroutine [real] | done | expanded inline |
| (8) Dwell [post] | done | G4 P |
| (9) M Function [real] | done | M, S, T M6 G43 H, E1-E9 -> G54..G59.3, E10-E14 via `--offset` |
| (T) Text [real] | done | comment, or `(MSG, ...)` |
| (E) EIA [real] | done | interpreted (it goes through the same transforms), not copied |
| (S) Set Up [snippet] | partial | units, XY shift, mirror. Scale and travel-limit letters are unknown: an error. |
| (R) Rotate [stated] | done | rotation in XY about a centre |
| (C) Cavity Mill [snippet] | guess | `o<dp_cavity_hemi>`, `o<dp_cavity_toroid>`, `o<dp_cavity_rect>`. All letters are placeholders. Convex (G9) is an error. |
| (P) Probe [snippet] | guess | `o<dp_probe>` find surface (G1) and find centre (G2). The other probe cycles are errors. |
| (M) Macro Call [handoff] | unsupported | error: the macros are stored in the control |
| (G) Graphics [handoff] | ignored | comment |

Status: **done** = the letters seen in real programs are all translated; **partial** = some letters
are guessed or missing; **guess** = the event's letters are mostly unconfirmed.

### Position (0) cycles

| G | Cycle | Becomes | Source |
|---|---|---|---|
| G0 | off: plain rapid positions | G0 | [real] |
| G1 | drill | `o<dp_hole>` cyc 1 | [real] |
| G2 | counterbore: drill, dwell L | cyc 2 | [real] |
| G3 | peck: K depth, `K/` chip break, Q clearance | cyc 3 | [real] |
| G4 | tap (floating holder) | cyc 4 | [post] |
| G5 | bore, feed out | cyc 5 | [post] |
| G6 | load position | `G92` with the given axes; no motion, the active cycle stays (open question 7) | [snippet] |
| G7 | dead-spindle bore | cyc 7 (open question 7: the owner's notes call G7 load position) | [snippet] |
| G8 | rigid tap (option) | cyc 8 | [snippet] |

The cycle stays active until `(0)G0`, or until an EIA motion code or G80 [guess]. Peck
clearance Q defaults to 0.02 in / 0.5 mm when not given [guess]. G6 and G7 draw a warning
that points at open question 7.

### Frame (3) and Circle (4)

- **Frame** [snippet]:
  - The corner is the programmed XY before the event. X and Y are width and height; negative
    values go left or down.
  - R is the corner radius. G0 cuts the outline, G7 a pocket.
  - J is the pocket overlap. The stepover passed is `#5410 - J`; J defaults to 0.010 in /
    0.254 mm.
- **Circle** [real]: X Y is the centre (`X0./Y0./` = here). R is the radius. G0 cuts the
  circle, G7 a pocket.
- **Inside or outside** [guess]: worked out from C and D. C0 runs the tool centre on the line;
  it is an error with G7 (ConvoMill error 033). C1 is left of the direction and C2 right; D0 is
  CW and D1 CCW.

  | C and D | Cut |
  |---|---|
  | C1 D1, C2 D0 | inside |
  | C1 D0, C2 D1 | outside |
  | C1 or C2 without D | error |
  | G7 with an outside pair | error |

- **Climb or conventional** is passed to the subroutine from the direction. Mirroring and M4
  reverse it. With C0 and no D, the cut is climb [guess].

### Bolt Circle (5)

- **Centre** [guess]: the current position, unless X/Y are given.
- **Holes** [guess]: `H<declared>.<processed>`. `H16.16` gives all 16 holes, `H8.3` the first
  3 of 8, `H8` all 8. More processed than declared is ConvoMill error O50.
- **Span**: 360 degrees when all holes are processed (and not mirrored), otherwise step × (n−1).
- **Cycle words**: taken from the block, or from the active Position cycle [guess].
- **Afterwards**: the tool returns to the centre with G0 [guess]. Consecutive bolt circles
  (skip patterns) then share the centre.

### Repeat (6) and Subroutine (7)

- **Repeat** `F<first> T<times>` runs the blocks from N=F up to the block before the Repeat.
  - **Count** [guess, open question 11]: T is the number of extra runs, so `T9` gives 10 runs in
    all. Flip `REPEAT_COUNT_INCLUDES_FIRST` in `events.py` if the machine shows otherwise. The
    translator warns once per program.
  - **Steps**, one kind per Repeat:
    - XYZ step: `X Y Z`
    - polar step: `P0 V<angle> D<distance>`
    - rotary step: `C<degrees>` about the last Rotate centre (X0 Y0 if none, with a warning
      [guess])
  - **What a step moves**: pass k runs in a frame shifted (or turned) k steps, and the
    programmed position at the end of one pass carries into the next pass's frame. So the
    step moves everything in the pass: absolute coordinates, axes a block omits, incremental
    values, and the events that start at the tool position (Frame Mill's corner, a Position
    hole cycle with only Z, Bolt Circle at the current centre, the swept Cavity Mill).
    The tool is then one step from that position until a move takes it there: a Position
    rapid adds the omitted axes to its move (Z ordered safely), a Linear or Arc Mill first
    feeds straight to the stepped start, both with a warning. The subroutine events move
    there themselves. After the Repeat the programmed position is where the tool is again.
- **Subroutine** `F<first> L<last>` runs blocks N=F..L, then carries on after the call. Nesting
  deeper than 16 or recursion is an error.

### M Function (9)

- **M codes**: M0 M1 M2 M3 M4 M5 M7 M8 M9 M19 M30 pass through. Other M codes become a comment
  with a warning.
- **T**: single T-code is the default: each `T<n>` (with or without `M6`) changes the tool and
  assigns both tool length `H<n>` (`G43 H<n>`) and cutter diameter `D<n>` from the tool table
  (matching common `(9) E1T1S2000M3` / Fusion post `(9)M3S5000T1` style without emitting a
  warning; pass `--strict-m6` to warn when `M6` is omitted). `T0202` or explicit `H`/`D` words
  still override the offset separately.
- **H, L, D** [stated]: H (L on the classic control/20) is the tool length offset; D is the diameter
  offset used by G41/G42.
- **E**: E1-E9 become G54-G59.3; E10-E14 need `--offset`. E0 cancels the offset: it gives a
  warning and the work offset is left as it was.

### Set Up (S) and Rotate (R)

- **Set Up** [snippet]:
  - `P0`/`P1` switch inch and mm.
  - `A`/`B` shift X/Y from the base, not cumulative: each Set Up replaces the previous one
    [guess].
  - `I1`/`J1` mirror X/Y. Mirroring swaps arc directions and climb/conventional.
  - X Z F G T W M L are listed in the manual's contents but their meaning is unknown: an error.
- **Rotate** [stated]:
  - `C<angle>` rotates the following geometry CCW about X Y; `C.../` adds to the previous
    angle; `C0` turns it off.
  - A Rotate without X Y uses the previous centre (X0 Y0 at first, with a warning) [guess].
  - Rotation applies in XY only. An arc in another plane must stay a multiple of 90 degrees.
    P other than 0 is an error. Z is ignored.

### EIA (E) and lines without an event

- **Translated**: G0-G4, G17-G19, G20/G21 and G70/G71, G40-G42, G80-G85, G90/G91, G92, G94;
  M, S, T, F, H, D, E.
- **Canned cycles**: G81-G85 take R (1st reference plane), O (2nd), K (peck) and L or P (dwell).
  They become `o<dp_hole>` calls, as the Position cycles do.
- **Arcs**: EIA arc centres are absolute, as in conversational arcs. Arcs in G91 are an error
  (the centre convention there is unknown).
- **No motion code in effect**: an axis move is G0, with a warning [guess].
- **Interpreted, not copied**: EIA blocks follow Set Up, Rotate and Repeat like any other block.

## Words

`[real]` real program line; `[post]` CAM post output; `[stated]` forum statement;
`[snippet]` search summary of a manual copy, unverified; `[toc]` manual table of contents;
`[handoff]` the owner's notes; `[guess]` inferred, not confirmed. This table is generated from
`translator/dp_to_gcode/events.py`; each `[guess]` entry there has a `# [guess]` comment next to it.

| Event | Word | Meaning | Source |
|---|---|---|---|
| (0) Position | X | X target / hole X | [real] |
| (0) Position | Y | Y target / hole Y | [real] |
| (0) Position | Z | Z target; the hole bottom while a cycle is active | [real] |
| (0) Position | F | feed (modal; the cycle's feed) | [real] |
| (0) Position | G | cycle (see CYCLES), modal until (0)G0 | [real] |
| (0) Position | W | 1st reference plane, abs Z: rapid to, feed from | [real] |
| (0) Position | K | peck depth; K.../ = chip break (open question 6) | [real] |
| (0) Position | Q | peck clearance: rapid back down to this far above the last peck | [real] |
| (0) Position | L | dwell at the bottom, seconds | [post] |
| (0) Position | O | 2nd reference plane, abs Z: retract height between holes | [guess] |
| (0) Position | P | polar position: plane (**not supported: error**) | [guess] |
| (0) Position | V | polar position: vector angle (**not supported: error**) | [guess] |
| (1) Linear Mill | X | end point X | [real] |
| (1) Linear Mill | Y | end point Y | [real] |
| (1) Linear Mill | Z | end point Z | [real] |
| (1) Linear Mill | F | feed (modal) | [real] |
| (1) Linear Mill | P | plane: 0 XY, 1 YZ, 2 ZX (modal) | [post] |
| (1) Linear Mill | C | cutter compensation: C0 off, C1 left (G41), C2 right (G42) | [real] |
| (2) Arc Mill | X | end point X | [real] |
| (2) Arc Mill | Y | end point Y | [real] |
| (2) Arc Mill | Z | end point Z (helix when it changes in P0) | [real] |
| (2) Arc Mill | I | centre X (absolute) | [real] |
| (2) Arc Mill | J | centre Y (absolute) | [real] |
| (2) Arc Mill | K | centre Z (absolute) | [post] |
| (2) Arc Mill | D | direction: D0 CW, D1 CCW | [real] |
| (2) Arc Mill | P | plane: 0 XY (I J), 1 YZ (J K), 2 ZX (I K) (modal) | [post] |
| (2) Arc Mill | F | feed (modal) | [real] |
| (2) Arc Mill | C | cutter compensation C0/C1/C2 (as Linear) | [real] |
| (2) Arc Mill | A | start angle about I J; degrees CCW from +X [guess] | [real] |
| (2) Arc Mill | B | end angle; degrees CCW from +X, swept in direction D, beyond 360 for more turns [guess] | [real] |
| (2) Arc Mill | G | meaning unknown (G0 in a real line) (ignored, with a warning) | [real] |
| (3) Frame Mill | X | width along X from the start corner | [snippet] |
| (3) Frame Mill | Y | height along Y from the start corner | [snippet] |
| (3) Frame Mill | R | corner radius | [snippet] |
| (3) Frame Mill | G | G0 frame, G7 pocket | [snippet] |
| (3) Frame Mill | J | pocket overlap: stepover = tool diameter - J (default .010 in) | [snippet] |
| (3) Frame Mill | C | C0 tool centre on the line, C1 left, C2 right of the direction | [guess] |
| (3) Frame Mill | Z | depth, abs Z; Z.../ = W + value | [guess] |
| (3) Frame Mill | W | 1st reference plane, abs Z | [guess] |
| (3) Frame Mill | O | 2nd reference plane, abs Z | [guess] |
| (3) Frame Mill | D | direction: D0 CW, D1 CCW | [guess] |
| (3) Frame Mill | P | plunge feed | [guess] |
| (3) Frame Mill | K | depth per pass | [guess] |
| (3) Frame Mill | F | milling feed | [guess] |
| (3) Frame Mill | L | finish allowance on the walls | [guess] |
| (4) Circle Mill | X | centre X (X0./ = current position) | [real] |
| (4) Circle Mill | Y | centre Y | [real] |
| (4) Circle Mill | Z | bottom depth, abs Z; Z.../ = W + value [guess] | [real] |
| (4) Circle Mill | W | 1st reference plane, abs Z | [real] |
| (4) Circle Mill | O | 2nd reference plane, abs Z | [guess] |
| (4) Circle Mill | R | radius (finished) | [real] |
| (4) Circle Mill | D | direction: D0 CW, D1 CCW | [guess] |
| (4) Circle Mill | C | C0 tool centre on the circle, C1 left, C2 right of the direction | [stated] |
| (4) Circle Mill | G | G0 circle, G7 pocket | [real] |
| (4) Circle Mill | K | depth per pass | [guess] |
| (4) Circle Mill | P | plunge feed (open question 9) | [guess] |
| (4) Circle Mill | F | milling feed | [real] |
| (4) Circle Mill | L | finish allowance | [snippet] |
| (5) Bolt Circle | X | centre X; omitted = current position | [guess] |
| (5) Bolt Circle | Y | centre Y; omitted = current position | [guess] |
| (5) Bolt Circle | R | bolt circle radius | [guess] |
| (5) Bolt Circle | A | angle of the first hole, degrees CCW from +X | [guess] |
| (5) Bolt Circle | H | holes: H&lt;declared>.&lt;processed> (H16.16; H8 = all 8) | [guess] |
| (5) Bolt Circle | G | hole cycle (as Position) | [real] |
| (5) Bolt Circle | Z | hole bottom | [real] |
| (5) Bolt Circle | W | 1st reference plane | [real] |
| (5) Bolt Circle | K | peck depth; K.../ = chip break | [real] |
| (5) Bolt Circle | F | feed | [real] |
| (5) Bolt Circle | Q | peck clearance (as Position) | [guess] |
| (5) Bolt Circle | O | 2nd reference plane (as Position) | [guess] |
| (5) Bolt Circle | L | dwell, seconds (as Position) | [guess] |
| (6) Repeat | F | first block (N number); the range ends at the block before this Repeat | [real] |
| (6) Repeat | T | number of repetitions (open question 11) | [real] |
| (6) Repeat | X | X step per repeat | [snippet] |
| (6) Repeat | Y | Y step per repeat | [snippet] |
| (6) Repeat | Z | Z step per repeat | [snippet] |
| (6) Repeat | P | polar step: plane (0 XY) | [snippet] |
| (6) Repeat | V | polar step: vector angle, degrees | [snippet] |
| (6) Repeat | D | polar step: distance | [snippet] |
| (6) Repeat | C | rotary step, degrees, about the Rotate centre | [snippet] |
| (7) Subroutine | F | first block (N number) | [real] |
| (7) Subroutine | L | last block (N number) | [real] |
| (8) Dwell | L | seconds | [post] |
| (9) M Function | M | M code | [real] |
| (9) M Function | S | spindle rpm | [real] |
| (9) M Function | T | tool (T0202 = tool 2, offset 2) | [real] |
| (9) M Function | E | fixture offset 1-14 (E0 cancels) | [real] |
| (9) M Function | H | tool length offset number (H&D option) | [stated] |
| (9) M Function | D | tool diameter offset number (H&D option) | [stated] |
| (9) M Function | L | tool length offset number (classic control/20 name for H) | [stated] |
| (S) Set Up | P | units: P0 inch, P1 mm | [snippet] |
| (S) Set Up | A | X part offset (like G52; from the base, not cumulative) | [stated] |
| (S) Set Up | B | Y part offset | [real] |
| (S) Set Up | I | I1 = mirror X | [snippet] |
| (S) Set Up | J | J1 = mirror Y | [snippet] |
| (S) Set Up | X | unknown (scale or travel limit?) (**not supported: error**) | [toc] |
| (S) Set Up | Z | unknown (scale or travel limit?) (**not supported: error**) | [toc] |
| (S) Set Up | F | unknown (scale or travel limit?) (**not supported: error**) | [toc] |
| (S) Set Up | G | unknown (**not supported: error**) | [toc] |
| (S) Set Up | T | unknown (**not supported: error**) | [toc] |
| (S) Set Up | W | unknown (**not supported: error**) | [toc] |
| (S) Set Up | M | unknown (**not supported: error**) | [toc] |
| (S) Set Up | L | unknown (**not supported: error**) | [toc] |
| (R) Rotate | C | angle, degrees CCW; C.../ = from the previous angle; C0 = off | [stated] |
| (R) Rotate | X | centre X (omitted = the previous Rotate's centre [guess]) | [stated] |
| (R) Rotate | Y | centre Y | [stated] |
| (R) Rotate | P | plane (only 0, XY, is translated) | [toc] |
| (R) Rotate | Z | unknown (ignored, with a warning) | [toc] |
| (C) Cavity Mill | G | G8 concave (cavity), G9 convex: modal | [snippet] |
| (C) Cavity Mill | A | start angle (**not supported: error**) | [snippet] |
| (C) Cavity Mill | B | end angle (**not supported: error**) | [snippet] |
| (C) Cavity Mill | C | rotary increment between passes (**not supported: error**) | [snippet] |
| (C) Cavity Mill | T | shape: 0 linear (rectangle), 1 hemisphere, 2 toroid | [guess] |
| (C) Cavity Mill | X | centre X | [guess] |
| (C) Cavity Mill | Y | centre Y | [guess] |
| (C) Cavity Mill | Z | top surface Z | [guess] |
| (C) Cavity Mill | R | sphere radius / toroid ring radius | [guess] |
| (C) Cavity Mill | D | toroid channel radius | [guess] |
| (C) Cavity Mill | I | linear: X size | [guess] |
| (C) Cavity Mill | J | linear: Y size | [guess] |
| (C) Cavity Mill | L | linear: floor Z (abs) | [guess] |
| (C) Cavity Mill | K | Z step between passes | [guess] |
| (C) Cavity Mill | F | feed | [guess] |
| (C) Cavity Mill | W | clearance / end Z | [guess] |
| (P) Probe | G | G0 calibrate, G1 find surface, G2 find centre, G3 diameter adjust, G4 length adjust, G8 table calibrate, G9 length set | [snippet] |
| (P) Probe | X | start X | [guess] |
| (P) Probe | Y | start Y | [guess] |
| (P) Probe | Z | probing Z / start Z | [guess] |
| (P) Probe | L | maximum travel | [guess] |
| (P) Probe | F | probe feed | [guess] |
| (P) Probe | D | nominal bore diameter | [guess] |
| (P) Probe | W | clearance Z | [guess] |
| (P) Probe | E | set this work offset (1-9) at the found point | [guess] |
| (M) Macro Call | P | macro id | [toc] |
| (M) Macro Call | Q | times | [toc] |
| header word, any event | E | fixture (work) offset 1-14 | [handoff] |
| header word, any event | H | tool length offset number | [handoff] |
| header word, any event | D | tool diameter offset number | [handoff] |
| header word, any event | T | tool; 3-4 digits = tool + offset (T0202) | [handoff] |
| header word, any event | S | spindle rpm | [handoff] |
| header word, any event | F | feed | [handoff] |

## Guesses

All of these warn when a program uses them. The switches are module constants in
`translator/dp_to_gcode/events.py`.

1. **Rapid axis order** (verified, no longer a guess): a Position rapid lifts Z first when
   rising and lowers it last when falling (`POSITION_SAFE_Z_ORDER`), as the classic control
   executive does (open question 4). Where the
   translator doesn't know the current Z (program start, after a tool change, a length offset
   or a work offset change), it writes both orders in an `o9nnn if [#5422 LT z]` block, so
   LinuxCNC chooses at run time from the real current Z. EIA `G0` stays one simultaneous move.
2. **Position O** is the 2nd reference plane, the retract height between holes.
3. **Frame letters**: C (side), Z (depth; `Z/` from W), W, O, D, P (plunge feed), K (depth per
   pass), F, L (finish). Only X Y R G J have a source (snippet). Open question 8.
4. **Frame and Circle side**: inside or outside from C and D. With C0 and no D the cut is
   climb.
5. **Circle letters**: `Z/` from W, O, D, K (depth per pass), P (plunge feed, open question 9).
6. **Bolt Circle**: the centre is the current position, or X/Y if given (open question 10).
   - R is the radius and A the first angle.
   - H is `<declared>.<processed>`.
   - Q, O and L have the Position meanings; missing cycle words come from the active Position
     cycle.
   - The tool returns to the centre afterwards.
7. **Repeat count**: T counts the extra runs (`REPEAT_COUNT_INCLUDES_FIRST = False`). Open
   question 11.
8. **Repeat C** with no Rotate centre turns about X0 Y0.
9. **Set Up** replaces the previous one; omitted A/B/I/J = no shift, no mirror.
10. **Rotate** without X Y keeps the previous centre.
11. **Cavity**: every letter except G is a placeholder.
    - T type (0 rectangle, 1 hemisphere, 2 toroid), X Y centre, Z top, R radius, D toroid
      channel radius.
    - I J size, L floor, K Z step, F, W clearance.
    - Open question 14.
12. **Probe**: every letter except G is a placeholder (X Y Z L F D W E). Open question 14.
13. **EIA**: G0-G3 or G80 also ends a conversational Position cycle; with no motion code in
    effect, a move is G0 (`EIA_DEFAULT_MOTION`).
14. **Peck clearance** without Q: 0.02 in / 0.5 mm (`PECK_CLEARANCE`).
15. **Arc A/B**: degrees CCW from +X, swept in direction D, B > 360 for multiple turns. The
    arc's G word is ignored. Open question 15.

## Open questions

These are the numbered questions in the format research notes (not in this repository) §3, as the translator handles
them now:

| # | Question | Translator now |
|---|---|---|
| 1 | leading `C` line | skipped |
| 2 | `#` endings | same as `$` |
| 3 | `(0/)` and slashes on code-less lines | `(0/)` = Position with a warning; code-less lines are EIA, `/` incremental |
| 4 | rapid axis order | Z up first, down last [guess] |
| 5 | drill retract | up to `linuxcnc/subroutines/dp_hole` (r2 between holes) |
| 6 | K vs K/ | K = full-retract peck, K/ = chip break [handoff] |
| 7 | G6 vs G7 | G6 = load position (G92), G7 = dead-spindle bore, both warn |
| 8 | Frame letters | corner = previous position, X/Y = size; the rest guessed |
| 9 | Circle P, K, O | plunge feed, depth per pass, 2nd reference plane [guess] |
| 10 | Bolt Circle centre, H | current position, `<declared>.<processed>` [guess] |
| 11 | Repeat count | extra runs [guess] |
| 12 | (9) tool words | T0202 split; H, L and D as offset numbers |
| 13 | Set Up scale and limits | not translated: error |
| 14 | Cavity, Probe, Macro, Graphics | placeholders; Macro is an error; Graphics is ignored |
| 15 | Arc G0, A/B rules | G ignored; A/B as above [guess] |
| 16 | model differences | not handled |

## Differences from the original control

- **Length offset.** The control applies tool length automatically. The translation writes
  `G43 H<n>` at each tool change, so the LinuxCNC tool table must hold the lengths.
- **Frame end position.** Where the tool ends after a Frame is unknown, so the translator
  forgets XY. An incremental move right after a Frame becomes a G91 move.
- **Unknown position.** An Arc, a Frame, and a Circle or Bolt Circle centred on the current
  position (`X0./Y0./`, or a Bolt Circle without X/Y) need a known position; without one they
  are an error.
- **Cutter compensation** uses LinuxCNC's rules. It needs a lead-in move, and it cannot start
  or end on an arc. `C1`/`C2` on an arc is an error. `C0` on an arc turns compensation off
  after the arc, with a warning.
- **Not translated** (each is an error):
  - Macro calls.
  - Polar positions (`(0)P V`).
  - Set Up scale and limits.
  - Cavity angles A B C and convex G9.
  - Probe G0, G3, G4, G8 and G9.
  - EIA G codes outside the list above.
- **Probe E** (set the work offset) under Set Up, Rotate or a Repeat step is an error: the
  found point would have to be transformed back.
- **Text** longer than 16 characters is kept, with a note. The control's limit is not known.

## Architecture

| Module | Job |
|---|---|
| `parser.py` | text → `Program` of `Block`s (event, N, words with value and slash, comments, source line). It never raises; errors are collected with line numbers. |
| `events.py` | the one data table: every event, its letters, meanings, sources and status, plus the cycle, M-code, work-offset and EIA tables and the guess switches |
| `state.py` | modal state: position (program and machine coordinates), units, feed, tool, cutter compensation, cycles, Set Up, Rotate |
| `executor.py` | walks the blocks: Repeat and Subroutine expansion, the transform stack (Set Up ∘ Rotate ∘ Repeat step), block delete, the source map |
| `emit.py` | one handler per event: resolves the words (header words, incremental values, guessed-letter warnings), applies the transform, writes G-code |
| `eia.py` | EIA blocks |
| `geometry.py` | the transform: shift, mirror, rotation, arc direction |
| `diagnostics.py` | `Message`, `SourceRef`, `TranslationError` |
| `cli.py` | the `dp2ngc` command line |

## Tests

From the repository root:

```
python3 tests/python_tests.py test_translator     # Windows or Linux, no LinuxCNC
wsl -d Ubuntu -e bash /mnt/c/.../convomill/tests/run_e2e.sh [--keep DIR] [PROGRAM.dp ...]
```

`tests/run_e2e.sh` translates every `examples/programs/*.dp` and runs the G-code through LinuxCNC's
own interpreter (`linuxcnc/get-linuxcnc/rs274.sh`, set up by `linuxcnc/get-linuxcnc/setup-rs274.sh`). A program passes when it
reaches M2/M30 without an interpreter error.

- Programs that faulted on a real control are in `tests/translator/faults/`, not `examples/programs/`, so these
  runs leave them out; `tests/translator/faults/README.md` says what each one did and what the translator does.
- Programs named `*metric*` are translated with `--units mm`.
- `PROGRAM.args` holds extra options for a program.

| Program | What it covers |
|---|---|
| `face_passes` | `(NAME)$` with its `$`, `E01` with M03 T S in one (9) block, Linear Mill passes stepping down in Z |
| `drill_row` | a name line with no `$`; a drill cycle started in a Position event (`G1 W`) that drills at each bare X Y line until `(0)G0` |
| `spaced_repeat` | spaces between words, zero-padded N, an incremental `X0.0/ Y0.0/` drill cycle stepped by `X.4/` with Repeat `(6) F T` |
| `cam_post` | CAM post style: no name line, N by 5, `(T)` text, C1/C0 compensation, arcs with `D0` last |
| `mixed_eia` | `(T)` text events mixed with plain EIA lines, absolute arc centres, G41/G40, `E` end |
| `eia_multi_g` | EIA with two G codes in a block (G70G90), `E01T5M06(comment)`, G83 R K with bare X/Y holes and G80, helical G3 with absolute I/J |
| `fusion_post` | the Autodesk Fusion post format for the classic control |
| `bracket` | a complete part: face, frame, pocket, holes, bolt circle |
| `vise_jaw` | a real part from a shop drawing: the steel bench-vise jaw (4.00 x 1.0 x .45; model and drawing in the separate `vise-jaw` folder). One setup, gripping face up: face .050, spot, peck-drill 17/64 through 3 places, counterbore 7/16 x .260 with a plunged end mill (G2) 2 places. Parallels go under the edges, clear of the holes. |
| `vise_jaw_v2` | the same jaw with as many conversational events as possible: a Frame Mill pocket (3) faces it, each hole pattern is one Position plus a Repeat (6) X1.5, the counterbores are a Circle Mill pocket (4) with a 5/16 end mill plus a Repeat X3., and each tool ends with a Subroutine (7) call (G0, Z1., M5). |
| `metric_part` | `(S)P1` metric program |
| `repeat_step_tool_position` | Repeat steps on events that start at the tool position: a Frame Mill stepped in Y, a Position hole with only Z stepped in X, an arc and a Linear Mill with an omitted axis |
| `drill_cycles`, `frame_mill`, `circle_mill`, `bolt_circle`, `repeat`, `subroutine`, `setup_rotate`, `cavity_mill`, `probe`, `eia_program`, `header_words`, `plain_moves`, `crc_contour` | one event family each, including the guessed letters |
