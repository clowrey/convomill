# The part in 3D, and the cut

What shows the part and cuts it on the screen. Nothing here moves a machine. The pretend machine for LinuxCNC is [linuxcnc/practice-machine](../linuxcnc/practice-machine/).

**Begin with** [viewer.js](viewer.js) and [metal/stock_hd.js](metal/stock_hd.js).

| | |
|---|---|
| [viewer.js](viewer.js) | the 3D view: turning, zooming, the paths of the tools |
| [next_stage.js](next_stage.js) | part, metal, vise and tool together, at any moment of the time line |
| [whole_path.js](whole_path.js) | the paths of the tools from all holdings over the finished part |
| [view_start.js](view_start.js) | how the view begins: its viewer, the metal, and the first picture |
| [view_menu.js](view_menu.js) | the menu *View* |
| [simspeed.js](simspeed.js) | how fast the simulation runs, and the space bar |
| [tool_colours.js](tool_colours.js) | which color a tool has |
| [load_colours.js](load_colours.js) | the colors for how hard the cutter works, and their words |
| [holder_view.js](holder_view.js) | the tool holder and the spindle's nose |

## You press *Simulate*
1. `play()` in [page/page.js](../page/page.js) runs along the time line.
2. `scrubTo()` in [next_stage.js](next_stage.js) puts tool, metal and part to that moment.
3. [metal/stock_hd.js](metal/stock_hd.js) draws the metal as it is then.
The moves were read from the program before: [server/programs/gcode_preview.py](../server/programs/gcode_preview.py).

**Folders**

| | |
|---|---|
| [metal/](metal/) | The metal while it is cut |
| [vise-and-clamps/](vise-and-clamps/) | The vise and the clamps in 3D |
| [compare/](compare/) | Compare: the cut held against the part |
| [tool-marks/](tool-marks/) | The marks of the teeth |
