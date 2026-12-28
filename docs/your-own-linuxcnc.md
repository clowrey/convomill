# A program for your own LinuxCNC

From [convomill.pages.dev](https://convomill.pages.dev) to the LinuxCNC that runs your mill. Nothing is installed there. The red button on the web page stops the picture, **not your mill**.

**No program from ConvoMill has cut metal yet.** These files ran in LinuxCNC 2.9.4 and 2.9.10 with simulated mills, inch and metric, in Axis, gmoccapy and QtDragon. Yours would be the first real one.

## On the website

1. **Bring your tools in first.** *Tools* (on a phone in the menu), *Bring in*, *Choose a file*: the `tool.tbl` beside your INI file. Then *These are the shop's tools*. The page chooses by the words behind each tool, such as `1/2 end mill, 4 flute, carbide` or `#7 drill`.
2. **Menu, *This shop*:** the **horsepower and the top speed** of your spindle. LinuxCNC turns down a speed that is too high without a word, but not the feed. That breaks cutters, and so does a cut that is too much for the motor.
   Do your screws have play? Say that there too.
3. **Make the part.** An example, or a program from before these steps: open it and press ***Make it again***, under *3 Program*. It has the old tools and speeds until then.
4. ***3 Program*, *Print or save***: *Setup sheet* and *G-code (.ngc)*. A part that is turned over has a file for each side.

**Always take the saved file,** not text copied from the G-code page or an example from GitHub: only the saved one has the checks that are named here.

**Without step 1 the T numbers are ConvoMill's own:** its T8 is not your T8. The page says so, and so do the first lines of the file, with a list of the tools.

## At the mill

1. **Every tool needs its length in your tool table. One that is forgotten goes down at full speed, too deep by its whole length.** The program changes tools by itself and takes the length from there (`G43 H`).
   Are they all 0, because you touch off Z for each tool? Then measure them once, in Axis: for each tool type `T5 M6 G43` under MDI, bring its tip down to the same surface, press *Tool Touch Off* and enter 0. Don't change G54 in between.
2. **Clamp the block and set G54** as the setup sheet shows it, with one of these tools in the spindle. Z 0 is the top of the finished part. The raw top can lie higher: the sheet and the file say what to enter when you touch it.
3. **Open the file.** Axis reads all of it at once. If it complains, don't start: the program would cut up to that place.

   | It says | Do this |
   |---|---|
   | Requested tool 154 not found | your table has no such number: step 1 on the website |
   | T8 is another tool in your tool table | the same. It compares the widths |
   | T2 and another tool both have length 0 | measure them, as above |
   | turns the spindle up to 3750 rpm, yours is slower | step 2 on the website, then *Make it again* |
   | would exceed a limit | zero or a length is wrong, or the part lies too far out. Does Z stand right at its upper end? Jog it down a little and start again |

   At the start it waits, before anything turns, if one tool has length 0 or G54 is turned, and says which. *Resume* only if you meant that.

## Before Cycle Start

- [ ] Each tool is the one in the list. Nobody checks one that has no width in your table, or a drill against an end mill of the same width.
- [ ] It sticks out as far as the setup sheet says, and its edges are long enough.
- [ ] **The spindle:** LinuxCNC has to start it and set its speed. You switch it on by hand? Then have it running, at the speed in the setup sheet, **before you press Cycle Start**: the first tool is not asked for if it is in already, and it would cut standing still. After that at each tool change, before you confirm the tool. The file waits 3 seconds after each start. Does yours take longer? Wire `spindle.0.at-speed`: LinuxCNC waits for that.
- [ ] A tool change waits until you say that the tool is in. Try one with the spindle off.
- [ ] **Jog Z all the way up once:** LinuxCNC has to stop it before the mill does. That limit counts (`MAX_LIMIT` under `[AXIS_Z]` in your INI): before each tool change but the first, and at the end, Z goes straight up by 4 in (100 mm), or to just under it. The picture in Axis doesn't show that. A mill that runs without homing (`NO_FORCE_HOMING = 1`) stays 1 in (25 mm) above the part.
- [ ] `TOOL_CHANGE_QUILL_UP` is not needed for that. Has your mill machine Z 0 at the table? Then never set it to 1: LinuxCNC drives Z **down** to 0 before each tool change.
- [ ] It has run in the air, as below.
- [ ] A hand on the E-stop, and the feed turned down.

## First in the air

Everything runs too high, by the height of a block. There is no number to get wrong.

1. Stand a solid block on the work, 2 to 3 in (50 to 75 mm) high: a 1-2-3 block, or a piece of bar. It has to be higher than the program goes deep (the setup sheet says how deep).
2. With a tool in and its length on (`T5 M6 G43`), bring the tip down on the block. Touch off Z with **the same number as on the work itself**. The height of the block is typed nowhere.
3. **Take the block away.**
4. **Check:** go down slowly until the screen says Z 0. The tip has to hang above the work, about as high as the block was. If it comes to the work instead, stop and begin again at 1.
5. Go up, and run the whole file with its tool changes.
6. Then touch off Z on the work itself, with the same number. If you forget it, it only runs in the air once more.

## While it runs

- **Start it at its first line.** The file refuses any other: LinuxCNC would load no tool there and leave the spindle off. (One case it can't see: `HAL_PIN_VARS = 0` in your INI file, and a line within the first tool.)
- **After a stop, jog Z up** before you start again. If its first tool is not in, it asks for that at once, with the old one still down in the part.
- **It waits at the start** if the T numbers are ConvoMill's own, and says why. *Resume* goes on. Your screen shows no reason? QtDragon didn't in our trial: the line before the `M0` in the program says it.
- **Another side:** at its end each file names the next one, whose first lines say how to turn the part, where its raw top is, and what to enter. Set G54 anew, unless they say to leave it. A zero that is given *from that of* the first file: add it to the numbers of G54 (`G10 L2 P1 X.. Y.. Z..` with the sums), and only if vise and stop have not moved.
- **At the end** the tool has gone up as before a tool change. Spindle and coolant are off.
- **Before the first tap it waits** and says so. It taps by turning the spindle back with `M4` at the bottom: in a rigid holder that breaks the tap. *Resume* only with a floating tap holder. Else stop, choose *Threads are: Milled* under *This shop*, and make it again.

## What it needs

- Three axes and LinuxCNC 2.9 (2.9.4 and 2.9.10 were tried). Of 2.8 only the manual was read: a file with `ENDSUB` in it won't run there, the others should. Newer ones were not tried.
- No `SUBROUTINE_PATH`: what a file calls is in it.
- No tool change that measures and sets `G43.1`: the length of the table takes its place, and the tool can be far too low.
- A conversational program (`.dp`) opens only with [ConvoMill beside your LinuxCNC](beside-your-linuxcnc.md). Take its G-code.
