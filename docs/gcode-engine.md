# classic/gcode-engine - RS274NGC simulation engine

Runs G-code the way LinuxCNC 2.9's interpreter (rs274ngc) does and returns the motion, the
messages, the errors, the final state and a run-time estimate. Plain ES modules with no
dependencies and no build step, so the same files run in a browser and in Node.

```js
import { simulate, toCanonText } from './classic/gcode-engine/index.js';

const result = simulate(programText, {
  files: { 'dp_drill.ngc': '...', 'square.ngc': '...' },   // subroutine files, by name
});
if (!result.ok) console.log(result.errors[0]);        // {message, file, line, text, kind}
console.log(toCanonText(result));                      // rs274-style listing
```

The 3D viewer for the result is in `simulator/viewer.js` (see [Viewer](#viewer) below) and
`sim/dev.html` shows both together.

## What it does

The interpreter follows LinuxCNC's source (rs274ngc, 2.9 branch) function by function: the
same read-time evaluation of parameters and expressions, the same order of execution within a
block, the same canonical calls in the same order (`STRAIGHT_FEED`, `ARC_FEED`, ...), and the same
error messages. It has been checked against LinuxCNC's own standalone interpreter (`rs274`, run by
`linuxcnc/get-linuxcnc/rs274.sh`): every program in `tests/linuxcnc/subroutines/` and in `tests/classic/gcode-engine/fixtures/` gives the same canon
listing, line for line, and the same error text.

Covered:

- Words, parameters `#1-#5602`, named locals `#<x>` and globals `#<_x>`, predefined named
  parameters (`#<_x>`, `#<_metric>`, `#<_rpm>`, `#<_feed>`, `#<_value>`, `#<_current_tool>`, ...),
  read-only parameters (`#5400-#5413` tool data; `#5410` is the tool diameter in *machine* units).
- Expressions with LinuxCNC's precedence (`**` binds tightest and is left associative; `MOD`,
  comparisons, `AND OR XOR`), all functions (`SIN COS TAN ASIN ACOS ATAN[]/[] ABS EXP LN SQRT
  FIX FUP ROUND EXISTS`). Trigonometry in degrees reproduces LinuxCNC's long-double results
  bit for bit (`COS[90]` is -2.5e-20, not 6e-17), so values printed with `%f` match.
- O-words: `sub/endsub/return/call` with arguments and return values (`#<_value>`,
  `#<_value_returned>`), `if/elseif/else/endif`, `while/endwhile`, `do/while`,
  `repeat/endrepeat`, `break`, `continue`. Subroutines defined in the program or read from the
  `files` map (`o<name> call` finds `name.ngc`), up to 10 levels deep. LinuxCNC's label rules,
  its quirks (a `break` flag that survives until the next do-while tail) and its messages are
  kept.
- `(MSG,)`, `(DEBUG,)`, `(PRINT,)`, `(ABORT,)` with parameter expansion; `M0 M1 M2 M30 M60`, `%`.
- Motion: `G0 G1 G2 G3` (all planes, helix, `P` turns, absolute and incremental IJK), `G4`,
  `G33.1` (rigid tap: down and back), `G38.2-G38.5` probing, `G53`, `G28 G30` (`G28.1 G30.1`),
  polar `@ ^`.
- Canned cycles `G73 G74 G81-G89` with `G98/G99`, repeats (`L`), incremental mode, all planes.
- Cutter compensation `G40 G41 G42 G41.1 G42.1` with LinuxCNC's look-ahead queue, corner arcs,
  gouge checks and errors.
- Coordinates: `G54-G59.3`, `G10 L1 L2 L10 L11 L20` (including the `R` rotation of `L2`/`L20`),
  `G92 G92.1 G92.2 G92.3`, `G52`, `G43 G43.1 G43.2 G49` tool length offsets.
- Modes: units `G20/G21`, `G90/G91`, `G90.1/G91.1`, `G93/G94/G95`, `G96/G97`, `G61 G61.1 G64`,
  `G17-G19`; `M3 M4 M5 M19`, `M6 M61`, `M7 M8 M9`, `M48-M53`, `M62-M68`, `M70-M73`.
- Tool table: by default the table `linuxcnc/get-linuxcnc/rs274.sh` uses (T1-T15 dia (n+1)/16 in, T16-T20
  0.2-1.0 in, T21 0.3125 in thread mill, length 1 + n/10 in), or your own.
- Units: program units follow `G20/G21`; segments come out in `outputUnits`.

Not supported: `G5 G5.1 G5.2 G5.3` (splines), `G7/G8` (lathe diameter mode), `G33` (spindle
synchronised motion), `G76` (threading) and the `G17.1 G18.1 G19.1` planes stop with
"... is not supported by the simulator"; Fanuc-style `M98/M99` subroutines likewise. User M codes
`M100-M199`, `G70-G72` and remapped codes stop with LinuxCNC's own "Unknown m code used" /
"Unknown g code used", as on a machine without them configured. No Python.

