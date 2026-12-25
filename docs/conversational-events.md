# ConvoMill conversational events - working specification

**Per-event word letters: the format research notes (not in this repository), section 2 is the detailed reference** (real program
lines from forums, CAM posts and summaries of the manual, each tagged with its evidence). The
table below is the overview; where they differ, research-notes wins. Notable: Frame Mill draws
from the tool position before the event (lower-left corner) with `X`/`Y` = width/height; Circle
Mill uses `R` = radius; Arc Mill can be given by `A`/`B` start/end angles; the file ends with an
`END`/`E` line and may start with a `(NAME)` line of up to 8 characters.

Source status: written without the classic control manual. Facts marked **[post]** come from Autodesk's
classic-control post processor (what real controls accept), **[toc]** from the table of contents of
the classic control/50/60 customer manual (1995), **[handoff]** from the owner's earlier research notes
(classic control/50M/60M manual plus classic control forum posts), **[guess]** are our best reading and must stay easy to
change. The format research notes (not in this repository) collect forum and archive evidence; where it disagrees
with this file, it wins and this file gets fixed.

The translator keeps every letter meaning in one data table (`translator/dp_to_gcode/events.py`), so a
correction from the real manual is a one-line change.

## Program and block syntax [post]

```
[/]N<seq>(<event>)<words>$
```

- `N<seq>`: sequence number 0..9999.999 [handoff]: decimals are allowed (blocks inserted between
  others, e.g. `N10.5`). Programs wrap past 9999, so numbers can repeat: the block
  index, not the number, is the identity; an `F`/`L`/`T` reference to a sequence number resolves
  to the first block with that number counted from the start of the program, with a warning if
  the number occurs more than once).
