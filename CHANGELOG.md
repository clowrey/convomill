# What is new

The number of a version stands in the menu under *About ConvoMill*, and near the top of each G-code file that is saved.

## 0.1.0-test.1

The first version for people outside, who run a mill with LinuxCNC already. **It is a test version, and nothing it made has cut metal yet.**

- **Makes a milling program** from a STEP, DXF or SVG file, a photo, a part built on the page, 28 kinds of usual parts, or an example: pockets, holes, threads, outlines, chamfers and curved faces, on all sides of a part. The cut is shown and held against the part. The website does all of that, with nothing to install.
- **Saves G-code for the LinuxCNC you have**, a file for each side, with a setup sheet. It stops where a tool is another one in your tool table or has no length there, where your spindle is too slow for it, and before the first tap. It waits 3 seconds after each start of the spindle. Before each tool change it goes straight up, as far as the machine lets it.
- **The console beside your LinuxCNC** starts no program that asks for a tool you haven't got, a faster spindle, or a tool change that would drive into the table. *Report a problem* in the menu sends nothing by itself.

**Only simulated:** feeds, speeds, threads, tool changes and turning the part were tried in computer models and in LinuxCNC with a simulated mill, the console on Debian 12 and 13 with LinuxCNC 2.9.10. Never on a real mill, no motor, no touch probe.

**Known limits:** three axes and LinuxCNC 2.9. No gantry with two motors on one axis, no lathe. The T numbers are ConvoMill's until you bring in your own tool table. It knows nothing of your clamps, nor how stiff your mill is: begin with half the feed. A tap needs a floating holder. [What it can't do](README.md#what-it-cant-do).