## API

### `simulate(program, options) -> result`

`program` is the main program text. `options` (all optional):

| option | default | meaning |
| --- | --- | --- |
| `fileName` | `'program.ngc'` | name of the main program in messages, errors and segments |
| `files` | `{}` | subroutine files `{ 'name.ngc': text }`; `o<name> call` looks for `name.ngc` |
| `machineUnits` | `'inch'` | `'inch'` or `'mm'`: units of the tool table, `#5410`, offsets in parameters |
| `outputUnits` | `machineUnits` | units of `segments`, `bounds`, `state.worldPosition` |
| `startupCode` | `'G20'` | a block run before the program (like `RS274NGC_STARTUP_CODE`) |
| `initialUnits` | `'mm'` | program units before the startup code runs (rs274 starts in mm) |
| `tools` | `null` | tool table: `{ 3: { diameter: 0.25, zOffset: 1.3 } }`, or an array of `{tool, ...}`; entries also take `xOffset`, `offset: {x..w}`, `frontangle`, `backangle`, `orientation`; `null` removes a default tool |
| `defaultTools` | `true` | start from the rs274.sh default table (T1-T21) |
| `initialTool` | `0` | tool in the spindle at the start |
| `params` | `{}` | numbered parameters to preset, e.g. `{ 5221: 1.5 }` (G54 X) |
| `stock` | top at Z0 | `{ min: [x, y, z], max: [x, y, z] }` (world, output units): the box `G38.x` probes against |
| `probe` | stock box | or a function `({start, end, type, toolRadius, units}) -> {contact: [x,y,z]} or null`, or `'rs274'` (the probe trips at the target, like the standalone interpreter) |
| `standalone` | `false` | behave like LinuxCNC's standalone `rs274` (used for the comparison tests): probe `'rs274'`, no block delete, M6 without T loads tool 0, and the position read back after a tool change ignores the tool length offset |
| `blockDelete` | `true` (`false` if standalone) | skip lines that start with `/` |
| `task` | `false` | value of `#<_task>` |
| `m66Result` | `0` | value `M66` leaves in `#5399` (all inputs read 0) |
| `rapidRate` | 200 in/min or 5000 mm/min | rapid speed in machine units per minute, for the time estimate |
| `toolChangeTime` | `0` | seconds added per `M6` |
| `arcSegments` | `64` | arc tessellation: segments per full turn |
| `maxLoopIterations` | `1000000` | iterations of one loop before it stops as endless |
| `maxBlocks`, `maxSegments`, `maxCanon` | 5e6, 2e6, 6e6 | other runaway limits |

The result:

```js
{
  ok: true,                  // no error
  ended: 'M2',               // 'M2' | 'M30' | 'percent' | 'error'
  errors: [{ message, file, line, text, kind, top }],   // kind 'gcode' | 'limit' | 'internal'; at most one
  units: 'inch',             // output units
  segments: [ ... ],         // motion, see below
  messages: [{ type, text, line, file }],          // type 'message' | 'debug' | 'print' | 'warning' | 'pause'
  canon: [{ fn, args, n, line, file, sub }],       // every canonical call, in order
  time: { total, feed, rapid, dwell, toolChange }, // seconds
  bounds: { min: [x, y, z], max: [x, y, z] },      // of all segments (null if none)
  files: { 'program.ngc': [lines], ... },          // the source lines that ran
  state: {                   // at the end
    gcodes: ['G0', 'G17', ...], mcodes: ['M5', 'M9', 'M48'],
    units, position: {x..w} /* program coordinates */, worldPosition: [x, y, z] /* tool tip */,
    feed, speed, spindle: 'cw' | 'ccw' | 'stop', tool, selectedTool, toolOffset: {x..w},
    coordSystem /* 1-9 */, workOffset, g92Offset, rotation, plane, distance, cutterComp, motionMode,
    params: { 5221: 1.5, ... } /* non-zero numbered parameters */, named: { _x: 1, ... } /* globals */,
  },
}
```

A segment is one move of the tool tip in world coordinates (work offsets, rotation and tool
length offset applied) and output units:

```js
{
  type: 'rapid' | 'feed' | 'arc' | 'probe',
  start: [x, y, z, a, b, c], end: [x, y, z, a, b, c],
  line, file, sub,           // the source line that made it (1-based) and its file
  top,                       // the main-program line behind it: its own line, or the o-call line
                             // (outermost) when a subroutine made it
  tool,                      // tool number in the spindle
  feed,                      // output units per minute (null for rapids)
  length,                    // output units
  t0, t1,                    // seconds from the program start
  index,
  // arcs: center, normal, dir (1 ccw, -1 cw), turns, plane, radius, sweep (radians),
  //       points: [[x, y, z], ...] the tessellated path, start and end included
  // probe: target, tripped;   rigid tap moves: tap: true
}
```

