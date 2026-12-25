# LinuxCNC subroutine library (`linuxcnc/subroutines/`)

The translator and the touchscreen forms share one set of O-word subroutines. Each ConvoMill
event that is more than a single move becomes one `o<dp_...> call`, so the machining logic lives in
exactly one place: these files. The browser simulator runs the same files.

## Conventions (all subroutines)

- One file per subroutine, `linuxcnc/subroutines/dp_<name>.ngc`, containing `o<dp_<name>> sub` ... `o<dp_<name>> endsub`
  and nothing outside it except comments. No `M2`/`%`.
- NGCGUI-compatible header: the first line is `(info: <one line>)`, then one line per positional
  parameter, in order, in the exact NGCGUI form

      #<name> = #N (=default label)

  N = 1..30, contiguous. Labels are short (they become form field labels). Defaults are the form's
  starting values; the translator always passes every parameter explicitly.
- Units: whatever is active (G20 or G21). No `G20`/`G21` inside a subroutine.
- Coordinates are absolute program coordinates in the current work offset. Each subroutine sets
  `G90` and `G17` for its own moves and restores the caller's distance mode (`#<_absolute>`/
  `#<_incremental>`) and plane before returning. It must not change the active work offset,
  tool, spindle state (except where its cycle requires it, e.g. tapping), feed mode, or units.
- Leaves the tool at the subroutine's "end Z" (documented per subroutine), ending with `G0`/`G1`
  motion mode. Never ends inside an active canned cycle (`G80` before return if one was used).
- Feeds: `F` parameters are in the active feed units (per minute). Plunge feed 0 means "use the
  cutting feed".
- Rotation parameter `rot` (degrees, CCW positive) rotates the whole feature about its own reference
  point. The translator folds ConvoMill Rotate / Repeat-rotate / mirror into the parameters it passes,
  so subroutines never read global transform state.
- Direction parameter `dir`: 0 = climb (conventional ConvoMill "CW"/"CCW" mapping is done by the
  translator; see each subroutine), 1 = conventional. For a right-hand spindle (M3): climb on an
  inside/pocket feature is CCW; on an outside feature it is CW.
- Tool radius comes from the active tool table entry: `#5410` (current tool diameter) / 2.
  Subroutines that need it fail with `(abort, ...)` if it is 0 and the type needs an offset.
- Errors: `(abort, dp_<name>: <reason>)` for impossible input (pocket smaller than tool, peck <= 0
  where needed, ...).
- Only the G-code subset the browser engine supports may be used: `G0 G1 G2 G3 G4 G17 G18 G19
  G40 G80 G90 G91 G90.1 G91.1 G33.1 G38.2 G10 L20 M3 M4 M5 M19`, `#5410` (tool diameter),
  `#<_rpm>`, `#5061..#5063` (probe result), parameters (numbered, named local and
  `#<_global>`), expressions and functions (`sin cos tan asin acos atan[y]/[x] sqrt abs fix fup
  round exists`), `if/elseif/else/endif`, `while/endwhile`, `do/while`, `repeat/endrepeat`,
  `break/continue`, `return`, `call` (nested). No canned cycles (G73/G8x): holes are expanded
  into plain moves in `dp_hole` so every ConvoMill parameter (peck clearance, two reference planes)
  is honoured exactly. Rigid tapping is the one exception: `G33.1`.
- Arcs: `G2`/`G3` with `I J` (incremental centre, the default `G91.1`). Full circles are allowed.
  The subroutines assume `G91.1` is active and don't set it: callers (the translator) must keep
  `G91.1` modal and write their own arcs with incremental centres.

## Subroutines

### `dp_hole` - one hole (Position event with a G cycle, Bolt Circle holes)