- Leading `/`: block delete (skipped when the operator's block-delete switch is on).
- `(<event>)`: one character: `0`-`9`, or a letter: `C` Cavity Mill, `E` EIA block, `G` Graphics,
  `M` Macro call, `P` Probe, `R` Rotate, `S` Set Up, `T` Text [handoff: classic control/50M/60M manual
  plus classic control forum posts].
- Words: a letter then a number. Numbers may be signed, may omit the leading zero (`.3`, `-.25`)
  or end in a point (`10.`). No spaces needed between words; tolerate spaces.
- A `/` right after a word's number marks the value **incremental** [handoff], e.g. `Z2.3/` = 2.3
  from the current position. Exception [post]: on `K` in a Position event the Fusion post writes
  `K.1/` for a chip-breaking peck (the peck is incremental anyway), so there `/` = chip break.
- Uppercase only; the control writes no spaces (tolerate them anyway).
- `$` ends a conversational block; a line feed ends an EIA block [handoff], so a line with no `$`
  and no `(event)` is an EIA line (whole programs can be EIA). Tolerate: missing `$`, CR/LF or LF, blank lines, `%` lines, a program
  header line (`O...`, `:...`, `P...` before the first `N`), trailing junk after `$` (comment).
- Text event: everything between `(T)` and `$` is free text.
- EIA event: everything between `(E)` and `$` is EIA G-code (`G0 G1 G2 G3 G4 G17-19 G40-42 G70
  G71 G80 G90 G91 G94 M.. S.. T.. E1..E14`, X Y Z I J K F P ...). Converted to LinuxCNC: G70 -> G20,
  G71 -> G21, `E<n>` -> work offset, `T<n> M6` -> `T<n> M6 G43 H<n>`, `G4 P<sec>` stays seconds.
- Values are inches or mm per the active unit (Set Up event or EIA G70/G71; default from the
  machine config, inch for this mill).
- Coordinates are absolute in the active part zero unless the value carries the trailing `/`.
- Header words [handoff]: events can carry `E` fixture offset, `H` tool length offset, `D` tool
  diameter offset, `T` tool, `S` rpm, `F` feed. Offsets are tied to the tool number; some
  setups call tools as `T0202` (tool 02, offset 02): a 3-4 digit T splits into tool and offset.
  Inside an event whose own words reuse a letter (`D` = direction in Arc Mill, diameter in Circle
  Mill), the event meaning wins.
- Serial (for dumping programs from the control) [handoff]: RS-232, 9600 baud (parameter P031),
  8 data bits, 1 stop bit, no parity, XON/XOFF; the control can drip-feed.

## Events

The exact letters per event are in `translator/dp_to_gcode/events.py` (the table the translator
runs on) and the generated word table in `docs/translator.md`, each tagged with its evidence.
The table below is the overview and is not kept letter-perfect.

| ID | Event | Words (meaning) | LinuxCNC |
|----|-------|-----------------|----------|
| `0` | Position [post][toc] | `X Y Z` target (Z = final depth when a cycle is active); `F` feed; `G` cycle 0-8 (modal until `(0)G0`); `W` 1st reference plane (abs Z, rapid to, feed from); 2nd reference plane (letter TBD, return height between holes); `L` dwell s; `K` peck (`K.../` = chip break); peck clearance (letter TBD); polar `P D V` [toc] (TBD) | `G0` move, or `o<dp_hole>` per hole while a cycle is active |
| `1` | Linear Mill [post][toc] | `X Y Z` end point; `F` feed; `P0/1/2` plane; `C0` CRC off, `C1` left, `C2` right; polar; inverse-time feed; wait-in-position; auto corner radius (letters TBD) | `G1` (+`G41/G42/G40`, `G93`) |
| `2` | Arc Mill [post][toc] | `X Y Z` end point; `I J K` centre (absolute); `D0` CW, `D1` CCW; `P0` XY (I J), `P1` YZ (J K), `P2` XZ (I K); `F`; Z change in P0 = helix; endpoint+radius and polar forms [toc] (TBD) | `G2/G3`; the original control's absolute centres are written as incremental `I J K` under modal `G91.1` (the subroutines need `G91.1`), `G17/G19/G18` |
| `3` | Frame Mill [toc] | type (tool centre/inside/outside/pocket/narrow), `G0`/`G7`, `X Y` reference point (corner or centre: TBD), width, height, depth `Z`, corner radius, ref planes, direction, CRC, feed, plunge feed, peck, finish dim, finish feed, corner roughing width, rotation | `o<dp_frame>` |
| `4` | Circle Mill [toc]; ends back at the XY it started from [handoff] | type (tool centre/inside/outside/pocket), `G0`/`G7`, `X Y` centre, `D` diameter, `Z` depth, `R`?, `W` ref plane, `O`?, direction, feeds, peck, finish | `o<dp_circle>` |
| `5` | Bolt Circle [toc][handoff] | `X Y` centre, `R` radius, `A` start angle, `H` number of holes, `G` cycle + the Position cycle words, skip hole(s) | `o<dp_bolt_circle>` |
| `6` | Repeat [toc][handoff: event to repeat, count] | `F` first block, `T` last block (to), `C` count; step: Cartesian `X Y Z` shift per repeat, polar (radius/angle step), or rotate (angle step about a centre) | translator expands |
| `7` | Subroutine [toc][handoff: start/end event numbers] | `F` first block, `L` last block (run blocks F..L, then continue after this event) | translator expands |
| `8` | Dwell [post] | `L` seconds | `G4 P` |
| `9` | M Function [post] | `M` code, `S` rpm, `T` tool, `E` work offset 1-14 | `M`, `S`, `T M6 G43`, `G54..G59.3` |
| `T` | Text [post] | free text | `(text)` comment; operator messages as `(MSG, ...)` [guess] |
| `E` | EIA [post] | ISO G-code | converted pass-through |
| `S` | Set Up [toc][handoff] | `P A B I J X Z F G T W M L`: inch/metric, part offset (`A B` = X Y work shift, like `G52`), symmetry (mirror X/Y), scale, travel limits | translator transform stack; `G20/G21` |
| `R` | Rotate [toc][handoff] | `P X Y Z C`: rotate following geometry by `C` degrees about `X Y` | translator transform stack |
| `C` | Cavity Mill [toc][handoff] | `G8/G9`, `R D K T A L I A B C`; linear / hemisphere / toroid / complex | `o<dp_cavity_*>` |
| `P` | Probe [toc][handoff] | `G0-G4 G8 G9` probe modes | `o<dp_probe>` |
| `M` | Macro Call [toc][handoff] | `P` macro id, `Q` times | not supported (CPC macro language): translator stops with a clear error |
| `G` | Graphics [toc][handoff] | display settings | ignored (comment) |

### Position-event cycles (`G` word) [post][toc]

0 off / rapid, 1 drill, 2 counterbore (dwell `L`), 3 peck (`K`, `/` = chip break, `Q` = rapid-back
clearance), 4 tap (dwell `L`), 5 bore (feed out), 6 load position (shift the axis origin with no
motion, like EIA `G92`; leaves the active cycle alone), 7 dead-spindle bore, 8 rigid tap
[research-notes 2.0]. A `(0)` block that carries `G` sets the cycle; following `(0)` blocks with
only `X`/`Y` drill another hole with the same cycle until `(0)G0`.

### Modal state the translator tracks

Units, active plane, feed, spindle speed and direction, tool, work offset, active cycle and its
words, CRC side, last position (for omitted axes), transform stack (part offset, mirror, scale,
rotation, repeat shifts), block-delete switch.

## Translator output contract

- Line 1: `(ConvoMill program <file name>, translated by convomill <version>)`.
- Preamble: `G17 G40 G49 G80 G90 G91.1 G94`, units from the config (`G20` default), then the
  program. Tool length comes from LinuxCNC's tool table: every tool change is written as
  `T<n> M6 G43 H<n>`, so the table must hold the lengths the original control kept.
- Pocket stepover from the original control's overlap `J` is passed as an expression, `[#5410-J]`; the
  subroutines cap stepover at 0.85 x tool diameter.
- Bolt Circle ends with `G0` back to the circle centre [guess]; `dp_bolt_circle`'s `skip` is
  always 0 (ConvoMill has no skip letter).
- Each ConvoMill block becomes a `(DP N<seq> <raw block>)` comment followed by its G-code. Blocks
  expanded by Subroutine/Repeat repeat the comment with ` [rep k]` / ` [sub from N<seq>]` so the
  simulator can map lines back.
- Ends with `M2` if the program has no `M2`/`M30`.
- As a LinuxCNC `[FILTER]`: reads the file given as `argv[1]`, writes G-code to stdout, writes
  `FILTER_PROGRESS=<percent>` lines to stderr, exits non-zero with a one-line message on stderr for
  a program it cannot translate.
