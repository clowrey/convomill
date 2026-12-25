# Beside your own LinuxCNC

**No real mill has been run this way.** Use a copy of your configuration, with the drives off, and copy your INI and your tool table first.

**It is made for** LinuxCNC 2.9 and mills with one motor each for X, Y and Z. It doesn't start with gantries that have two motors on
one axis, lathes, or other kinematics. *Go home* needs machine Z 0 at the top of the travel, and is refused where the tool stands above it.

1. **Conversational programs** call subroutines. Add their folder to your INI, after a colon if there is one already:

   ```ini
   [RS274NGC]
   SUBROUTINE_PATH = /path/to/convomill/linuxcnc/subroutines
   ```

2. **A tool change by hand has to wait for you.** Take this in place of `LIB:axis_manualtoolchange.hal`, or whatever your configuration has for it. Then **Cycle start** says that the
   tool is in:

   ```ini
   [HAL]
   HALFILE = /path/to/convomill/linuxcnc/convomill-toolchange.hal
   ```

   Where no other HAL file of yours links `tool-prepare` to `tool-prepared`, add `net tool-prep-loop iocontrol.0.tool-prepare => iocontrol.0.tool-prepared`.
   Where `tool-change` is wired straight to `tool-changed`, nothing waits, and the next cut would start with the old tool: the console then refuses programs with
   more than one tool. Try a tool change first, with nothing turning.
3. **Tool lengths come from the tool table** (`T8 M6 G43 H8`). A tool-change macro that measures the tool and sets `G43.1` doesn't work with these
   programs: the length of the table takes its place at once, and the tool can be far too low.
4. **Set a password.** On a real machine nothing moves before there is one: `python3 server/server.py --set-password`. See [Security](security.md).
5. **Start your LinuxCNC as always**, then the console beside it:

   ```sh
   bash server/run-web.sh --attach --no-window
   ```

   Or let LinuxCNC start it in place of your usual screen: `DISPLAY = /path/to/convomill/linuxcnc/display.sh` under `[DISPLAY]`. When that window closes, LinuxCNC shuts down.

**Closing the page or stopping the console does not stop the machine.** Use the E-stop.

## What it writes on your computer

- your tool table, when you change a tool. The one from before the first change stays beside it, as `NAME.tbl.original`;
- in your program folder: the programs you save; beside them `*.cad.json`, drawings, photos and small pictures; `.history/` (earlier states), `.deleted/` and `.runs.jsonl` (what was cut);
- in your home folder: `.config/convomill-web/`, `convomill-faults.log` and `.convomill-axis-sync`.

To go back, put your own INI and tool table in place again and delete these files.

## What is still missing before real hardware

Tests on the machine itself, axis by axis. An encrypted connection, when it is opened to a network, is yours to set up.
