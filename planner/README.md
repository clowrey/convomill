# From the part to its program

Finds what has to be cut, chooses the tools, and writes the program. Nothing here knows of a page or of a machine, so it also runs from a command line: `for-developers/make_program.mjs`.

**Begin with** [part_make.js](part_make.js).

## The way through it

| | |
|---|---|
| [part_make.js](part_make.js) | a part goes in, a program comes out |
| [part_program.js](part_program.js) | one side of a part: looks for everything that is to be cut there |
| [part_cam.js](part_cam.js) | holes, threads and all else become a list of cuts: which tool, how deep, how fast, in which order. **How deep a drill or a tap goes: `planHoles()`** |
| [part_post.js](part_post.js) | writes the list of cuts as G-code or as a conversational program |
| [part_noted.js](part_noted.js) | puts the material's needs into the program's notes |
| [part_says.js](part_says.js) | what a part's own Python says of it: sizes to check, notes |

## What all of it uses

| | |
|---|---|
| [part_geom.js](part_geom.js) | the finished part as numbers, whichever side is up |
| [usual.js](usual.js) | what counts until somebody has said something else |
| [length.js](length.js) | how long two or three numbers at right angles are, quicker |
| [part_effort.js](part_effort.js) | how long it may look for something better |
| [part_tally.js](part_tally.js) | how many moves, cuts and plans were worked out so far, for whoever waits |
| [part_shelf.js](part_shelf.js) | keeps what was worked out, so that the next time is quicker |

**Folders**

| | |
|---|---|
| **What comes in** | |
| [read-files/](read-files/) | Reading STEP, DXF and SVG files |
| [python/](python/) | The words for a part in Python |
| **What is cut** | |
| [holes/](holes/) | Holes, and where their depth is decided |
| [pockets/](pockets/) | Pockets, and clearing metal away |
| [outside/](outside/) | The top and the outside |
| [edges/](edges/) | Chamfers and rounded edges |
| [grooves/](grooves/) | T-slots, V grooves and circlip grooves |
| [surfaces/](surfaces/) | Curved faces |
| [letters/](letters/) | Engraving and carving |
| **How it is held** | |
| [holding/](holding/) | The vise, clamps and soft jaws |
| [sides/](sides/) | A part that is cut from several sides |
| [several-parts/](several-parts/) | Several parts in one go |
| **With what, and how fast** | |
| [tools/](tools/) | What a tool is, and which one is taken |
| [speeds-and-feeds/](speeds-and-feeds/) | Speeds, feeds and time |
| [tight-sizes/](tight-sizes/) | Sizes that have to be right |
| [other-ways/](other-ways/) | Other ways to make the part |
| **When the program is there** | |
| [check/](check/) | Is the program safe and complete? |
| [read-program/](read-program/) | Reading a program that is there |
| [make-drawings/](make-drawings/) | A drawing with sizes, from the part |
| [touch-probe/](touch-probe/) | What a touch probe can reach |
| **So that nobody waits** | |
| [background/](background/) | Planning beside the page |
