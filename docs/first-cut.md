# The first cut

**Nothing made by ConvoMill has cut metal yet. This plate may be the first.** It was only cut in computer models and run through LinuxCNC with a simulated mill. So go slowly, and stop
when anything looks wrong. A small plate with light cuts, from above only, with three tools: it says a lot about your mill and about ConvoMill once it is measured.

**What you need**

| | `first_cut` | `first_cut_mm` |
|---|---|---|
| Aluminum bar, 6061, its ends sawn square | 1/2 x 2 in, 3 to 3 1/8 long | 12 x 50 mm, 80 to 83 long |
| End mill, 2 or 3 flutes, that cuts to its middle | 1/4 in | 6 mm |
| Spot drill, 90 degrees | 1/2 in (thinner will do, from 1/4) | the same (from 6 mm) |
| Drill | #7 (0.201 in) | 5 mm |
| Speed that the program uses | 2500 rpm | 2500 rpm |

Also a vise, parallels, an edge finder, calipers, better a micrometer too. LinuxCNC has to start the spindle and set its speed. **Do you switch it on by hand?** Then have it running at 2500 rpm **before you press Cycle Start**: the end mill is in already, so nothing asks for it, and it would cut standing still. At the two tool changes, switch it on before you confirm the tool: 900, then 2500 rpm.

**1. The program.** On [convomill.pages.dev](https://convomill.pages.dev) press **Library**, then **First cut**. Make it for your mill first, as [Your own LinuxCNC](your-own-linuxcnc.md#on-the-website) says: your tool table, and under *This shop* the horsepower and top speed of your spindle.
Measure the play of X and Y with an indicator. **More than 0.003 in (0.1 mm)?** Then set *Its screws* there to *Have play*: else the cutter pulls the table into itself and can break.
Now press **Make it again**. Look that it names just these three tools of yours, watch it with *Simulate*, and save its G-code.

**2. Clamp it.** Measure how thick the bar is, and write it down. The long sides in the jaws, on parallels: 0.22 in (5.5 mm) in the jaws, and **at least 1/4 in (6.5 mm) of the bar above them**.
The end mill goes all round the bar and comes down to 0.17 in (4.5 mm) under its raw top. No stop, clamp or jaw may stand higher than that **within 1 in (25 mm)** of the bar: the tool holder is wide.
Nothing goes through the plate, so the parallels may lie anywhere.

**3. Zero.** X0 and Y0 are the bar's left front corner, X0 where the left end sticks out furthest. **Z0 is not the raw top.** Touch the raw top and type **0.02** (metric: **0.5**): that much is faced off.

**4. In the air first.** Everything runs too high, by the height of a block. There is no number to get wrong.

1. Stand a solid block on the bar, 2 to 3 in (50 to 75 mm) high: a 1-2-3 block, or a piece of bar.
2. With the end mill in and its length on, bring the tip down on the block. Touch off Z with **the same number as on the bar itself**: 0.02 (0.5). The height of the block is typed nowhere.
3. **Take the block away.**
4. **Check:** go down slowly until the screen says Z 0. The tip has to hang above the bar, about as high as the block was. If it comes to the bar instead, stop and begin again at 1.
5. Go up, and run it all, spindle on, with its tool changes. With a 2 in block it stays 1 1/2 in above the plate. It needs about 3 1/2 in of room between tool and bar.
6. Then touch off Z on the bar itself: 0.02 (0.5). If you forget it, it only runs in the air once more.

**5. In something soft.** The same program in MDF, wax or stiff foam of the bar's size. **It is another piece: set X, Y and Z zero again on it** (step 3), as it may be thicker than the bar. For MDF turn the coolant off and suck the dust away. Look whether everything is where the picture has it.

**6. In aluminum.** **Another piece is in the vise now: set X, Y and Z anew.** Feed override to 50 %, one hand on **feed hold**, the E-stop in reach, glasses on. Stop at once if it squeals, if chips weld to the cutter, or if the bar moves. When the facing went well, go up to 100 %.
The program switches coolant on (M8). Without any, put cutting fluid on the bar before you start. **While the cutter turns, no brush, no rag, no hand:** only a squirt bottle, or air from a distance. Feed hold does not stop the spindle.

**The tool changes.** Is the end mill not in yet, the file asks for it at once, wherever the spindle stands. Before the other two, and at the end, Z goes straight up by 4 in (100 mm), or as far as your mill goes: [how it knows that](your-own-linuxcnc.md#before-cycle-start). Watch it in the air, with your longest tool.
Start the file always at its first line. After a stop, jog Z up first.

**7. Measure it,** clean, cold and with the burrs off, before it leaves the vise if you can.

| | inch | mm | yours |
|---|---|---|---|
| Outside step, length (X) | 2.900 | 78.00 | |
| Outside step, width (Y) | 1.900 | 48.00 | |
| Outside step, how deep | 0.150 | 4.00 | |
| Pocket, X and Y | 0.750, 1.000 | 20.00, 26.00 | |
| Pocket, depth | 0.200 | 5.00 | |
| Slot, width and depth | 0.375, 0.125 | 9.00, 3.00 | |
| Bore, along X and along Y | 1.100, 1.100 | 28.00, 28.00 | |
| Boss in it, along X and along Y | 0.500, 0.500 | 12.00, 12.00 | |
| Bore, depth | 0.250 | 6.00 | |
| Holes, middle to middle, X and Y | 2.500, 1.500 | 68.00, 38.00 | |
| Holes, diameter | 0.201 | 5.00 | |
| Holes, depth to where the point begins | 0.300 | 8.00 | |
| Thickness of the whole plate | 0.480 | 11.50 | |

What it says: outsides big and insides small, the cutter is thin or bends away. Outsides small and insides big, it runs out. All small, or X and Y of the bore not the same: play in the screws. Holes too far apart or too near: the steps per inch, or lost steps.
The thickness is that of your bar, less 0.020 (0.5). All depths off by as much: the zero in Z. Only the holes: the length of the drill.

**8. Tell us,** also when it went well: on GitHub under [Issues](../../../issues), *I cut a part*. The table above, and

- your mill, its spindle, the end mill (flutes, carbide or not) and the coolant;
- the minutes it took without the tool changes. Foretold are about 20 with 2 flutes, 13 with 3, at 100 %;
- how it sounded, and where it chattered; what the chips looked like, chips or dust; the finish of floors and walls;
- where you turned the feed down or stopped it, and why; every message of LinuxCNC;
- photos of the plate, the vise and the chips.

The cuts are light on purpose: the end mill takes about 0.002 in a tooth, 0.09 in deep at a time (the last 0.01 in on the walls in one go) and never more than a tenth of a horsepower. The program stays that gentle when you change a size and make it again.