Errors stop the run, like LinuxCNC: `errors[0]` names the file and line, and everything before
it is in `segments` and `canon`. `kind: 'limit'` means one of the runaway limits stopped it.

### `toCanonText(result, { lineNumbers = true }) -> string`

The canonical calls printed the way the standalone `rs274` prints them: a counter, the `N`
column, then `NAME(args)` with 4 decimals (some calls use 6, exactly as LinuxCNC does). All
formatting is in `FORMATS` in `canontext.js`. `(PRINT,)` output appears as a plain line, as on
rs274's stdout; `WAIT` (M66) is recorded but not printed, as rs274 prints nothing for it.

Also exported: `formatCall(call)`, `FORMATS`, `defaultToolTable()`.

## Notes on LinuxCNC behaviour

- A program must end with `M2`/`M30` or a closing `%`; otherwise the last error is
  `File ended with no percent sign (%) or program end (M2)`.
- Parameters set on a line take effect after the whole line has been read: `#1=1 #2=#1` reads
  the old `#1`.
- O-word labels in the main program are global; `if`/`while`/`repeat` labels may not be reused
  on another line (`do` labels may), and `break`/`continue` need a `while` or `do` label.
- `M72` and the return from a subroutine that ran `M73` restore units first, then always F, S and
  the `G64` mode, then whatever else changed, then coolant: the canon output matches LinuxCNC.
- Run time is a planner-free estimate: each move at its programmed feed (or the rapid rate), plus
  dwells and tool changes. Acceleration is ignored.

Uncertain or approximate: the real machine's probe (the engine probes a stock box; set `stock`
or `probe`), the `#5399` value of `M66`, and the time estimate.

## Viewer

`simulator/viewer.js` draws a result in 3D with WebGL, or with a canvas 2D fallback. It needs
nothing else and makes no network requests, so it works in a sandboxed iframe.

```js
import { createViewer } from './simulator/viewer.js';
const viewer = createViewer(element, { colorBy: 'tool', controls: true });
viewer.setResult(simulate(text));
viewer.onPick = (segment) => console.log(segment.file, segment.line);
```

Rapids are grey and dashed, feeds and arcs solid in the tool's (or the source line's) colour,
probe moves magenta, the XY grid sits at Z0 with X/Y/Z axes in red/green/blue. Left drag orbits,
right drag or shift + left drag pans, the wheel zooms at the pointer, a click on the path calls
`onPick`. With `controls: true` (default) a bar under the view has Top / Front / Side / Iso / Fit,
the colour mode, Play / Pause, a playback slider and the playback speed.

| method | |
| --- | --- |
| `setWorkpiece({min, max, edges?, estimated?})`, `setTool({diameter, length})`, `setToolSlots(fn)` | stock block (shaded) and part outline; cutter drawn at true size (null: the cross); fn(tool): its place in `PALETTE` |
| `createViewer(element, options)` | options: `background` (`'#1b1f24'`), `colorBy` (`'tool'` or `'line'`), `controls`, `grid`, `renderer: '2d'` to force the fallback, `highlightColor` (`'#ffffff'`), `highlightWidth` (px, 1) |
| `setResult(result, { fit = true })` | show a `simulate()` result; playback goes to the end |
| `setView('top' \| 'front' \| 'side' \| 'iso')`, `fit()` | standard views; fit frames the path |
| `setColorBy('tool' \| 'line')` | |
| `highlightLine(line, file = null)` | draw that source line's moves in white on top; `null` clears; returns whether any were found |
| `highlightSegments(indices)` | draw these segments (indices into `result.segments`, an array or Set) in white on top; empty clears; returns whether any were found |
| `segmentsForLine(line, file)` | the segments of a source line |
| `setTime(seconds)`, `getTime()`, `duration`, `play()`, `pause()`, `playing`, `setSpeed(x)` | playback: the path up to the time is bright, the rest dim, a cross marks the tool |
| `onPick = fn(segment)`, `onTimeChange = fn(seconds)` | callbacks |
| `segmentAt(x, y)` | segment under a point (CSS pixels in the canvas), or null |
| `setProjection('ortho' \| 'perspective')`, `renderer` (`'webgl'` or `'2d'`), `canvas`, `redraw()`, `destroy()` | |

## Tests

From the repository root:

```sh
node --test tests/classic/gcode-engine/*.test.mjs         # engine tests: golden canon files + behaviour (no WSL needed)
node tests/classic/gcode-engine/compare_rs274.mjs         # tests/linuxcnc/subroutines programs vs LinuxCNC rs274 (needs WSL + linuxcnc/get-linuxcnc/setup-rs274.sh)
node tests/classic/gcode-engine/make_expected.mjs         # fixtures vs rs274; --write regenerates the golden files
```

Dev page: `cd sim && python -m http.server 8000`, then open http://localhost:8000/dev.html.
