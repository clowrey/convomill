# Beside your own LinuxCNC

ConvoMill's page on the computer that runs your mill, with your LinuxCNC as you know it. Only want to cut a program from the website? Nothing has to be installed for that: [A program for your own LinuxCNC](your-own-linuxcnc.md).

**No real mill has been run this way yet.** It was tried on Debian 12 and 13 with LinuxCNC 2.9.10 and its own simulated mills (Axis, gmoccapy, QtDragon; inch and metric), never with a motor.

**It is for** LinuxCNC 2.9 and mills with one motor each for X, Y and Z. It doesn't start with two motors on one axis, a lathe, or other kinematics.

## Before you begin

- **Drives off** for all of steps 1 to 7.
- **The spindle:** does yours take longer than a second to its speed? Then wire `spindle.0.at-speed`. LinuxCNC waits for that. Without it a program run from this page cuts as soon as the tool is down. The page says so once, at the first start.
- **Your E-stop has to work without this page.** Closing the page or stopping the console does **not** stop a program that runs, nor the spindle.
- **LinuxCNC's own screen works beside it.** Whoever sits there can start, stop and jog as well. Before you reach into the mill, press the E-stop that is on it, not one on a screen: that can be taken back on another.
- **Tool lengths come from your tool table** (`T8 M6 G43 H8`). Does your tool change measure the tool by itself and set `G43.1`? Then don't use this: the length of the table takes its place at once, and the tool can be far too low. Where the INI has a `REMAP=M6`, the page asks about it before the first run.
- **`TOOL_CHANGE_QUILL_UP` in your INI, and machine Z 0 at the table?** Then LinuxCNC drives the tool down to the table at each change. The console refuses to start there. See [Room for the tool change](#room-for-the-tool-change).

## Install it

You need nothing but the LinuxCNC you have. Type all of this in a terminal, as the user who runs LinuxCNC. `my-mill` stands for the name of your configuration.

1. **Fetch ConvoMill** into `~/convomill`:

   ```sh
   cd ~
   wget -O convomill.tar.gz https://github.com/clowrey/convomill/archive/refs/heads/main.tar.gz
   mkdir -p convomill && tar xzf convomill.tar.gz -C convomill --strip-components=1
   ```

2. **Copy your configuration.** ConvoMill gets the copy, yours stays as it is:

   ```sh
   cp -r ~/linuxcnc/configs/my-mill ~/linuxcnc/configs/my-mill-convomill
   mkdir -p ~/linuxcnc/nc_files/convomill
   ```

3. **Two lines in the INI file of the copy.** This prints them as they have to be on your computer:

   ```sh
   echo "PROGRAM_PREFIX = $HOME/linuxcnc/nc_files/convomill"
   echo "SUBROUTINE_PATH = $HOME/convomill/linuxcnc/subroutines"
   ```

   The first belongs under `[DISPLAY]`, in place of the `PROGRAM_PREFIX` that is there. The second belongs under `[RS274NGC]`. Is there a `SUBROUTINE_PATH` already? Keep it, and put a colon and the new folder at its end.

4. **Set a password**, 8 characters or more. Nothing shows while you type:

   ```sh
   cd ~/convomill
   python3 server/server.py --set-password
   ```

5. **Start LinuxCNC with the copy.** Not with the icon on your desktop: that starts your own configuration.

   ```sh
   linuxcnc ~/linuxcnc/configs/my-mill-convomill/my-mill.ini
   ```

6. **Start ConvoMill beside it**, in a second terminal:

   ```sh
   cd ~/convomill
   bash server/run-web.sh --attach --no-window
   ```

   It worked when the last line is `Open http://127.0.0.1:8090/ in a browser on this computer`. The INI file that it names has to be the copy's. Leave this terminal open. Ctrl+C in it ends ConvoMill, and LinuxCNC goes on. **After each restart of LinuxCNC do this step again.**

7. **Open <http://127.0.0.1:8090/>** in a browser on that computer, and log in at the top right. It asks a few things about your shop. Above them stands *Known from LinuxCNC*, with the travel of your mill: **are these your numbers, in your units?** If not, stop here.

## Try it with the drives off

- [ ] Power on and home from the page: LinuxCNC's own screen shows the same, **and the same numbers for X, Y and Z**.
- [ ] Jog each axis: the right one moves, the right way.
- [ ] **Tools** shows your tool table.
- [ ] Run a short program with several tools. The Library is empty at first. This puts [the first cut](first-cut.md) into it:

  ```sh
  cp ~/convomill/examples/programs/first_cut* ~/linuxcnc/nc_files/convomill/
  ```

  Open it. Does Axis show a box about a tool? Press *OK* there first. Then press *Make it again with the tools here* on the page. **At each tool it has to stand still until you say that the tool is in.** See below.
- [ ] Press Stop on the page while it runs: it holds the feed, spindle and coolant go on. Then the E-stop at the machine.
- [ ] The spindle, without a tool: does it turn the right way, and as fast as the page says? *This shop* in the menu has its top speed.

## The tool change

Your LinuxCNC asks for the tool as it always does, and you answer **in its own window**: *Continue* in Axis and QtDragon, *OK* in gmoccapy. The page waits, and says so. That needs no change.

**Does nothing ask?** Then the next cut would start with the old tool. ConvoMill sees that, and refuses programs with more than one tool. To let the page ask, put this below the last `HALFILE` line in the INI of the copy, with your own name in the path:

```ini
HALFILE = /home/YOU/convomill/linuxcnc/convomill-toolchange.hal
```

Now the page asks: *Measure T3* first, or *Its length is in the tool table*. Then hold *T3 is in*. A tool change then goes on only while ConvoMill runs.

**With gmoccapy** take these lines instead, in the copy's `gmoccapy_postgui.hal`, in place of a line that begins with `net tool-change-loop`. Then gmoccapy itself asks:

```hal
unlinkp iocontrol.0.tool-change
unlinkp iocontrol.0.tool-changed
unlinkp iocontrol.0.tool-prep-number
net tool-change      gmoccapy.toolchange-change   <=  iocontrol.0.tool-change
net tool-changed     gmoccapy.toolchange-changed  <=  iocontrol.0.tool-changed
net tool-prep-number gmoccapy.toolchange-number   <=  iocontrol.0.tool-prep-number
```

### Room for the tool change

A program run from this page stops for the next tool only **1 in (25 mm) above the part**. The page can't raise it then: LinuxCNC takes no jog while it waits for a tool.
A file that you saved with **G-code (.ngc)** and open in your LinuxCNC goes up by itself, as far as the machine lets it. For programs run from the page, your INI can do that. In the INI of the copy, `MAX_LIMIT` under `[AXIS_Z]` says which way:

- **It is 0, or nearly.** Machine Z 0 is the top. Under `[EMCIO]`:

  ```ini
  TOOL_CHANGE_QUILL_UP = 1
  ```

- **It is a good deal more, such as 400.** Machine Z 0 is the table, and the line above would drive the tool into it. Take a place instead, X, Y and Z in machine coordinates and in your machine's units, Z a little under `MAX_LIMIT`:

  ```ini
  TOOL_CHANGE_POSITION = 200 100 380
  ```

  It goes there in a straight line, slantwise, from just above the part. Nothing tall may stand in that way.

Is there such a line already? Then look whether it says the right thing. Try it before the first program: restart LinuxCNC, home, bring Z half way down, and call a tool that is not in, such as `T2 M6`, under MDI, with a hand on the E-stop.

## A part that is turned over

The page needs one more zero for each side: G55 for the second, G56 for the third. It sets them itself when you start, from G54, and asks first if something else stands there. **They are overwritten.** Does another job of yours live in G55? Write it down.

Can it not know a zero before the part is turned? Then it puts that offset far outside of the travel until you have found it. *Resume* on LinuxCNC's own screen then ends in "would exceed the limit" and not in the vise. At a turn go on from the page.

## When something is not right

| What you see | What to do |
|---|---|
| `LinuxCNC is not running` | start LinuxCNC first, then ConvoMill |
| `port 8090 is already in use` | an earlier one still runs: Ctrl+C in its terminal. Or add `--port 8091` and open that address |
| `not for this machine` | it says why. This mill can't be run with it |
| `this terminal doesn't know it` | you built LinuxCNC yourself: type the line it shows, then the command once more |
| `No password is set for this machine yet` | step 4 |
| `would not find the subroutine` | step 3: the second line is missing, or its path is wrong. Restart LinuxCNC |
| `Axis is still opening this program, or asks something` | look at the window of Axis: it often says that a tool is missing in your table |
| A fault that only one of the two windows shows | LinuxCNC tells each fault once: to the page or to its own screen. Look at both |
| *Go home* is refused | it goes to machine Z 0 first, which has to be the top of the travel. On yours it isn't |
| *Cycle start* is refused: `not in the tool table`, `asks for ... rpm` | the program was made for other tools, or a faster spindle. Open the part and press *Make it again*: it takes the tools of your table, and the speed under *This shop* or `MAX_FORWARD_VELOCITY` in the INI |
| `Not done: this came 5 s late` | the Wi-Fi is bad. Look at the machine, then press again |
| `Trying again. Was LinuxCNC closed?` | start LinuxCNC, then step 6 once more |
| `Press again to start` | something that only you can know: a tool that is another one here, lengths of 0, a `G55` from another job. Look, then press once more |

## Going back

Close ConvoMill (Ctrl+C) and LinuxCNC, and start LinuxCNC with your own configuration again. It was never touched. A tool length that you changed meanwhile stands in the copy only.

To remove all of it, **with the programs that you made there**:

```sh
rm -rf ~/convomill ~/convomill.tar.gz
rm -rf ~/linuxcnc/configs/my-mill-convomill ~/linuxcnc/nc_files/convomill
rm -rf ~/.config/convomill-web ~/.config/convomill-voice ~/.local/share/convomill
rm -f ~/convomill-faults.log ~/.convomill-axis-sync*
```

**A newer version:** remove `~/convomill` and do step 1 again. Your programs, tools and password stay.

## More

- **As LinuxCNC's only screen:** `DISPLAY = /home/YOU/convomill/linuxcnc/display.sh` under `[DISPLAY]`, and `sudo apt install python3-gi gir1.2-gtk-3.0 gir1.2-webkit2-4.1`. When that window closes, LinuxCNC shuts down.
- **What it writes:** your tool table (in the copy), when you change a tool: the one from before stays beside it as `NAME.tbl.original`. In the program folder your programs, and beside them drawings, photos, `.history/`, `.deleted/` and `.runs.jsonl` (what was cut). In your home folder what the last two lines above remove.
- **From another computer or a phone:** first read [Security](security.md). It is not encrypted.