| # | name | meaning |
|---|------|---------|
| 1 | x | hole X |
| 2 | y | hole Y |
| 3 | z | final depth, absolute Z |
| 4 | r1 | 1st reference plane (absolute Z): rapid down to here, feed from here |
| 5 | r2 | 2nd reference plane (absolute Z) the tool returns to after the hole; if r2 < r1, use r1 |
| 6 | cyc | ConvoMill cycle number: 0 position only, 1 drill, 2 counterbore (dwell), 3 peck, 4 tap, 5 bore (feed out), 7 dead-spindle bore (stop, rapid out), 8 rigid tap. (ConvoMill G6 is "load position", a G92-like origin shift handled by the translator, never a hole: 6 aborts.) |
| 7 | f | feed |
| 8 | dwell | dwell at bottom, seconds (cycles 2, 4, 5; ignored where 0) |
| 9 | peck | peck depth (cycle 3); 0 = no pecking |
| 10 | pclr | peck clearance: distance above the previous peck bottom to rapid back down to (cycle 3); default 0.02 in (use 0.5 mm when G21) |
| 11 | brk | chip break instead of full retract (cycle 3): 1 = retract only `pclr` between pecks, 0 = retract to r1 between pecks |
| 12 | pitch | thread pitch for rigid tap (cycle 8), units per rev; 0 = f / `#<_rpm>` (feed divided by the programmed spindle speed) |

