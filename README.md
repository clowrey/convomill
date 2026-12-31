<img src="page/logo.svg" width="88" alt="">

# ConvoMill

Bring in a drawing of a part, or build one on the page, and get a milling program for LinuxCNC, with every cut shown before anything moves.

**Try it in your browser: [convomill.pages.dev](https://convomill.pages.dev)**

Questions, problems and ideas: [Discord](https://discord.gg/bThvqv9whz)

[![A gearbox cover, halfway cut out of its block. On the left the tools with their minutes, below the time line of the program](docs/pictures/cutting.webp)](https://convomill.pages.dev)

The cut in 3D, at any moment of the program. Each color is a tool.

> **Experimental. It has never run a real machine.** Its programs were checked in a computer model only. They can be wrong, and can break
> tools, parts, machines and people. **There is no warranty of any kind.** [Read this before you go near a real mill](#before-you-go-near-a-real-mill).
>
> This is a test version, 0.1.0-test.3: [what it can do, and what was never tried](CHANGELOG.md).
> **Do you run a three-axis mill with LinuxCNC?** I'm looking for one or two people to cut [one small test plate](docs/first-cut.md).

| | |
|:---:|:---:|
| [<img src="docs/pictures/new-part.webp" alt="The page What do you have, with a card for each way to begin">](docs/pictures/new-part.webp)<br>**Begin with what you have:** a drawing, a photo, a block, a gear, an example, a program. With an assistant, also an idea in words. | [<img src="docs/pictures/build-by-hand.webp" alt="A plate from above with a pocket, a slot, a circle of holes and a number, and the sizes of the pocket">](docs/pictures/build-by-hand.webp)<br>**Build a part by hand.** Press where a hole or pocket goes, pull it to size, or type the number. |
| [<img src="docs/pictures/ready-made.webp" alt="A plate with the holes for a stepper motor and the bore for a ball bearing. At the left it asks how the bearing is to fit">](docs/pictures/ready-made.webp)<br>**Ready-made shapes:** motors, bearings, O-rings and your own. Here a motor and a bearing on one plate. | [<img src="docs/pictures/photo.webp" alt="A gasket on a photo. Its outline is taken, and three holes are found and offered as 3/8 in">](docs/pictures/photo.webp)<br>**Trace a photo** of an old part on a sheet of paper. Press an edge or a hole, and it is found. |
| [<img src="docs/pictures/compare.webp" alt="A gearbox cover while it is cut, with all metal that is still too much in blue">](docs/pictures/compare.webp)<br>**Compare.** Blue is metal that is still left on, red is cut too deep. Here in the middle of a program. | [<img src="docs/pictures/turn.webp" alt="A part in the air over the vise, turning over, with the words what to do">](docs/pictures/turn.webp)<br>**All sides in one program.** It stops, shows how to turn the part, and says how to clamp it. |
| [<img src="docs/pictures/kinds.webp" alt="The page What kind of part?, with small pictures of a pipe flange, a manifold, a bearing housing, an axle hub, a brake disc and more, in groups">](docs/pictures/kinds.webp)<br>**28 kinds of usual parts,** from flanges, hubs and gears to boxes and bus bars. Choose the size: the rest comes out of tables. | [<img src="docs/pictures/ways.webp" alt="Three ways to make a part, with a drill for each hole, with the quickest cutting, or with one end mill, each with its tools and minutes">](docs/pictures/ways.webp)<br>**Ways to make it,** each with its tools, tool changes and minutes. |
| [<img src="docs/pictures/one-plate.webp" alt="Four different parts side by side in one plate">](docs/pictures/one-plate.webp)<br>**Several parts from one plate,** cut with one program. | [<img src="docs/pictures/carved-text.webp" alt="A name plate with carved letters, held by clamps and still on its tabs">](docs/pictures/carved-text.webp)<br>**Carved letters.** Type your own words. The program goes round the clamps. |
| [<img src="docs/pictures/drawing.webp" alt="A drawing with views, a section, sizes and a table of holes">](docs/pictures/drawing.webp)<br>**A drawing with its sizes,** worked out from the part, to print or save. | [<img src="docs/pictures/setup-sheet.webp" alt="A setup sheet with block, zero, time and a table of tools">](docs/pictures/setup-sheet.webp)<br>**The setup sheet:** block, zero, tools, and how far each has to stick out. |
| [<img src="docs/pictures/examples.webp" alt="Small pictures of the examples in the library">](docs/pictures/examples.webp)<br>**69 examples** to open and change. | [<img src="docs/pictures/phone.webp" alt="Three phones: beginning a part, a part being cut, and its tools">](docs/pictures/phone.webp)<br>**On a phone** too. |

ConvoMill is for **three-axis mills that run [LinuxCNC](https://linuxcnc.org)**, for small shops, and for people who are not machinists. It runs in a web browser.

## Try it

**In the browser:** [convomill.pages.dev](https://convomill.pages.dev). Nothing to install, and no machine behind it: the simulated mill runs in the page.
The assistant is not in this copy.

**A first walk:**

1. Press **Library** at the top left. Type `heat` into *Find*, press **heat_sink**, then **Open**.
2. Under **Sizes** change *Slots between them* from 5 to 4, and press **Make it**. You get a new program, HEAT_SINK_2. The example stays as it was.
3. Press **Simulate** and watch it being cut. Drag the 3D view to turn it.
4. Press **2 Cuts**: the tools, and every cut. Press **3 Program**: the time, the setup sheet and the drawing, and under **G-code** every line the machine would get.
5. For a part of your own press **+ New**, then *Just a block of metal* to build one, or *A drawing or 3D model* to bring one in.

To make or change a part, your browser fetches about 50 MB once (Python and a CAD library, from jsDelivr and PyPI, each file checked) and keeps it.
On a computer with a quick line it does that by itself soon after you open the page, else when you need it.
Some parts need 16 MB more.

## Tell how it went

In the page: menu at the top right, **Report a problem**. It shows what would be sent, and sends nothing by itself.
Or write [a report on GitHub](https://github.com/clowrey/convomill/issues/new/choose): *I cut a part*, or *Something is wrong*. If a program could break a tool or a machine, say that first.
To ask something, or to talk about an idea, there is also [Discord](https://discord.gg/bThvqv9whz).

## What it can do

**The part**

- **Bring in** a STEP file, a flat DXF drawing or an SVG picture, or write the part in Python ([build123d](https://build123d.readthedocs.io)).
- **Build** one by hand: a plate or a round piece with holes, threads, pockets, slots, T-slots, V grooves, steps, raised pads and text, on any of its six sides.
- **Ready-made shapes:** press a motor, a ball bearing, an O-ring, a pin or a fan, then the plate. The holes come out of a table of 743 things, with the fit you choose.
- **28 kinds of usual parts, by their sizes:** choose the pipe, the shaft, the motor or the circuit board, and the rest comes out of tables. Flanges, manifolds, bearing housings and motor plates; collars, couplings, hubs for kart axles, brake discs and spacers;
  levers, cams, hinges and wrenches; boxes with a lid, front panels, heat sinks, bus bars and holders for round cells; T-nuts, step blocks and vise jaws; and the gears, pulleys and sprockets below.
- **Gears:** spur and ring gears, racks, clock wheels, pulleys for toothed belts (GT2, HTD, T5, T10, XL, L), and sprockets for sixteen roller chains, American and metric.
  Type the teeth, the size and the bore. Small teeth need thin end mills and take long: the spur gear among the examples is cut in an hour and a half.
- **Trace a photo** of a gasket or an old broken part that lies on a sheet of paper. It says where things are to about a hundredth of an inch, so measure what has to fit.
  Until now that was tried with photos drawn by a program, not yet with one of a real part.
- **Begin in three steps:** what it is, the block and how it is held, make it. What you don't fill in has a sensible value, shown in grey.

**The program**

- **It plans** facing, pockets, bores, drilling, reaming, threads, chamfers, rounded edges, curved faces, T-slots, dovetails, engraving, V-carving, and the way round the part.
- **One program for all sides,** with a stop at each turn. It works out how the part sits in the vise. Where no vise can hold it, it cuts soft jaws to
  the part's shape, or uses clamps and cuts the part free of a ring at the end. A thin sprocket, cover or washer is bolted down through its bore or its holes for its other side, on a plate that it draws for you.
  Saved for another LinuxCNC it is a file for each side.
- **Speeds and feeds** follow the material, the tool and your spindle. It works out how much metal each cutter has to take, and slows down where that is too much.
- **Other ways to make it** stand beside its own: a drill for each hole or one end mill for all, fewer tool changes, other ways to hold it. Each with its minutes.
- **Every cut can be changed:** another tool, speed or feed, or the cut left out.
- **G-code or conversational,** as you like. Conversational programs (`.dp`) are numbered steps such as `(4) CIRCLE MILL`, to read and change on the page.

**The check**

- **The finished cut is held against the part.** *Compare* shows it in color: red is cut too deep, blue is left on.
- **How hard the cutter works:** press *Cutter's load* under *View*, and its way gets colors, from gray in the air to red for too much. Point at a place to read how wide and deep it cuts there.
- **Tools and holders** are held against part, vise and clamps, and it says how far each tool has to stick out.

**The shop**

- **Tools:** 517 to choose from. Tick those you have, or bring in your own list. Put the ones at hand on a short list, and it takes those first.
- **What it costs:** a price for the part, what the tools cost, quotes and invoices. Until you type your own numbers it takes usual ones, and says so.
- **At the machine,** tried on simulated ones only: what is still missing before the cut, zero with an edge finder or a touch probe, tool lengths, a run in the air above the part,
  and a list of what was cut.

**With an assistant,** if you set one up, you can say what you want in words or show it a picture. [How, and what is sent where](docs/running.md#the-assistant).

## Where is what

| If you want to change ... | look in ... | and begin with |
|---|---|---|
| what the page shows, and where | [page/](page/) | `page/page.html`, `page/page.js` |
| the steps 1 Part, 2 Cuts, 3 Program | [page/part/](page/part/), [page/cuts/](page/cuts/), [page/program/](page/program/) | `next_sizes.js`, `next_cuts.js`, `gcode_text.js` |
| building a part by hand, the ready-made motors and bearings | [page/build-by-hand/](page/build-by-hand/) | `next_build.js`, `shapes_data.js` |
| the usual parts by their sizes: flanges, hubs, boxes | [examples/parts/](examples/parts/); the page to choose one in [page/new-part/](page/new-part/) | `pipe_flange.py`; `part_kinds.js` |
| what several usual parts share: screws, keyways, bolt circles, seals, plugs, pipe ports | [planner/python/](planner/python/) | `machine_parts.py` |
| gears, racks, belt pulleys | [planner/python/](planner/python/); the page to choose one in [page/new-part/](page/new-part/) | `gear_teeth.py`; `part_kinds.js` |
| how a program is made from a part | [planner/](planner/) | `planner/part_make.js` |
| how one kind of cut is made: holes, pockets, edges, grooves, curved faces, letters | its folder in [planner/](planner/) | its README |
| the sizes of screws and threads | [planner/holes/](planner/holes/) | `screw_sizes.js` |
| reading a STEP, DXF or SVG file | [planner/read-files/](planner/read-files/) | `step_design.js`, `dxf.js` |
| speeds and feeds | [planner/speeds-and-feeds/](planner/speeds-and-feeds/) | `part_materials.js` |
| which tool is taken | [planner/tools/](planner/tools/) | `part_reach.js`; the choice itself is in `planner/part_cam.js` |
| the vise, clamps, soft jaws, bolted down on a plate | [planner/holding/](planner/holding/); drawn by [simulator/vise-and-clamps/](simulator/vise-and-clamps/) | `part_hold.js`; `vise_view.js` |
| the 3D view, and what happens when you press *Simulate* | [simulator/](simulator/) | `simulator/viewer.js`; the cutting in `simulator/metal/stock_hd.js`; the button in `page/page.js`, `play()` |
| what is checked before you cut | [planner/check/](planner/check/), [simulator/compare/](simulator/compare/) | `part_check.js`, `part_view.js` |
| zero, touch probe, tool lengths | [page/get-ready/](page/get-ready/); the moves in [server/measuring/](server/measuring/) | `next_probe.js`; `touch_probe.py` |
| how it talks with LinuxCNC, programs on disk, the password | [server/](server/) | `server/server.py`, `server/login.py` |
| conversational programs (`.dp`) | [translator/](translator/) | `translator/dp2ngc.py`, `translator/dp_to_gcode/emit.py` |
| how it is started | [run.sh](run.sh) | [docs/running.md](docs/running.md) |
| what LinuxCNC itself loads: subroutines, the practice machine, the tool change | [linuxcnc/](linuxcnc/) | `linuxcnc/practice-machine/practice-machine.ini` |
| the examples | [examples/](examples/) | `examples/parts/heat_sink.py` |
| the version number, and *Report a problem* | [VERSION](VERSION), [page/help/](page/help/) | `next_report.js`; the forms on GitHub in `.github/ISSUE_TEMPLATE/` |
| the handbook | [page/help/](page/help/) | `handbook.html` |
| what a part costs | [page/money/](page/money/) | `next_price.js`; usual prices in `planner/usual.js` |
| the copy in the browser, convomill.pages.dev | [online-copy/](online-copy/) | `online-copy/build.py` |

Every folder says in its own README what each file is for. The tests stand in the same folders as the code, under [tests/](tests/).

## What it can't do

- Fourth and fifth axes, lathes, and mills that don't run LinuxCNC. The G-code uses LinuxCNC's own `o... if` lines, so other controls will not take it as it is.
- Gears whose teeth wind round (helical, worm), and bevel gears.
- Curved T-slots, or anything else that no cutter can reach straight from above, whichever way the part is turned.
- Parts with very many free-form faces, such as turbine wheels, can take minutes to plan.
- Some codes of old `.dp` programs are guesses. The translator warns when it meets one: check those lines ([which ones](docs/translator.md#guesses)).

## Before you go near a real mill

- **No program from ConvoMill has cut metal yet.** They were cut in computer models and run through LinuxCNC with a simulated machine. Nothing here says how a real one behaves.
- **Cut the test plate first.** [The first cut](docs/first-cut.md): a small aluminum plate with three tools and light cuts, first in the air, then in something soft, then in metal, and a table of what to measure.
- **The T numbers in a program are ConvoMill's own** until you bring in your own tool table. The saved file says so at its top, and stops where a tool's width is another one in your table.
- **If you do it all the same:** take the newest version and make the program again with it. Simulate it, read the G-code, and run it well above the work with a hand on the E-stop.
- **`TOOL_CHANGE_QUILL_UP` in your INI file** takes Z to machine 0 before each tool change. If that is the table on your mill, take the line out.
- **Use an E-stop that doesn't depend on this software.** E-stop, limits and drive enables belong in hardware. Closing the page does not stop the machine.
- **A real machine takes a password.** Nothing moves before one is set. The login is new and was never tried in a shop.
- **It listens on this computer only,** unless you say otherwise, and speaks plain HTTP. Read [Security](docs/security.md) before you open it to a network, and never open it to the internet.
- **There is no warranty of any kind** (sections 15 and 16 of the [licence](LICENSE)).

## Run it yourself

**On a mill that already runs LinuxCNC you need not install anything:** make the part on [convomill.pages.dev](https://convomill.pages.dev), save its G-code and open it in your LinuxCNC.
Bring your tool table in first, or the tool numbers are not yours: [A program for your own LinuxCNC](docs/your-own-linuxcnc.md).

**The page on your own computer:** on Linux, or in WSL on Windows. It needs only Python 3.10 or newer, which Debian 12 and 13 and Ubuntu 24.04 have:

```sh
cd ~
wget -O convomill.tar.gz https://github.com/clowrey/convomill/archive/refs/heads/main.tar.gz
mkdir -p convomill && tar xzf convomill.tar.gz -C convomill --strip-components=1
cd convomill
bash run.sh --demo --no-window     # then open http://127.0.0.1:8090/     Ctrl+C stops it
```

That is a pretend machine. With LinuxCNC and a simulated mill, and what to tell it about your shop: [Running it](docs/running.md).

**On the computer of your mill,** beside the LinuxCNC you have: [Beside your own LinuxCNC](docs/beside-your-linuxcnc.md). Begin with the drives off.
It was tried on Debian 12 and 13 with LinuxCNC 2.9.10 and simulated mills, never on a real one.

## More to read

| | |
|---|---|
| [The first cut](docs/first-cut.md) | the plate to cut first on a real mill, how, and what to measure |
| [A program for your own LinuxCNC](docs/your-own-linuxcnc.md) | from the website to your mill: tool numbers, lengths, zero, and what to check before Cycle Start |
| [Running it](docs/running.md) | fetch it, the demo, a simulated LinuxCNC, what to do when it doesn't start, your tools and spindle, the assistant |
| [Beside your own LinuxCNC](docs/beside-your-linuxcnc.md) | step by step on the mill's computer, the tool change, going back |
| [Security](docs/security.md) | who may do what, passwords, networks |
| [The console in detail](docs/console.md) | every page, how cuts are planned, drawings, the check |
| [The translator](docs/translator.md) | `.dp` programs to G-code; which codes are guesses |
| [The event format](docs/conversational-events.md) and [the subroutines](docs/subroutines.md) | what stands in a `.dp` program, and what LinuxCNC runs for it |
| [The simulator engine](docs/gcode-engine.md) | the G-code interpreter in JavaScript |
| [What is new](CHANGELOG.md) | each version: what it can do, what was never tried on metal, known limits |
| [Changing the code](CONTRIBUTING.md) | how it is laid out, the tests, the offline page, the rules |

## Licence

Copyright (C) 2026 the ConvoMill authors.

This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License
as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. It is
distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. The full text is in [LICENSE](LICENSE).

What it needs and downloads from others, with their licences: [THIRD_PARTY.md](THIRD_PARTY.md).
