# What is new

The number of a version stands in the menu under *About ConvoMill*, and near the top of each G-code file that is saved.

## Since then

- **What a clamping counts for** can be set: in the menu, *This shop*, *Clamping it again*. With more minutes programs clamp the part less often, with fewer they rather cut quicker. It is 10 minutes until you say something else, as it was before.

## 0.1.0-test.4

The programs are other ones. **Make programs of an older version again before you cut with them:** some of them could break a cutter.

- **Safer:** these could happen before. A narrow slot that goes on from a wide one was begun straight down in full metal. A chamfer cutter ran its shank into a slope that was not cut yet. Thin end mills and ball end mills were sent down many times further than they can stand. A tap was used that a small spindle can't turn. A wide bore of the helical bore cycle was opened out at its whole depth at once. Now they don't, and where a thin cutter would have to reach too far, a stouter one leaves a bigger radius in the corner and the program says so.
- **Quicker:** the examples take about a tenth less time. Feeds are where they may be for the metal and the cutter, ways down are steeper in soft metals, and there is less travel.
- **Better walls and floors:** the last cut laps over its beginning, so no mark stays there. Walls are finished in one depth where the cutter is long enough, and a floor that was cleared deep gets a light cut of its own.
- **More parts come out whole:** parts that lean in their drawing, spools and knobs, balls on a stalk. What can't be milled, such as a closed ball bearing, is said at once.

## 0.1.0-test.3

Mostly the 3D view. The programs are the same.

- **The end:** after the last cut the vise or the clamps go, the part turns over once if it was cut from several sides, and rests as the finished part. Several parts out of one plate lie side by side.
- **Tool path** stays on over the finished part, too: the cuts of all sides, each where it ran.
- Dragging along the time line no longer stops at a turn, and a project opens without a jump.
- After a run on the machine that was stopped early, the view shows the piece as far as it was cut. Before, it showed all of it cut.
- The setup sheet shows how the first side is held, wherever the time line stands.

## 0.1.0-test.2

Only the page is another, the programs are the same.

- A part has its name as people write it, and its card begins with what it is and its two sizes. The files keep their names.
- The time line has the whole width. How hard the cutter works is shown when *View, Cutter's load* is on. What is too much for a cutter is always said, in red.
- The menu, *View*, *Tools*, the library and the handbook are tidier. The library also finds a part by the name it shows.
- On the website STOP also stops the picture, and is quiet while nothing moves.

## 0.1.0-test.1

The first version for people outside, who run a mill with LinuxCNC already. **It is a test version, and nothing it made has cut metal yet.**

- **Makes a milling program** from a STEP, DXF or SVG file, a photo, a part built on the page, 28 kinds of usual parts, or an example: pockets, holes, threads, outlines, chamfers and curved faces, on all sides of a part. The cut is shown and held against the part. The website does all of that, with nothing to install.
- **Saves G-code for the LinuxCNC you have**, a file for each side, with a setup sheet. It stops where a tool is another one in your tool table or has no length there, where your spindle is too slow for it, and before the first tap. It waits 3 seconds after each start of the spindle. Before each tool change it goes straight up, as far as the machine lets it.
- **The console beside your LinuxCNC** starts no program that asks for a tool you haven't got, a faster spindle, or a tool change that would drive into the table. *Report a problem* in the menu sends nothing by itself.

**Only simulated:** feeds, speeds, threads, tool changes and turning the part were tried in computer models and in LinuxCNC with a simulated mill, the console on Debian 12 and 13 with LinuxCNC 2.9.10. Never on a real mill, no motor, no touch probe.

**Known limits:** three axes and LinuxCNC 2.9. No gantry with two motors on one axis, no lathe. The T numbers are ConvoMill's until you bring in your own tool table. It knows nothing of your clamps, nor how stiff your mill is: begin with half the feed. A tap needs a floating holder. [What it can't do](README.md#what-it-cant-do).