Sequence: `G0 X Y` at the current Z; if current Z is below r2 (or r1), first `G0 Z[max(r1,r2)]`;
`G0 Z r1`; cycle; return to r2 (`G0`, or the cycle's own retract), end Z = max(r1, r2).

- 1 drill: `G1 Z z`, `G0 Z r1`.
- 2 counterbore: `G1 Z z`, `G4 P dwell`, `G0 Z r1`.
- 3 peck: feed `peck` at a time; between pecks retract (chip break: up `pclr`; else rapid to r1),
  rapid back to `pclr` above the last bottom, feed on. Last peck stops exactly at z.
- 4 tap (floating holder, spindle running M3 on entry): `G1 Z z`, `G4 P dwell` if > 0, `M4`,
  `G1 Z r1`, `M3`. Feed = f.
- 5 bore: `G1 Z z`, dwell if > 0, `G1 Z r1`.
- 7 dead-spindle bore: `G1 Z z`, `M5`, `G0 Z r1`, `M3`.
- 8 rigid tap: `G33.1 Z z K pitch` (LinuxCNC retracts automatically).
- 0: just positions at X Y and ends at r2.

### `dp_bolt_circle` - Bolt Circle event

| # | name | meaning |
|---|------|---------|
| 1 | cx | circle centre X |
| 2 | cy | circle centre Y |
| 3 | rad | bolt circle radius |
| 4 | a0 | angle of the first hole, degrees CCW from +X |
| 5 | n | number of holes (equally spaced over `span`) |
| 6 | span | angular span: 360 = full circle (n holes, step 360/n); otherwise step = span/(n-1) |
| 7 | skip | hole number to skip (1-based); 0 = none. (ConvoMill allows a skip list; the translator calls with each hole if more than one skip.) |
| 8..17 | z r1 r2 cyc f dwell peck pclr brk pitch | as `dp_hole` #3..#12 |

Calls `dp_hole` for each hole in order. Holes go CCW when step > 0, CW when step < 0.

### `dp_frame` - Frame Mill event (rectangle)

| # | name | meaning |
|---|------|---------|
| 1 | cx | rectangle centre X (the translator converts a ConvoMill corner reference to the centre) |
| 2 | cy | rectangle centre Y |
| 3 | w | width (X size, before rotation) |
| 4 | h | height (Y size) |
| 5 | cr | corner radius (0 = sharp; for inside types must be >= tool radius or it is raised to it, with no error) |
| 6 | z | final depth (absolute Z) |
| 7 | r1 | 1st reference plane (feed starts here) |
| 8 | r2 | 2nd reference plane (end Z, clearance) |
| 9 | type | 0 tool centre on the outline, 1 inside, 2 outside, 3 pocket (clear the inside), 4 narrow (slot-like pocket: one pass along the long axis then finish walls) |
| 10 | dir | 0 climb, 1 conventional |
| 11 | f | cutting feed |
| 12 | fp | plunge feed (0 = f) |
| 13 | peck | depth per Z pass (0 = one pass to z) |
| 14 | fin | finish stock left on the walls for a final pass at full depth (0 = none) |
| 15 | ff | finish feed (0 = f) |
| 16 | step | pocket stepover (0 = 0.6 x tool diameter) |
| 17 | rot | rotation, degrees CCW, about (cx, cy) |
| 18 | crw | corner roughing width: for type 1/3, extra clearing at the corners (0 = off). May be ignored with a comment if not implemented. |

Z passes: from r1 down to z in steps of `peck` (equal steps, last one exactly at z). Each pass:
plunge (`fp`) at the entry point, cut the contour (or pocket spiral/zig, then the contour),
then the next pass. Entry point for contours: middle of the +X side (after rotation), with a
quarter-circle lead-in/out of radius min(tool radius, available room) for inside/outside types.
End: `G0 Z r2`.

### `dp_circle` - Circle Mill event

| # | name | meaning |
|---|------|---------|
| 1 | cx | centre X |
| 2 | cy | centre Y |
| 3 | dia | circle diameter |
| 4 | z | final depth |
| 5 | r1 | 1st reference plane |
| 6 | r2 | 2nd reference plane / end Z |
| 7 | type | 0 tool centre, 1 inside, 2 outside, 3 pocket |
| 8 | dir | 0 climb, 1 conventional |
| 9 | f | feed |
| 10 | fp | plunge feed (0 = f) |
| 11 | peck | depth per pass (0 = one pass) |
| 12 | fin | finish stock |
| 13 | ff | finish feed (0 = f) |
| 14 | step | pocket stepover (0 = 0.6 x tool diameter) |
| 15 | helix | 1 = ramp down each pass on a helix instead of plunging (inside/pocket/centre) |

End position: ConvoMill returns the tool to where it was before the Circle Mill event, so the
subroutine records the XY on entry and finishes with `G0 Z r2` then `G0` back to that XY.

Same pass structure as `dp_frame`; contours are full circles (`G2`/`G3` with I J), entered with a
lead-in arc for inside/outside. Pocket: concentric circles from the centre outwards, each joined by
a short radial feed; then the finish contour.

### `dp_cavity_hemi` - Cavity Mill, hemisphere (ball end mill)

| # | name | meaning |
|---|------|---------|
| 1 | cx | centre X |
| 2 | cy | centre Y |
| 3 | ztop | Z of the top surface (sphere equator) |
| 4 | rad | sphere radius (cavity) |
| 5 | dz | Z step between levels |
| 6 | f | feed |
| 7 | r2 | clearance / end Z |
| 8 | dir | 0 climb, 1 conventional |

Ball-end tool (radius from the tool table); levels from ztop down to the bottom; at each level a
full circle of the tool-centre radius for that level (tool-centre sphere radius = rad - tool radius),
plus a final plunge to the bottom. Abort if rad <= tool radius.

### `dp_cavity_rect` - Cavity Mill, linear (rectangular, straight walls with a floor; = pocket) and
### `dp_cavity_toroid` - toroid (ring channel)

`dp_cavity_rect` calls `dp_frame` with type 3. Its parameters are `dp_frame`'s without `type` and
`crw`: cx cy w h cr z r1 r2 dir f fp peck fin ff step rot (#1..#16). `dp_cavity_toroid`:

| # | name | meaning |
|---|------|---------|
| 1 | cx | centre X |
| 2 | cy | centre Y |
| 3 | ztop | top surface Z |
| 4 | rmaj | major radius (ring centre-line) |
| 5 | rmin | minor radius (channel radius, ball shape) |
| 6 | dz | Z step |
| 7 | f | feed |
| 8 | r2 | clearance / end Z |

Ball end mill; at each level, two concentric circles (inner and outer walls) plus the stepped
ring between them.

### `dp_probe` - Probe event

| # | name | meaning |
|---|------|---------|
| 1 | mode | 0 single point X+, 1 X-, 2 Y+, 3 Y-, 4 Z- (surface), 5 bore centre (4 touches, inside), 6 boss centre (outside) |
| 2 | x | start X (probe moves from here) |
| 3 | y | start Y |
| 4 | z | probing Z (for XY modes) / start Z (Z mode) |
| 5 | dist | maximum travel |
| 6 | f | probe feed |
| 7 | dia | nominal bore/boss diameter (modes 5, 6) |
| 8 | r2 | clearance Z |
| 9 | setwcs | 0 = only store results; 1..9 = set that work offset's (G54..G59.3) origin at the found point/centre via `G10 L20` |

Uses `G38.2`; results go to `#<_dp_px>`, `#<_dp_py>`, `#<_dp_pz>` (and `#<_dp_pd>` measured diameter).
In the simulator, G38.2 "touches" at a configurable point (see sim docs); on a machine with no probe
wired, the subroutine aborts with a clear message.
