# ConvoMill web console: the details

This is the long description of the console, for looking things up. What it is and how to start it is in the
[main README](../README.md).

The service has **three pages**:

- `/` is the one that opens: make a part, check it, get ready, cut. Its files are `page/page.html`, `page.js` and `next_*.js`. Where this text says
  *new interface* or *new page*, it means this one.
- `/current.html` is the older one, with every screen of the control: AUTO, JOG, PROG 1, PROG 2, PART, CATALOG, MDI, TOOLS, SET UP, STATUS and AI
  (`classic/older-page/index.html`, `app.js`). Names in capitals are its pages and buttons.
- `/classic.html` works by the original control's modes and soft keys (`classic.py`). It is not being worked on now, and nothing links to it.

## Contents

- [How it is built, and how to start it](#how-it-is-built-and-how-to-start-it)
- [How quick it opens and answers](#how-quick-it-opens-and-answers)
- [The new page: what stands where](#the-new-page-what-stands-where)
- [Help on the page: the handbook](#help-on-the-page-the-handbook)
  - [The version, and reporting a problem](#the-version-and-reporting-a-problem)
- [The login](#the-login)
- [The assistant](#the-assistant)
- [Layout: VIEW, G-CODE and the divider (`/current.html`)](#layout-view-g-code-and-the-divider-currenthtml)
- [PROG 1 page: the program as events (`/current.html`)](#prog-1-page-the-program-as-events-currenthtml)
- [PROG 2 page: the program as text](#prog-2-page-the-program-as-text)
- [PART page (the finished part, and COMPARE)](#part-page-the-finished-part-and-compare)
  - [PROGRAM: facing, pockets, holes, threads, chamfers, curved faces and the outline](#program-facing-pockets-holes-threads-chamfers-curved-faces-and-the-outline)
  - [Cutters with inserts](#cutters-with-inserts)
  - [Engraving](#engraving)
  - [V-carving](#v-carving)
  - [Cutters that give a shape](#cutters-that-give-a-shape)
  - [T-slots, dovetails and grooves in a wall](#t-slots-dovetails-and-grooves-in-a-wall)
  - [How far the tools reach](#how-far-the-tools-reach)
  - [Does the holder hit anything?](#does-the-holder-hit-anything)
  - [Which tools are at hand](#which-tools-are-at-hand)
  - [How the planner weighs where the tools are](#how-the-planner-weighs-where-the-tools-are)
  - [Curved faces: where the minutes go](#curved-faces-where-the-minutes-go)
  - [Ways to make it, and holes with an end mill](#ways-to-make-it-and-holes-with-an-end-mill)
  - [Press on it, or say it](#press-on-it-or-say-it)
  - [Several of the same part in one go](#several-of-the-same-part-in-one-go)
  - [Zero with a touch probe](#zero-with-a-touch-probe)
  - [Tool lengths on a tool setter](#tool-lengths-on-a-tool-setter)
  - [Measure the finished part with the probe](#measure-the-finished-part-with-the-probe)
  - [Sizes that must be right](#sizes-that-must-be-right)
  - [Find a piece that was clamped anew](#find-a-piece-that-was-clamped-anew)
  - [Run it in the air first](#run-it-in-the-air-first)
  - [Check the machine](#check-the-machine)
  - [What was cut before](#what-was-cut-before)
  - [Earlier states of a part](#earlier-states-of-a-part)
  - [Set up this shop](#set-up-this-shop)
  - [The shelf](#the-shelf)
  - [Price](#price)
  - [How long a tool has been cutting](#how-long-a-tool-has-been-cutting)
  - [What tools cost](#what-tools-cost)
  - [The machine calls you](#the-machine-calls-you)
  - [Quotes and invoices](#quotes-and-invoices)
  - [The big view while it cuts](#the-big-view-while-it-cuts)
  - [Photos of the clamped part](#photos-of-the-clamped-part)
  - [The small pictures of the parts](#the-small-pictures-of-the-parts)
  - [Which cutters to buy first](#which-cutters-to-buy-first)
  - [Materials and their speeds](#materials-and-their-speeds)
- [CATALOG page (`/current.html`)](#catalog-page-currenthtml)
- [Workpiece and cutter in the preview](#workpiece-and-cutter-in-the-preview)
- [SOLID HD](#solid-hd)
- [FINISH](#finish)
  - [FLUTE 3D · tooth cuts on the part](#flute-3d--tooth-cuts-on-the-part)
  - [TOOTH CUT · sidewall detail](#tooth-cut--sidewall-detail)
- [Measurements (WSL2 on the development PC, 2026-12-13)](#measurements-wsl2-on-the-development-pc-2026-12-13)
- [Where a program comes from, STEP files, DXF and SVG drawings](#where-a-program-comes-from-step-files-dxf-and-svg-drawings)
  - [DXF: a plate from a flat drawing](#dxf-a-plate-from-a-flat-drawing)
  - [SVG: a logo or a drawing from a drawing program](#svg-a-logo-or-a-drawing-from-a-drawing-program)
  - [Build: a part from a few numbers](#build-a-part-from-a-few-numbers)
  - [Changing sizes](#changing-sizes)
  - [Ready-made shapes: motors, bearings, O-rings and the like](#ready-made-shapes-motors-bearings-o-rings-and-the-like)
  - [Usual parts, by their sizes](#usual-parts-by-their-sizes)
  - [Gears, racks and belt pulleys](#gears-racks-and-belt-pulleys)
  - [The drawing of the part, and the measuring report](#the-drawing-of-the-part-and-the-measuring-report)
  - [Sheet metal: a drawing for the laser](#sheet-metal-a-drawing-for-the-laser)
- [What lies beside the page](#what-lies-beside-the-page)

## How it is built, and how to start it

- `server.py`: a small local service (Python 3.10 or newer, standard library only) in front of LinuxCNC. It uses
  the control's logic in `server/machine/console_core.py` over
  `lcnc_backend.py`, sends the machine's state to the page up to 30 times a second (Server-Sent
  Events) and takes commands (`POST /api/cmd`). It listens on 127.0.0.1 unless told otherwise. Who may do what: [The login](#the-login).
- `page/`, `planner/`, `simulator/`: the pages (plain HTML/CSS/JS, no framework). The 3D view is the simulator's viewer,
  `simulator/viewer.js` (WebGL, or a 2D canvas without a GPU).
- `kiosk.py`: one WebKitGTK window, no browser around it. Without a usable GPU render node it
  turns off WebGL and accelerated compositing (2D preview); `--gpu` forces the GPU path.

```sh
bash run.sh                                           # LinuxCNC sim + web console window
bash server/run-web.sh --demo          # mock machine: needs only Python
bash server/run-web.sh --attach        # attach to a LinuxCNC that is running
```

`--no-window` runs only the service: open the address it prints in any browser. `--port 8091` takes another port, `--fullscreen` fills the screen.
Without the GTK packages the window can't open; the page is served all the same. LinuxCNC can start the console itself: `DISPLAY = .../display.sh` in the
machine's INI. When its window closes, LinuxCNC shuts down.
Tests: `python3 tests/python_tests.py` (inside `linuxcnc/get-linuxcnc/lcnc-env.sh`), or all of them with `tests/check.sh`.

**Beside a configuration of your own** the service reads units, program folder, tool table and speeds from the INI that LinuxCNC runs with
(`server/machine/ini_file.py`, line by line as LinuxCNC does). It refuses what it is not made for, with the reason: axes other than X, Y and Z with one motor each,
a conversational program whose subroutines LinuxCNC would not find, GO HOME where machine Z 0 is below the tool. HOME asks first: whether the axes stand on their
marks, or, with `HOME_SEARCH_VEL`, whether the way to their switches is clear.
A program folder that is not there shows as empty. Before the first change of a tool table a copy is kept beside it (`NAME.tbl.original`).

**On `/current.html`:** E-STOP only latches and POWER re-arms; SIMULATE is TEST MODE
TM3 (ALL INHIBIT) with a blue frame and SIM START; the feed slider is the simulation speed in
SIMULATE (0.1 to 10,000 %, 100 % in the middle, where a drag moves it by single percents; the arrow keys step), and
the space bar pauses and resumes the simulation; run keys are CYCLE START / MOTION STOP / RESET.

## How quick it opens and answers

LinuxCNC's own motion never waits for any of this: it is another process, in real time, and a stop goes past the console's lock. What is meant here is the page.

- **Files once** (`page_files.py`). Only the text of a page is asked for each time. All that it loads has the version of all files together in its address
  (`/v/3f2a.../next.js`, written into the imports as they are sent), is packed (gzip, made once at the start) and is kept by the browser for good. A changed file on disk makes a
  new version with the next reload, with new addresses for all of them, so an old module never meets a new one. An open page keeps its own: the last three versions stay in
  memory. The head of the page names all modules it starts with, so none is found late.
- **The first picture first** (`page/later.js`, `next_later.js`). Flat drawings, Build, sheet metal and the common sets of tools are fetched after it, one by one, or when somebody is
  quicker. Another part that can wait gets a line in `next_later.js`; `test_page_start.mjs` says so when one of them slips back into the start.
- **No waiting for the graphics driver** (`compile()` in `simulator/metal/stock_hd.js`). Direct3D takes about 20 s to build the ray tracer's shader the first time a browser profile sees it, after
  a new version of it too. It is built beside the page, which draws the cuts from the height map until then (what other holdings cut is not in it yet, and COMPARE has its colours only after it). Asking a long shader for its result right away
  freezes the page with "No program" and an empty view, although all files are there: `test_shader_start.mjs` finds that without a browser.
  There are kinds of it: with what a head cuts under the metal, with what the sides before cut, or neither. `covering()` looks through the cuts of this side and of those before it, one search for both: a second copy of it doubles the driver's time. The one that the open program needs is built first and alone (`prepareNow()`), the one for sides
  before 20 s after it (COMPARE of a program with a T-slot cutter needs it, too), any other when it is asked for.
- **The time line follows the hand** (`test_kept_programs.mjs`, `test_quality.mjs`, `test_timeline_drag.mjs`). Each holding of a program is another program for the ray tracer, and so is the finished part with the cuts of all of them. To make one takes up to a second.
  - *Made once:* `set()` in `stock_hd.js` keeps all that say they belong to the same source (`of`) and only swaps them. The one that was looked at the longest ago goes when they take more than 384 MB, on a phone 48 MB (`roomHere()` in `view_start.js`).
    `next_stage.js` therefore gives the same object each time (`once()`), and a new one for a new program: other sizes, another tool table, another part.
  - *Made beforehand:* `beforehand()` in `next_stage.js` makes the holdings that are not in the view while the view is at rest, 6 ms of it at each picture (`ahead()`). The work is cut into steps by generator functions; `through()` does all steps at once.
  - *Not read back unasked:* what the opposite side left (`piece`) is drawn and read when COMPARE or a check needs it. The check beside the picture lets the card draw it a little at a time (`heightFieldSoon()`).
  - *As sharp as goes:* what a picture takes is known for each holding by itself (`workNow()` in `viewer.js`), and guessed by its weight for one that was never drawn. While something moves there are fewer rays, then fewer dots, and at rest all of them.
- **A program is opened** (`test_program_opened.mjs`). The view shows no picture of it that is not true yet.
  - *The picture before stays:* `setSource()` in `next_stage.js` with `softly` lays what is in the view on a curtain (`createCurtain()`). It goes up when the first picture of the new program is done: its holdings are known, and what draws all of them is there.
    With `waits` the page says that the holdings come in a moment: nothing is cut until then. (The moves of all sides, cut into one block from above, are no part.)
  - *Nobody waits long:* after 2.5 s it is shown as far as it goes, and the words over it say so. What comes later comes in softly, too. Where its holdings are still not known (`unknown`), that is an empty view and "This part is still being read":
    a machine that runs is the only thing that brings the moves in without them.
  - *Whoever acts on the new program sees it:* the time line, a cut that is picked, E-STOP (`uncover()`), Get ready and the machine page lift the curtain at once. **Simulate** begins when the program is in the view (`arriving`), with its first cut. A run waits for nothing.
  - *Tapped quickly:* the service may answer about the part of the next program already. That says nothing of this one's holdings: it stays out of the view, and is asked about again (`told` in `loadProgram()`).
  - *Tapped quickly one after the other:* `another()` says that the next one is asked for, and the one on its way stays out of the view.
  - *Softly on a busy display, too:* a picture counts for no more than the one before it took, one that the card has not shown yet (`behind()` in `viewer.js`) counts for nothing, and the picture gets sharper after it.
  - *The page keeps still:* the check waits for `there()`. It keeps the page busy for up to some seconds.
- **A hitch does not eat a motion** (`test_play_time.mjs`). In a turn, and behind the last cut, one picture counts for 0.1 s at most (`createStuckClock()` in `whole_view.js`). A cut goes by the clock.
- **The 3D view stays, and comes back** (`test_view_lost.mjs`, on the pretend graphics card of `tests/helpers/pretend_gl.mjs`). A browser takes the graphics card away from a page when its driver
  began anew: one job of about two seconds is enough for Windows to do that, and so may be too much memory.
  - *Less at once:* the ray tracer's picture is drawn in stripes of about 0.1 s each by what the last one took (`piecesFor()` in `viewer.js`), the height map in batches (`mapBatch()` in `stock_hd.js`); one long shader
    is built at a time, and four kinds of it are kept. The very first picture has one ray for each pixel; the sharp one follows. After a loss everything is cut smaller still.
  - *Nothing stays behind:* `clear()`, or a program of another source, gives back all that the one before made, the height map goes when nobody asked for it for 8 s, COMPARE's maps when COMPARE is over, and a picture for paper has 9 million pixels at most.
  - *When it is lost:* `createLife()` in `viewer.js` says "The 3D view comes back in a moment" and waits 4 s for the browser to give it back, then tries a new canvas. Lost twice in a minute: only lines are
    drawn, with **Try again**. `next_stage.js` makes everything that draws anew and fills it from what the page knows (`makePainters()`, `refill()`): the same part, place on the time line, view and COMPARE.
    What is read back from a view that is away is no answer: `check()` and the like give null then, and the page checks again when it is back. Whatever draws in the view keeps its data outside of the graphics card.
  - *When there is none to be had,* at the start too: a browser whose own drawing has to begin anew while a page asks for a 3D view blocks that page for two minutes (Chrome: "Web page caused context loss and was
    blocked"; loading the page again does not help). So lines are drawn, the page says so, and it asks again by itself on a canvas beside the page: after 1, 2, 4, 8, 15 s and so on (`ASK_MS`), and at once when the page comes
    back to the front. When it gets one, all is there as after a loss. "This display can't draw solid parts" is only said where the browser knows no WebGL, or refuses four times in other words. WebGL 1 in place of 2 is
    waited out in the same way, as no solid is drawn in it.
  - `/current.html` goes on with SOLID after a loss and asks to be loaded again for SOLID HD.
  - In a real browser: `node tools/eyes/many.mjs OUT PORT` opens 25 programs in one page of a demo service and takes the view away three times. It also looks whether the message with **Try again** can be read and pressed, on a wide screen and on a phone.
- **Only what changed** (`wait_change()`, `page/link.js`). The first state is a whole one, after it only the values that are another now are sent, and `link.js` puts them together.
  While nobody can see the page, a machine that only moves is told of once a second; all else comes at once. Python in the page and the planner's worker end when they have rested
  for some minutes.
- **Long programs** (`long_work.py`, `page/program/moves.js`). G-code is read before the lock is taken for opening it (`read_ahead()`), what is asked of it again and again is worked out once, and the
  moves go to the page in columns, some at a time.

What to measure with: `node measure_page.mjs [--big]` (requests, bytes, what comes later, the network worked out), `node measure_states.mjs [--letters N]` (what a state costs the page, which runs
as a whole in node: `tests/helpers/page_run.mjs`), `python3 measure_service.py [--letters N]` (how long each piece of the usual work holds the lock, and who). `test_locks.py` holds the last one against
the time one reading of the program takes on that computer. Measured on a PC with much else to do (more work waiting than it has cores), before and now:

| | before | now |
|---|---|---|
| first visit: questions, kB | 160, 3301 | 149, 1022 |
| the next visits | 160, 3301 (nothing was kept) | 1, 8 |
| a phone, 40 ms and 20 Mbit/s: first visit, the next ones (worked out, only the network) | 1.9 s, 1.9 s | 1.2 s, 0.1 s |
| a state while the machine moves | 2300 to 3000 bytes | about 210 |
| what a state costs the service, a program of 340 events | 1.7 ms | 0.6 ms |
| opening 2 / 15 million letters: the lock is held | 0.85 / 5.95 s | 0.03 / 0.27 s |
| the page fetches it: the lock is held | 0.64 / 3.6 s | 0.02 / 0.3 s |
| the editor's lines then | 0.64 / 4.0 s | 0.02 / 0.14 s |
| starting the simulation | 0.30 / 1.9 s | 0.01 / 0.03 s |
| 15 million letters on their way to the page; packed for a phone | 157 MB; not packed | 34 MB; 6 MB |
| what the page then keeps of it, and needs to read it | 240 MB, 1.2 s | 165 MB, 0.3 s |

Not done: the planner's basic modules (about a megabyte) are still loaded at the start, as the page itself asks them for names of materials, speeds and sizes. The modules are not put together into one
file, which would save a phone another half a second at the first visit.

## The new page: what stands where

One row at the top, never a second one: the open project (its picture, its name, and under that *Saved* or *Not saved*; it opens a page of its own with its [earlier states](#earlier-states-of-a-part)), **Save** when there is something to save, **Library** (all parts and programs, to open one), **+ New** ([a new part](#beginning-a-new-part)), the steps **1 Part**, **2 Cuts** and **3 Program**, then Tools, Machine, the
menu and E-STOP. In a window under 760 px high the row is thinner. Under 760 px wide, on a phone, the steps show their numbers and only the open one its name (under 420 px that neither),
and Tools and Machine stand first in the menu. There E-STOP stands beside the project's name, and only when something moves or can move (`run/stop_shown.js`: a program that runs, is held or waits, a try-run, spindle, coolant, jogging,
homing, probing, a command just sent), while it is pressed, on the pages to move the machine by hand, when the state isn't known (no link, or the service is held up or fails for 1.5 s: `fresh` in the state), and on a real machine as long as its power is on. On a wider screen it always stands there.

| Where | What | Its element in `page.html` |
|---|---|---|
| over every section | the steps of a part that is being begun, with Back and Next at the bottom; what is being made, step by step with ticks, how far it is, and how many moves, cuts and plans were worked out so far (`planner/part_tally.js`); what came of the last change; one line for what is wrong or not made yet (a press leads to 1 Part) | `begin`, `begin-foot`, `doing`, `made`, `said` |
| New part | what there is to begin from; the last look before it is made, and what the assistant is told besides the words | `new`, `begin-in` |
| 1 Part | a plate with several parts; the part with its check; block, material and how it is held; the piece of the shelf it is best cut from; sizes; how many; the parts in one file; the assistant's box, for changing this part; Python | `nest`, `card`, `block`, `shelf-piece`, `foreign`, `sizes`, `copies`, `bodies`, `ai-log`, `b-python`, `ai-form` |
| 2 Cuts | the tools it takes, each with its cuts at a press; ways to make it; what would be quicker; how a whole part is held; how it is cut, under its holdings; sizes that must be right; sides (of programs that were made one for each side); how it is held (a line, changed in 1 Part); tools for this job | `cut-tools`, `ways`, `hints`, `holds`, `cuts`, `tight`, `sides`, `held`, `job` |
| 3 Program, Overview | after a run, whether its piece comes off the shelf; time; tools; print or save, with the setup sheet and the part's drawing; price; what was cut before; measured sizes; photos | `shelf-done`, `times`, `tools`, `files`, `price`, `runs`, `measure`, `photos` |
| 3 Program | the same program as cuts, conversational or G-code | `steps`, `typed`, `ng` |
| Menu | the big view for while it cuts; This shop (tool change, threads, coolant, vise, spindle and its nose), the shelf, the first set-up, the unit of new parts, quotes and invoices, handbook, report a problem, Discord (a plain link), full screen, log out | `b-run`, `b-shop`, `b-shelf`, `b-first`, `menu-units`, `b-papers`, `b-help`, `b-full`, `menu-login` |

**To move something:** each of these is one element with an id, filled by its script wherever it stands. The order is in `page/page.html` and nowhere else: move its line,
within a section or into another one, and the box is there. What belongs into every section goes over the three `.level` elements. A new box is one more line. A new line in the menu
is one more button there: a press on it shuts the menu, except in a group of choices (`.seg`). `test_next_sections.mjs` has the same list, so that nothing gets lost; it is changed with it.
How the frame looks is in `page/next_sections.css` (after `page.css`, which Classic uses too); what the bar, the menu and the one line do in `next_sections.js`, the ticks in `next_doing.js`.

**The library** (`page/library/program_list.js`) is for opening, with *Open a file* for a program from this computer: somebody's own first, then the examples as cards with their small pictures (the best ones, `BEST`, before the others), and the programs without a part that came with the page behind one line. What came with the page is known by `came_programs.json` (`python3 program_list.py` writes it anew after a program was added), as an update gives files new dates. Searching, or one kind only, is the plain list. The online copy has the examples and a few simple programs without a part (`FEW` in `online-copy/build.py`).

**In the 3D view:** *This cut* draws the cut that is picked, or is being cut, strong and all others faint. A press on a hole, a pocket, an edge or a face opens a small panel there
with what it is and what can be changed (Press on it, or say it). With the list of cuts in 3 Program open it picks that step of the program instead.

### Beginning a new part

`page/new-part/new_part.js` (the page, the steps, Back and Next) and `new_part.css` (what of a form is seen at which step); `createNewPart()` in `page.js` says what each way does. **+ New** or the N key (where no field has the focus) asks *What do you have?*
and has a card for each way:

| Card | What comes | How it is made |
|---|---|---|
| A drawing or 3D model | STEP: which side is up, its unit. DXF, SVG: thickness, how deep each shape goes. Dropping a file on the page is the same | `openDrawing()` |
| An idea | the assistant's box, emptied, with Picture, Talk and *Try an example*. Step 2 asks for material, block and holding, and what is typed there goes along as words. Not there without an assistant | `sendText()`, `wordsFor()` |
| Just a block of metal | the form of [Build](#build-a-part-from-a-few-numbers) | `openBuild()` |
| A usual part, by its sizes | which kind (in groups, with a field to find one), then as *Something like it*, from the example of that kind: [Usual parts](#usual-parts-by-their-sizes) | `KINDS` in `part_kinds.js`, `copy()` |
| Several parts from one plate | [the plate](#different-parts-out-of-one-plate): which parts, then the plate, then its name | `next_nest.js` |
| Something like it | an example or a part of one's own, copied under a name of its own (`renamed()`: the program's part file, given back under the new name) and opened | `copy()` |
| A program from somewhere | a file chooser; the program is opened | `openFile()` |
| Write it in Python (small, below) | build123d on the card, seen in the view as it is typed | `openPython()` |

Then three steps stand over the panel: **1 What it is**, **2 Block and how it is held**, **3 Make it**; a press on one goes there. They are the same forms as before, not others: each line of a form has a class that says at which step it is seen (`what`, `held`, `last`), and
`#main` has `data-begun` (the way) and `data-step`. At step 2 the page has filled in what it would do (clamps and a bigger block where no vise holds it: `proposed()` in `next_free.js`), so Next is enough, and the view shows the part in its block (`blockSaid()`), with the clamps, which can be dragged there. Step 3 says what will be made and asks for a name. The big button
says **Make it** at every step, as soon as there is enough; at the third there is no other one beside it. What is wrong or missing leads to the step where it is put right (a plate: `lacks` of `next_nest.js`). Esc, Back and the browser's own Back go a step back (`page/next_back.js`), **Back to NAME**, over the steps all the while, to the part that was open.

While a new part is begun the button at the top says *New part*, with the small picture of the part as soon as it is built; 2 Cuts and 3 Program are grey and say why; the welcome and the offers are away. The part that is open stays in the view, dimmed, with its name, until the new one has something of its own to show (`newInView()`, `oldInView()` in `page.js`); when it was being played, its finished part stands there, without the cutter; on the way back it is as it was, with its place on the time line and the section somebody was in. What is begun and left
(another way, the way back, another program opened) is kept and offered at the top of the page as *Go on with ...*: a form of Build, Python and words in the browser, the last three drawings, a picture and a plate as long as the page is open. What was typed to change the open part is in its box again afterwards.
Once the new part is made, or another program is opened, **Back to NAME** leads back to the one before in one press. It stands in 1 Part, and not while the line of the last change has a way back of its own.

### Saved or not

`page/library/next_save.js`. Under the name of the open project stands **Saved** or **Not saved**. Not saved are: sizes, cuts, tools, the block and how it is held, tolerances, a plate's numbers and the form of a part built by hand, as long as they are changed and neither made nor saved; the text of a
program that was typed over; a part that is begun by hand. **Save** keeps all of it as it is (`saveAll()` in `page.js`), also what is not made yet, and it is there again when the project is opened. An example stays as it came: what is set up for it is kept beside it, a changed text goes into a program of its own.

Before another project takes its place (Library, an example, a dropped file, *Before*) and before **+ New**, one sheet asks *Save it first?*: Save, Don't save, Cancel. It comes once, and not at all when everything is saved. A look into the library asks nothing. *Don't save* takes away what was set up since
it was saved last, but only when another project really comes: *Back to NAME* still finds it. G-code that is typed over and not saved goes at once.

What is typed is kept all the same while the page is open or shut by mistake (`page/next_waiting.js`): the service keeps it with the part (`"set"`), and beside it how it was when it was saved (`"saved"`, `part_history.py`); a service that keeps nothing, as in the demo, leaves that to the browser.
Parts that were begun by hand and saved under a name are kept in the browser and offered under + New. A drawing, a picture or a plate that is begun is kept as long as the page is open; the browser asks before it is shut.

One press that takes something away can be undone for twelve seconds (`undoable()`): *Leave it as it was*, *Start over*, *Take out* of a plate, an example over words that were typed.
With no program open the page begins here, with the last opened programs under the cards. Several files at once are asked about, and make a program each, as before.

Where the old ways are now:

| Before | Now |
|---|---|
| STEP, DXF, SVG under the assistant's box | New, *A drawing or 3D model*; or drop the file. A STEP file is no longer cut at once: *Make it* does it |
| Build under the box | New, *Just a block of metal*. *Change the part* on the card of one that was built stays |
| a sentence for another part, Picture, Talk, *Try an example* | New, *An idea*. The box in 1 Part changes the open part |
| One plate in the library | New, *Several parts from one plate*. *With other parts in one plate* under How many stays |
| From a file in the list | New: a drawing, or a program from somewhere. *Open a file* in the list, for programs |
| changing an example made a copy beside it | that still is so; New, *Something like it* makes the copy first, with a name one gives it |
| Python at the bottom of 1 Part | the same, for the open part. For a new one: New, *Write it in Python* |
| Programs beside Build, without an assistant | Library, at the top |

## Help on the page: the handbook

For somebody who has never milled, on the new page:

- **The handbook** (`page/help/handbook.html`): short pages from the first part to what to do when a tool breaks, with drawings of the tools, and the words
  explained. **Handbook** in the menu opens it beside the page (on a phone over it; E-STOP and the button that stops a cut stay free). It is a plain file of its
  own: it needs no network, can be opened by itself, and Print gives the open page, or from its contents the whole book.
- **A `?` beside what it is about** opens the page for it: at the open step of Get ready, at Tools, at Jog and run by hand, and at the first thing the card
  says is wrong.
- **Twenty words** say in one sentence what they mean, by a tap or when the mouse rests on them. They are marked in few places (`WHERE` in `page/help/next_help.js`),
  each once, never more than three in one place. The sentence is the handbook's own.
- **What the service and the planner say** goes through `inPlain()` (`page/plain_texts.js`) on this page: where a text names a button that is only on
  `/current.html`, or a word of the part's Python, it says what to do here instead.

What the handbook puts in `<q>` is written on the console exactly so; `test_handbook.mjs` looks for each of them, so that a button that gets another name is
changed there as well. The same test keeps the pages short, and finds links that lead nowhere.

### The version, and reporting a problem

- **The version** stands in one place, the file `VERSION` at the top (`server/app_version.py`). The page has it in its head: the service writes it there when it sends the page, and
  `online-copy/build.py` when it builds the online copy. It stands under *About ConvoMill* in the menu, and in the line that the service prints when it starts.
- **In a G-code file** it is a comment under the program's name, `(CONVOMILL 0.1.0-test.4)`. It is written when a program is saved into the program folder, or from the page as a file, and
  not by the planner. A file that has one keeps it. It counts for nothing: a program that is the same but for that line is the same (`program_mark()`), and it is no step in the list of cuts.
- **Report a problem** in the menu (`page/help/next_report.js`) opens beside the panel. It shows what would go along: version, browser, online copy or own computer, the part's name and the
  comments its program begins with, without paths, addresses and prices. All of it can be changed. *Copy* copies it; *Open a report on GitHub* opens GitHub's form (`.github/ISSUE_TEMPLATE/wrong.yml`)
  with it filled in by the address. Nothing goes out before that is pressed. The part can be saved as `NAME.millpart.json`, as GitHub takes no `.millpart`: take the `.json` off the name to open it here.

## The login

Whoever reaches the page may look at the machine and stop it. Running it takes a password.

| | may do it |
|---|---|
| E-stop, Stop, Reset (ends what runs), letting go of a jog | everybody who reaches the page, always |
| Look: state, programs, parts and drawings, photos, the 3D view and its simulation, tools, what was cut | everybody, or only who logs in (`--looking password`) |
| All else: start, jog, home, power, spindle, a line by hand, SIMULATE on the machine; change, load or delete programs, tools, offsets and settings; the assistant and its chats | the password |

**When it is asked for.** On the mock machine (`--demo`), in the online copy and with a LinuxCNC that only simulates, nothing is asked unless a password was
set. Everywhere else nothing that moves or changes something works **before a password is set**. Whether there is a machine is read from the INI and HAL files of the
LinuxCNC that runs (`hardware.py`): they have to say that it is a simulator, and to load nothing but components that are known to drive nothing. In doubt there is a
machine: a simulator with a HAL component of its own is taken for one, and works once a password is set. The password belongs to the account: a simulator or a demo that is
started under the same one asks for it too, unless `DP_WEB_LOGIN` names another file for it.

**Setting, changing, forgetting it.** At the machine's own computer, never over the network:

```sh
python3 server/server.py --set-password     # asks for it twice; the one from before is not needed
```

under the account that the console runs under. A console that runs takes it at once, and every login from before ends. That is also how a forgotten
password is replaced: whoever can sit down at that computer with that account can always set a new one. Or open `http://127.0.0.1:8090/login.html` in a browser
on that computer (the console's own window will do); there a change takes the password from before. The page offers it only to a browser that runs on that computer, under
that account: not to other computers, and not through a proxy or a tunnel. Where it can't tell, it doesn't; the command always works.

| | |
|---|---|
| `--login` | says what is set, and in which file |
| `--looking password` / `--looking free` | looking takes a login too / everybody may look (as it comes) |
| `--set-look-password` | a second password that only lets somebody look (switches to `--looking password`) |
| `--login-hours 2 12` | a login may run the machine until it was not used for 2 hours (then it only looks), and ends after 12 in all |
| `--log-out-everybody` | ends every login, as "Log out everywhere" on the login page does |
| `--remove-password` | none any more: a real machine can then only be watched and stopped |

A login that ends does nothing to a cut: it goes on, and can still be stopped. Going on after a stop or a tool change takes the login again. After logging in, the
button is pressed again: nothing that was refused is sent by itself. Logins are lost when the console is started again. "Everywhere" is every console that uses the
same file, and a request that was begun before and is sent to its end after that is not carried out.

**What is kept.** `~/.config/convomill-web/login.json` of that account (`DP_WEB_LOGIN` names another file), readable by its owner only: a salted scrypt hash of each
password, never the password. A file that others may write, or that makes no sense, lets nobody in until a new password is set. A login is a random number in a
cookie that scripts can't read and other web sites can't use; the service keeps only its hash, in memory.

**Guessing.** After 5 wrong tries an address waits 2 s, 4 s, ... up to a minute. All of the network together has 20 wrong tries, then one in 15 seconds: while somebody uses
them up, others who never logged in from their address can't log in either. Who is logged in notices nothing. In a browser on the machine's own computer neither
limit counts, only waits of 5 s at most: nobody on the network can lock that one out. A tunnel or a proxy on that computer is the network (one that passes on bytes only, like
`ssh -R`, makes one address of all who come through it), and so is everything when the console runs as root. `--set-password` helps in any case.

**What it does not protect from:**

- **Somebody who listens.** The console speaks plain HTTP. On a network, whoever can listen (an open or shared Wi-Fi, a computer that was broken into) can read the
  password when it is typed, or take over a login. Use HTTPS as below, and a password that is used nowhere else.
- **Somebody at the computer** with the account of the console, or with that of its administrator. Lock the screen, not only the page.
- **Other web services on the same computer.** A browser sends a computer's cookies to all its ports: another service there gets to see the login's.
- **Everybody can stop the machine**, by design, and somebody on the network who wants to can disturb it or keep the console busy. How far is limited: an address has 40
  connections at once and all together have 250, and who holds the most loses the quietest, so that a page opened now gets through to its E-stop (`connections.py`; the
  machine's own computer is counted apart). Whoever only looks has programs of the catalog worked out for a fifth of the time at the most. The console stands still while
  it does that, for some seconds with a long program; Stop and E-stop go out to LinuxCNC at once all the same.
- **LinuxCNC's other doors.** Its own network ports (NML, `linuxcncrsh`, a remote HALUI) know nothing of this login. Leave them closed.
- What a program does: whoever has the password can load and start anything. And it is not part of the safety chain: the E-stop that counts is the one that is wired.

So: leave the console on 127.0.0.1 unless it is needed elsewhere (`DP_WEB_HOST`), and then only in the shop's own network, never on the internet.

**HTTPS in front**, on the same computer. The console stays on 127.0.0.1, so that nobody can go round the proxy, and is told its name with `DP_WEB_HOSTS=mill.example`. Set
the password first. With [Caddy](https://caddyserver.com) this is all of its file (`tls internal` makes a certificate of your own, which each phone and
computer has to be told to trust once):

```
mill.example {
    tls internal
    reverse_proxy 127.0.0.1:8090
}
```

With nginx, inside a `server` that has its certificate:

```
client_max_body_size 200m;                          # STEP files
location / {
    proxy_pass http://127.0.0.1:8090;
    proxy_http_version 1.1;
    proxy_buffering off;                            # the stream of states
    proxy_read_timeout 1h;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-For $remote_addr;  # wrong tries are counted by it
    proxy_set_header X-Forwarded-Proto https;       # the cookie is then for HTTPS only
}
```

**For who adds a route:** `login.py` sees every request before `do_GET` and `do_POST` do. What is not on its lists (`OPEN`, `LOOKS`, `STOPS`) takes the password, so nothing has to be
done for a route that moves or changes something. A GET that people who only look should see goes on `LOOKS`, one that they should not on `KEPT`; `test_login.py` reads the routes from the source and
fails when a new GET is on neither. On the page, `page/login.js` sees a refusal go by and opens the login; the caller gets `{"ok": false, "message"}` as from any other refusal.

## The assistant

It makes parts from words and pictures and changes them. Which one does it is chosen in the menu under the box:

| | needs | costs |
|---|---|---|
| Gemini | a key: `GEMINI_API_KEY`, or typed in on the page | by its account |
| Claude, through Claude Code (`claude_client.py`) | Claude Code, signed in on this computer. For the owner of that login only | counts against that plan |
| Claude, with your own key (`claude_key.py`) | a key from platform.claude.com, typed in on the page or in `ANTHROPIC_API_KEY` | each request, from the credit there |
| none of them | nothing | simple commands only |

All of them get the same instructions and the same tools, and none can move the machine.

**Keys and cost** is the last line of the menu. A key goes into a field there; after that the page shows only that there is one and its last four characters.
Where the page may not take it (no password is set and the browser runs on another computer, or in Windows with the console in WSL), the console's own
computer takes it unseen: `python3 server/assistant/ai_keys.py`. *Try it* sends one tiny request and says that it works, or what is wrong: a wrong key, no credit, no network. The Claude key lies in `claude_api_key` beside the
login file, the Gemini key in the voice assistant's folder; both are readable by the service's account only. A key from the environment comes first and is not changed
from the page. Only who has logged in can put one in or take it out; without a password, only somebody at the computer the console runs on. (On a simulator without a
password whoever reaches the page can use the assistant, and so spend: set one.) No key is in a log, a chat, a program or an error (`ai_keys.py`, `hide()`), and a request with a key in its text
is not sent. Over plain HTTP the key can be read on its way, like the password: type it at the mill's own screen, or put HTTPS in front (The login).

**Which Claude:** the strong one (Opus 5.6) or the cheaper one (Sonnet 5.6, half the price). Both work at medium effort. The strong one is only there for accounts whose data the maker keeps for 30 days, which is
the ordinary setting. A request that a model declines goes on to another one by itself; when that declines too, the page says so.

**What it costs** is worked out from the tokens that each answer says it used, by the price table in `ai_costs.py` (its date is on top; change both when prices change), and added up for the part, the day and
the month in `ai_spent.json` beside the login file. A question back, without a part, goes to the part that its chat makes next. An answer that was stopped counts with what was known by then,
so the bill on platform.claude.com can be a little higher: that one counts. With a limit for the month the page asks before each request once the month has come to it; a part that was begun is finished.

What a part will cost, **worked out from the length of today's instructions, not measured** (`run_examples.py --reckon`): the 34,000 characters of tools, instructions and tool table are kept by the service of Claude for an
hour, so the first part in an hour costs more.

| | the first in an hour | the next ones | with a picture |
|---|---|---|---|
| Opus 5.6 | $0.11 to $0.32 | $0.04 to $0.21 | $0.05 to $0.24 |
| Sonnet 5.6 | $0.06 to $0.16 | $0.02 to $0.11 | $0.02 to $0.12 |

How good each of them is at it is measured by `examples/ask-the-assistant/run_examples.py`: it gives an assistant the page's examples, whose right answer is known, and says how many came out right, with the seconds and dollars of each.

    bash linuxcnc/get-linuxcnc/lcnc-env.sh python3 examples/ask-the-assistant/run_examples.py --ai claude_key --model strong --n 20 --most 3

With a key this has not been done yet. Without one, `pretend_claude.py` stands in for the service of Claude (start the console with `ANTHROPIC_BASE_URL=http://127.0.0.1:8099`); it says nothing about how good Claude is.

**Talk.** With a Gemini key the mill's own microphone listens, and what is said stands in the box word by word (`server/assistant/dictation.py`, Gemini's live transcription; `page/assistant/next_live.js`). *Done talking*, Enter or *Make* sends it like typed words
to whichever assistant is chosen; *Cancel* takes it out again. Nothing of the sound is kept. Without the live link the recording is written down as a whole, a few seconds later. After three minutes it ends by itself.
Without one, the browser writes down what is said, into the box, to be read before *Make* (`page/assistant/next_talk.js`). Most browsers
send the sound to their maker for that, which the page says before the first time; one that can do it on the computer itself is asked to. It works in Chrome, Edge and Safari, over the network only with HTTPS. Firefox can't, and the Chromium of
most Linux systems, which the mill's own screen runs on, has no such service.

**While it is at work** the page shows how much it has thought, what it thought (a summary; Claude gives it when it has thought to the end) and what it has put into the part so far: the block, each hole, pocket or named size as soon as its last number is written (`server/assistant/live_words.py`), then its
answer. The page asks for it six times a second, and only then: `/api/ai?live=1`. It is not in the state that everybody gets, as chats are only for who may run the machine. Afterwards the thoughts are under *What it thought*. *Stop* puts what was asked back into the box.

## Layout: VIEW, G-CODE and the divider (`/current.html`)

- **VIEW** puts the 3D view across the whole screen, with the status, readout and keys below it.
- **G-CODE** is AUTO with the G-code in place of the events. The line being run is green and stays in
  the middle; hovering a line shows its moves.
- **The divider** between the two sides drags (`classic/older-page/split.js`). It catches at the normal size, and a
  double-click goes back to it. AUTO and G-CODE share one position, JOG has its own and the other
  pages share a third, each kept in that browser.
- The view fits the part again when its size changes, until you zoom, pan or turn it.

## PROG 1 page: the program as events (`/current.html`)

The ConvoMill program as events, edited through a draft:

- The list shows N number, event code and name, and its words. A **REPEAT (6)** or
  **SUBROUTINE (7)** gets a coloured bracket over the events it covers, ending in a dot on the
  calling event; selecting either end brightens that bracket. A red dot marks an event the
  control would reject as incomplete.
- Picking an event loads it into the form: its event type (a button opens all 17), then every
  word with its description and default (no scrolling except the 25-word EXT CYCLE).
  Typing changes only the draft (**NOT APPLIED**, amber); you can't move to another event until
  you **APPLY** (Enter) or **REVERT** (Esc). Required words are flagged before you apply.
- **Typing the codes:** the **CODE** line holds the whole event as text and stays in step with
  the form, both ways. It reads `3 X2 Y1.5 Z-.1 R.25 F12`, `3X2Y1.5`, `<3>...` or the control's
  own listing form `N5(3)X2.Y1.5Z-0.1$`; letter event codes need a space or brackets (`C X0 Y0`),
  otherwise the letter is a word (`C1` = cutter comp). With nothing focused, typing starts a new
  event after the selected one; Enter applies it and opens the next one, so a whole program can
  be keyed in from memory. F2 edits the selected event's code, Insert starts a new event,
  ↑/↓ move, Esc drops. A word the event doesn't have is named with the event's word list.
- Validation problems (e.g. "Frame Mill 1st reference plane W is missing") are attached to
  their event: red dot in the list, message under the form.
- **+ NEW EVENT AFTER**, **DELETE** (tap twice), move **▲ ▼**, **RENUMBER** (repeat and
  subroutine references follow), **UNDO** (25 steps), program name, **NEW** (tap twice, undoable),
  **SAVE** to the catalog (asks before overwriting).
- Each applied change is validated and loaded into LinuxCNC when the machine is idle; if it is
  running, the change waits and loads as soon as it is idle (and CYCLE START loads it first).
  The selected (or running) event's moves are drawn amber and thick in the preview.
- The keypad and the assistant change the same program, so their edits show up live.

## PROG 2 page: the program as text

The new interface has the same editor (`prog2.js`) in its Code panel: G-code, **Edit**, and **Done** to go back to the steps.

The same program as plain text, for keying it in like a text editor:

- One line per event. Type it as on the control, `3 X2 Y1.5 Z-.1 W.1 R.25 F12` (lower case is
  fine), and press **Enter**: the line is tidied to the listing form, `N11(3)X2Y1.5Z-.1W.1R.25F12$`,
  with an N number between its neighbours (the next whole number, or a decimal when there is no
  room), and a new line starts. Enter in the middle of a line splits it. The full form, EIA lines,
  the `(NAME)` line and `END` are kept as typed.
- The right side explains the cursor's line: the event, each word with its meaning and value,
  words still **needed**, and the program check's messages for that line. Tapping a word selects
  its value (or adds the letter); on an empty line the events and every extended cycle (by group) are buttons.
- The text is checked as you type (line numbers turn red or amber) and drawn in the preview,
  without the lines that have errors. There is no apply step: a line goes into the program (the
  one PROG 1 edits) on **Enter**, or when the cursor leaves it (another line tapped, the arrow
  keys, a line number tapped, another page), as long as the text checks out. Until then the bar
  shows **NOT IN PROGRAM YET**. A new or changed line with an error stays out, marked red, until
  it is fixed; errors the program already had don't hold up other edits. Ctrl+S puts it in now
  and says why when it can't.
- **UNDO** first takes back text that is not in the program yet, then the program's last change
  (one per line that went in). **RENUMBER** and **SAVE** put the text in first. While a program
  runs, a change waits and loads when the machine is idle, as PROG 1's do.
- Leaving the page with a line that has an error asks once (tap again to leave it out).
- The line numbers on the left also scroll the text (drag) and jump to a line (tap): on a touch
  screen that arrives as a mouse, a drag in the text itself selects.

## PART page (the finished part, and COMPARE)

The finished part as a [build123d](https://build123d.readthedocs.io) script (Python), typed or pasted.
RUN (Ctrl+Enter) makes it and the 3D view draws it; an error names its line. SAVE (Ctrl+S) keeps the
script with the program, in `NAME.cad.json`. INSERT puts in common features to edit.

**COMPARE** (on the page and under the 3D view) colours the cut stock by how it differs from the part:
red is cut too deep, blue is left on, dark grey is stock outside the part. The note beside it gives the
largest of each; hover it for the place. It follows a simulation as it cuts. It looks from above, so it
does not see undercuts (the new page says "Of its T-slots it shows the mouths only", and its card checks them in another way: Is it right under the ledge?) or the underside, and the figures count a wall right to about 1/1000 of the
stock's length. The colours are finer. It needs SOLID HD.

`from mill import *` adds what a shape can't say (`planner/python/mill.py`):

| | |
|---|---|
| `units("inch")` | the script's numbers; goes at the top. Without it they are build123d's mm |
| `part = look_at("front", part, (4, 3, 1))` | turns the part so that this side of its block (x, y, z; its top at Z0) is up, to work on it as on the top: X to the right and Y up as one looks at it, from its lower left corner, or its middle with `middle=True`. `tapped_hole()`, `reamed_hole()`, `engrave()` and the like need no `face` then. `look_at("top", ...)` turns it back |
| `tapped_hole("1/4-20", at=[(1, 1)], depth=0.5, method="thread_mill")` | the tap drill's hole, to subtract. UNC/UNF, #sizes, M and NPT; no `depth` goes through; `method` is thread_mill, machine_tap, hand_tap or left out. The script fails if the hole isn't in the part. COMPARE allows cutting to the thread's outside, and a drill's point below it |
| `reamed_hole(0.2505, at=[(1, 1)], depth=0.5)` | a hole with a fit, for a dowel or a pin, to subtract: drilled under size, then reamed. The size is the reamer's: 0.2495 holds a 1/4 dowel, in 0.2505 it slides; a metric H7 reamer goes by its name, 6. No `depth` goes through; a blind one is drilled a little deeper (`drill_depth`), for the reamer's lead |
| `thread_holes("1/4-20", 0.201)`, `ream_holes(0.25)` | the same for every hole of this size that the part has already, as in a STEP file; where, how deep and from which side is taken from the part |
| `need(bore < hub, "too big for this hub", "bore")` | what has to be so before anything is built; else the page says it at the field of the size called `bore`, and nothing is made |
| `hold_size("hole", 0.5, "H7")`, `tolerance(0.005)` | what a size may be off, and what all others may: see [Sizes that must be right](#sizes-that-must-be-right). The first is `"hole"`, `"pocket"`, `"slot"`, `"boss"` or `"outside"`, then the size as it is drawn (all of that size are meant), then `fit("H7")` or just `"H7"`, `tol(0.001)` or just `0.001` for either way, or `tol(0, 0.001)` from the first to the second. Fits: H, G, F and JS for holes, h, g, f and js for what goes into them, 5 to 11, up to 250 mm (ISO 286) |
| `break_edges(0.01)` | a small 45° chamfer on every sharp edge that a setup sees round what lies flat on top (the part, its pockets and holes), as the last cut (`part_edges.js`). The part stays as drawn, and COMPARE lets the edges be that much lower. Edges stay sharp, and the cut's note says so, beside what is left out or can't be cut, where the cutter has no room beside a wall, and on walls too thin to keep something flat between two chamfers |
| `engrave("PN 1042", at=(2, 1), height=0.125, depth=0.005)` | letters of single lines cut into a flat face; nothing is subtracted, the shape stays as it is. Without `at` it goes where the highest flat face has room, with smaller letters if need be. `at` is the text's middle, with `align="left"` or `"right"` the middle of that end; `angle`; `z=-0.25` on a face that is lower than the top; `face="-Z"` on another side. A number will do for the text (`engrave(serial)`) |
| `engrave_lines([[(0, 0), (0, 0.2)], ...], at=(1, 1), depth=0.005)` | lines cut into a flat face: a scale, an arrow, a logo. Each is a list of points, or arcs `(centre x, centre y, radius, from, to)` in degrees. `wide` is the widest a line may get |
| `carve(Text("A8", 0.5), at=(2, 1), depth=0.1)` | shapes carved into a flat face with a V tool: a sketch, a face or a list of them, as drawn on the XY plane. `depth` is the deepest it may get (0.125 in, 3 mm); `leave=` shapes in them that stay; those that lie over one another are carved as one; `at`, `angle`, `z` and `face` as for `engrave()`. The part stays as it is |
| `carve_text("ALOHA", at=(2, 1), height=0.5, depth=0.06, font="Serif")` | a text in the letters of a font, carved the same way: "Sans", "Serif", or `own_font({...})`, which the page writes. `text_pocket(...)` gives them as pockets to subtract: see Letters of a font |
| `setup("top", face="+Z", origin="model")` | a clamping: the face that is up, and the program's zero: `"model"` (the script's own), `"corner"` (left front, top), `"center"` or a point. `"-Z"` turns the part over front to back. With several, the page asks which one this program cuts |
| `vise(jaws="Y", grip=0.25)`, `clamp(at=(x, y, z), size=(1, 1.5, 0.75), moved=False)` | what holds the setup above it. A clamp is a box of this size (x, y, z) that stands with its middle on the point `at`: see With clamps. `moved=True`: from halfway on |
| `part = soft_jaws(part, "-Z", deep=6)` | aluminum jaws with the part's own shape in them, for the side that is up in a later setup: see Soft jaws |
| `show(it)` | the part, when it isn't in a variable called `part` |

### PROGRAM: facing, pockets, holes, threads, chamfers, curved faces and the outline

Under the part's facts the page lists what makes its top, pockets, round holes, declared threads, chamfers, curved faces and outside
from the side that is up, each with a tool, speed and feed to change, and **MAKE PROGRAM** writes the program, puts it in
the catalog with the part and its stock block, loads it and shows COMPARE. Two kinds:

- **G-CODE**: moves of its own (`.ngc`). Pockets are ramped into and cleared from the inside out, always climb
  milling, with exact arcs. Bores spiral down and outwards with arcs, F follows the cutter's
  edge, inner bores start from the floor of the counterbore, holes are visited in a short order.
- **CONVERSATIONAL**: the control's events (`.dp`), to read and edit on PROG 1 and PROG 2. A plain upright
  rectangle or slot is a FRAME MILL pocket (it plunges in the middle: the end mill must cut to its centre),
  other shapes are LINEAR and ARC MILL moves. Thread milling
  uses X14/X19, which only this console has.

| Cut | Made with |
|---|---|
| facing: stock that stands over the part, first of all | a face mill (`face mill` or `fly cutter` in its comment): the smallest that takes all of it in one pass, up to 3 in, and where none does the one that is done soonest (a big one turns slowly, where the spindle has little strength); else the biggest end mill: down one side and back along the other where that covers it, else round and round from the outside in, always climb milling; in more than one pass the last takes 0.01 in. All of the block is faced, or only round the part as far as the other cuts reach when the block is much bigger (an end mill then ramps in; a face mill can't and takes all of it) |
| pocket (ROUND POCKET when it is one; its name has the size that is cut here, not that of the room behind it): a flat floor with walls round it, islands, other pockets in it, open sides; a window right through | an end mill clears it and leaves 0.01 in, one or two smaller ones take what it leaves in corners and narrow places (CORNERS OF ...), then the biggest that goes into its corners cuts the last of the corners and the walls to size. Which ones: see **Which cutter** below |
| outline: all round the part, last | an end mill, from outside in: stock up to 1.5 × its diameter bigger is all cut away, out of a bigger block a slot is cut round the part; smaller ones for the corners, as in a pocket; then the biggest that goes into its inside corners finishes it, no wider than the slot (1.4 × the diameter of the one that cut it). Where that one is thin, as for a clamp's slit or a tight inside corner, a thicker one finishes all that it gets to first, if that is sooner, and the thin one goes only where that one could not, with 0.04 in of overlap and in and out along a quarter circle (FINISH THE OUTLINE ..., ONLY NARROW PLACES; `ended()` in `part_cam.js`). Of a slit hardly wider than the cutter only the first way is a full slot. A bore that such a slit opens is not gone round again where this program has bored it. Sides where the stock is to size already are not touched. Into a bay that is narrower at its mouth than further in it goes down a ramp |
| hole of a drill's size | that drill (±0.0025 in), pecked past 3 diameters, 0.03 in out of the bottom; where a wider hole from the other side meets it with a drill's point, as far as that one is wide, so that no thin ring stays (`flare` in `part_holes.js`). It starts where the metal begins: a room that an earlier holding made over it is gone through quickly, and gets no spot (`emptyUnder()` in `part_sides.js`) |
| hole with a fit: declared with `reamed_hole()`, or drawn to a reamer's size (± 0.0003 in, or within what H7 allows over a metric one) that is no drill's (0.2495, 0.2505, 6.012 mm; 0.188 is taken for 3/16) | a drill 0.01 to 0.015 in under it (metric: 0.2 mm; on a floor an end mill), then the reamer (`reamer` in its comment) at half a drill's speed and twice its feed a turn. In and out at feed, the spindle turning on; through by its lead, else stopping 0.01 in over the drill's point: what is under that keeps the first size, and it says so |
| other hole, counterbore, flat floor | an end mill that fits; of the hole's own size only over a drilled hole. A flat floor further down than 8 times any end mill that fits is drilled, with the drill's point on it; without that drill it is said from 12 times on, and from 18 on the hole is not made |
| flat step over a drilled hole, for a screw's head | a counterbore cutter of its size (at most 0.005 in smaller or 0.002 bigger), when that is done sooner than with an end mill, tool changes included. The screw in its comment (`1/4 socket head screw counterbore`, `M6 ...`) says how thick its pilot is: the hole must be drilled before, 0.003 to 0.045 in wider than the screw and deeper than half the cutter's diameter, the length its pilot is taken to have. Down at feed, 0.3 s at the bottom; it travels its own diameter higher than the others. **Its length is measured to the cutting edges, not to the pilot**: the program says so |
| countersink | a chamfer tool of its angle. Through a hole its point may go as far out of the bottom as the drill did |
| chamfer: a flat slant along an edge, up to 0.5 in wide, at the top or lower down, round corners and bores too wide for a countersink | a chamfer tool or a spot drill of its angle (45°: `[CHAMFER 90]`), run along the edge with its tip up to 0.06 in below it; wide ones in several passes. Inside ones before the outline is cut, those on the outside after it. Its cone is held against the part's outlines every 0.005 in of height where a wall's top slants, as where a V goes through a counterbore |
| V groove: two slopes that look at each other, straight, at any angle in X and Y, 0.01 in deep or more; sharp at the bottom, with a flat there, or over a slot as in a V block | a chamfer mill, an engraving cutter or a spot drill of its angle: down the middle in steps, the last one light, or along both sides. An end mill clears wide ones in stairs before (CLEAR V GROOVE). See **V grooves** below |
| the fillet where a pocket's walls meet its floor | a corner-radius end mill (`[BULL R0.06]`) with that radius (within 0.002 in), once round the wall after both are cut to size: when it gets into the pocket's corners, the fillet is the same all the way round, and it is done sooner than with a ball. Its path is held against the part before it is written; with any doubt, in open or round pockets and round low pads the ball makes it |
| a rounded edge along the top of an outside, a pocket, a boss or a hole, level, a true quarter of a circle | a corner rounding cutter of that radius (within 0.002 in), when that is done sooner than with a ball: see [Cutters that give a shape](#cutters-that-give-a-shape) |
| curved faces: rounded edges, fillets, round-bottomed grooves, domes, slopes of any width, freeform; chamfers when there is no tool of their angle | a ball end mill (`[BALL]` in its comment): the biggest up to 1/2 in that gets everywhere, else the one that leaves least; where only the inside corners need a small one, bigger balls go over the faces first and it cuts the corners alone. At the foot of a slope or a dome a corner-radius end mill (`[BULL R0.03]`, CORNER-RADIUS MILL) takes the place of the small balls where that is done sooner: see [Curved faces: where the minutes go](#curved-faces-where-the-minutes-go). Passes along the heights where a face has one slope all along each (round an edge, along a groove or slope, round a dome), along a slanting fillet, else straight lines to and fro and once more across what is steep; so close together that the ridges stay under 0.0007 in (or as chosen: `finish`). What stands far over them an end mill clears in steps first (CLEAR OVER THE CURVES); what it leaves deep comes off in layers. Outside ones after the outline None is so thin that it has to reach 18 times its diameter down beside a wall or more, where it breaks (`sturdy()` in `part_cam.js`): a stouter one goes there if it gets to most of the face, and the cut's note says what radius stays in the corners; that radius is no reason to refuse the program. From 12 times on one is used with a warning, in steps that it stands. Where no stouter one gets to it the face is not made, and the reason says how many times its diameter it would have to reach. What stands far under such a face beside a wall is left alone only where a later cut takes it |
| thread | a tap (floating holder; feed = pitch × speed, overrides off), else a thread mill; over 1/2 in or 12 mm the thread mill first, as it is where the shop says that threads are milled; `method` decides when given. The hole for a tap is drilled deeper than its tip goes, on into the block under the part or into what a later side takes away; where the block is too thin for that, right through it. A pipe tap (NPT) goes as deep as its size asks for (0.473 for 1/8, 0.687 for 1/4), however thick the part is |
| slot that is wider under its mouth: a T-slot, a dovetail slot (45° or 60°), a groove in an upright wall | after its mouth is cut, a T-slot cutter, a dovetail cutter or a key seat cutter that comes in from beside the block: see T-slots, dovetails and grooves below |
| shapes to carve: declared with `carve()`, or chosen for a shape of a drawing | a V tool along the middle of each shape, after an end mill has cleared the flat floors in wide ones: see V-carving below |
| engraving: declared letters and lines | an engraving tool (`engraving` in its comment), a small chamfer mill, a spot drill or a small ball end mill, once along each line: see below |

- **Tools are chosen by their comment, never by diameter alone:** `3/8 end mill`, `[DRILL 118] #7`,
  `1/4-20 tap`, `single-point thread mill`, `spot drill`, `1/4 reamer`, `1/4 socket head screw counterbore`, `1/8 engraving cutter 60 deg`. A tool with no such word can still be picked by hand, and
  when one like that would fit where nothing else does, the message says which.
- **Every declared thread and reamed hole is made or there is no program**; those drilled from another side are named with it, and are
  in that side's program; `method="hand_tap"` drills it and says so in
  the program. Other cuts can be skipped.
- **Stock** is the saved WORKPIECE when the part fits in it, else the part's own box. Feeds start 0.1 in
  above it and tools travel above it and above the declared clamps; every cutter keeps 0.1 in from clamps. A
  pocket that would run out over a vise jaw is refused; nothing else checks the vise.
- **How deep the outline goes:** in a declared vise to 0.03 in over the jaws (`grip` counts from the bottom of the block, where that goes further down than the part). What stays is cut from the other
  side, in a second `setup()` with the opposite face up; the WORKPIECE is turned over with the part. Without a
  vise it goes 0.02 in out of the bottom, and out of a big block **TABS** (0.25 wide, 0.06 high, one a side or
  every 5 in, on a small part on two sides only) hold the part. Where the block is 0.57 in or more bigger all round only cutters are taken that leave such a rim, though a wider one may be quicker (the search for fewer tools keeps to that, too: `lessMade()` in `part_fewer.js`).
  Otherwise nothing holds it at the end, and the page says so, with the block that would leave a rim. On the page (`makeNeeded()`) such a part is held twice instead, when the vise holds it both ways: what the
  jaws have in the first holding is cut away in the second (`twice()` in `part_whole.js`), but not where they would get hold of a high part by a boss of 1/8 in only (`barely()`). The same goes for a ring in a rim too narrow for clamps, where only a thin cutter fits, when the vise is done sooner,
  10 minutes for the turn counted in (or what *Clamping it again* says under This shop) (a plate of 6.9 x 4 x 0.6 in, the block 1/4 in bigger all round: 114 minutes with a ring by a 7/64 cutter, 12 in the vise). Where only the ring is left, its warning says how many minutes a bigger block saves.
  *Cut free by a ring* (`planner/holding/part_free.js`): a part that no vise holds (no two flat sides for the jaws, a thin plate, wider than the vise, or somebody chose clamps) and that is cut
  from one side alone. Then only a ring is cut round it, 1.2 of its cutter wide, as the last cut of all: holes, pockets, letters and the chamfers of its outside edge come before it
  (those as a V in full metal), and the metal outside of it stays for the clamps. The ring goes down in layers, the wall is cut to size while the metal under it still holds, and the last
  layer goes at half the feed, down ramps, and slower still beside the tabs and over them. What the ring would cut off in a bay with a narrow mouth is cut away
  first, while the metal under it still holds it. Fast the cutter only goes down where the ways before have cut all of the metal under it (`cutBy()` keeps those); anywhere else it goes
  down a ramp at the feed. `cutFree` of `makeProgram()`,
  kept with the part: `{hold: 'tabs' | 'skin' | 'through', count, high, thick}`; on the page "Cut free at the end", under how it is held (`page/part/next_free.js`). A new drawing of such a part gets
  clamps and a block with room for them (2 x 1.24 in more with a 1/2 in cutter). In a block that is too small for that all of the metal round it goes, as before, and that is said. Rounded edges
  and grooves that need the open space beside the part come before the ring's last layer: then it is two cuts, RING ROUND IT down to there and CUT IT FREE last of all. Parts in a vise, plates with several parts and parts whose
  clamps are moved halfway are cut as before (`test_part_free.mjs`, `test_next_free.mjs`).
  Where the way round the part begins over a tab, the cutter goes down to the tab's top there, at the feed for going down: when the finishing cut comes, only the tabs
  and the short slopes beside them stand (`test_part_tabs.mjs` cuts small round parts and round ends out of big blocks in a map of heights).
- Every pocket and outline path is followed once more against the part's walls before it is written, and apart from that
  against the part's height all round under the cutter; one that touches is an error, not a program. Then the whole plan
  is cut in a map of heights (`part_check.js`) and held against the part: **metal that stays is named with its place**,
  in red. Sharp inside corners keep the cutter's radius: what only a smaller or sharper cutter could get at is told apart from what was left.
- A wall that runs into a fillet or slope at its foot is cut down to where that begins as a pocket of its own, then the flat
  floor, then the ball, or a corner-radius end mill, makes the fillet and cleans the floor's corners. Curved faces are measured on the model's triangles
  (0.0002 in from the true face, however big its round is: `_as_true()` in `mill.py`); the ball's path is let down on them exactly and may touch, but not go more than 0.0008 in into them.
  So a rounded edge along a bowed wall is as smooth as the wall. `for-developers/check_rounds.mjs STATIC PROGRAM ...` looks for notches along such edges in a finished program, from its text alone (over 0.0005 in).
  Where the ball would leave a step of 0.002 in or more in such an edge because it may go no lower beside the jaws, a ball a little smaller does all of the edge in its stead, when it is hardly later done (`insteadOf()`).
- A slot, groove or hole needs no smaller cutter than its own width: one just as wide goes along the middle, and a hole
  hardly wider than its end mill is plunged and then gone round. With a choice, a cutter with room for a finishing cut is taken.
- **V grooves** (`part_vee.js`) are named by their width at the top and the angle between their sides, `V GROOVE 0.400 × 90°`. The cutter's angle must be the groove's to within 0.0015 in over its depth;
  countersinks and center drills are not taken: they don't cut sideways to their point. No step is deeper than half of the cutter's diameter × the material's depth of cut (0.125 in with a 1/2 in cutter in aluminum, half of that in steel). A flat
  at the cutter's end (`[CHAMFER 90 T0.03]`) stays in a sharp bottom, and the cut's note says how wide. A flat bottom under 0.12 in wide is made by the pointed cutter as well, in lines 0.003 in apart; a wider one is a pocket's floor.
  - *Closed ends*: a pointed cutter leaves half a cone there. When the part is drawn so, that is all; else a ball end mill cuts what is left (ENDS OF V GROOVE), and without one it is said.
  - *Without a cutter of its angle*, or with two slopes that are not alike, a ball end mill makes the slopes as any curved face, and the note says how much its radius leaves in the bottom.
  - *Over a slot* it is a V groove when each slope is wider than the slot; two narrower ones are its chamfers. When it is open at both ends of the block it is cut before the slot, which is hardly deep then.
- **Which cutter** (`part_rough.js`) clears a pocket, or goes round the part, and whether others come between it and the walls' own: the
  ones that are done first, tool changes counted in (what **A tool change** says under This shop: 2 minutes by hand until somebody sets it; `machine: {change}` in `makeProgram`). What each leaves in the corners is estimated on a coarse map; the
  likeliest few, and the biggest with room to turn, are then really worked out with all that follows. A stout one (a quarter of the depth
  thick) comes before thin ones, the tool picked by hand before all. The spindle's power counts for the metal a pass really takes.
- **The machine's own speed** counts (`machine_time.js`): no feed over 95 % of its rapid, and ways are compared by the time they take on it: speeding up and
  slowing down at every stop, no faster round an arc than its acceleration holds (0.05 in radius: 42 in a minute at 10 in/s²), nearly a stop at a sharp
  corner. From the INI's `[TRAJ] MAX_LINEAR_VELOCITY` and `MAX_LINEAR_ACCELERATION` (`machine: {rapid, accel}` in `makeProgram`), else 100 in a minute and 10 in/s².
- **Fewer tools** (`part_fewer.js`): when the program is planned, each tool that has little to do is tried without: another one of the program does its cuts,
  or a middle size for several of them. It stays that way when the whole is done sooner, tool changes counted in, and nothing is left on that was cut before.
  What was picked by hand is not touched; `few: false` in `makeProgram` leaves the first plan as it is.
  Which tools go is told by one number, `totalOf()`: minutes of cutting and of changes together. How long it looks is counted in work, not in seconds (below).
- **Tries that can't win are not planned** (`part_doomed.js`): two thirds of them used to be like that. Known before: a wider cutter whose corners would come out rounder than allowed, one that left more there already or a wider one than that,
  the same swap as before, a cutter so much smaller that no change saved makes up for it. And once more halfway through a planning: when the pockets and the outline alone have lost it, the curved faces, most of the work, are left out. What is in doubt is planned.
- **The same part gives the same program**, to the letter, with the same options: on a slow or a busy computer as on a quick one, in the page's worker as in node, today
  and tomorrow. So nothing in the planner looks at a clock or at chance. Where it could go on looking for something better for ever it counts what it does
  (`part_effort.js`: squares, triangles and pieces its loops look at) and stops at a count: `SEARCH` in `part_make.js`, about what a good desktop computer does in 12 seconds (18 at most, and nothing after a planning that took it half a minute).
  On a slower one that takes longer, and the answer is the same. Each program is planned with nothing kept from the one before it (`freshPart()`); while one is planned, what an earlier
  try has worked out is used again where all it depends on is the same (`part_shelf.js`, `kept()` in `part_pockets.js`), which gives what working it out again gives: `twin` in `makeProgram`'s options does
  both and hands over both texts. Of two tools that do as well the lower number is taken. `test_part_same.mjs` holds programs made with clocks that run 100 times too slow, too quick or jump
  against each other, in one process, in a new one and through the worker. (Reading a drawing has a time limit all the same; it ends in a message, never in another program.)
  A length under which something is kept goes through `exact()` first, and what is kept is worked out with that very number: the same sum added up another way ends in another bit, and a bit
  can decide whether a ring goes round once more. Node 24.22.3 itself can mix up numbers while it compiles a loop that runs (`reachOf()` in `part_rough.js`, `make_program.mjs`).
- **Parts that take long**: how far a place is from an outline (`nearIndex` in `part_offset.js`), where a ball stops (`drop.from`, `drop.over` in `part_surface.js`) and
  where the part stands (`raster` in `part_pockets.js`) are asked millions of times, so each has a quick way that says exactly the same as the plain one
  (`test_part_quicker.mjs`). A part all of free-form faces, a turbine wheel for one, with more than 12000 pieces of walls round its pockets (`VAST` in `part_cam.js`)
  is planned in a simpler way, so that it ends: one cutter clears each pocket, in rings, with no comparison of others and no light cuts there.
- **Speeds of your own**: a speed or feed typed at a cut belongs to that tool in that material (`by: 'T7 aluminum'`), so another tool there starts with its own values.
  **Always for T7 in aluminum, clearing** keeps it for all programs to come (`machine: {mine: {'7 aluminum clear': [1, 1.2, 0.5]}}`: so many times the planned speed and feed, for a cutter of that
  width; a cut that takes more at once is planned slower and stays slower. In the service's settings, the list is on Tools).
- **Threads** are tapped where there is a tap for them and the spindle can turn it (`tapSpeed()` in `part_materials.js`; else, and over 1/2 in, they are milled, when there is a cutter for that; a tap that is too much for the spindle is left to be tapped by hand), or milled: said under This shop for all programs to come (`machine: {taps: false}`), for one program or one thread in its list of cuts.
- **Coolant** is flood (M8), mist or air (M7), or none: said under This shop (`machine: {coolant: 'mist'}`). What has to be cut dry gets none, whatever is said there.
- **How hard it cuts**: under This shop, gently (a light or worn machine), as usual, or hard (a stout one, the part held well). Gently is about 0.6 of the usual push on the
  cutter: 0.7 as deep at a time with 0.85 of the bite; hard about 1.35: 1.2 as deep with 1.1 of the bite. Deep, light cuts take less or more from the side (`machine: {force}` in `makeProgram`).
- **Its screws have play** (This shop, on Tools; `machine: {against: true}`): an old table is pulled through that play when the cutter climbs. All milling then goes against
  the feed (conventional): facing, clearing in rings and lightly, corners, walls, the outline, bores, chamfers, fillets, T-slots, and the passes of a ball that are closed curves.
  Walls to size, too: a light last cut is as deep as the wall is high, and one jerk marks it. Not turned round: threads (a tooth's cut is thin, and a right-hand thread is milled
  upwards), V tools, engraving, and a ball's passes there and back. The control's own cycles for frames and circles are told to go the other way (C2 with D0 inside, D1 outside).
- **The time shown** is the machine's, too: the page's clock and the simulation go by its acceleration and rapid (`pathSeconds` in `machine_time.js`).
- **FAST, light and quick cuts** (`part_adaptive.js`, on unless switched off; `fast: false` in `makeProgram`): pockets, the way round the
  part, the corners a bigger cutter leaves and the clearing over curved faces are cut deep and thin where that is done sooner. The cutter goes as
  deep as its edges allow and takes the same thin slice from the side all the way, climb milling, never a full slot: it spirals down (or
  comes in from the air at an open side, at a feed, up to 0.75 diameters beyond the block: keep stops and clamps clear of that), widens that hole, goes round islands, through narrow places in short arcs and into the corners, and
  comes back over cleared floor, 0.01 in off it. How much:
  - *deep*: the length of the cutting edges, when its comment says it (`1.25 loc`, `flute length 1`), else 2.5 diameters and at most 1.5 diameters + 0.5 in; what
    is deeper is cut in several layers. **The page and the program say how long the edges have to be: check that before you start.**
  - *from the side*: up to 20 % of the diameter in aluminum, 18 % in brass, 25 % in plastic, 12 % in steel, 10 % in stainless, and the less the deeper: 15 % at 2.4
    diameters in aluminum. The cutter is pushed no harder than in the usual slot in aluminum, brass and plastic, 1.4 times as hard in steel and stainless; high-speed steel a fifth less.
  - *where it is no deeper than a slot may be* (half a diameter in aluminum, a quarter in steel) a thin slice would leave a carbide cutter nearly idle: there as wide as the next ring of a pocket would be (40 and 35 %), up to 0.75 of the load of a full slot, if more
    metal is gone in a minute like that.
  - *feed*: the usual bite of a tooth, more for the thinner chip, within the spindle's power, 90 in a minute and what the machine does. Where more metal comes than that
    (in a tight arc, a narrow place) the F words go down with it, where there is little they go up to half more. Carbide turns 1.2 times as fast in brass and stainless, 1.25 in steel.
  - Walls and floors keep what the finishing cuts take, and those are the same as ever. Where there is no room to spiral down, where a map of the place would be too fine,
    and with tabs in the last layer, the usual way does it. High-speed steel has to win by a fifth.
  - A conversational program has them too, as LINEAR and ARC MILL events, wherever its cuts are written move by move anyway: open pockets, any shape but a plain rectangle, corners, the clearing over curved faces. A plain upright pocket or
    frame, and what follows it, stays the control's own event, one that can be read and changed. As only some of its cuts can be made so, the program is planned without them as well, and the one that is done sooner is kept (`light` in
    `part_special.js`). Over 28 parts of the tests, tool changes at 2 minutes: 490.8 minutes before, 461.2 now, 450.8 as G-code; five narrow slots right through (`part_fins.json`) 30.5, 11.4 and 11.4. What is left between the two
    are those plain pockets and holes, for which the control's own cycles are taken.
- Speeds are starting values for HSS tools, held under MAX RPM (from the INI's `[SPINDLE_0]
  MAX_FORWARD_VELOCITY`, or *Top speed* under This shop on the new interface, else 3750). How deep a tool can go: see
  [How far the tools reach](#how-far-the-tools-reach).
- With several setups, a hole open on both sides is made in the first one that reaches it, a chamfer in the first that sees it
  from above. The first setup faces its side and the one from the other side faces that.
- **A first side that leaves metal on** (`part_piece.js`): the new page looks at whether the other side is good for it: what
  is open from below, for the smallest cutter there is, and the work on the part's underside. Metal that stands on the part
  can't be reached from there. The second side is then planned for the piece as it was cut (`piece` of `makeProgram`): holes,
  windows and the way round the part that the first side did not cut are cut here, no chamfer runs through metal that still
  stands, and rounded sides are gone over below their widest place. Its check looks at the first side again, less what the
  second has taken off: what neither cuts is left on.
- **Set Z by the part's top**, not the block's: with stock to face off, the page gives the Z of the block's top.
  FACE can be skipped; then all cuts start from the block's top.
- Without a ball end mill in the tool table curved faces are an error until they are skipped.

**All the sides** (`part_sides.js`, `next_sides.js`): a cross hole, a slot in the front, a thread in the end. Under the part's card,
**Sides** lists what the part needs beside its top, in the order it is cut: open the program of a side, make one that is missing, or
**Make all of them**, one after the other. Their names end in `_B` (the opposite side), `_F` front, `_K` back, `_L` left, `_R` right.
- *Which ones* (`sidesNeeded()`): the part's skin is looked at in many places from all six sides. What the sides that are done don't see
  is given to the side that gets to most of it, until nothing is left. A cutter counts as getting there down to five times the width of
  the place and 2 in, a drill however deep; what is only seen from further away is taken when no other side is nearer. A hole right through
  is made from one side. A thread or a fit that goes in part of the way is made from its own side. The opposite side comes first (what stands
  under the part, round it or in it), so that the others start from the part's own size. A T-slot, a dovetail or a groove in a wall is cut from the side its mouth is on
  (`part_undercut.js`). What no side gets to, such as a hole at an angle or another undercut, is said; so is a part that lies aslant in its drawing (`asDrawn()`; one out of a STEP file is laid flat by `step()` itself, `flat=False` leaves it as drawn), and a part that is no work for a mill, as a good deal of it lies where no cutter gets (`hiddenWords()`): that one gets no program unless what can be made is asked for.
- *Its script* has a `setup()` more for each side, those of the sides made before it first. The first program's script stays the
  beginning of all of them: when it changes, or a program whose cuts a side counts on, that side is **made for the part as it was**.
- *Its plan* (`workFor()`): the metal that none of the setups before it sees from above is this one's work: a pocket of the top that is open at the
  front is not cut again, nor called uncut. How high the metal still is comes from the moves of the programs before it (`cutHeights()`); when
  one of them can't be read, everything starts from the top of the part. A side has no outline and is not faced. Tools and rules are those of any setup.
- *Its check* (`seenAfter()`): only what is this program's work counts as left on, what is cut too deep counts everywhere. In COMPARE, grey is where the
  other programs have been. The 3D view shows the first program's cuts and this one's, not those of the sides between.
- *How it stands* is said on the card, in the steps and on the setup sheet: "Stand it with its front up and its top towards the back. Its left
  side stays on the left." A piece that is tall for its base should be held against something upright: nothing checks the clamping.

**One program for the whole part** (`part_whole.js`, `part_hold.js`, `part_whole_text.js`, `turned_zero.py`): `makeWhole(part, options)` plans everything that is
to be cut, from every side that is needed, and writes it as one program that stops at each turn. The page asks for it through `makeNeeded()`: a part that one holding does gets `makeProgram()`'s program, as ever.
- *The holdings*: the sides are found and planned as above, each from the piece as the ones before it leave it. When it can begin from another side and then takes fewer
  holdings, both ways are planned: one turn less is worth 10 minutes, and a loose hold or soft jaws count 10 more, or what *Clamping it again* says under This shop (`machine.clamp`, `clampOf()` in `part_cost.js`). `ways` lists them, `way` takes one, `without` leaves sides out.
- *How deep a cut goes through a wall* (`part_ends.js`): a slot, a pocket or a window whose wall has a room behind it ends 0.02 to 0.04 in out of the wall when another side makes that room, and not at
  the room's far side. A holding before it has made the room when its program went there. One that comes later (`after`) gets what is behind the wall only where it has metal of its own to cut in the same pocket;
  if something stays all the same, the part is planned again with every cut as deep as it can go. A side that is left out makes no room. Two walls one behind the other, with a gap that was cut before: a drill goes through
  both in one stroke, an end mill cuts the first wall, goes down quickly and cuts the second. They are not shared between two opposite sides when the tool is too short for that: the page then says how far it has to stick out.
- *How it is held* (`inVise()`): two flat sides across from each other, 1/4 to 1/8 in deep in the jaws (a thin part less, so that the two holdings together leave nothing round it), not wider than the vise opens, not a wall thinner than 0.08, and not
  where this holding cuts right down to the jaws. A piece that stands higher than 1 1/4 in sits deeper, up to a third of its height (`deeperOf()`): as deep as its sides go on flat, with no hollow behind a wall thinner than 0.2 in there, and every cut stays 0.05 in above the jaws (`roomFor()`), and never
  where a cut would be given up or made otherwise for it. Out of a block that is bigger all round, or of the part's own size with its upright edges to be cut, the first holding cuts the way round the part down to the jaws; of a part that is higher than it is wide the other side cuts more of it then, up to half, so that both sit deep. Where it stands high for what is held, its holding says how much, why it can't sit deeper, and what to do: an angle plate or a jack, a higher block, light cuts (`tallNote()`). Metal that stands under the part is gripped first; where that is little for a high piece, or the cutter for the way round would have to stick out too far, it sits deeper all the same, and the other side cuts what the jaws were round. With only a little under a high part (less than about a fifth of the whole) it sits as deep as if there were none. A piece that still stands high for what is held gets lighter cuts, where that costs no cut and not much time. After planning, every move is held against the jaws (`intoJaws()`): less deep, then the other way
  round is tried. How deep a piece sits is the height of the jaws less that of the parallels under it, so the depths are those that the shop's parallels give (none said: a set in steps of 1/8 in), and each holding says which go in. What no ordinary vise holds says so, and why: soft jaws with the part's shape, which the program cuts itself (as deep as a hub under a wider plate goes on), or clamps, and then how high they may reach at the block's sides. How wide the jaws are, and what stands in the vise beside the piece, isn't looked at.
- *What each cutter has to take* (`part_load.js`): when a holding is planned, its paths are gone through once more in a map of heights, in the order they are cut, from the block or the piece as it really is.
  Where a cutter meets more than it stands in a slot of the usual depth it goes slower, by as much, all the way over which it does; a slot over its whole width that is too deep is cut in layers first. What was
  cut before is left out: a way gone along twice, laps that find nothing, a hole that a pocket has made, a window that a wider bore takes anyway. A path never leaves a rapid through metal by that: then all of it stays.
  `for-developers/check_ribs.mjs STATIC FOLDER [NAME ...]` cuts the program of the first side on squares of 0.004 in and says where a rapid move, or one at a feed for the air, goes into a rib that the others are too coarse to see (`BLOCK=1,0`: from a block an inch bigger all round).
- *Less way through the air* (`part_travel.js`, after that): what each cut takes, and how, stays the same.
  The pieces of a way between two rapid moves come in the order with the least travel, found the same way every time. Two pieces change places only where neither comes near what the other one cuts, and round the part every layer is done before the next one.
  Once the block is faced all over, the tools travel 0.1 in over that top and no longer over the raw one. Not with clamps, nor with several parts beside each other. Holes and ramps begin at feed 0.05 in over a top or a floor that the program
  has cut itself, 0.06 over a raw one (it may be 0.05 higher than was said), in place of 0.1. In conversational programs only the order changes.
- *Faster where there is nothing to cut* (`part_quicken.js`, after that): only the feeds change, never the way.
  Where nothing is, for more than 0.1 in, the feed is 80 % of the machine's own rapid (**Settings**), less on a short way, as the machine has to speed up and slow down on it. It is back at the cutting feed a tenth of the cutter's
  diameter before metal. Nothing is there only when that is certain: on its map all cutters before were a square and a half thinner on each side, this one is as much wider, and drills, bores in conversational programs, V tools and balls have cut nothing.
  Where a slice is so thin that the chips are far thinner than usual, up to the feed that makes a usual chip, 1.8 times at the most, with no more load than elsewhere in the same cut or 0.8 of a slot's. That only where another cut comes after it: not on walls to size, floors, curved faces,
  chamfers, broken edges, down ramps, or where a feed was typed.
  A cutter with its whole width in the metal goes at 0.6 of its feed, down a ramp at 0.5: right for a slot as deep as is allowed. Where there is less over it, as in a thin layer or where a ramp begins, it goes at up to its whole feed there, with no more than 0.8 (down a ramp 0.6) of the load
  of a full slot, on floors too, which are cut at that feed anyway. The last layer over tabs stays at half. A new feed is only written where it is at least a quarter more, and the program gets no more than 7 % longer by it.
  In conversational programs the control's own cycles for frames, circles and holes have one feed, and stay as they are.
- *Slow in time, and on its way where arcs meet* (`slow_in_time.js`, last): two things LinuxCNC does with `G64 P`, both measured on its own motion.
  Straight on, it has slowed down when a slower move begins. At a bend between the two, however slight, and wherever an arc is cut in two, it makes a round corner at the faster feed first and is slow only behind it, up to 0.09 in into the slower move: so the last bit of the faster move, 0.065 in or as long as
  the machine needs to slow down, has the slower feed already, in two pieces that LinuxCNC does not join, and so has the first 0.015 in after a slower one.
  LinuxCNC makes one straight line of moves that follow each other at the same feed and lie within P of it, and an arc as flat as that is a line to it, too: so those bits are a trace slower than the slower move, else they were one with it and did nothing.
  `tests/linuxcnc/through_check.py` with `THROUGH_PLANNED` holds the way LinuxCNC has gone against the feeds that were planned. And where an arc meets the next move at a bend of 0.0005 to 0.04 rad that turns the same way as the arc, LinuxCNC runs the two into each other and leaves the arc, by about (v² / accel)² / 3 radius, whatever P says:
  0.018 in on an arc of 0.35 in at 53 in/min with 5 in/s². There the feed is as low as keeps it within the tolerance, by the machine's own acceleration (`[TRAJ] MAX_LINEAR_ACCELERATION`).
  `for-developers/check_load.mjs STATIC FOLDER [NAME ...]` looks at the finished programs in its own way, from the text alone, over all holdings: too much metal at once, slots too deep, plunges, rapid moves through metal, drills fed too fast, taps and reamers without
  a hole for them, cuts in the air and cuts made twice. `DP=1` with `linuxcnc/get-linuxcnc/lcnc-env.sh` does it for conversational programs, as LinuxCNC runs them. A plain hole far down beside a wall is drilled from the other side. Holes in walls that stand across from each other are each made from outside, though the first side sees the far ones through its own; two of the same line are one stroke, up to twelve times as deep as they are wide.
- *One text*, G-code and conversational: `(HOLDING 2 OF 3: BOTTOM UP)`, the tool up over this piece and the next one and at its back corner, spindle and coolant off, what to do in words, `M0`,
  then the holding's own offset (G54, G55, ...) and its first tool. A tool that stays in over a turn is said again and is no change.
- *Zero after a turn, against the stop*: the piece always touches the vise's stop, its fixed jaw and the parallels, so each holding's zero is the first one's and a known difference (other parallels are counted in); it stands in the program,
  `(ZERO G55 IS G54 X0 Y-1.25 Z0.5)`. The arithmetic is at the top of `part_hold.js`. X and Y are exact when the first zero was touched off at the sides that sit against the stop and the fixed jaw, Z when the block's
  height was measured. When the program starts, the service sets all of them and reads them back. The lengths of the tools count in all of them (`tool_lengths.py`).
- *At a turn* either the machine goes on, or the run is ended there (`turn_stop`), the zero is found with the probe or by hand and taken (`turn_zero`, which says how far off it is), and the rest starts at that
  holding's first tool. What was found counts for the holdings after it, and for the next part while the first zero stays the same. `turn_from` takes a run up at any holding, with a question first. A zero that
  somebody has set by hand is never written over unasked, and nothing starts where the zero isn't known. One that was found is put back when something else has used its offset since.
- *Several*: in vises every holding does all of them, with a zero for each vise when there are enough offsets (9). A plate is turned over as a whole, its places mirrored, while its tabs hold the parts and all that is cut from
  below lies inside of them; else, and for the other sides, the parts are done one after the other, and the program has a stop for each.
- *The check* looks at the whole piece after the last holding (`leftOfWhole()` in `part_left.js`): "All of it is made", or what stays, where, and why. A sharp inside corner keeps the radius of the cutter that goes round there: a small one is no fault and is said, a big one (over 0.25 in) counts as left, with the cutter and its radius. A T-slot or a groove that is not cut is said by its name. On the card (`next_whole_check.js`) each holding is
  - *A strip along a wall* can be thinner than a cell of that look. So what a side sees standing in its own, finer map is held against the maps of the others (`stands()`), and what a curved face keeps because its cutter may go no lower
    beside the jaws is worked out from the cutter itself (`heldUp()` in `part_surface.js`). Both are said with the place and how thick it is: "0.007 stays uncut on the top at X0.003 Y0.193, 0.008 × 0.958 wide".
  - *Beside the jaws* (`lowerOn()` in `part_cam.js`): the usual cutter goes over a curved face as far down as before. Where it leaves such a strip, a side that is turned over goes on a little below the end of its way round the part, as the
    first side has cut all that is there, or another cutter that gets further down goes over that strip alone. Where neither takes it away, nothing is added, nor on a part that is not finished by it and
    keeps nine tenths of its metal all the same (`plain`). More than 0.1 in is no strip but metal that nobody has cleared: it is said.
  - *What is no fault* is said the same by the plan and by the card (`butOf()` in `part_left.js`, `unknown()` in `whole_held.js`): the plan keeps where a cutter leaves its radius all along the foot of a curved face (`footOf()`), and where a
    hole is reamed less deep than it is drilled. What COMPARE sees there, no higher and no wider than that, is not called left on.
  looked at besides: under the ledges of its slots (`undercut_check.js`), its clamps, and whether a cutter gets into the vise's jaws or where the stop stands. What is left on comes with the plan. Once somebody has changed the text by hand (`by_hand` of `/api/program`, by the mark the program was made with) it is worked
  out anew from the moves (`leftNow()` in `whole_now.js`, in the planning worker), and the card says so; where that can't be done it says that it is not known.
- *On the page* (`next_whole.js`): what the page needs is kept with the program's list of cuts, in `part_cuts.whole` of its `.cad.json` (`keptWhole()`): the holdings, how they lie to each other, the ways, the check. How somebody wants it held is
  in `part_cam.hold`, `{way, without: [faces]}`. 2 Cuts has a heading for each holding, with **Leave this holding out**; a press on it shows the piece as it goes in. The ways to hold it stand over that. New sizes, tools, speeds, how many, material: all as for any
  program, and all holdings are made again. A choice for a cut of a later holding has its side in front (`-Z pocket ...`). Programs that were made one for each side open and work as before; made again from new sizes such a family stays one.
- *The view* (`whole_view.js`, `vise_view.js`, `next_stage.js`): one holding at a time, in its own coordinates, as the machine shows them; the camera goes along with the zero, so the vise stands still. The piece is its block less the moves of all holdings before it
  (`stock_hd.js` takes up to five of them, each seen from its own side). The vise is drawn from the shop's: jaws, bed, parallels, stop. Fitted, the view has the vise, every piece and its way over in it (`roomOf()`). On the time line each turn takes two seconds: the jaws open, the piece goes up, turns about its middle and comes down where the next holding has it. While the
  machine waits at a turn, that is shown again and again, and the words over the view say what to do (`next_whole_hud.js`). Compare holds one holding against the part from its side, and plainly says what a later one cuts underneath and how much is left for which other holding (`whole_held.js`: the card and Compare both say what that finds, so they agree); at the end of the
  time line it is the whole piece, every place held against the part as the side saw it that cut there (`whole_compare.js`, a shader of its own that is made when it is first needed). The card's check holds every holding's cut against the part from its own side for what is cut too deep, and takes what is left from the plan's look at the whole piece.
- *At rest*, a program with one holding too, the view has the finished part, the top up: what all of the holdings cut is off (`endedIn()` in `whole_view.js`), and nothing holds it any more: no vise, no board and no clamps. (Clamps that somebody moves on the card, or one that is in the way, are there all the same: `setClamps()`.) With **Tool path** on, the tool path is over it. It says "Finished, top up" only then (or whichever side is up in the first holding). Get ready shows the block as it is clamped. A program of the list that is only looked at rests the same way. **Finished part** over the view leads back to it from any place of the time line and from Compare
  (`wayBack()` in `view_menu.js`). The times in 2 Cuts and on the setup sheet are those of the time line. A holding in soft jaws that the program doesn't cut is said on the card.
- *How it ends* (`ending.js` says where the part is, `lay()` and `leaves()` in `next_stage.js` draw it; `test_ending.mjs`, `test_whole_stage.mjs`): behind the last cut the time line has a stretch with a check mark, 2.8 s long. The cutter goes up and its lines
  fade, the vise opens and fades, the part rises, turns over once and lies as it does at rest. The stretch can be dragged like the rest. Clamps and their board go as softly. With one holding nothing turns over: the vise goes, its lines stay, and the part is a little nearer (1.5 s). In Compare and Part nothing moves behind the last cut, and playing ends with it; after a run on the machine it begins with the first cut. A program whose part nobody knows has no such
  stretch, and keeps its vise and the ways of the cutter.
  - *The tool path at the end* (`waysHome()` in `ending.js`, `whole_path.js`, `linesCome()` in `next_stage.js`; `test_whole_path.mjs`): with the button on it is over the finished part, that of all holdings, each where it really ran: turned back by the same rows and shift as its
    cuts. Copies that have a vise each are turned back one by one; what is cut in soft jaws is no path of the part. While the part turns the lines are away, and come in softly (0.3 s) when it rests, also after it was opened. With one holding nothing turns, and they stay all the way. What the metal hides is not
    drawn here: from all sides at once it was a tangle. Rapid moves are faint there. The first holding's lines are the view's own. The others are written for the graphics card 4 ms at each picture, at rest and beforehand, so dragging to the end waits for nothing; 40 bytes a line, and only there; that script comes with the first program that has several holdings. The colors of the cutter's load, a marked
    cut and a press on a line (`lineAt()`) are those of the right holding. Pictures that are kept (`picture()`), the first look and the films without a path stay clean.
  - *A part that was opened* turns round once, all the way (3 s), and rests. A press, a key, a number in a field or another tab ends that (`shows_itself.js`). One that is cut from one side only just lies there: underneath it is the block.
  - *Less motion*, asked for on the device (`prefers-reduced-motion`): neither of them, straight to rest.
  - *Several parts* (`apartIn()` in `holdings.js`): a plate that is turned over as a whole stays one piece, with its rim, and turns as one. Where the parts are taken out of their plate for another side, or have a vise each, they are single pieces in the end. The first one is drawn
    alone, with all that was cut off it, in as many places as there are parts; the rim is no part and is not drawn, and the view comes nearer to them. At the end the one that was cut last comes out of its vise and lies down beside the others; out of vises of their own all of them come at once. A plate
    that is cut from one side, also one with different parts, is a program with one holding.
  - *Room for it* (`ease()` in `viewer.js`): the view goes back while the part is in the air, and comes nearer again. A view that somebody has turned, moved or brought nearer does so, too, and is theirs again afterwards, with what they did to it meanwhile (`test_words_fit.mjs`). Where soft jaws go in or the part goes into them there is room for both all the while: the view would jump when they change places.
  - *After a run on the machine*, a simulated one too, nothing moves by itself: the part stays in its vise with all of it cut, as it does there, and **Finished part** leads to the part at rest, at once and without a motion.
  - *A run that was given up* (stopped, E-STOP, an alarm; `runEnds()` and `asLeft()` in `next_stage.js`; `test_whole_stage.mjs`, `test_run_log.py`): the piece lies in the holding it was in, cut as far as it was. The service knows how far (`cut_to` in its state), so a page that is loaded afterwards shows the same,
    until somebody goes to another place or opens a program. A piece that waited to be turned over still lies in the holding before. Moves that are typed in or measure something are no run and change nothing in the view, and a run in the air leaves nothing cut. A service that was started anew since knows of no run.
- *Words and picture:* for some seconds after the first program with several holdings was opened the shader that draws the other holdings' cuts is still being built, and one holding is seen alone. The words say that
  ("The first holding. The finished part comes in a moment"; a part that is in the air just then, because the display gave the view back, is not drawn until all of its sides can be), and `stage.picture()` gives no picture: whoever keeps or prints one waits for `stage.whole()`. COMPARE names its colours when they are there, and the height map
  that stands in for the picture shows no red. (`unseen` and `colours` in `next_stage.js`, `others` and `colours` in `stock_hd.js`, `next_whole_hud.js`; `test_words_fit.mjs`.) At a turn the view gets wider for a moment (see *Room for it* above).
- *Round walls* (`round_walls.js`): the part is drawn with flat pieces, 0.003 to 0.004 in beside a wall with a big round. A cut along the true round was called 10 mm too deep there (the drawer pull, under its bow). What lies between
  a piece and its round may be cut, or may stand, for the card and COMPARE; 0.006 in further in is found as before (`test_round_walls.mjs`).
  - *The bottom of a thread's hole* (`pointTops()` in `part_geom.js`): the part ends it in a drill's point. Bored with an end mill it is flat where the point begins, and the 0.03 in standing in the point are no metal that is
    missed. Less deep than that, or a hole in its middle that is not made, is found. The wall of such a hole may be a cell off, as any wall (`test_whole_held.mjs`).
- *The vise* is asked once, in This shop or at the first start (`{action: "vise"}` of `/api/tools`): stop, fixed jaw, how far it opens, width and height of the jaws, parallels. A program that was made for another vise asks to be made again before it starts.
- *The run on the page*: the stock step says where X and Y have to be touched off; at a turn the big button is **It is turned: hold**, beside it **Find it with the probe** and **Touch it off by hand**. Begin with any
  holding: the list at the end of Get ready. The setup sheet has a page for each holding, with a picture of the piece as it goes in and of what holds it, whatever the view shows just then (`picture(k)` in `next_stage.js`); with one holding its picture is the finished part as it is held.
- *Found with the probe* (`next_found.js`): at a turn **Find it with the probe** ends the run there and sets the holding's zero as the stop has it; the probe looks from that place. What it touches follows from the piece as the program has cut it by then
  (`pieceToFind()` in `whole_now.js`, `find_piece.js`), beside the jaws, the clamps and the pieces in the other vises. The box is that of `next_inspect.js`: how far off it is from against the stop, **Take the measured one** or **Leave the computed one**. In vises with a zero each, one after the other.
  Then the zero is taken (`turn_zero`), and the rest starts with the probe still in the spindle: from a turn the machine only goes up and asks for the cutter first. The cutters' lengths stay good when they were measured against the probe's zero; else the list asks for the first one's.
  Z is compared only when the probe's length is known. After the first clamping the same is offered as a check, **Check with the probe how it lies**, once the zero is set. Where the stop says nothing (a plate that was turned over, soft jaws that somebody has already) the zero has to be set by a corner or by hand.
- *Tried* with `bash tests/linuxcnc/run-whole-page.sh` (the whole page without a browser, from a drawing to its setup sheet; `WHOLE_FROM=words` for a part as the assistant gives it, `WHOLE_KIND=dp` for conversational) and, on LinuxCNC's own motion, `AIR_CHECK_PY=$PWD/tests/linuxcnc/turn_check.py bash tests/linuxcnc/run-air-check.sh [test ...]`: zeros set and read back, on at the turn, the run ended there, stop and E-stop
  in the second holding, the probe at the turn (`probe`, `probe_page`), in the air, G-code and conversational, and the page's own buttons.
- *Does it fit the vise* (`part_hold.js`): while a block is typed on the card, a line says when it is wider than this shop's vise opens, longer than its jaws, or too low for the parallels (`fitsBlock()`). The plan tries jaws the other way, and less deep. Where the vise doesn't open far enough it says clamps or a bigger vise,
  where there is nothing flat to grip it cuts soft jaws, see below. What is to be seen to stands with the holding, in its program, and at the turn (`fitNotes()`): other parallels, a jack under what sticks out, a stop that has to be lower because a cutter passes there (`intoStop()`),
  vises that stand closer than they are wide, a vise that has to be turned round. After that no zero is computed: it has to be found.
- *Bolted on a plate* (`planner/holding/bolted.js`): a flat part with a hole through it (no higher than 0.4 of its width), whose other side the vise and soft jaws leave unfinished, or that they can't hold at all, is bolted down on a plate of
  its own for that side. The planner takes it by itself then, never where the vise or soft jaws make all of the part; under *How it is held* it can be chosen for any flat part. What it needs: a bore in the middle (one screw; at the edge of a bore over
  1.75 in three to six screws that stand in it), or two holes or more that are far enough apart. The washers are as wide as there is room for beside what is cut, and where there is hardly any the screw's head holds alone. The plate has a low pad, smaller
  than the part, so that the cutters end beside it in the air, a spigot for the bore and a pin for a hole that no screw goes through. A part with one hole only is turned until a straight edge of its raw block lies against two loose pins, which
  come out when the screw is tight: the edge that Y zero was touched off from, and the first holding says which. To the planner the washers and heads are clamps; when all moves are there `intoBolts()` looks at each of them again, against washers, heads, spigot, pins, pad and plate, and so does the check of the loaded
  program (`intoVise()`). A drill that comes through the part gets a hole in the pad. What lies under a washer can't be faced: so the part is cut out of plate of the next thickness that is sold, not out of a higher block, and its underside
  stays as it comes. The program says both. The zero is set anew, from the spigot and the top of the pad. **Make this plate** opens the plate as a part of its own, in Python, with the threads for the screws; one that is wider than the vise opens
  gets holes at its two ends for bolts into the table's T-slots, as far apart as *This shop, Your vise* says (3 3/4 in until somebody types it: the slots run from left to right along the whole table), so far out that the cutters pass inside of them; they are drawn and looked at like the washers. How long the screws are is said: no longer than their thread is deep. Several at once, and what is held by clamps, have no such plate. An edge under the washer, such as a chamfer of the bore on both sides, stays.
- *Soft jaws* (`soft_jaws.js`): a holding whose piece has no two flat sides gets jaws with its own shape, and these are cut in the same program, in a holding of their own right before it: `(HOLDING 2 OF 3: SOFT JAWS)`. Why there and not in a program that is run some
  time before: the holding before it needs the vise's ordinary jaws, so jaws that were cut earlier would have to come out and go back in, and nobody knows then where they are to a thousandth. Cut where they stand, their zero is the part's (`(ZERO G56 IS ...)` has the numbers of G55), and nothing is to be found.
  Two aluminum bars stand on the vise's bed, one at each jaw, ends at the stop, with a spacer low between them so that the vise is tight while they are cut and has some way left to close on the part. `planJaws()` says how big they are, how wide the spacer is and how high it may be. Their top stands 1/4 in over the
  vise's jaws and is faced first, so where they stand need only be right to 1/32 in: the vise's stop, jaw and bed say it. The pocket is what the part has there, with what the cutter of the first holding has left in its inside corners, 0.0012 in bigger all round, its sharp corners drilled out; as deep
  as a quarter of the part, 1/8 to 5/16 in, or as much deeper as it takes to have a straight side to hold (a rounded edge underneath holds nothing). Once planned, the cut bars are held against the piece as it goes in (`goesIn()`): and every corner and all of the outline must have been reached by a cutter (`cornersOpen()`; if not, the corners are drilled out wider): when it would not go all the way down, the jaws are left out and the holding says why. What the next holding cuts into them is said (`intoBars()`).
  **I have these jaws already** leaves their holding out (`without: ["J-Z"]` of `part_cam.hold`); the part's zero has to be found then. Bars that are screwed on in the place of the vise's jaws stand somewhere else: at that stop their zero is touched off by hand, the part's goes along, and the holdings after it stay as the ordinary jaws have them
  (`places()` in `turned_zero.py`). Their cuts have `J-Z ` in front of their names. The view shows the bars being cut, the spacer, and the piece coming down into them. Not made when both bars and the part's width don't fit into what the vise opens: then it says so, and **Make the soft jaws** still makes a program of its own from the part's Python.
  Tried: from the program's text alone the part is set into the bars it cuts (`test_soft_jaws.mjs`), and `pump_cover` ran from its first line to its last on LinuxCNC's own motion, also with bars whose zero was set by hand:
  `AIR_CHECK_QUICK=12 AIR_CHECK_PY=$PWD/tests/linuxcnc/jaws_check.py bash tests/linuxcnc/run-air-check.sh`. The page with it, without a browser: `WHOLE_PAGE=jaws_page.mjs bash tests/linuxcnc/run-whole-page.sh`.
- *Where along the jaws it sits* (`besideNote()`): a piece that the jaws hold on less than 0.4 of their width makes the moving one tilt when it is not in the middle. How far the stop stands from there isn't known, so it says: a spacer between them at the other end, and how thick. The view shows it there (`vise_view.js`) where the piece sits off the middle. What sticks out over the jaws was said before.
- *Several in vises*: with a zero each, every holding has one for every vise, counted from that vise's first. A typed distance apart they share one zero, and the pieces stand in their vises as far apart in every holding; the view shows the first as it is cut and the others as plain blocks, and the check says when another one is cut otherwise than the first.
- *From words, from Python, and the examples*: the same planner. The assistant is told that a part may have work on all six sides. `sensor_mount` in the list is one program with four holdings (`# sides` in `examples/parts/`).
- *Not there yet*: how far the piece is pushed along the jaws is not asked, so that a jaw's end is nowhere counted on. Vises a typed distance apart are all looked at with the probe, one after the other: the first one's place can be taken for the zero, and of the others it is said when one lies too far off to be cut with it (0.005 in; round a raw block the metal to spare, `roomFor()` in `next_found.js`). The jaws' and the stop's real shape is not known: jaws count as endless, a stop as high as they are.

`makeAll(part, options)` in `part_make.js` gives the programs of all sides, one for each, without the page: `{ok, programs: [{side, face, stand, name, program, block, ...}], never, block, check}` in the
order they are cut; `check` says what is still uncut after the last one, as for one program of all sides. A side's cuts go as deep as the part is open there; only where metal would stay like that (a slot into a bore that is made later) they end where the next side's work begins. `for-developers/side_parts.py FOLDER` builds 46 parts with work on several sides; `for-developers/check_sides.mjs STATIC FOLDER` makes their
programs, cuts them one after the other in a 3D model from the G-code alone, and holds what comes out against the part. `WHOLE=1` does it with the one program for all sides (`makeWhole()`). The model knows a T-slot, key seat or dovetail
cutter's head and neck: the ledges over the head stay, and a neck that goes through metal is a fault. `said` means that something stays and the program says so.

**How it is cut** (new interface, `next_cuts.js`, `part_cuts.js`): under a part's card, every cut with its tool and time. A tap on one
shows its moves and lets another tool, speed or feed be chosen, or the cut be left out. A STEP file says nothing of threads or fits:
under Holes each size of plain hole can be tapped, thread milled, left to tap by hand or reamed, which writes `thread_holes("1/4-20", 0.201, method="machine_tap")`
or `ream_holes(0.25)` into the part's Python. How a thread is made that the part declares itself is a choice there too (`threads` of the program's choices). Sharp edges can be broken, which the drawing doesn't show: `break_edges(0.4)`. A text to engrave needs no place: `engrave("PN 1042")` looks for room on the top face. Curved faces come smooth, normal or quick (ridges of 0.0003, 0.0007 or 0.0025 in). MAKE IT makes the program
again with all of it, and new sizes too; the choices are kept with the program (`part_cam`, and the list itself in `part_cuts`).

*Another tool for a cut* (`next_choices.js`): an open cut shows up to five tools, the one in use first, and under each what it would mean **for the whole job**: "2 min longer, one tool change less", "Saves 4 min",
"Rounder corners: radius 1/4 instead of 1/8", or why no program comes of it. Every other tool is behind **Other tools**. The planner names the few (`options` of a cut in `list.cuts`); for a program from before it did, they are
those of the same kind, nearest in size. Planning the program takes no longer for this. What the lines say is worked out only when somebody opens a cut, one tool after the other, and they fill in as it comes. It is the same planning, with the same wishes,
that **Make it** does (`tryTools()` in `part_try.js`; `asked()` in `next_sizes.js` gives it what `fromScript()` would plan), so what is said is what comes out. With other changes in the list that are not made yet, it is counted from
those; when the program is from an earlier planner and would be another one by itself if it were made again, that is said below the lines. It is not worked out for a plate with different parts, and not by itself for a part that takes longer than 25 seconds to plan.
With another material, tool table or job tools the lines are worked out anew. Several out of one plate: a cutter that needs a bigger plate says so, and one with which they are too much for the machine can't be chosen.

It keeps out of the machine's way, since this page may be open on the machine's own computer: nothing is worked out on the service's side; in the page it is one worker (`try_worker.js`), only while the cut is open and in sight, and never while a
program runs. It is ended, not asked to stop, when a program starts, the cut is closed, another one is opened or the program is made. On the machine's own computer it also rests after each tool for as long as that took.

When a program is made again the choices go with their cuts, also when the block or a size changed and the cuts are somewhere else in the program
(`carryOver()`): a cut that was left out and can't be told apart any more is named on the card. A typed speed or feed counts for the tool and material it was typed for.

**Measured** (new interface, `next_measure.js`): the part is cut, and a size is a little off. Type what a side, a pocket or a bore came out at, and the page says
how big the cutter really is: outside too long, or a pocket too narrow, by 0.003 is a cutter 0.003 smaller than the table has it. **Make it again with that** writes
the diameter into the tool table and makes the program again, each of its cuts with the same cutter. More than 0.03 in, or sizes that contradict each other, are not a worn cutter: that is said instead.
For the piece that is still clamped, Get ready then has **Begin with T7** instead of the first tool, once the zero is set (`tool_from` of `/api/setup`; `stops` in the state's `lengths` are the changes a program can be begun at).

### Cutters with inserts

A cutter with screwed-in inserts (`planner/tools/part_inserts.js`) has nothing in its middle that cuts. Sent straight down like an end mill it breaks. The planner
knows these by their words and uses them for what they are good at: clearing wide pockets, wide holes, the way round a part and its top.

- **The words:** `[BULL R0.031] 1 in indexable shoulder mill, 2 inserts, no center, carbide`, `[BULL R0.197] 1 in round insert mill, 2 inserts, no center, carbide`,
  `1 in high feed mill, 2 inserts, no center, [BULL R0.08]`. `indexable`, `insert` or the insert's own name (`APKT`, `APMT`, `ADMT` ... square shoulders; `RPMT`,
  `RDMT` ... round; `SEKT`, `SPKN` ... 45°) is enough: what isn't said is taken from that name, or as is usual (radius 0.031). `no center` alone makes any end mill one of
  these; `center cutting` makes it an ordinary one again. So do other words for the same: `never plunge`,
  `not for plunging`, `NCC`. A mill with brazed tips and a roughing end mill whose words say `no center` are among them. A shoulder mill that says neither is taken for one that can't. The form of such a tool on the tools page asks **Can it cut straight down?**
  and writes the answer into its words; nobody else sees the question. The page lists them under *Can't plunge*.
- **How it comes down:** from beside the block, or down a ramp along the curve it cuts next, once more round at the bottom. Never on a curve so tight that a post
  would stay in its middle. While a place of the metal lies under the middle the cutter may come down by no more than its end is hollow there. That way is
  as long as the hollow is wide on a straight line, and `2 r asin(h / r)` on a circle (r: of its center's way, h: the hollow's radius), so it is worked out for each
  curve (`longestUnder()`). Where the innermost curve is too tight it comes down on the next one and goes in from there. Before a path is used it is cut once more in a map of
  heights (`checkMiddle()`): metal under the middle, or under any of it on a straight way down, and another cutter is taken.
- **The limits** are on the careful side of what makers give (D: the diameter, hollow: the radius in the middle that is taken not to cut):

  | | steepest straight ramp | hollow | smallest hole it winds into | depth at a time, steel / aluminum |
  |---|---|---|---|---|
  | square shoulders | 1.1° for 1 in, 0.6° for 2 in | 0.4 D | 1.8 D | 0.2 D up to 0.2 in / 0.3 D up to 0.3 in |
  | round inserts | 2.9° for 1 in | 0.44 of its flat end | 1.5 D and more | 0.4 of the insert's radius, up to 0.09 / 0.13 in |
  | high feed | 1° for 1 in | 0.37 D | 1.7 D | 0.03 / 0.04 in, with 3.5 times the feed a tooth |
  | an end mill that says `no center` | 3.4° for 1/2 in | 0.25 D | 1.5 D | as other end mills |

  Speeds: 450 ft/min in steel, 300 in stainless, 1000 in aluminum. A tooth takes 0.005, 0.004 and 0.006 in, a round insert more where it only cuts with the bottom of its curve.
  Depth and feed are held to the spindle's power: a 2 in one takes 0.12 in at a time in steel with 5 hp.
- **What it leaves:** its corner radius at the foot of the walls, as metal that is taken off after it: for the cutters that follow it counts as a narrower one that stayed further
  off the wall. So its own way is no wider than its flat end asks for, and the cut's notes say which tool takes the radius. It never makes a wall to size: without an end mill for that there is an error, also when it was picked by hand.
- **When it is taken:** when it is done sooner with the tool change counted in; all of the program is planned once more without them, and the quicker one is kept (`planner/tools/part_special.js`; the same for
  roughing end mills and corner rounding cutters, a kind at a time). In a shop with end mills up to 2 in of carbide they hardly ever win; in one whose biggest is 1/2 in, conversational programs of wide
  pockets in steel took 29 % less time in all (13 parts, 834 to 596 minutes).
  Not in light, quick cuts, not where tabs hold the part (they are too steep to come down behind),
  not over curved faces, not between clamps. Wide round holes are cleared with one first in G-code only (CLEAR THE BORE): the control's own cycle begins in full metal.
  A conversational program has its moves one by one, never the control's own pocket or frame. In any cut it can be picked by hand where it is offered; where it has no room to come down the error says so.
- **Drills with inserts** (`1 in indexable drill, 2 inserts`): fast with a thin chip, held to the spindle's power, in one stroke without pecking, and no spot before them. A chamfer mill with
  `no center` is not taken for engraving, and only used when `T` in its tag says how wide its flat end is.

Without any such words in the table programs are what they were. `test_part_inserts.mjs` cuts whole programs in a map of its own and looks under the middle all the way.

### Engraving

`engrave()` and `engrave_lines()` in the part's Python declare letters and lines; the assistant's list of features has `engrave`
too, so "engrave PN 1042 on top" does it by words. The text, the height of its letters and the depth are fields among the part's
sizes in the new interface: for the next serial number, type it there. In a script that is the text in `engrave("...")`, or a line
`text = "PN 1042"  # Text to engrave` that `engrave(text, ...)` uses; `serial = 17` with `engrave(f"S/N {serial:04d}")` works as well.

- **The letters** (`planner/python/stick_font.py`) are drawn for this console from lines and arcs: A to Z, a to z, 0 to 9 and
  `. , : ; - + ± = × / # ( ) ' " & % ⌀ ° _ ! ? < >`, readable from 0.06 in (1.5 mm) high. Bows are cut as real arcs (G2/G3, ARC MILL).
  `\n` begins another line. A sign that is not there is an error, not a gap.
- **They must lie on one flat face**, all of them: the script fails if a letter runs over a hole or an edge, and names the text, the
  place and the height the face there has.
- **The tool:** a V leaves a line as wide as its depth and angle make it: 60° at 0.005 deep 0.006, 90° 0.010, and the flat at its
  point on top of that. The cut's notes say how wide. Never one whose lines would be wider than 18 % of the letters' height (for
  lines 0.03 in, less where they lie close together); of the others the one that leaves about a twelfth of the height, an engraving
  tool rather than a chamfer mill, and rather one that the program has in use. With none, there is no program and the message says what is missing. Countersinks
  are left out: they have no point that cuts. A V without a `T` in its tag is taken as sharp: `[CHAMFER 60 T0.005] engraving tool` says
  how wide its point is.
- **The cut:** after facing, pockets and holes, before the part is cut free. Down at the plunge feed, along the line, 0.05 in up to the
  next one, in a short order; deeper than 0.01 in (aluminum; steel 0.005) in several passes. The speed is that of an end mill as wide as the line, with twice its bite, as a
  point is a cone and stouter than that: at the least 0.0008 in a tooth in aluminum, 0.0005 in steel (`pointFeed()`), for carving and chamfers as well.
  Beside a pocket's wall a thinner tool is looked for; where none has room it is an error. Conversational programs have LINEAR and ARC MILL
  events for it: the control has no cycle for text.
- **COMPARE** allows the grooves where they are declared, as deep as declared and no wider than the widest line allowed. It does not
  look whether they are cut. The V groove shows in SOLID HD; SOLID's grid is coarse for it.
- Set Z with care: 0.001 in deeper makes a 90° line 0.002 wider.

### V-carving

A logo, letters with serifs, a ring: `carve()` in the part's Python, or **Carved with a V tool** for a shape of a DXF or SVG drawing. A pointed cutter goes along
the middle of a shape, everywhere as deep as the shape is wide there, so its slanting sides end on the drawn outline and the corners come out sharp.

- **How deep:** by the tool's angle: a place 0.1 in wide gets 0.05 deep with 90°, 0.087 with 60°. *Depth at most* is where it stops: what is wider gets a flat
  floor there. An end mill clears that first (CLEAR THE FLOOR OF ...), when that is done sooner; the V tool then cuts the slants and what the end mill's radius left in
  the corners, in lines that leave ridges of 0.003 in at most. Without an end mill that fits it does the floor alone.
- **The tool:** a chamfer mill, an engraving tool or a spot drill whose comment gives its angle (`[CHAMFER 90]`, `1/8 engraving cutter 60 deg`), no countersink. Its
  slanting edge must be longer than the cut is deep; when none is, the message says how deep the longest goes. The list of cuts lets another one be chosen. A point that
  is not sharp (`[CHAMFER 60 T0.01]`) stays inside the outline: corners keep that much, and shapes narrower than it are named and not cut.
- **Its way** (`part_carve.js`): the middle line is worked out from the outline's own lines and arcs, as the middles of the biggest circles that fit into the shape. Layers of
  0.04 in with a 1/4 in tool in aluminum (0.02 in steel); a new layer begins where the one before it was as deep, so it slides into the metal; where it must go straight down it
  is one layer at the plunge feed. Every way is followed once more against the outline before it is written, and one that goes 0.0012 in over it is an error, no program.
- **Both kinds of program** have it, as straight moves in X, Y and Z. It comes with the engraving: after pockets and holes, before the part is cut free. On a floor that is
  lower than the top (`z=`) the walls beside it need room for the slant of the tool.
- **COMPARE** allows it inside the outline, as deep as declared; the part does not show it, SOLID HD does. **Set Z with care**: 0.005 in too deep makes it 0.01 in wider with 90°.
- `test_part_carve.mjs` measures the cut at random places against what it has to be, `test_svg.py` every move on LinuxCNC's interpreter against the outline as the CAD kernel has it.

### Letters of a font

For a sign or a name plate: a text in Sans or Serif, or in a font from the user's computer, **carved with a V tool** (above), or **cut out with an end mill** where the letters
are big. In Build it is a choice of a text (*Letters*), on any other part it is *Letters* under **Text on it**, in Python it is

    carve_text("ALOHA\nMānoa", at=(2, 1), height=0.5, depth=0.06, font="Serif")      # angle, align, z, face as for engrave(); without at= it looks for room
    part -= text_pocket("OPEN", at=(3, 1), height=1.2, depth=0.1, font="Sans")       # an end mill has to fit into every stroke; inside corners keep its radius

- `height` is that of a capital. Lines stand under one another, 1.6 times that apart, each in the middle; pairs like AV stand closer, as the font says. Letters that run into
  one another, as in handwriting, are one shape. `depth` is the most it may get: wider strokes get a flat floor there.
- **Never through the part:** the metal under the letters is measured, also over a pocket from below. A depth that nobody gave (0.125 in, 3 mm) becomes 0.4 of a thin plate; a
  given one that would come out underneath is refused, for `engrave()` and `carve()` too. Letters cut right out with `text_pocket()` are refused when the middle of an O would come loose.
- **The two fonts** (`planner/letters/sign_fonts.js`) have 350 letters and signs each: Latin with all accents, so also `ʻ ā ē ī ō ū`, quotes, dashes, arrows, `⌀ × ± ½ ° €`. They are
  outlines of DejaVu Sans and DejaVu Serif; `make_sign_fonts.mjs` takes them out of the font files, the licence stands in the file.
- **Your own font…** reads a `.ttf` file (`.ttc`, and `.otf` with the same kind of outlines) in the browser; it is sent nowhere. The letters that are used are written into the
  part's Python (`own_font({...})`), so the part opens on another computer without the font. For other letters there the file is asked for once more.
  Fonts with PostScript outlines (CFF, most `.otf`) and web fonts (`.woff`) are not read, and it says so.
- **What a font lacks is named**, never left out: "There is no letter for 中 in this font". Outlines that cross themselves or one another, as in many
  fonts with a weight to choose, are cut as what they fill together.
- `planner/letters/font_ttf.js` is the reader: outlines, letters put together from others, widths, kerning (`kern` and `GPOS` tables). Every place in a file is checked before it is read, and
  every list has an end. `planner/letters/sign_text.js` lays a text out for the page, `planner/python/sign_text.py` the same for the part; `page/build-by-hand/build_text.js` and `planner/letters/text_on_part.js` are the fields.
- The 3D view shows the lines of the letters on the part before anything is cut, Build's picture the letters themselves. They are seen cut in SOLID HD.
- `test_letters.mjs` reads fonts, whole and damaged ones; `test_letters.py` holds the page's layout against the Python's, and every move on LinuxCNC's interpreter against the
  font's outlines; `test_build_text.mjs` is the form. An example is `name_plate`.

**Without the page:** `makeProgram(part, {tools, block, material, maxRpm, out})` in `part_make.js` gives
`{ok, program, errors, warnings, tools, cuts}` with the choices the page starts with, in a browser or in node
(`node make_program.mjs < jobs.json`). With nobody there to read notes, whatever the program would leave uncut and
whatever shape no tool in the table can give is an error with the feature's name, and there is no program
(`partial: true` makes it all the same and warns); a cutter's radius left in a sharp corner is a warning.
`test_make_examples.py` measures the programs of the new interface's examples and of random parts against what was asked for.

### Cutters that give a shape

What a tool's words say of it (`planner/tools/tool_forms.js`, and `tool_forms.py` for the service), and what is cut with it (`planner/edges/part_forms.js`).

- **Corner rounding cutters** round an edge in one roughing and one finishing pass, without the ridges a ball leaves; a big radius in hard metal is roughed in more passes. Both pictures of the
  stock know their shape.
  - *What the words must say*: the radius and **how wide the small end is**, the part that goes beside the edge: `1/8 R corner rounding mill, 1/4 small end`, `R3 corner rounding cutter, 6 mm pilot`. A
    number that can't be inches in a tool that wide is millimetres. Without the small end the cutter is not used, and the cut says what is missing: the way along the edge is measured by it.
    The set *Corner rounding mills* on the Tools page says the widest it can be. A narrower one leaves metal on, it never takes too much off.
  - *Its length* is measured to its small end; the program says so. The round is taken to begin right there. Is there a straight piece under it, say how far it is from the end to the
    wide shoulder: `0.145 to shoulder`. When nobody says it, too much is left on, never too little.
  - *Which edges*: straight ones, round ones and any mix of them, seen from above as a quarter of a circle that runs into a flat top and an upright side; also the upper half of a side that is round
    all over. Not: edges of freeform outlines, edges that climb. What is beside an edge must be cut before; outside edges come after the outline.
  - *Where it doesn't fit*: an inside corner smaller than its small end, the end of an edge at a taller wall. There the ball end mill makes the rest, and only that; how much is said with the cut.
  - In a slot hardly wider than its small end the passes that stay further out have no room. The last pass never takes the metal of all of them: there the ball makes the edge.
  - *When*: all edges are planned both ways, and the way that takes less time is taken, tool changes counted in (and once more for the whole program: next section, *When it is taken*). Often it is close: at the usual smoothness a big ball is quick on short edges and
    small radii. The ball's cut then says how much longer the rounding cutter would take, and has it among its tools: picked there, it makes the edges. Left out by hand, the ball makes them.
  - Its speed is that of an end mill as wide as where it cuts, with 0.6 of its bite, and four teeth when its words don't say how many (`2 flute`).
  - With clamps that are moved halfway the ball makes all of them.
- **Roughing end mills** with a wavy edge (`1/2 roughing end mill`, `corncob`, `rougher`) only clear round the outside (OUTLINE), where they are done sooner: a quarter more bite and half as
  deep again at a time as a plain one, and 0.02 in stays for the last cut, which a plain end mill makes. They are never taken for walls, floors or pockets.
- **Key seat cutters, Woodruff cutters, slitting saws** cut grooves in a wall: next section.
- **Counterbore cutters** make a screw head's step over a drilled hole (table above). Their pilot is known by the screw, or by what the words say: `1/2 counterbore, 17/64 pilot`.
- **Step drills, annular cutters, hole saws, core drills, spot facers** are known by their words, so that none is taken for a drill or an end mill. Nothing is cut with them. **Fly cutters** face.

`test_part_forms.mjs` holds the cutter's own profile against the part all along its way; `tests/test-data/tool_forms.json` has the words that both readers must read the same way.

### T-slots, dovetails and grooves in a wall

Seen from above only the mouth of such a slot is there; `part_undercut.js` finds what is under it, on the finished part itself, and cuts it from above
(kind `under`): no other side is needed for it any more (`sidesNeeded()`). In the list of cuts it is one of its own, `T-SLOT 0.281 × 0.570, 0.240 HIGH`, those of one size
together, with a tool to choose or to be left out. G-code and conversational go the same way (POSITION and LINEAR events).

- *What is found*: straight slots in any direction, also two that cross. **T-slots** with a flat ceiling and floor and upright walls; **dovetail slots** whose two walls slant
  by 30° to 80° from the floor up; a **groove** in one upright wall of a pocket, a channel or the outside. Its mouth has to be open to the top.
  A groove in the outside that an end mill gets to easily from that side (no deeper than five times its height) is left to that side, as before.
- *How it is cut*: the mouth first, as a pocket down to the slot's floor. Then the cutter goes down **beside the block**, 0.1 in off it, and comes in at feed: along the middle, back along the one wall and
  along the other, climb milling, and out at the other end, only then up. A head that is thinner than the slot is high goes through several times, one under the other. Closed at one end it
  comes back out the way it came; the closed end keeps the cutter's radius, and the note says how much. Closed at both ends it goes down in a hole or a pocket on the slot that has room for all of its head
  (a cut that is made before). Into a groove it goes from the open place beside the wall, bite by bite; where that is too narrow, along it from its open end.
- *Which cutter*: for T-slots and grooves one with its head's height and its neck's diameter in its comment, `[TSLOT H0.234 N0.25] 1/4 T-slot cutter`; key seat cutters and slitting saws are the same. A
  **dovetail cutter** with its angle: `1/2 60-deg dovetail cutter`; how high its edges are nobody can see from that: 0.35 × its diameter is counted on, and the page and the program ask to measure it. `[TSLOT H0.2] 1/2 60-deg dovetail
  cutter` says it. The neck keeps 0.004 in from the mouth's walls, the head is no higher than the slot. The one that is done first, tool changes counted in. With none that fits the error names what is needed: "a
  T-slot cutter with a head 0.570 wide and 0.240 high, or a little less, and a neck under 0.273".
- **How long its neck is** can be said in its comment, from its end to its shank, and how thick that is: `0.75 reach, 1/2 shank`. The neck stands in the slot's mouth, the shank must stay over all that is beside it: one that is too short
  for that gets another cutter, or an error (`part_reach.js`). When nothing is said the page and the program say how long it must be: `T701: ITS NECK MUST BE 0.306 LONG OR MORE`. How far it sticks out of its holder is worked out as for every tool.
- *Speeds* are careful: half of an end mill's surface speed and half its bite, four teeth when the comment says nothing, and 0.6 of that feed in full metal along the middle.
- *Where it comes in* the block must be gone. In a block hardly bigger than the part the way round the part is cut first, and this after it; with more than 1.5 × that cutter's diameter to spare only a slot is cut round the
  part, too narrow for the cutter to come down in: that is an error, as is a vise jaw or metal of an earlier side in its way. A clamp there: it is left out, and said. For the same reason several in one plate can't have it, in several vises they can.
- *It is proved* before it is written: every 0.02 in along its way the cutter's radius at each height is held against the part's cross section there, and its neck against all that stands over the head; it goes down or
  fast only where nothing is. The finished program is looked at once more on the page, whoever wrote it: see Is it right under the ledge? SOLID HD shows the slot as it is, ledges and all.
- *Not made*: slots along a curve, grooves all round a pocket in one go, corners with a fillet under the ledge, one slanted wall alone, male dovetails.

**A groove round a bore, for a circlip** (`part_bore_groove.js`), is said in the Python: `part -= circlip_groove(35, 37.125, 1.67, at=(30, 30, -3))`, after the bore. The part has it in its shape; the planner looks at the part without
it (`withoutGrooves()`), so that the bore is one hole and no other side is asked for, and cuts it when the bore has its size: a key seat cutter goes down the middle, out along a quarter circle, once round, and back to the middle before it comes up. One
that is thinner than the groove is wide goes round several times. Its neck has to clear the bore's edge. With none that fits the error says how high and how wide its head may be. The check under the ledges knows such grooves: one that is not cut, not
deep enough or too deep is said. A STEP file that has such a groove is cut as before, without it. The section on the drawing does not show the groove, its size stands with the bore's.

`examples/parts/tslot_plate.py` is a small fixture plate with two.

### Is it right under the ledge?

The colours of COMPARE are heights seen from above: of a T-slot they show the mouth. So the check of the cut also looks under the ledges (`undercut_check.js`; `next_undercut.js` brings it onto the card). It takes the
moves of the loaded program as they are, conversational, G-code or changed by hand, of every T-slot, dovetail and key seat cutter and slitting saw, and the finished part as it lies in this setup, cut across at every height where
something begins or ends (and every 0.02 in where a wall slants). A plate with two slots takes about 0.1 s, one that is cut wrong all over about 1 s: it is not looked at to the end then, and the card says `0.105 in or more`. The card says, in one line with the rest:

- `The cut matches the part, under the ledges of its T-slots too`, or `All of it is made, in 2 holdings, under the ledges of its T-slots too`: that was looked at, and nothing is wrong (dovetail slots and grooves by their names).
- `Cuts 0.010 in too deep under the ledge of the T-slot at Y0.75`: the head goes into the finished part, by more than 0.003 in, sideways, down or into the ledge, also on its way down or up and in a rapid move. The neck and, when the
  comment says how far up it begins, the shank are looked at too: `T71's neck goes 0.031 in into the part at X.. Y..`.
- `Leaves 0.050 in under the ledge of the T-slot`: metal that the cutter could have taken (more than 0.006 in). What a round cutter leaves in the corners of a closed end is no fault. `The T-slot at Y0.75 is not made` when nothing of it is
  cut; one that somebody left out in the list of cuts (this slot's own cut, not some other) is only mentioned.
- `T71 goes through metal in a rapid move`, `goes straight down into metal`, `T71's neck runs into metal that nothing has cut yet`: from the block and all the moves before, of all tools. Only for a part's first setup with a known block:
  what the programs for its other sides have taken off is not known here.
- What can't be known: `What T9 does under a ledge is not checked, as nobody has said how high its head and how thick its neck is: write that in its words on Tools, as [TSLOT H0.2 N0.25]` (the end of such a cutter is held against the
  part all the same). Where a cutter goes under a ledge that is no straight slot's, too deep is found, what it leaves is not, and the card says so.
  What has to be written is in the tool table's own unit. When only a conversational program says that a tool is a T-slot cutter (its words don't), the thickness of its neck is a guess, so it is asked for as well. A check that stops
  with an error says so: `What is cut under a ledge could not be checked`.

*Show me* (when nothing is wrong from above: that comes first) turns the view so that it looks into the slot from its open end: the finished part, a red mark at the place, seen through what is before it, and the cutter where it is at that move. The assistant gets the same words when it
corrects a program. In the programs for the other sides it is the same, and slots that an earlier side has cut are not asked for again. Several parts in one plate are each looked at.

Not looked at: the tool holder, thread mills, what stays in slots along a curve, and metal that an earlier side left in a rapid move's way. The colours of COMPARE don't show what is under a ledge; the picture of the cut in SOLID HD does.
`test_undercut_check.mjs` breaks right programs on purpose (0.01 in too deep, too high, to a side, too short, another cutter, a rapid through the metal), `test_undercut_check.py` does so with the moves of LinuxCNC's own interpreter,
`examples/programs/tslot_plate.ngc` and random plates put together on the page.

### How far the tools reach

A program says of each tool how far it must stick out of its holder, and doesn't ask one to go where its shank or its holder would hit
(`planner/tools/part_reach.js`).

- **Sticks out at least 1.65 in** is on the setup sheet, in the card's list of tools, at the tool in Get ready and at each tool change, in the G-code's header, and on the
  PART page under the cuts. It is worked out from the paths: the highest thing within reach of the holder's end while the tool is down there, be it the
  block, the finished part, a clamp, a vise jaw or the block in the next vise, 0.03 in added, and rounded up to 0.05 in or a whole millimetre.
  The holder's end counts as 1.75 in wide (`NOSE`): an ER collet nut or an end mill holder is mostly less. What earlier cuts have taken away is gone.
  A program that was made deeper since, or whose block is higher now, gets that much more. One that was not made here has no such number: then
  the sheet says how far down each tool goes, as before.
- **A shop's own list** comes in with **Bring in** on the tools page (`page/tools/tool_lists.js`): a `tool.tbl`, a CSV with the columns Number, What it is, Diameter,
  Unit, Edges, Shank (**Save this table as CSV** writes one), or a CAM program's tool library (`.json`, or `.tools`, which is that one zipped). Each tool becomes a
  comment that the planner can choose by; kinds that nothing is planned with (lollipop, form, left-hand taps) are left out and named. *These are the shop's tools* puts
  them in the places of the same numbers and unticks all others, *Add them to the others* gives taken numbers a free one, *Into the library* leaves the table alone
  (a list of more than 900 tools always goes there: see Which tools are at hand). The service (`action: "bring"` of
  `/api/tools`) writes all of them or none, and keeps the table as it was beside it (`tool.tbl.before-<date>`). A length offset stays only where the kind and the diameter are the same as before.
- **Common sets**, under **Bring in** as well: the cutters that small shops buy, by what they are for (`page/tools/tool_sets.js` has the tools, `page/tools/next_sets.js` the list), in inches and in
  millimetres. One press puts a set into the tool table with free numbers; nothing is written over. A tool that is there already is named, and ticked where it was not.
  With a short list (*Which tools are at hand*) a set goes into the reserve; without one it is at hand like every other tool. Opened, a set can also go into the library. The sizes are the usual ones:
  measure yours. Not in it, since the words of a tool can't say yet how they work: roughing end mills with a wavy edge, indexable drills, annular cutters, step drills, gear cutters, fly cutters.
- **Make what can be made:** where the tools here can't make a part whole, the rest can be made without it. A thread is left out and its hole made; a hole
  for a reamer that isn't there is left under size, never drilled to its full size.
  Where the words name the tool that is missing, a button opens the tools page with it filled in, or ticks it when it is in the table already.
- **What a tool is** can be said in its comment, or in two fields on the tools page: `1/2 end mill, 1.25 loc, 1/2 shank`. LinuxCNC's tool table has
  no columns for that, so the words are in the comment. Also understood: `flute length 1`, `3/4 in of flute`, `1/4 dia shank`, `26 mm loc`, and a neck
  no thicker than the cutter: `1.5 reach`. Drills, taps and reamers alike.
- **Edges that are known to be too short for a wall:** another tool that is long enough is taken (no bigger than the corners allow, and no longer than 8
  times its diameter). Without one it is cut as before, with a warning on the card and at the cut: "T7's edges are 1 in long, this wall
  is 1.6 in deep: its shank would rub". While clearing, the shank only comes near what stays for the last cut: a note. No pass is deeper than the edges.
- **A shank known to be thicker than the cutter** never goes where it would hit, against the finished part and what stands of the block: another
  tool, or an error in words. A round hole is cut as deep as it is at once, so an end mill whose edges are shorter is not taken for it either.
- **Drills** deeper than their flutes: a longer one of that size, else a warning, and an error from one diameter more on. Taps and reamers get a warning.
- **Nothing said:** a usual length is taken (1.25 in for a 1/2 end mill, 2.8 in for a 1/4 drill), and nothing is chosen by it. Where a cut needs
  more, the tool in the lists says so: "its edges must be 1.6 in long". Small end mills mostly have a shank of 1/8 in: say it, and the planner minds it.

It is for one plan in G-code and conversational alike. The map of what stands is coarse (150 squares along the longer side) and never less than there is;
a shank is held against the part as exactly as the planner knows it. Not counted: how long the vise's jaws are (they go on for ever), the body of a face mill,
pilots of counterbores, and engraving cutters whose shank is thinner than their point is wide. `test_part_reach.mjs` walks the finished programs once more.

### Does the holder hit anything?

Each tool has a holder, and over it is the spindle's nose. Both are held against what stands there at that moment, over all moves, while a program is planned and once more when it is open.

- **What a tool sits in** (`planner/tools/holder.js`): rings standing on each other, from the end where the tool comes out upwards. Five shapes: a small and a large collet chuck, an end mill holder, a drill chuck, a face mill
  arbor. A tool gets one by its kind and the thickness of its shank until somebody picks another in its form on the Tools page, or types one: `1.34 x 0.95, 1.34 to 1.75 x 0.6` is wide x high. The nose is
  under *This shop*, 3.5 in wide and 3 in up when nobody has said. What is above that is not known and not looked at. How long a tool is all over is in its words, `3 oal`, with a field of its own in the form;
  without it as long as most of its size are. All that nobody has said is called *assumed* on the page.
- **In the plan** (`planner/tools/part_holder.js`, called by `reachOf()`): how far a tool must stick out is worked out for an ordinary holder's end as ever, and more where its own holder or the nose asks for it. Where the tool can't
  stick out that far another one that is long enough is tried for that cut, of nearly the same size, and kept only when the part is made as well with it; for lengths that are only assumed, only when more than 0.1 in is
  missing. A tool that somebody chose stays. In a vise whose jaws a holder would hit, the piece is tried less deep in them or the other way round (`part_whole.js`). A program where nothing hits is what it was before, to the letter.
- **In the open program** (`planner/check/holder_check.js`), whoever wrote it: every move, rapid ones too, against the block as the moves before have left it, the vise as it is drawn, clamps, and, in a program for a whole part, pieces in the next vises. The
  tool sticks out as far as the program says, or, when it doesn't say, as far as it can. The card names the tool and what it hits, *Show me* goes to the move and the place, *Say what it is* opens its form.
- **In the view** (`simulator/holder_view.js`): see-through over the cutter while the program is played, red where it hits, off with *Holder* under View. At rest it is not drawn: it would hide the finished cut.
- **Kept** in the shop's settings by the tool table's name, never in LinuxCNC's tool table: `POST /api/tools {action: "holder", tool, d, is: "small"|"large"|"mill"|"drill"|"face"|[[wide below, wide above, high], ...]|null}` or
  `{action: "holder", nose: {d, long}|null}`, in inches. Another diameter under the same number is another tool: then what was said doesn't count.
- **Not counted:** the head over the nose, the table and hoses; a piece in its second holding counts as a whole block, as high as it goes in, so there it may ask for more than is needed. The map of the block is
  coarse, 200 squares along the longer side. `test_holder.mjs`.

### Which tools are at hand

A shop has a few tools it takes for most jobs, some more on a shelf, and a catalog of what it could take. A program should be made with the few, and take another one only
where that is worth fetching it. The Tools page of the new interface says which is which (`page/tools/next_levels.js`; what it means for a program: `planner/tools/tool_levels.js`).

- **The short list.** The star beside a tool puts it on the list or takes it off. The list stands first on the page, always all of it; all other tools are behind the search and the
  kinds. As long as no tool is on it every ticked tool counts as at hand, and programs are planned as they were before there was a list.
- **Reserve** marks what is in the shop but has to be fetched and set up. What is neither on the short list nor in reserve is the long list.
- **What fetching costs** stands under *This shop* (in the menu), below *A tool change*: 5 minutes from the reserve and 20 from the long list until somebody says something else, counted once for each
  program and tool. The planner gets each tool with its level and these minutes, and picks by all of the time: cutting, changes, fetching.
- **What a clamping counts for** stands there, too: *Clamping it again*, 10 minutes, and 10 more where the part is held loosely or in soft jaws. Where a part can be begun in two ways, more minutes here
  give the one with fewer clampings, fewer minutes the one that cuts quicker. It only weighs: the times and prices that the page shows don't change with it. An empty field is 10 again.
- **With a tool changer** (*A changer does it*, and how many tools it holds) there is a list of its places: type `T5` beside place 3. What is typed there is on the short list as well.
  Typed into another place, the tool has moved. T is always the tool's number, never its place, and P in LinuxCNC's tool table is not touched: the list is for the page only.
  Without a changer nothing about places is shown.
- **The library** is the longer half of the long list, for up to 20,000 tools. LinuxCNC's table holds about a thousand, with numbers up to 999 here, so a tool of the library has no number:
  it gets the lowest free one, a row in the table and a place in the reserve when a program takes it, or when somebody puts it on a list. **Bring in** puts lists there: a CSV, a CAM
  program's library or a tool table with thousands of tools goes in as a whole, or those whose number is free into the table and the others into the library, and it says how many
  went where. What is there already is not taken twice. The page draws 300 rows at the most and says how many more there are.
- **Tools for this job**, under 2 Cuts: tools somebody wants used, by number (`T5`) or by words (`1/2 end mill`). They come before all costs, wherever they cut as accurately. *Nothing but
  these* leaves out what they can't make, and names it. Enter takes the first one of the size that is typed, never one of another size. It is kept with the program (`part_cam.job` in its `.cad.json`) and goes along when the program is made again, for its other sides and
  for several of them. A tool of the library is known by its number as soon as it has one; in a part file for another shop such an id is left out, since it would be another tool there. Not for soft jaws, which are another piece of work, and not while a new plate is put together: name them once it is made.
- **Load these tools**: a program that takes a tool that is not at hand says so on its card, with the reason, and Get ready to cut has a step for it: into which place each goes and what can come out for
  it (an empty place first, then one whose tool this program doesn't use, last what is on the short list), or without a changer what to fetch. **They are in** keeps the new places; the short list stays
  as it is. The setup sheet has the same lines. It goes by where the tools are now, not by where they were when the program was made. A program from before says nothing of it.

**What is kept where.** The short list, the reserve, the places and the minutes are in `tools_out.json` beside the other settings of the shop, by the tool table they go with; the library is a file for each tool
table beside it (`tool_library-....json`, `tool_levels.py`). A damaged one is put aside (`.damaged-<date>`) when something new is written, never written over. The online copy keeps all of it in the browser.
Whoever may look at the tool table may look at the library; changing anything takes the login.

**One step.** A program with new tools is saved with their rows in the tool table, or not at all: when one of the files can't be written, all are as they were. A number that somebody else has taken in the
meantime is refused, and the page plans again with the numbers that are free then. So no number is handed out twice.

`GET /api/tools` has `levels`, `places` and `library: {count, rev}`, `GET /api/tools/library?rev=` the library: the page asks for it once and keeps it by its `rev`, and so does the worker that plans.
`POST /api/tools`: `{action: "level", tools, level: "here"|"reserve"|"rest"}`, `{action: "places", count, in}`, `{action: "fetch", reserve, rest}`, `{action: "library", add: [{diameter, comment}]}` or `drop`, or
`back`: what the library was, for the online copy, which starts with nothing each time.
`make_program.mjs` takes `{shop: {tools, free, library, machine, ...}, jobs: [...]}`, so that thousands of tools are said once for all jobs.

### How the planner weighs where the tools are

A mill without a changer has a dozen tools that most jobs are made with, and a long list behind them. Fetching one of those, setting it up and touching it off costs more than many a cut takes. So each tool
comes to the planner with a level: `here` (on the short list, or in the changer), `reserve` or `rest`. When no level is said every tool is `here`, and the programs are the same ones as before there were levels, to the letter.

- **What a tool costs** is said in one place, `costOf()` in `part_cost.js`: its change (`machine.change`), and once for each program its fetching: 5 minutes from the reserve and 20 from the rest, or
  what the shop says (`machine.fetch`). Nothing for a tool that the program has already. Wherever the planner compares minutes (drills and pilots, spots, bores, counterbores, clearing and the cutters after it, facing, curved
  faces, T-slots, carving) it counts with that.
- **Never less exact for it.** Where a tool is picked by what suits the cut and not by minutes, one that is near is taken only when it does as well (`near()`; what "as well" means stands beside each `choose()` in `part_cam.js`): it
  leaves no bigger radius in a corner, is no thinner for the depth, makes the same hole to a tenth of a thousandth, the same angle, the same thread. So a corner of radius 1/16 fetches a 1/8 end mill when the short list has only a 1/4.
  Sharp inside corners keep some cutter's radius in any case. There the near one must leave no more than the one that would be taken otherwise, and that alone fetches a tool now and then.
- **Another way to make it**: through holes whose drill has to be fetched are milled with a stout end mill that is near when that is sooner all in all; a few threads are thread milled when the tap is the far one.
- **The search over the finished plan** (`fewerTools()`) then settles it by all of the time. A tool that has to be fetched is tried without: its cuts with others of the program, with others that are near, its holes with an end mill.
  Then come end mills instead of drills and bigger cutters, as in every shop (see Ways to make it). And it starts from the other end, too: from the program that would come if all
  tools were at hand, and tries that without its far ones. So a program hardly ever takes longer, all in all, than that one would in this shop. A try counts only when nothing gets worse: metal left, corners cut by cut, what a ball doesn't get to, threads, holes without a spot.
- **Tools named for the job** (`job.first`) come before all costs wherever they do as well, also when others are quicker. With `job.only` there are no others: what they can't make is left out, and the warning says which tool would make it.
  A tool that somebody picked for one cut (`over`) stays.
- **Thousands of tools** (`part_shortlist.js`): before planning a tool goes when another one is the same in all that the planner picks by (kind, size, angle, corner, teeth, carbide or not, thread), reaches as far, and comes before it anyway.
  What is left gives the same program as the whole list. Of more than a hundred sizes that are there only to be quicker and would have to be fetched, one in every tenth of a diameter is looked at (`thin()`), and none whose fetching alone takes longer than the work.
- **What it answers**: `load`: the tools in the order they are first used, each that is not at hand with one line that says why ("T214 from the reserve saves 6 minutes, and takes 5 to fetch"); `take`: tools of the library with the number each has got (those of `free`,
  in the order they are used; a library tool's own number, 10000 and up, never gets into a program or a message); `places` with a warning when the changer has too few. The head of the program has a line for each: `(LOAD T214: FROM THE RESERVE)`, in G-code and conversational. Each cut in the list has
  `options`: up to five tools that make it as exactly. The place in the changer is said when the tools come with one (`place`).

`test_part_levels.mjs` plans for a shop without a changer and one with 21 places (`tests/test-data/shops.json`).

### Curved faces: where the minutes go

With the same ridges (0.0007 in in the usual finish) and nothing less exact, most of the time of small slopes and fillets went into getting there, not into cutting:

- **The ball stays down** (`surfacePath()` in `part_surface.js`). Between two passes, and between the layers of deep metal, it went up out of the part and came down again, beside a wall at feed all the way.
  Now it goes on from where it is: there and back, at one height or over the part's own shape (`wayTo()`, `staysTo()`), wherever no metal is in the way and the part lets it, and when that is no longer than up and down.
- **It comes down fast where it has been.** Over a place it has cut before nothing stands any more. So it comes down there quickly to 0.02 in over that place, and at feed only from there. Else it looks for a place close by
  that is free all round (`gauge()`: a square and a half of the map further off than the ball is wide). Beside a wall that neither gives, it comes down at feed as before.
- **Ramps only through metal** (`rests()`): what is air over the start of a layer is no part of the ramp.
- **Beside an upright end of a face** the ball leaves alone what lies further under it than its own radius (`farUnder()`): a shaft there has a cut of its own, and the ball would make a hole as narrow as itself, many times its diameter deep.
  On its way from one pass to the next it goes no more than its radius deeper than both, also outside of the part, where nothing holds it up.
- **At the foot of a slope** the ball touches the slope and the floor at once: a pass that the floor would hold up moves in along the floor, not up off the slope. That leaves less in the corner than before.
- **A corner-radius end mill** (`part_bull.js`). Along the heights of a face it leaves the ridges of a ball as big as its corner and gets as close to the floor, but it is a wide cutter with a quick feed.
  So the biggest ball goes over the face and it goes along what that leaves; a small ball only gets the corners in which it has no room. It is taken when all of it takes at least a tenth less, changes counted, and when no more stays than after the balls.
  Round something its way is longer than the face, as its middle goes further out: `stretchOf()` counts that. Only for faces that have one slope along each height; V grooves and edges begun with a corner rounding cutter stay with the ball.
  How low it gets is worked out exactly on the part's triangles, as for a ball (`drop.ring()` in `dropper()`).
- **Which balls go before a thin one** (`before()` in `part_cam.js`). A thin ball takes the metal over it in very many layers: down a narrow gap it took an hour and more for what a bigger one, sent down first,
  leaves hardly anything of. So for balls under 0.1 in it is looked at place by place how much metal the cuts before leave over each (`overBall()`), and where they have more than 4 minutes to do,
  the best few rows of balls are worked out pass by pass (`longOf()`) and the soonest is taken.
- **Fewer tools** (`part_fewer.js`) may leave the inside corners of a curved face rounder, but no more than 0.06 of a face out of reach that the balls picked for it got to.
- **Straight lines over free-form faces** lie as far apart as the ridge between them allows there: wider where it is level or hollow, closer where it falls off to the side or is round. They end where the face ends, and don't roll over its edge.

What was tried and brought nothing: all the deep layers of a face before its passes, the layers of a few passes at once, and a second, smaller end mill for the places that the first one can't clear: the ball's own time went down by no more than that and its change took.

Minutes to cut, before and after, with a shop's 517 tools; no cut into the part and no rapid through metal in any of them, and no more left on:

| part | all of it | its curved faces |
|---|---|---|
| NIST test part, two versions | 532.7 → 163.8, 327.1 → 158.8 | 397.6 → 28.7, 197.0 → 28.7 |
| a plate with one long fillet | 45.3 → 40.1 | 34.3 → 29.1 |
| a dome with a hole, one with a slot | 19.2 → 12.2, 16.1 → 11.1 | 12.9 → 5.1, 10.4 → 5.4 |
| a cone on a plate | 11.8 → 8.0 | 10.1 → 5.7 |
| a dome on a floor | 9.0 → 3.2 | 7.7 → 2.1 |
| a lofted shape | 8.7 → 4.5 | 7.3 → 3.2 |
| parts with nothing but wide, open curves (the dished tray, the star knob, a bowl) | as before | as before |

`test_part_bull.mjs` cuts the programs in a map of heights of its own and holds that against the part as it was drawn.

### Long programs: turbine wheels and other free-form parts

A wheel with 24 cups is some 500 curved faces, and a ball goes over all of them in passes 0.02 in apart: 300 m of path. Said point by point that was
12 to 28 million letters, and no program longer than 4.9 million was taken. Now each of them gets **one program**, in the usual finish.

- **Few long pieces** (`part_short.js`). A pass over a curved face that follows the measured face says every flat bit of it again. `piecesOf()` lays one straight
  piece, or one arc that climbs as it goes round, over as many of its points as it can. A piece keeps to a band: at most 0.0002 in deeper than the ball may lie there,
  no higher over the part than 0.55 of the ridge between two passes (0.0004 in in the usual finish), and no further to the side than 8 % of the way to the next pass. It is looked at on
  the part itself every 0.01 in. On upright sides and in hollows of the ball's own size the 0.0004 in that the part is measured to is allowed, as before. Where no
  piece fits, the points stay as they were; a pass that would touch after all is drawn point by point.
  At the foot of a steep face the ball is on the floor as well, and that is held to the same 0.0002 in. Held against the triangles of the part themselves, passes are at most 0.001 in in the part at single spots, before and now.
- **A smaller ball goes back only where the bigger one stood off** by more than 0.0006 in, measured square to the face. Before, that was measured in height, and on a steep side nearly everything counted.
- **Few letters** (`writeGcode()` in `part_post.js`). In a pass of more than 200 moves over curved faces a move that goes on as the one before is only its numbers, and only those that change:
  `X1.02Z-.502`. In a program of more than 4 million letters all paths are written like that. Everything else stays `G1 X1.02 Y1 Z-0.502`: that is where people read.
- **The service** reads such a program sooner: a line that is only a move is taken in one look, an arc of a few degrees is 4 chords in the preview and not 16, what can be
  started from a tool on is found in one pass (`_telling()` in `tool_lengths.py`; with 30 tools that held the page up for half a minute at 1.8 million letters), and the page gets half as much.
  The moves are worked out without the console's lock, so the state goes on meanwhile, also when a long program is only looked at in the list; pages that ask at the same moment share them.
- **The page** shows the first 300 lines under a cut that is picked, and how many more there are; the G-code listing has them all.
- **The limit** is 15.9 million letters (`LETTERS` in `part_copies.js`, `PROGRAM_MOST` in `server.py`). LinuxCNC reads a program as it runs, whatever its length. The page is what
  counts, and it gets less now for 15 million letters than it got for 4.9 million before (100 MB where it was 313 MB for the same 4.9 million letters: an arc was 16 chords at least, and each number had 17 digits). Longer ones are refused as before, with the coarser finish as the way out.
  Measured on a PC with three times as much to do as it has cores: from MAKE to the moves in the page 9 s for 1.8 million letters (104 s before), 43 s for 15.3 million (a million moves, 247 MB).
  The service then takes 2.4 GB of memory for a moment, so a small PC should keep to shorter ones.
  The online copy, whose service runs in the browser, opens the longest too: 1.6 GB in its Python for 7.4 million letters, 2.3 GB for 15.3 million, and one to two minutes. Its answers come out of
  Python as bytes (`answer()` in `online-copy/host.py`): as a string they came letter by letter and took more memory than a browser has. A phone will not do it; a program that ends the page is not opened again by itself.

Ten wheels (millions of letters, thousands of lines; the usual finish, the 517 standard tools):

| | letters before | now | lines now |
|---|---|---|---|
| the smallest, 20 mm nozzle | 2.2 | 1.7 | 67 |
| short, 20 mm nozzle | 13.8 | 7.5 | 342 |
| 300 mm | 18.7 | 9.0 | 421 |
| without a centre | 11.8 | 9.7 | 451 (with a cut that could not be worked out before) |
| wheel only | 20.9 | 10.2 | 468 |
| no hub | 21.0 | 11.0 | 530 |
| four of 340 mm | 17.5, 23.9, 26.3, 28.3 | 14.5 to 15.3 | 695 to 729 |

The cut takes no longer than before (1388 minutes for the short one, 1491 before). A program is no promise that a wheel is worth cutting that way: narrow windows between the cups need
end mills of a millimetre, and one of the big ones would take two weeks, as before. The page's clock says so.

LinuxCNC's own interpreter reads the longest of them (15.3 million letters, 790,000 moves) from end to end without an error in 21 s on a busy PC.
They still take a minute or more to plan. The biggest are near the limit: in the *smooth* finish, whose passes are closer together, they will not fit. `test_part_short.mjs`, `test_long_program.py`.

### Ways to make it, and holes with an end mill

Seven sizes of holes are seven drills and a spot drill. On a mill whose tools are changed by hand one 1/8 end mill that goes round in each of them can be done sooner. `examples/parts/drill_gauge.py`
at 5 minutes a change: 9 changes and 3 minutes of cutting with drills, 48 minutes in all; the planner's pick is 3 changes and 16 minutes, 31 in all.

- **An end mill for a drill's holes.** The tools of a drilled cut have the end mills that can bore it, too. One that is picked (`over['drill 0.375'].tool`) makes all holes of that size, tapped, reamed and blind ones as well, as
  somebody wants it so. The cut keeps its name (its key stays `drill ...`), and the drill can be picked again. Where the hole comes out less exact its note begins with "less exact": a cutter of the hole's own size, and one
  that is thinner than a quarter of the depth.
- **The planner's own pick** (`part_bored.js`): when no tool can be dropped any more, one end mill, or two, is tried for all plain holes together, or for those sizes where that is sooner than a drill with its change.
  Which are worth a try is reckoned from each cut's `instead()`; then the whole program is planned with them. Only holes right through, with an end mill of at most 0.9 of the hole and no thinner than a quarter
  of the depth. Reamed and tapped holes, and those with a fit, keep their drill.
- **Bigger cutters** (`bigger()` in `part_fewer.js`): for the cuts that take longest, step by step, first for all that one tool does, then cut by cut; a narrow pocket or window also with a cutter that just goes in, and a small one
  only for its corners. Nothing may get worse for it: metal, corners cut by cut, what a ball doesn't get to, the size of the plate. It is counted in plans and in work (`SEARCH.swap`), never by the clock.
  `swap: false` in the options leaves all of this out.
- **Other tools worth a try** (`offers`): the planner is also asked once what it would take for each cut if a tool change cost nothing, and if it cost four times as much. What differs is tried in the program, all at once and tool by tool.
- **From holding to holding** (`last`): the tool that is still in the spindle after a turn is no change. The next holding begins with it where that is as good, and it is tried for the first cuts of that holding.
- Of two ways to hold a part both are planned first without the search, then the one that is done sooner with it. The other one is searched only if it could still win. What is worked out for one is there for the other (`fresh` in `makeProgram`'s options).
- The pick is called "Least time in all" only when nothing shown is sooner. Where the only sooner ones make something less exact it says "Least time, nothing less exact": such a one is never taken by itself.
- **Ways to make it** (`part_ways.js`): `waysOf(part, o, made)` plans up to three more whole programs with another wish (`o.way`): `drills`, a drill for each size; `mill`, one end mill for all plain holes, also where it is a little less exact;
  `few`, the fewest tool changes; `quick`, the quickest cutting. A way that comes out like another one is not shown twice. Left out is one that gains nothing in anything, that leaves something out, or that cuts more than 12 minutes longer
  for each change it saves. With no real choice there are no rows.
- **On the page** (`next_ways.js`) they stand at the top of "How it is cut". They are worked out beside the page once the program is loaded (`ways_worker.js`), never while a program runs, and on the machine's own computer only
  while the list is open. One press takes another way: its program is there already and is saved as it is, unless something it was planned with has changed. The way is kept with the part (`part_cam.way`) and used when it is made
  again. Below the rows all plain holes can be given a drill for each size, or one end mill, at once. Not for a plate with different parts.

`test_part_ways.mjs` has all of this for a plate with six sizes of holes.

### Press on it, or say it

**A press on the part** in the view, in *Cut*, *Part* and *Compare* and in every holding of a whole part, opens a panel at that place, on a phone at the bottom (`next_here.js`):

- **What it is**: "4 holes 0.266, right through", "Pocket 2.000 × 1.000, 0.4 deep", "The outside" (`part_feature.js`). A hole with its drill and its tap is one thing there, a pocket with its walls as well.
- **Its cuts**, each with its tool and time, and for the one that is picked the few tools it could be made with and what each means for the whole job, as in the list (Ways to make it).
- **What else can be changed**: a thread or a fit for the size of hole, the last cut along the walls or round the outside or none (a little metal stays on then), leaving it out, how sharp edges and curved faces
  are left, and its size where the part has it as a number: that is the field of *Sizes*. A number of the Python is taken for its size when it is as big and its label speaks of such a thing ("Bolt holes, diameter"); nothing is guessed besides.
- **All that are alike or only this one**: pockets with the same name are changed together unless *Only this one* is pressed, and what a tool means is worked out for all of them. The holes of one size are one cut of the planner:
  they are always changed together, which the panel says.

Nothing is made at once. What is chosen has an amber mark on the part, in *Cuts* its row is marked, and **Make it with the changes** makes it. The panel keeps nothing itself: `next_cuts.js` (`touched`) has the choices for both, and while the
panel is open the tools stand there and not in the list. Speed, feed and the planner's notes are in the list (*Speed and more*).

Which cut made a place is told from the moves (`next_pick.js`): the last one whose cutter touches it with its end or its side, a ball with its round end, a pointed cutter with its slope; in a whole part in whichever holding that was. A cut that is
left out has no moves: the list has its places (`at`), so that a press there finds it and *Cut it again* is offered. Where nothing is cut the panel says so. A part that is still a list of features has no list of cuts; there the panel has the sizes only.

**In words**, to the assistant: "drill all of them with one end mill", "hold it in clamps", "no spotting", "use the 1/4 for the pockets", "only from the top", "three of them". It has a tool for that, `change_plan` (`server/assistant/plan_change.py`), beside those
that make a part, and is told how the part is cut now: every cut with its tool and what else it could be made with, its holes, holdings and how many. What is asked for is held against that list at once. What can't be done is refused in plain words
("T7 1/2 end mill can't make it: slot 1.000 × 0.200. What can: T1 1/8 end mill"), and the assistant passes that on. What can be done waits for the page, one page takes it (`plan_take`), puts it into the list and makes the program (`next_plan.js`); what goes wrong in
making it stands on the page, not in the chat. *Back to how it was before* takes it back. These sentences and their like are understood without an AI, too (`simple()`): only whole sentences that say nothing else, so that no description of a part is taken for one.
Not in words so far: one hole out of several of a size, speeds and feeds, how the jaws grip, and leaving out the side that comes first.

`test_next_here.mjs`, `test_next_plan.mjs`, `test_plan_change.py` (with `pretend_claude.py`: no key and no network).

### Several of the same part in one go

**How many** on the card of the loaded part (the new page; `copies` of `makeProgram`, `part_copies.js`). One part is planned, once,
and written for each of them: every tool does all of them before the next one comes in, so there are no more tool changes than for one.
A program for several made from one for a single part goes beside it (`NAME_M`); another number on that one makes it again in its place.

| | |
|---|---|
| **From one plate** | rows and columns out of one block, the last row may be shorter. Between two parts is one slot, 1.4 × the outline cutter wide (a 1/4 to 1/2 in one, by the part's size), or more when another cutter reaches further out; each part is gone round in it, and where the neighbour on its left or in front has cut the slot before, that is not gone through again, and the cutter comes into the rest from there, without a ramp (`part_shared.js`): with two such neighbours the way round takes half the time. The page works out the plate's size with 1/4 in of rim, or takes a typed one and says how many fit. X0 Y0 is the plate's left front corner. The top is faced once, all of it. Tabs hold every part: in a shared slot one tab holds both neighbours, so it stands where the sides of both touch it; where there is no such place a rib of 0.1 in stays between two slots. A thicker plate leaves them on a slab, a declared vise leaves them joined by what it grips: the program says so, and they are sawn off |
| **In vises, a fixed distance apart** | the same program again at each vise, an inch up between them. The distance is typed; less than the block and the cutters' way round it need is refused (a face mill reaches far out). The vises themselves are not known |
| **In vises, each with its own zero** | up to nine: G54, G55, ... (E1, E2, ...), each with its own X, Y and Z zero. Before the tool goes across to another one it goes up an inch over every one of them, as one that is higher may stand on the way. A conversational program can't do that: there it goes from each to the next, an inch over the higher of the two, and back the same way, so the vises are counted along their row. Every tool starts at the first vise, and goes back there before the change: how far the next one hangs down is not known yet. Get ready to cut goes from vise to vise and sets the zero of each there, with the same tool, while the first offset stays the active one |

- **G-code** has the coordinates of each part written out, with `(PART 2 OF 6)` before them: no subroutine, no shifted zero that a stop
  in the middle would leave behind, and it can be started from any tool as before. The list of cuts shows each cut once.
- **Conversational**: the tool's events once, then the control's own Repeat (6) of them, one across and one deep; the way round
  the part up to four times, for the first one, those with a neighbour on the left, in front, and both; with zeros
  of their own the events are written for each vise.
- The part is planned as if the plate had no end near it, so nothing comes in from the side, and what the cutters reach round it
  (`reachOf`) is what the parts are kept apart by.
- **Refused**: the other side with the parts still in one plate (*Make the other side* makes it for one at a time, or choose vises),
  a part whose way round can't be cut, and programs that get too long (4.9 MB, or 190,000 events).
- **The check** looks at every part in a plate; in vises at the first one, and says that the others have the same moves. The 3D view shows
  the first vise's block only.
- `test_part_copies.mjs` cuts whole plates in a height map against the exact part at every place: too deep, at rapid through metal, into a
  neighbour's place, held to the last. `test_part_tabs.mjs` asks of every place under the cutter's edge whether it is gone, wherever it comes down quickly in a neighbour's slot.

A number that is typed and not made yet stands on the big button ("Make 3 at a time"), and nothing is cut before it is made or taken back. Before another side is made or another program is opened, the page
asks when something typed for this one (how many, sizes, tools for the job, how it is held) would be lost. The other side of parts out of one plate is for one at a time, as they are apart by then: the card says how
many there are, and offers as many vises.

### Different parts out of one plate

Two of this bracket, four of that spacer, in one clamping (the new page; `next_nest.js`, `part_nest.js`, `part_nest_make.js`, `plate()` in `mill.py`).

- *Beginning one:* New, *Several parts from one plate*, **With other parts in one plate** under *How many* of the loaded part, or several drawings picked or
  dropped at once, which are then asked about. In it go programs of the list that have a part (from a drawing, from Build, in Python), STEP files (the best side up, each part of
  an assembly with as many as there are of it) and DXF or SVG drawings. What was left out, or changed in tools, speeds and threads, in a part's own program is so in the plate, too, but for
  the way round it. A plate that was begun makes way when another program is opened, and goes on where it was with *Go on with the plate*; **Cancel** leaves it. The shapes of those are cut as their layers say, else right through, and the plate's thickness is
  theirs (the first drawing that says one gives it): to choose depths make the drawing's own program first and take that. For each part: how many. A part goes on with its own Python and its own unit.
- *The plate:* its size, or nothing: then it is worked out, about square, with 1/4 in of rim. Its thickness, or nothing: the parts'. A thicker one is faced first,
  all of it at once. *Between parts* and *To the edge* are at least that; without them it is what the cutters need. *Held* puts clamps on the rim, which grows for them; they are as big as those last typed for a drawing.
  *Program*: G-code or conversational, as on the card of a drawing.
  The tools go a little under the plate (the notes and Get ready say how far), so it lies on a board that may be cut into.
- *Another thickness* than most of the parts have is said at the list, in 1, and *Next* and *Make it* lead there: `oddOnes()`.
- *How they lie* (`layOut()`): rectangles, each part's own box and as far as its cutters come round it, 0.1 in of plate between two of those. Turned by 90° where that helps. Up to some
  hundred orders are tried, and the one is taken that uses the shortest strip of a typed plate, so that what is left of it is in one piece. It is drawn on the card and shown in the view
  before anything is planned. What does not fit is named, with the size that would do. In a plate that is a little small the ways round the parts are cut with
  a 3/8 or 1/4 in cutter instead of 1/2.
- *The program:* every part is planned alone, as one in a plate without an end (as for several of the same), with a slot of its own and tabs in it. Then the parts' lists of tools are
  brought into one order with as few changes as can be found (`together()`): each part's own order stays, so spot, drill and tap or roughing and finishing never change places, and
  no part is cut round before all of them are finished inside. A tool goes from part to part by the shortest way it finds. Whether fewer tools would do is looked at for all of
  them together. G-code and conversational alike; no Repeat is used, so a conversational program with many parts gets long.
- *Refused, with the part's name:* parts of another thickness than most of them, a part with work on another side (**Make only its top side** makes that and leaves the rest; the notes and the check go on saying what is still to do), whatever the
  planner refuses for one part, such as a T-slot that is open at its end, more than 100 parts, and programs that get too long.
- *Afterwards* the card has **Parts out of this plate**: other numbers, another plate, one more part, and it is made again in its place. Its Python is a list of the parts' own scripts, their STEP
  files are kept one after the other in one, how many and where is `nest` in the kept choices: so **All of it (.millpart)** has everything. *How it is cut* lists every cut with the part's
  name, and tool, speed and leaving out can be changed there. What a hole is (a thread, a fit), broken edges, engraved text and sizes are changed in the part's own program, and the
  plate is made anew with that. A plate has no other side and no soft jaws.
- *The check* holds the cut against all parts at their places and names the one where it is worst. Metal left round the parts counts as tabs only as far as their tabs reach.
  The setup sheet has the plate with the names on it, and the sizes to check of each part; *Measured* asks for those as well.
- `test_part_nest.mjs` and `test_nest.py`; `tests/helpers/plate_check.mjs` cuts a plate's G-code in a height map of its own and looks for cuts into any part, rapids through metal, parts that nothing
  holds, and the edge and the clamps.

`part_holes.js` finds the holes and `part_pockets.js` the pockets with their paths (`part_offset.js`: curves at
a distance from the walls), `part_outline.js` the outside, `part_chamfer.js` the chamfers (one round a pocket in a side goes round its ends, too: those are upright walls for the top, but something of the part lies over them, so nothing cuts them from there), `part_vee.js` the V grooves, `part_surface.js` the curved faces, `part_bull.js` which cutters go over them and `part_face.js` the facing, `part_engrave.js` the engraving, `part_carve.js` the V-carving, `font_ttf.js`, `sign_text.js` and `text_on_part.js` letters of a font, `part_adaptive.js` the light, quick cuts, `part_rough.js` which cutters clear a place, `machine_time.js` how long a move takes, `part_check.js` what stays uncut, `part_tight.js` tight sizes, `part_piece.js` a piece between its two sides, `part_sides.js` the sides a part needs and what is left for each, `part_materials.js` the materials and `part_noted.js` what one needs as a note, `part_cam.js` plans the cuts (knowing nothing of either kind of program),
`part_post.js` writes them, `part_program.js` is the section on the page.

How it runs (`part_engine.js`, `part_worker.js`): real build123d on Pyodide, in a worker inside a
sandboxed frame with no network and no way to the console's service, so a pasted script can't move the
machine. The files it needs for a first part (about 49 MB, `part_files.js`) come from jsDelivr and PyPI, all asked for at once,
each checked against its hash. The browser keeps them, and after that it needs no internet, where the page is opened at `127.0.0.1` or over https; at another computer's `http://` address the browser doesn't keep them, and each new page load fetches them again. Starting it takes
about 5 to 7 s (`READY` in the worker), a RUN then well under a second for a simple part. What that rests on:
- *Pyodide's text is changed while it is loaded* (`onlyNewNames`): after each of build123d's hundred libraries it looked through all names of all of them, which took longer than all the rest. A Pyodide that reads otherwise is
  used as it is, and the browser's console says so.
- *A library is loaded when something imports it*, not all of them beforehand.
- *What hardly any part needs comes later* (`LATER` in `part_files.js`: scipy, ezdxf and what reads SVG, 16 MB). build123d finds a name for each thing it imports from there (`SOON`). When a script comes to use one, the
  real ones are fetched, build123d starts anew with them and the script runs again from its beginning, so the part is the same. `cKDTree`, which every wire asks for the ends that lie on each other, has a small one of its own.
  Some time after the first part they are fetched to the browser too, over a good line, for the day without internet. `test_part_worker.py` runs all of this with a real build123d.
- *What Python compiled is kept for the next start* (`KEEP`), handed over before any script has run, so that no script can leave something behind.

When it begins (`soon.js`): at once with *+ New*, *Build*, Python, or a drawing over the page; else when nobody has touched the page for a second and the files are here already, or for five seconds and the line is known to be a good
one that nobody pays for by the megabyte (the public copy goes by how fast its own files came). Never before the first picture, and never while a program runs. Meanwhile the steps are said with their seconds, in the view for a part that is built by hand (`#coming`), else in the panel (`#doing`).

Python takes about a gigabyte once it has made a part: its libraries are 100 MB of code, which the browser keeps in its own form and works on. It gives none of that back but by ending. So it ends (`mayStay()`, `rest()`)
a moment after each part on a phone and on a computer with 4 GB or less, elsewhere after a part with more than 20000 triangles, or when a program is being planned for longer than three seconds (`whenLong()` in `make_away.js`). It begins again when a size is typed (`typing`), or with the next part. The files of its libraries are emptied as soon as they are loaded (`SHED`). The other ways to make a part are not worked out while Python makes one, and
a planner that has nothing to do after a long planning ends before the next one, or Python, begins. What the planner itself keeps for a part with very many teeth, holes or moves is held down by `test_memory.mjs`.

While a program runs on the machine it is
stopped and RUN is off. 3MF files, rendered materials and notebook output are left out of build123d.
A part that was built before comes at once, without Python (`part_kept.js`): the browser keeps the last 80, by a key that says all they depend
on (the script, `mill.py` and its letters, the STEP file). Of the script only what the shape depends on: comments don't, nor do the `setup()`, `vise()` and `clamp()` lines
at its end, which are read without Python (`endOf()`; which sides are up does count, for threads that are given by their size). So a program that was planned and wrote its clamps into the script
doesn't build its part a second time. A script in which one of these depends on something else goes by all of its text, and so does one of which Python says otherwise than what was read.
Whether a part is sheet metal is asked right after it was built, while Python still has it (`sheetOf()` in `part_engine.js`), and kept with it. The public copy brings those of its examples along: `online-copy/prebuilt.py OUT_DIR`, run with build123d's Python after `online-copy/build.py`.
The last step, `online-copy/by_version.py OUT_DIR`, puts all scripts into a folder of their version (`v/VERSION/`), which browsers may keep (`_headers`), so that the public copy opens at once the second time and never mixes two versions.

**The public copy shows its first part before its Python runs** (`online-copy/first_answers.py`, `offline.js`). `build.py` starts the service of the bundle once for each program that comes
with the page, asks it what the page asks at its start (`QUESTIONS`) and writes the answers and the first state to `first/PROGRAM.json`. `offline.js` answers from the file of the program that was open last,
the default one for somebody new. Python is loaded behind it, after the page's own files. It boots with the same program and the same `seed` for its versions, so nothing is loaded a second time when it takes over.

**When the network goes meanwhile** (`network()` in `offline.js`) the page stays as it is and can be turned and played, a line says that there is no network, and Python is fetched again when the browser says that the network is back, when *Try again* is pressed, or after fifteen seconds. A part of the page that was not fetched yet says the same (`later.js`), and a check that could not be made is made then. When a file that the page itself needs was still coming, the first picture stays, the status line says it, and the page is loaded again once the network is back (`halfThere()`).

- What only the service can do (opening another program, saving, a changed size) waits for it and is done then. If somebody pressed something, the page says "One moment, still loading".
- With programs, jobs, earlier states, tools or prices of their own in the browser, somebody sees the loading screen and then theirs, as before.
- The page names the mark of its bundle (`data-mark`); answers with another mark are not used. `current.html` and `classic.html` wait for the service as before.
- If Python does not start, the message comes over the picture.
- **The programs of the examples come after the start** (`split()` in `build.py`, `programsLater()` in `offline_host.js`): `bundle.json` has the one that opens first, and of the others only size, number of lines and title,
  which is what the library shows. Each is fetched when something reads it, and all of them, one by one, a few seconds after the service is up. After that the open page needs no network for them.
  Until then a program that can't be fetched is refused with a sentence that says so, and it goes on trying. A file that is written over (somebody's own work on an example) is not fetched any more.
- A new question at the page's start only waits, but then the first picture may wait with it: `test_offline_first.mjs` runs the page on these answers alone and names what is missing.
  `test_offline_first.py` holds them against the service.

To move to a newer build123d, replace the list in `part_files.js` as a whole and run a script with a
fillet, a `tapped_hole`, a text and a `make_hull` (that one needs scipy). The browser's console must not say that Pyodide reads otherwise now: then `NAMES` in `part_worker.js` has to follow it.

**With clamps** (new interface, *Held* on the card of a drawing or of a part from Build; `next_clamps.js`, `part_clamps.js`, `clamp_view.js`). For plates,
which are mostly held at their rim.
- *Where they go:* by themselves, with the program: on the rim that is left round the part, farther out than the slot round it and the facing beside it reach. Two at
  the ends of a small block (up to 6 in), four or more on a big one. They hang out over the block's edge, as strap clamps do, and reach in over it by 3/8 to 1 in. How big one
  is, is typed once and remembered (1 across, 1.5 long, 0.75 high, or 25 × 40 × 20 mm; high is with its bolt). With a rim that is too narrow the
  card says how big the block has to be, and a button takes that size, the next wider bar when the block is a standard bar. When the block is as big as the
  part they stand on the part itself, at places on its edge where nothing is cut.
- *Moving them:* as long as their lines on the card are open they stand round the finished part, too, and always beside the cuts and in Get ready. Drag one in the 3D view (it slides along at its height, on a grid of 1/4 in or 5 mm), or type where its middle is; × takes one off, *One more clamp* puts one
  where the others are far away. Then *Make it again*, as for all that is changed on the card. While it is dragged it turns red where the program as it is would run into it.
- *The program* (`roundClamps()`): travels 0.1 in over them, and nothing comes nearer than 0.1 in to their sides, at any depth: beside the block a clamp is taken as going down
  to the table. Pockets are cleared round them, chamfers, curved faces and broken edges stop beside them. The top is faced with an end mill between them, as a face mill takes all of
  the block. What can't be cut because of one is left out and said with its place, and stops nothing else: a hole under it, the way round the part, facing when it stands
  on what is to come off (the top then stays as it is). Conversational and G-code alike. The program's own comment lists them.
- *The check:* `clampHits()` takes the moves of the finished program, whoever wrote it, and the clamps' boxes: "T7 runs into the clamp at X1 Y2" is then what the check of the cut says
  first, and that clamp is red in the view. It knows the cutters, not their holders: how far a tool must stick out counts the clamps that its holder passes over
  (How far the tools reach).
- *Several from one plate:* they stand on the plate's rim, which grows for them. In vises each has its own.
- *In the part's Python* they are `clamp(at=..., size=...)` lines under `setup()`, in the model's coordinates; the comment behind each says where that is in the program, and the card reads
  them back. A program for another side has none of them. With another block, or other sizes of the part, they are placed anew when they no longer stand on it.
- `makeProgram()` takes `clamps: {size, at}` (inches, `at: null`: it places them) and gives `clamps`, or `need`, the size of a block with room for them.

**Clamps that are moved halfway** (*Move the clamps halfway* under the clamps on the card; `part_moved.js`, `next_clamps.js`). What is under a clamp and beside it can't be cut. With this
the program cuts all it can, waits while the clamps are put at other places, and cuts the rest.
- *Two sets of places:* the second one is found when it is made: at the block's edges, where nothing is left to cut, on flat metal, beside the first ones (for a while both are there), and
  on the part itself when it comes off its rim. *First places / Second places* shows one of them, the other stays in the view, dark. Both are dragged, typed, added and taken off alike.
  When the clamps are in the way of nothing, or no second place would hold it, it stays one program, and the card says so.
  Where the rim is too narrow for clamps they can so be used all the same: they stand on the way round the part.
- *The first half* is cut as far as the clamps let it: the way round the part and over its top in pieces, each gone down to in a ramp along itself (`cutShort()`), where
  a program without a second half leaves all of it out.
- *It is held all the time:* where the way round the part would be cut through before the stop and the first clamps would then hold only what is round it, bridges from them to the part stay for
  the second half (`bridges()`, `holds()`, looked at in the map). When that can't be, it stays one program. Second clamps with nothing under them are refused.
- *The stop:* the tool goes up, coolant and spindle stop, it goes over the corner of the block that is farthest from all clamps, and the program waits (`M0` with a message in G-code;
  text events and `M0` in a conversational program). The machine to practise with, and the copy online, wait there too. After it every tool is changed in anew, also the one that is in: so a run can be begun again there.
- *The second half* is planned as if the block were whole, with the second clamps on it, and then what the first half has cut already is taken out of it (`stillToCut()`): so there is
  never more metal than its moves were planned for. What it cuts again is 0.12 in before and behind such a place. Only the facing is counted on, and only
  when a map of the heights shows that nothing of the top is left.
- *At the machine:* Get ready asks for the first places, and says how many more clamps are needed later. At the stop (LinuxCNC names the last move before its `M0` as the line it is on: `stopLines()`) the page says "Move the clamps" and where to, the view shows them there, and the main button, *Clamps are moved: hold*,
  has to be held as at a tool change. A run that was stopped there or later goes on with a tool from after the stop, and asks for the second places first; one that begins before it asks for the first ones.
- *The check* judges the whole cut, with each half's moves held against the clamps that stand there at that time; what neither half gets to is said. The setup sheet has both sets.
- In the part's Python the second ones are `clamp(..., moved=True)`. `makeProgram()` takes `clamps: {size, at, second: {at}}` and gives `second`, or none when they were not moved.
- Not for several parts at once, nor for another side's program. T-slots and grooves are left out where clamps stand on the way round the part. Planning takes two to three times as long.

**Soft jaws as a program of their own** (new interface, on the card of a second side that is a program of its own; a program for the whole part cuts its jaws itself, see there): SOFT JAWS TO HOLD IT makes a program (`NAME_J`) for two aluminum jaws, clamped
on a spacer and cut as one block, with a pocket of the part's shape as it lies there: a hair bigger, with round reliefs in its sharp corners,
a quarter of the part's height deep (`jaw_deep`, one of its sizes). Its X and Y zero is that of the second side, so only Z is set again.

**Zero with an edge finder** (new interface, the zero step of Get ready; `next_finder.js`): with a finder, a pin or the cutter itself
touching the block's left, right, front or back, a tap on that side sets X or Y there, half the finder's size counted, whatever the
program's zero is. With two opposite sides touched it is the middle between them, and the page says how wide the block really is.

### Zero with a touch probe

New interface, the zero step of Get ready, below the edge finder; `touch_probe.py` in the service, `page/get-ready/next_probe.js` on the page.
The control finds the place itself. **It was tried on LinuxCNC's own motion with a pretend probe and block only, never on a real machine**, and the page says so.

1. Once: the probe's tool number, which no cutter may have, and the size of its tip (none is suggested: half of a wrong size is in every side). Press "Keep it" again after a new tip, also one of the
   same size: it may be longer, so every cutter is asked for again. A free number is put in the tool table as "touch probe" (the planner cuts nothing with it).
2. "T99, the probe, is in the spindle", then a finger at the tip: the light has to go on and off. That is asked each time the probe was put in, for a cable that is not plugged in is a crash.
3. What to find: a **corner** (X and Y), the **middle** between two or four sides, **one side**, the **top** (Z), the middle of a **hole** or of a **round boss**. Offered first is what fits the
   program's zero: at a corner (or up to 0.3 in inside it), in the middle, or somewhere inside the block (a hole); with X or Y set, what finds the other one; with both, the top. Corner, middle and boss touch the top first, to know how high it is; "Set Z too" uses that (it is ticked when every cutter's length is known against the probe).
   A program without a known block offers the hole, the boss, and the top where its cuts say that this is Z zero; a piece sawn out of a plate only the hole and the boss.
4. The page says where the tip has to stand, how far it goes and which way. Jog it there and hold **Hold to probe**; the same button is then **Stop**.
5. For the next block the zero step is opened again, done as it is: the probe (and the edge finder) are there, the top is offered.

X, Y and Z are set as the block's sides are in the program, whatever its zero is, in the program's work offset, or in that of the vise whose step is open. The size found stands beside the planned one.
When they are more than 0.1 in apart (a hole or boss: 0.04 in), nothing is set until the operator says that it is the right block.

**How it moves.** The service sends single moves by MDI, one axis at a time, one after the other; LinuxCNC makes them and stops at a touch by itself. Every way is a `G38.3`, so a clamp stops it too, and
that ends the cycle; only the step back from a touch (0.05 in, the way it came) is a `G1`. Each side is touched at 10 in/min to find it and again at 2 in/min, which counts; the two must agree within 0.01 in.
**One side** does not know where the top is, and a tip that is not deep enough meets the block's edge with its round underside, up to half its width too far in: so that side is touched once more 0.03 in
higher, and must be at the same place within 0.002 in. Between places it goes 30 in/min; a feed turned up does not make it quicker. It looks 0.5 in down for the top and 0.5 in for a side it stands beside, goes 0.25 in clear of the block, and the numbers are
constants at the top of `touch_probe.py`. That the cycle stays inside the travel is looked at before it goes out.

**When it does not work out** (nothing there, the wrong way, the block another size, Stop, Reset, E-stop, power, a stopped cable), nothing is changed: the zero is one `G10 L2` line at the very end. While it
measures, the console takes no other command that moves the machine. It is refused when the machine is not homed, busy, in SIMULATE, the spindle turns, the probe's input is on already, the work offset is
turned, or cutter compensation is on. With the probe in, the console does not start the spindle, also not by a typed M3 or M4, nor a program that begins without a tool change or at a later tool. A page that is closed does not stop a cycle; it ends by itself. Jogging the tip into something is stopped by LinuxCNC itself, with a message.

**Z and the cutters' lengths.** The probe is a tool with a length of its own, and Z zero set with it counts from that, as with any tool (`tool_lengths.py`). A cutter is taken as known only if it was measured
in the same set as the probe: a shop whose tools stay in their holders measures the probe and the cutters once, and from then on the probe sets Z for all of them. Every other cutter is asked for before it
cuts; the page says which. A program that uses no tool lengths can't have its Z from a probe, and is told so: X and Y still can.

**What the machine needs.** The probe's signal on `motion.probe-input`, TRUE while it touches (LinuxCNC's own pin for G38; a probe that opens at a touch needs a `not` between). For example, with a debounce
of a few cycles against chatter, which makes every touch that much later: `net probe-in <the input's pin> => motion.probe-input`. When nothing drives that pin, the page says so and nothing moves.
LinuxCNC also ends any ordinary move, a program's too, when this input comes on: a probe that is unplugged or lies in its box must not switch it.
Only the simulator's configuration has it: whoever wires a probe to a machine adds that line to that machine's HAL file. Then try it with a finger at the tip and a hand at the E-stop, high above the table, before a block is under it.

**In the simulator** there is a pretend probe (`linuxcnc/practice-machine/pretend_probe.py`, a HAL component): "A finger touches it" and "Put a pretend block here" stand among the other buttons there. The block lies
where the chosen find wants it, a bit off its place and up to 0.03 in off its size, and is gone when another tool goes in. The online copy has no machine behind it and says so.

**Checked on LinuxCNC:** `bash tests/linuxcnc/run-probe-check.sh` runs the simulated mill with a pretend probe over a block with a hole and a boss (`probe_part.comp`), asks the service for every find over
HTTP, and compares the work offset with where the block really is; then nothing there, a wrong way, a clamp, Stop, Reset and E-stop at any moment (`PROBE_CHECK_STOPS=20`: twenty of them), other commands in between, millimetres and G91. `--metric`: a machine in
millimetres. Its last test is the page itself, loaded without a browser (`probe_page.mjs`), and an operator who presses its buttons.
Names of tests (`edges stops`) run only those. It needs no window and leaves another LinuxCNC on the computer alone.

### Tool lengths on a tool setter

New interface, the step "T7 length" of Get ready; `tool_setter.py` in the service, `page/get-ready/next_setter.js` on the page. The tool goes down on a switch, and the control works its length out: no paper,
no gauge, one held button for a tool that was there before. **It was tried on LinuxCNC's own motion with a pretend setter only, never on a real machine**, and the page says so. Whoever has no setter sees one folded line,
"With a tool setter". A tool can always be measured by hand instead.

Two kinds, told once under that line:
- **Fixed on the table**: a switch that stays where it is. How wide its top is, and on which side of it there is room for a wide cutter. Its place is shown once: jog a narrow tool over its middle, "It is here".
- **Loose plate**: a plate of a known thickness with a wire, put on the block for each tool. It needs no place and no first tool; the height of the surface under it stands in the field, as for a measurement by hand.
  In the zero step it sets Z with the first tool, too. Nothing is started, the spindle neither, until somebody has said that plate and clip are away.

**A block with a fixed setter.**
1. Set Z zero with the first tool, by hand as ever. Its length is known then.
2. "Setter": that tool touches the setter once, which ties the setter to this zero.
3. Every other tool is measured on the setter when it goes in: "Hold to measure T7" stands where "T7 touches" did, before the run and at a tool change (Measure T7).
4. Where tools stay in their holders, "Measure the tools of this program now" does them all before the run, and the page names the next one to put in. The next block needs its zero only, set with any of these tools.

**Why one tool has to touch both** (the whole arithmetic is at the top of `tool_setter.py`). Tool T touches the setter with the spindle's nose at P(T); its length in the table is z(T) = P(T) - E, and E is the same for all tools that
were measured against one another. One tool whose length is known gives it: E = P - z. It is kept with the lengths (`tool_lengths.py`) and ends with their set (a Z zero that was typed in, or set with a tool nothing is known of), with a
new home, and with another place of the setter. Then no length is worked out, and the page says what to do. A touch probe can't tie it (a probe trips where it touches, a switch a little lower), nor a tool whose length was only
taken from the table: after a zero with the probe, one cutter is measured by hand.

**How it moves.** To the top of Z's travel, across at 60 in/min (first X, then Y), down at 30 in/min to 0.3 in above the place where this tool touched the last time, on at 10 in/min, once more at 2 in/min, which counts, and back up. It never goes
further than 0.3 in below that place. A tool that was never there goes in three steps, each with the button held: up; across, after a look whether its point is higher than everything on the way; then it is jogged to less than 0.5 in
above the setter, and goes down at most that far. The same after a new home (the first tool also shows whether the setter's place is still right; when it is jogged to the middle, that is the new place), and after a tool did not
touch where it should have. Tools that don't stay in their holders need 2 in of room over the setter to go there by themselves.
**A cutter that runs into a clamp stops nothing:** the page says how far the point will be above the setter, the block and the clamps it knows of, and asks when that is less than 0.5 in; for the rest somebody has to look.

**Where it touches.** Narrow tools, drills, points and balls with their middle. A flat cutter that is wider than the setter is hollow there: it stands beside, its rim over the setter, one tooth turned over it by hand (a box to tick; the spindle never
turns). Saws, fly cutters, boring heads, counterbores, key and corner-rounding cutters, wide taps and reamers, and tools without a diameter in the table are measured by hand, and the page says why.

**Is T7 still as long?** (below the list, for the tool that is in): after a run or a break it goes to the setter again. Shorter or longer than before by more than the limit (0.005 in, under "Change"), or not there at all: the page says so, and its
length counts no more, so it is asked for before that tool cuts again. This needs a fixed setter.

**When it does not work out** (Stop, Reset, E-stop, power, the wire, the switch hangs, pressed by somebody on the way, two touches more than 0.01 in apart, a changed zero, tool or program), nothing is changed: the length is one line at the very
end. A tool that is more than 0.3 in longer than the last time is asked about first. The setter is tested with a finger before it is used, again after the power was off; a plate for each tool.

**What the machine needs.** The setter's switch on `motion.probe-input`, TRUE while it is pressed, as for the probe (above); with both, an `or2` between, and a probe that lies in its box must not switch it. LinuxCNC ends any ordinary move
when that input comes on: a chip that falls on the setter would stop a program, so cover it. Debounce makes every touch later by the same amount, and that is in none of the lengths.

**In the simulator** the pretend setter stands where "It is here" was pressed (`linuxcnc/practice-machine/pretend_probe.py`, `pretend_block.py`), every tool number has a pretend length of its own, "A finger presses it" is the test, and "Pretend it broke"
shortens a tool by 0.03 in. Z goes up to 15 in there, so the ways take their time. The online copy has no machine behind it and says so.

**Checked on LinuxCNC:** `bash tests/linuxcnc/run-probe-check.sh setter` (`--metric`: a machine in millimetres): nine tools of known pretend lengths, two of them wider than the setter; the next block, a new home, a broken, a longer and a
wrong tool, tools 2 in apart, a second vise, a wire that breaks before and after the quick touch, a hanging switch, stops at any moment, a run in the air in force (refused until the heights are back), other commands in between, millimetres, G91 and G92, the plate, a run that stops for T2, measures it and goes on, and the page with an operator who presses its buttons.

**For what else is measured by touching:** `touch_moves.py` has the moves, the guards, the finger test and the thread, `page/get-ready/next_touch.js` the page's parts, `tests/linuxcnc/live_page.mjs` the page without a browser.

### Measure the finished part with the probe

New interface: **Measure it with the probe** in the section Program (Overview), for the part that is still clamped after its run; `part_probe.py` in the service, `planner/touch-probe/part_measures.js` (what and where), `planner/touch-probe/touch_plan.js` (free ways) and
`page/get-ready/next_inspect.js` (the page). **It was tried on LinuxCNC's own motion with a pretend probe and block only, never on a real machine.** G-code and conversational programs alike: it goes by the part, not by the program's text.

1. The probe goes in the spindle and is touched with a finger, as for the zero. Once it is asked how long its thin stem is: it never goes deeper than that beside metal.
2. A list of sizes, those that matter ticked: fits, the length and width when both sides stand free, one size of each cutter, the deepest floor. Alike ones are one line ("one of 4", "All 4"). Below it, what is not measured, each with the reason.
3. **Hold: the tip goes over it** (up to the top of Z's travel, then across, after a question), or it is jogged there. Bring it down to less than 0.5 in above the part's top, and **Hold to measure 6 sizes**.
4. The table: wanted, measured, off by, good or not good. "Good within" is typed (0.005 in or 0.1 mm at first) and kept in the browser. The last run of this program gets one line in the run log: "Measured 6, 5 good: Bore 0.5 in 0.0031 in too small".
5. **Put the cutters right with that** puts the measured sizes into *Measured, and it is a little off*: that writes the cutter's true width into the tool table and makes the program again. A size counts for a cutter only when one cutter alone made it.

**What can be measured:** bores and round bosses (four touches, the last two through the middle that the first two found), widths between flat walls along X or Y (pockets, slots, windows) and round what stands free (bosses, walls, the part itself), and floors,
counted from the top, where the first touch is made. Not: threads, slanted walls, other directions than X and Y, the part's height (its underside lies in the vise), and what the tip can't reach: too narrow, too shallow, the stem too short,
metal left there, a clamp or a jaw in the way. The sizes come from the part's own faces; the free ways from the piece as its cuts leave it, so a pocket that was left out is seen as metal. When it isn't known how the part is held, the outside is offered, not proposed.

**How it moves.** Every move ends where something is touched (`G38.3`), but for the step back of 0.05 in: 30 in/min from place to place, always above everything that is known, 10 in/min from 0.1 in before the wall, 2 in/min for the touch that counts.
A touch where nothing should be, and none where something should be (0.06 in behind its place at most), ends all of it: the wire may be off. What was measured until then stays in the table. Nothing is written but the line in the log.

**The tip's true width** ("Find the tip's true width"): a ring, a bore or a block of a known size is measured, and what it comes out wrong by is the tip's. Kept with the probe, and used for zeros too; the cutters' lengths stay known. More than 0.02 in is refused.

**In the simulator** "Put a pretend part here" puts a bit of wall or floor where each touch is meant to come, a few thousandths off (`pretend_block.faces()`).

**Checked on LinuxCNC:** `run-probe-check.sh sizes sizes_end piece tip_width piece_page` (`--metric` too): sizes of a pretend part against its true ones, also when it lies beside its place; Stop, E-stop, a wire that breaks, metal in the way; a piece that lies
elsewhere, the zero moved after a yes; the tip's width; the page with an operator who presses its buttons. In node (`test_part_measures.mjs`) every way is walked by a ball over the heights of the piece, by code that shares nothing with the planner.

### Sizes that must be right

New interface, 2 Cuts: **Sizes that must be right** (`page/part/next_tight.js`, `tight_text.js`; the planning is `part_tight.js`). "Hold one closer" picks a size of the part, and what it may be off is typed as `H7`, `0.001` or `+0.001 0`;
one field is for all other sizes. It is written into the part's Python as `hold_size()` and `tolerance()`, so an assistant or a person can write it there as well. **A STEP file** that carries
diameters with plus and minus limits as data (AP242) brings those along; what the script says of the same size goes first. Not read: distances, fits by their name, and tolerances that are only drawn. Tried with one real AP242 file.

**What is tight:** half of what a size may vary is 0.002 in (0.05 mm) or less, or the drawn size itself is not allowed. All else is cut as ever, and a part without tolerances gets the same program as before, to the letter.

**How it is held**
- *The middle is cut*: drawn 0.750, H7: 0.7500 to 0.7508, so 0.7504. All sizes that one cutter makes on its way round (both of a pocket, and a boss in it) are held together; where that can't be, it is said, and the first one is.
- *A hole* is reamed when a reamer's own size lies in what is allowed (it cuts up to 0.0002 wider than it is), else bored with an end mill of 0.85 of its width or less, also down to a floor. No drill makes it.
- *Walls and the outside*: the cutter for the walls leaves 0.005 in each side (1/40 of its width under 0.2 in), and takes that off in a cut of its own (**TO SIZE**), with that same cutter, three times its width deep at a time, `G64 P0.0002`. It goes round once more where the wall is deeper than three times its width.
  The feed is no quicker than leaves a tooth's mark of 15 millionths. A cutter as wide as its slot can't do that: a narrower one is taken. In conversational programs these are LINEAR and ARC MILL moves, as the frame cycle only cuts to what is drawn.
- *Order*: all that is heavy, the way round the part too when a vise holds it (or when the outside itself is tight), then all tight sizes one after the other, tool by tool, then chamfers, threads and the rest. Out of a block that only tabs hold, what is inside is done before the way round the part, and only the outside's own last cut after it. Always in the holding in which they are cut.
- *Holes to press something in*: `K7`, `M7` and `N7` are known too, up to 180 mm. They are smaller than the drawn size, and the middle of what is allowed is cut all the same.
- *What can't be held is said*, with the reason: no reamer and no end mill small enough, clamps that are moved halfway. What **Check the machine** has measured (how well it comes back, what it loses when it turns round) stands beside a size that is closer than that.

**Stop before the last cuts, to measure** (off until somebody ticks it; one part at a time, held once). The program ends when the first cuts are done and says what each size should measure then. The numbers are typed in, or come from
**Measure it with the probe**, **Keep them for the sizes that must be right**. **Make the last cuts** then makes a program with those and what comes after them, each way moved by what was measured: a bore that is 0.0008 too narrow at the stop gets a way 0.0004 further out.
*All of it again, for the next part* goes back. Why two programs, and not a stop within one with G41 and a new width in the tool table:
- while a program waits at an M0, LinuxCNC takes no other move: the probe could only be driven by the program itself, with nobody holding its button;
- the new ways are worked out and held against the part like all others. With G41 the control bends them itself, in corners too, and nobody has looked at that;
- the tool table stays as it is. (A cutter that is always off belongs into it: *Measured, and it is a little off*.)
- a wrong number can do little: more than 0.006 in each side beside what is expected is refused, two sizes that contradict each other are, and one that is too big already. A size that is good already gets no other cut.

**The size report** at the end: every size with a tolerance, wanted, measured, good or not, to print or save; empty fields are written in by hand. The setup sheet lists the tight ones first.

**Checked on LinuxCNC:** `run-probe-check.sh tight`: a cutter 0.0014 in narrower than the table says cuts a 0.750 H7 bore up to the stop, the pretend probe measures it, the last cut is made with that: the bore is good; without the measuring it is too narrow. Never tried on a real machine.
In node: `test_part_tight.mjs` measures the sizes on the program's own moves, `test_next_tight.mjs` is the page. A program with only the last cuts shows them in a whole block in the 3D view; it is not held against the finished part there.

### Find a piece that was clamped anew

For a program over several holdings: after a turn the zero is worked out from the vise's stop, its fixed jaw and the parallels; the probe can say how far off that is. `planner/touch-probe/find_piece.js`, no page in it:
- `holdingToFind(part, made, n)`: `{piece, o}` for holding n (0: the first) of what `makeWhole()` gives: the piece as the holdings before it have left it, the jaws and clamps where they are.
- `findPiece(piece, o)`: what to touch. `piece`: `{min, max, solid(x, y, z), exact(axis, v)}` in the holding's program, as `pieceIn()` of `part_hold.js` gives it. The top, then the side at the stop and the one at the fixed jaw where they stand free of the jaws,
  else the opposite ones; the longer one twice. Or what is round outside, or a bore, when they are
  there already and the sides are hidden, or somebody wants it (`way`).
- `foundPiece(plan, rows, o)`: "0.004 in off in X, to the right: take the measured one?" (up to 0.05 in), "0.2 in off in X, to the right: is it seated?", "It lies askew", or "It sits where it should" (0.0015 in).
- On the page: `inspect.find(piece, {boxes, res, setup, prefer}, done)` of `next_inspect.js` shows the box in Get ready and calls `done({off, turned, say, text, taken})` once. **Take the measured one** moves the work offset in force by what was measured
  (`{action: "inspect", do: "take", axes: {X, Y, Z}}`); a piece that lies askew can't be taken.
- *In a run, at a turn:* `turn_stop` ends it and puts the holding's work offset in force, which has the computed place; `inspect.find(...)`; whatever was decided, `turn_zero {how: "found"}` takes the offset as it stands then, and the rest starts
  at that holding's first tool.
- A side is felt for from 0.35 in before its place to 0.3 in behind it. Z is said only when the probe's length belongs to the present Z zero (a zero that was set with it); else X and Y only.

### Before every start on a LinuxCNC

`before_run.py` holds the program against the machine that it is about to run on. `late_order.py` refuses an order that begins motion when the page's picture of the machine was more than about 3 s old: every state and ping carries the service's time, and the page sends back the last one it heard (`X-Seen`), so no clocks are compared. Tried in LinuxCNC 2.9.4 with a mill that is not ConvoMill's (`tests/linuxcnc/run-foreign-check.sh`).

- **Refused:** a tool that is not in the tool table; a speed more than a twentieth over the spindle's top speed (*This shop*, and no more than `[SPINDLE_0] MAX_FORWARD_VELOCITY`, which LinuxCNC holds to without a word);
  `TOOL_CHANGE_QUILL_UP` where machine Z 0 is lower than the tool.
- **Said once, and the next press starts,** where something can really move: a tool of another width under its number, for a page that has not shown it; two tools with length 0 where LinuxCNC's own window
  asks for the tool; `REMAP=M6`; G55 and the like in a program that says nothing of them; an offset of another job that a turned part would write over.
- **A holding whose zero is found only at its turn** has its offset 100 in outside of the travel until then (`Turns.shut()`), so that *Resume* on LinuxCNC's own screen ends the run and does not cut at an old zero.
- **A held jog** stops when the page says no more that the button is held (0.4 s), and when the service itself is gone or hangs: `jog_guard.py`, a small program beside it, sends the stop then (0.6 s).

### Run it in the air first

New interface, at the end of Get ready, once everything is set: a quiet second choice beside **Hold to cut**. `air_run.py` in the service, `page/get-ready/next_air.js` on the page. The whole program runs, every move of
it, so much higher that nothing can be touched. **It was tried on LinuxCNC's own motion only, never on a real machine.**

1. **Run it in the air first** opens the height: the program's deepest cut and 0.5 in, counted from the highest thing that is known: the block's top, or a clamp, at its first and its second place. It can be changed, not to
   less than 0.1 in clear of all that, and not to more than Z can go: the page says both. Where there is less room than 0.5 in, the highest that fits is offered; where there is not enough, it is refused with the numbers.
   Vise jaws stand lower than the block; what nobody told the page (a bolt, a hose) it can't count.
2. **Hold to run in the air**: the tool goes straight up by that height, then the program starts. The spindle turns as in the program, the coolant is switched off as soon as it comes on, the feed can be turned up as always.
   Where the program waits for the clamps to be moved, they can stay.
3. As long as anything is raised, a yellow line over every view says so: "In the air: everything runs 0.750 in higher".
4. Then: "The run in the air is done. Now for real?" The zero and the clamped stock stay ticked. It is in no list of runs, wears no tool, and says nothing about feeds.

**How.** `G52 Z0.75`, set before the start and taken away with `G92.1` after the end: a shift LinuxCNC adds on top of every work offset and every tool's length. The program is not changed, so G-code, conversational programs
with their subroutines, a second vise and later tools are all higher by the same. The header of `air_run.py` says why it is not the work offset, the tool table or another program text.

**It never stays by itself unseen.** LinuxCNC keeps such a shift: over M30, a stop, the E-stop, and its own restart (it is in the `.var` file). So the service writes down that it is there before it sets it
(`~/.config/convomill-web/air_run.json`), puts it back whenever nothing runs and the machine takes commands, also after the service or LinuxCNC was started again, and believes only LinuxCNC's own numbers that it is
gone. No program starts for real before that, and no zero or tool length is set. A shift that the service does not know of, from a G92 somebody typed or a program left behind, stops a real start as well: Get ready then has a step **Heights** with **Put it back**.

**Tools.** Each is asked for and measured as in the real cut. For "Measure T2" the heights go back to the real ones first, then the run goes on in the air, and only there: nothing is cut yet, so a start for real is from the beginning.
A program that was to begin at a later tool begins there in the air and then for real.

**What is refused**, with the line: a program that shifts the zero itself (G52, G92, the conversational Position G6), goes to places kept in the machine (G28, G30), goes to a Z of the machine (G53) that is not above the block,
probes, sets a zero or a length where the tool stands (G10 L20, L10, L11, L1), works with `#5221`-like numbers, or calls a subroutine the console does not know. A G53 move to a place above the block stays where it is: it is not higher.
Work offsets a program gives itself in numbers (`G10 L2`, E8 and E9 of conversational programs) are fine.

**What it does not cover.** A start from beside the console (another screen, a button wired to HAL) asks nobody: between the end of a run in the air and the moment the heights are back, less than a second, or with the service stopped,
such a start would run too high. Whether a tool's length in the table is right is no more known in the air than in the real cut.

The demo and the online copy do the same on their pretend machine; the older page has no button for it, and starts nothing while the heights are raised.

**Checked on LinuxCNC:** `bash tests/linuxcnc/run-air-check.sh` runs programs for real and in the air, reads every place the axes go to from LinuxCNC's servo thread, and compares the two ways: G-code with two tools, two vises, arcs, pecks and
a G53 move, a conversational program with two tools and an offset of its own, one without M30. Then Stop, Reset, E-stop, power, an abort from outside, the service killed in the middle, each with a real start after it at the real height; a tool measured on the way;
and the page itself, loaded without a browser (`air_page.mjs`). `--metric`: a machine in millimetres; `--seeded`: LinuxCNC comes up as after a power cut. Names of tests run only those.
### Check the machine

Machine, "Check the machine": how true the mill itself is, for somebody who has just put an old one on LinuxCNC, and again once a year.
Seven checks, in the order in which one spoils the next; each can be done alone.

| Check | With | What comes out |
|---|---|---|
| The same place again | indicator or touch probe | how far apart it stops, coming from the same side 10 times; creeping is told from looseness |
| Lost motion (backlash) | indicator or touch probe | how much an axis loses when it turns round, and `BACKLASH`. A `BACKLASH` that is set too high only the indicator shows |
| Does it go as far as it says? | a block of a known length and an indicator or the probe; or a steel rule | the error in a foot, and `SCALE` |
| Are X and Y square? | a square or a block, turned over once, so its own error drops out | which way Y leans and how much |
| Does the head stand straight? | an indicator swept round by hand | left to right and front to back, what it does to a faced surface, which way to turn the head |
| Does the spindle turn as fast as it is told? | a tachometer, or `spindle.0.speed-in` where something writes it | the error at three speeds, in one gear or two |
| Is a milled ring round? | a micrometer | a ring, its upper band cut clockwise, its lower one anticlockwise, measured across at four places |

- **It moves only while the button is held.** One axis at a time, 20 in/min and 4 in/min for the last bit, inside the soft limits. The page says ten times a second that
  the button is down; without that for 0.4 s, or at any stop, LinuxCNC stops, and the step begins again from its start. The spindle also turns only while it is held. While
  something moves nothing else is taken. A login is needed to start or change anything; whoever may look sees the results.
- **What it proposes.** The line of the INI (`[JOINT_n] SCALE`, `BACKLASH`, or that a `COMP_FILE` is needed), the old value, the new one, and why. **The console writes no
  configuration file.** Nothing is proposed from fewer than three rounds, from readings that do not agree, or outside what a sound mill can have (more than 0.010 in lost, a scale
  more than 2 % off or one that looks like another gearing): then it says what to look at on the mill itself. FERROR is not touched by any of this: it only says when LinuxCNC gives up.
- **The ring** is an ordinary G-code program (`CHECK_RING.ngc` in the list): looked at, simulated and cut like any other. Nicks in the top edge show where to measure across, 22.5° beside the
  places where an axis turns round. Lost motion makes the two bands out of round in opposite ways, X and Y out of square in the same way, so eight numbers tell them apart.
- **What is kept.** `~/.config/convomill-web/machine_checks.json`, by INI file, with dates, up to 400 results. "Print the record" makes one page of the last result of each, with what it was before.
- Without LinuxCNC (the demo, the online copy) the checks can be read, not done, and it says so.

Files: `check_sums.py` (the sums and the judgement, inches, no machine), `check_machine.py` (the steps, the moves, the results, `/api/check`), `check_ring.py` (the ring's program), `page/get-ready/next_check.js`
(the page). `test_check_machine.py` measures made-up mills with known faults through the very steps an operator is led through, in inches and millimetres. `bash tests/linuxcnc/run-machine-check.sh [--metric]` does it on LinuxCNC's own motion: a pretend mill between
motors and tables (`machine_faults.comp`: lost motion, a wrong scale, a leaning Y), then the proposed values written into its own copy of the INI, and everything measured once more. **It has never run on a real machine.**
Not in it: the scale of the screw every few inches (a compensation file is named where it is needed, not made), Z against X and Y, heat.

### What was cut before

The machine remembers its runs, and the next program is better for it (`run_log.py` in the service, `page/run/next_runs.js` on the page).

- **On the card** of a program: "Cut 3 times, last on Tuesday, 41 minutes". It opens to the runs: when, how long, how they ended. Nothing is
  there for a program that was never cut.
- **A run that was stopped** says where: "Stopped at T5, line 212, yesterday" (E-stop and power off as well), with **Begin with T5** as long as the program
  is the same one. That is the choice of the same name under Get ready to cut: the zero has to be set, and it asks whether the piece is cut up to there.
- **All runs**: the button beside the search field of the library, or under the card's runs. **Save as CSV** makes a file for a spreadsheet, with the
  minutes and overrides of each tool.
- **A feed that was turned up or down.** When the last run ended well and a tool cut for most of its time at 8 % or more away from 100, the card asks
  "T7 ran at 130 % of its feed. Use that from now on in aluminum?" **Yes, for this program** makes the program again, as if the speeds had been typed in the
  list of its cuts. **Always for T7 in aluminum, clearing** does that and keeps them for new programs too (the same setting as the button in the
  list of cuts; the Tools page forgets it again). The spindle's override counts in the same way; a tap keeps its feed, which is its thread's. The value is the last one the
  override settled on (5 seconds or longer), else the average. It is asked once for each run, whatever the answer; no speed changes without a click.
- **Minutes that are true here.** After 3 finished runs the planned minutes are corrected by what the last ones (10 at most) really took, without the time they were held:
  the middle of their factors, between 0.5 and 3, and said on the card, "Usually takes 1.15 times as long here". A program that ran 3 times itself goes by its own runs.
- **Tool changes.** From 5 changes on, when they take 30 % more or less than what is counted with, This shop and the list of runs offer the measured time.

A run is a program that LinuxCNC runs. Simulate, the page's own simulation, jogging and lines typed in are none. The time a program waits for a tool or stands still in a
feed hold is counted by itself. A run that is ended to measure a tool and goes on from there is one run, and the measuring part of the tool change. How a run ended goes by the tool's place
on the program's path: finished is a program whose last cut is done, or that stopped by itself where it ends. One that LinuxCNC ended with an error was stopped.

The log is `.runs.jsonl` in the folder of the programs, one line of JSON for a run (what is in it: the top of `run_log.py`), the last 500. It is replaced as a whole each
time, so that it is never half written. The run under way is written every 10 seconds into a file beside it: a console that is started again in the middle of a run takes it up,
and one that finds the machine standing still says "The console went off during the last run". Runs on a simulator (its INI says so) are marked, and count only there. `DP_WEB_RUNS=FILE`
puts the log somewhere else, `DP_WEB_RUNS=` writes none; the demo (`--demo`) and the offline page remember only until they are closed.
`GET /api/runs` gives the list, the newest first, `?program=NAME` that of one program.

### Earlier states of a part

However often a part is made or changed, it is **one** program in the list, under the name that LinuxCNC knows. Nothing of it gets lost: every time it is made, saved by hand, taken back or
found changed, it becomes a **state**: the program, its part and choices, its drawing. A press on the program's name at the top shows them over the library, with a small picture,
when it was, what was changed in plain words (`height 0.75 to 0.8`, `one end mill for the holes`, `held turned once`, `G-code changed by hand`), its time and its tools.

- **A press on one** shows it in the 3D view, not opened, and beside the present one: what has changed since, the tools and the cuts that only one of them has.
- **Go back to this one** makes it the program again. That is a new state itself, and how the part was until then stays. **Keep it** gives it a name and a lock. **Copy as a new part** begins
  another program with it.
- **What ran on the machine locks itself**, on a simulated one too (it says which). A run in the air doesn't. What ran with changes that were in no file yet becomes a state of its own.
- **So nothing is asked or numbered any more** where that was only so as not to lose something: other sizes for a program that somebody wrote or changed by hand take its place, and the same
  drawing opened again makes its part anew. Another drawing of the same name asks whether it is the same part. *As a second program*, several at a time (`_M`), other sides, jaws and G-code beside a
  conversational program are programs of their own, as before.
- **Numbered copies from before** (`BEARING_`, `BEARIN_2`, `BEARIN_3`) are offered under their part: *Put together* makes them states of it and moves their files to `.deleted`. Only copies that are surely
  the same part are offered: from the same drawing lying the same way, or one made from the other. One that is open, or has a program for another side stays.
- **Set up and not made yet** (typed sizes, choices in the list of cuts, how many, the tools for this job, how the block lies, its material, and how it is held with its clamps) is kept with the part as it is
  typed. It is there again after a reload, after another program was open, and in another browser; the line over the sections and the library say that it is not made yet. Making the program
  takes it away. Not kept: a drawing that was never made into a program, and the ticks in *Get ready* (nobody can know what was done at the machine meanwhile). The zero of a part is kept as before.

**Room.** Every file is kept packed and only once, so ten states share one drawing. At most 60 unlocked states of a part and 300 MB in all (30 and 60 MB in the online copy); the oldest that
are not locked go first, and the list says how many. Never let go: a locked one, and the one that is in the library. If locked ones alone take more room than there is, the list says so.

**Where.** `.history` beside the programs (`part_history.py` keeps and reads it, `part_states.py` says when; `DP_WEB_HISTORY` names another folder, empty turns it off; `--demo` keeps none unless it
is named). Examples have no states: they never change. When the disk is full nothing is written over that could not be kept: then the page asks as it did before. The online copy keeps the folder in the browser
(`online-copy/offline_host.js`). On the page: `page/library/next_history.js` (the list), `page/library/history_words.js` (what is different, in words), `page/next_waiting.js` (what is not made yet; the fields
themselves are in the modules that have them, as `waiting`). A page works out the words, the time and the picture of a new state once and tells the service; a state that was made while no page was open
gets them the next time it is opened.

### Set up this shop

The first time the page is opened on a machine and nobody has said anything of the shop yet, a short set-up opens in the panel (`page/shop/next_first.js`); later it is in the menu, **Set up this shop**.

- **Two ready beginnings**: "A knee mill without a changer" and "A machining centre with a 21-tool changer". Each fills in tool changes, spindle, how hard it cuts and coolant with usual numbers, and only
  where nobody has said something. Vise and tools are asked all the same. **Neither: ask me** asks for all.
- **The steps**: tool changes (by hand or a changer, its places, how long one takes), the spindle, a sound or a worn machine and play in its screws, the vise with a drawing that follows what is typed
  (`page/shop/vise_picture.js`, also under This shop), the tools (common sets, a list of its own, or typed; that is the Tools page, whose Close leads back), the unit of new parts and coolant, a touch probe and a tool setter (only with LinuxCNC).
- **Each can be skipped**, and says what programs count with then. What is known is not asked: travel, rapid speed and the top speed that LinuxCNC's INI gives are shown, not asked.
- **At the end one page** has a line for each: what this shop has, or "Assumed: ...". A press on a line opens that setting. From the menu this page comes first.
- **Not now** and Close leave everything as it is; after "Not now", or once the end was seen, it does not open by itself again.
- In a copy without LinuxCNC it does not open by itself: 2 Cuts offers it, under the tools and the ways to make the part. A part that is looked at, its program and its price have nothing of it over them.

Every answer goes where This shop, Tools or the probe's own form keep it: there is no second list. `GET /api/tools` has `said`, the settings that somebody has said, so that the page can tell them from assumed ones. That somebody has been through it, and what could only be
confirmed there (tools, unit, no probe), is `first` in `shop.json`. The unit of new parts is kept in the browser, as before.

### The shelf

**Shelf**, in the menu: the shop's bars, plates and offcuts, with size, material, how many, and what one cost if you like. Without any, nothing on the page changes.

- **In 1 Part**, for a drawing or a built part, the page proposes the piece that wastes least (`page/shop/shop_shelf.js`): "Bar, 36 × 2 × 1 in. Saw 4 1/4 in off it. Left over: 31.65 × 2 × 1 in", and up to four others. **Use it** makes the program with that block.
- A bar is sawn to length only, a plate or an offcut both ways; every way it can lie is tried. Sides that are sawn leave 1/8 in (3 mm) round the part; the others may be just as big as the part. A saw takes 0.1 in. What is left counts as
  waste when it is narrower or shorter than 1 in, or would be thicker than wide. Of about equal ones an offcut goes first.
- **It can still be held**: with *In a vise* only blocks that go into this shop's vise are proposed (`fitsBlock()` in `part_hold.js`), otherwise those that don't come last and say why. How deep the jaws grip is added under the part. When a program with one holding is there, its cuts are held against the jaws
  as well (`one_hold.js`), and the page says when the vise alone can't hold it. No piece is proposed that the machine can't reach.
- **After a run that ended well** 3 Program asks whether the piece comes off the shelf, with what is left going back as an offcut (untick what went into the bin). Nothing is taken by itself, and it is asked once for each run, also with several pages open. **It is cut: take it off** in 1 Part does it by hand.
- A program belongs to its piece as long as it has that very block and material; with another block it is cut from something else, and nothing is asked.

Not there: round bars (programs start from a square block), programs with several parts in one block or plate, second sides (their block is the piece), and parts the assistant wrote as Python or that came as G-code: for these nothing is proposed. The price does not count with what a piece cost.

It is kept in `shop.json` by the tool table it goes with (`shop_shelf.py`), and goes over `/api/shop` with `"action": "shelf"`. In the online copy the browser keeps the shelf and the set-up.

### Materials and their speeds

All of it is in `planner/speeds-and-feeds/part_materials.js`: speeds for high-speed steel and carbide, how deep and how wide, the push of quick roughing, weight, a rough price, names and grades, and one line
that says what the material needs. That line stands under the list and in the program's notes. The assistant's own programs have the same numbers and names in Python
(`cad_cam_engine.py`; `test_materials.py` holds the two together).

The list has aluminum, mild steel, stainless, brass and plastic (delrin, nylon); the others are behind **More**. Cast iron, wood, tooling board, G10 and carbon plate are cut dry: their
programs switch no coolant on.

Speeds in feet a minute. Each pair is the range that public tables, tool makers' sheets, school shops and calculators give (collected in December 2026), then what is used here. Used is a
careful value for a 5 hp mill that turns 3750 a minute at most: too slow costs a minute, too fast costs the tool.

| Material | HSS milling | HSS drilling | HSS tapping | Carbide milling | Carbide drilling | in³/min from 1 hp |
|---|---|---|---|---|---|---|
| Aluminum | 250-600: 300 | 150-300: 200 | 80-110: 50 | 600-1200: 800 | : 400 | 3.3-4: 4 |
| Mild steel | 70-120: 80 | 70-110: 80 | 45-60: 25 | 300-500: 350 | : 180 | 0.9-1.3: 1.2 |
| Stainless 304 | 30-70: 50 | 20-50: 45 | 10-25: 12 | 150-440: 200 | : 100 | 0.6-0.8: 0.9 |
| Brass | 150-300: 200 | 150-250: 150 | 60-115: 50 | 300-600: 500 | : 250 | 1.4-2.5: 2.5 |
| Plastic | 200-600: 300 | 300-600: 200 | 60-130: 50 | 400-1200: 800 | : 300 | : 10 |
| Alloy steel, annealed (4140) | 50-100: 60 | 45-70: 50 | 25-40: 18 | 250-430: 250 | : 140 | 0.7-0.8: 0.8 |
| Pre-hard steel (4140 PH, P20) | : 40 | 30-45: 35 | 13-26: 10 | 60-350: 170 | : 90 | : 0.7 |
| Tool steel, annealed (O1, A2, D2) | 40-70: 40 | 40-50: 35 | : 10 | 100-300: 150 | 125-175: 90 | : 0.7 |
| Cast iron | 50-100: 60 | 50-100: 50 | 26-70: 25 | 200-600: 225 | 380-510: 130 | 1.1-1.7: 1.3 |
| Bronze, also C954 | 90-200: 90 | 60-110: 60 | 60-115: 25 | 200-500: 225 | : 140 | 1-2: 1 |
| Copper | 100-200: 100 | 100-200: 90 | 49-82: 25 | 150-500: 225 | : 150 | 1-2: 0.9 |
| Titanium (Ti-6Al-4V) | 20-50: 30 | 20-30: 20 | 8-25: 8 | 76-440: 100 | 50-80: 50 | 0.5-0.8: 0.6 |
| Acrylic | 300-800: 300 | 100-500: 100 | : 20 | : 500 | : 150 | : 10 |
| Wood | 300-600: 450 | : 150 | 80-120: 30 | : 800 | : 250 | : 12 |
| Tooling board | 330-1300: 450 | : 200 | : 30 | 330-1300: 800 | : 300 | : 15 |
| G10, carbon plate | none advises it: 100 | 70: 60 | : 15 | 200-700: 250 | 200-500: 180 | : 5 |

Nothing before the colon: no source was found that says it for this material, and the number is our own, below what the next easier material gets. For carbide drills that is so for most.

- **Feed a tooth** is a share of the cutter's diameter, never over 0.004 in for high-speed steel. For a 1/4 and a 1/2 in carbide cutter in thousandths of an inch (sources: used): steels
  0.5-3 and 1-5: 1-1.5 and 2-3, pre-hard and tool steel the least; cast iron 2-6: 1.5 and 3; bronze 3-5 for 1/2: 3; titanium 0.5-1.5, at most 3: 1 and 2; acrylic 4-15: 3.5 and 7; hard wood 2.5-11 for 1/4: 4;
  G10 1-6 for 1/4: 1.8.
- **Drills** go 0.002 to 0.004 in a turn at 1/4 in and 0.004 to 0.007 at 1/2 in the sources: here 0.002-0.004 and 0.004-0.008, titanium, pre-hard and tool steel the least.
  **Reamers** turn half as fast as a drill of their size and go in twice as far a turn, as school shops teach it.
- **Ways down** through metal (`ramp`) go 4 degrees steep in aluminum, brass, plastic, wood and tooling board, 2.3 in mild steel, cast iron, bronze and copper, and less in what is harder, at half the feed. Makers of carbide end mills commonly name 3 to 10 degrees for soft metals and 1 to 3
  for steel; these numbers are our own choice within that, from no single source. Into a hole that is hardly wider than itself a cutter winds itself down up to twice as steep (`windsBy()`), as its middle hardly moves there.
- **A spot drill** turns as fast as its spots are wide, not as its body is: 0.16 in wide in steel 1150 a minute with a 1/2 in one, not 370. Its feed in a turn stays.
- **Depth**: a full slot is cut 0.15 (titanium) to 0.3 of the diameter deep at a time in metal, 0.5 in acrylic and wood. Sources name half a diameter for hard wood and little for the rest.
- **A drill's power** is reckoned as an end mill's: the cubic inches a minute that a horsepower takes off. That is rather too little than too much. *Machinery's Handbook* (31st edition, *Estimating Drilling
  Thrust, Torque, and Power*, with its example of a 7/8 in drill in steel of 200 HB at 0.008 in a turn) comes to about 1.4 hp for a cubic inch a minute with a sharp drill, the table here to 0.8. So where the load
  colors called a wide drill too much, they were right: its feed is held to the spindle's power now, down to a third of the usual one (thinner chips only rub), in the low gear where there is one. Where
  that is not enough, as with 1 in in steel, a thinner drill goes first, and where there is none, the cut says so.
- **The five that were there before** are inside or below these ranges and were not changed. Three lie at the upper end: brass and stainless count on a little more metal from a horsepower
  than most sources (only 65 % of the plate is counted on, which makes up for it), and high-speed steel drills in stainless turn 45 ft/min where 20 to 50 is said.
- **Names**: a grade without a word about its hardness is taken for the harder one: "4140" is pre-hard here, "4140 annealed" is not. O1, D2, 4140 and bronze used to be cut as mild steel
  and brass, which is too fast for them. Hardened steel, wear plate, nickel alloys, magnesium and beryllium copper have no speeds here, and the page says so.

### Price

**Price**, under a part's card in the new interface (`page/money/next_price.js`), is one quiet line until somebody opens it. It answers what so many of
this part cost to make here: "$47.74 each, $477.40 for 10", with what that is made of below it. The page knows these by itself:

- **the minutes to cut**, the ones on the card, corrected by what cuts really took here (see What was cut before);
- **tool changes**: how often one go through the program changes the tool, the same number as beside its minutes, at the time for a change on the Tools page. A program that
  ends with the tool it begins with needs one less from the second part on: that tool stays in, and the line says so. A program with one tool has none;
- **every side that has a program**, with a setup each. A side that needs one and has none is named: it is not in the price;
- **turning it over**: a program for the whole part has one set-up. Every holding after the first is a turn, which takes as long as clamping the next piece, for every piece ("Turning it over 1 time,
  2 minutes"). Soft jaws that are to be made count as a set-up of their own, once. A quote reckons the same (`handlingOf()`);
- **how many come out of one clamping** (How many, above it). Ten wanted and four from a plate are three whole plates, and it says that two are left over. In vises it is the same: three times
  four blocks;
- **the block's weight**, from its size and its material (`DENSE` in `planner/speeds-and-feeds/part_materials.js`: aluminum 2.70 g/cm³, steel 7.85, titanium 4.43; other plastics, woods, aluminum bronze and carbon plate
  by their names). A material that isn't known asks what the block weighs, or is left out, and then the price says so.

**A part has one price**, to the cent, whichever way it comes: open on the page, put on a quote from the library, reckoned again, or as another side of a part; on a phone and in the online copy as well. `sideWork()` in
`page/money/next_price.js` is the only place where a program is turned into what its price goes by: its minutes, and for each tool the minutes by the kind of work its cuts are. For a program that is not open `/api/catalog/preview` gives that with
`&cuts=1`; the list and the small views ask without it and get no more than before. As long as the shop's prices, the tools, or the part, the other sides or the runs of a program have not arrived there is no price
("One moment"), and a quote waits for them; an answer that is lost is asked for again (`askTill()` in `page/link.js`, held by `tests/page/money/test_price_waits.mjs`).
`tests/page/money/test_one_price.mjs` holds the one price for some examples, and with `ALL=1` for all of them.

There is a price at once: as long as the shop has said none of its numbers it is reckoned with the usual ones of a small job shop (`USUAL` in `page/money/next_price.js`: 90 an hour, 20 minutes to set up, 2 to clamp the next one or turn one over, 10 % on top; what metal and cutters usually cost; aluminum where nobody has said what it is of), and the price says so. The first number of its own takes the others along, as its own. The shop says the rest once, under **This shop**: what an hour costs, what a pound or a kilogram of this material costs (one price for each material in the list, whatever
the grade; by the part's units, and one typed by the pound is shown by the kilogram for a metric part), the minutes to set up, a percentage on top, the sign of the currency. When a part is clamped more than once or turned over there is also
a field for the minutes to clamp the next one: empty, they are not counted. How many are wanted is kept for each part, under the name of its first program.
A price for one is rounded up to a cent, so that ten of them are exactly what is said for ten, and the lines add up to that.

Until the shop says what a pound costs, a rough guess in dollars counts (`ROUGH`), and the price says that it is one. In another currency nothing is guessed. A customer's own metal: 0.

**Copy as text** gives lines for an offer: the part and its material, how many, the price of one and of all. What it is made of stays in the shop. The setup sheet has no prices.
**Put in a quote** makes a paper of it (see Quotes and invoices).

**Tools** is what its cutters cost, worn and broken (What tools cost, below).

Not counted: the time to make the program, to measure and deburr, a saw cut, scrap other than what broken cutters have made. The minutes are the plan's until there are runs to correct them by.

### How long a tool has been cutting

The Tools page says it under each tool that has cut (`page/tools/next_wear.js`): "2 h 10 min cut since it was new", and in what. **New one in** starts it at 0. As long as nobody
has said that one was new it says "cut so far", counted from the first run in the log. In the tool's form **Good for, minutes** says how long one lasts; empty, nothing is said.
When a program needs more minutes of a tool than it has left, Get ready to cut says so before the start: "T7 has 12 minutes left, this program needs 20: put a new one in." **Cut with it
anyway** ticks that away for this cut; before the next one it is asked again. Nothing is ever blocked, and nothing is said in the middle of a cut.

- Counted are the minutes a tool moved at a feed in programs that were run from here (the run log's, of runs that were stopped as well): not rapid moves, not lines typed in, not what
  it did on another machine. Minutes at a feed over the metal are in it.
- The material comes from the page that starts the cut. A run without one (from the older page, or of G-code that nobody has named a material for) counts, and is "not known in what".
  Steel wears a cutter faster than aluminum: "Good for" is one number for all of it, so say it for what is mostly cut.
- A new cutter also has a new length: the one that was measured is forgotten, and has to be set again. During a run it can be said while the machine waits for a tool; what the old one
  cut in that run is not counted for the new one.
- Another diameter or kind of cutter in a number, typed or brought in with a list, starts at 0 as well, and so does a number that was deleted or changed into another one; "Good for" is gone with it, unless it stands in the form that was saved. A diameter that was corrected under
  *Measured* is the same cutter, and goes on.
- The log keeps the last 500 runs; the minutes of those that leave it are kept.
- In the demo and the online copy nothing of this is there: their runs are forgotten when they are closed. *Price* works there, and is kept in the browser.

Prices of work, minutes and what tools cost are kept in `shop.json` beside this service's other settings (`shop_facts.py`), by the tool table they go with. `GET /api/shop` gives them, `POST` changes them. Beside `shop.json` and the quotes and invoices, prices are in no file, not in a
program, a `.millpart`, the setup sheet or a log, and go nowhere. They are given only to who may run the machine (see The login).

### What stands there until somebody types it

`planner/usual.js` is the one table of what a small shop would say: each number or word with a remark where it comes from. The page reads it as a module, the service through `usual.py`. The page shows such a value in grey; what is typed takes its place and
stays, and one short line says that a result rests on usual numbers, with the way to change them. It has what an hour, a set-up and a metal cost (in other money by a rough rate), the names and terms of a quote, the title block of a drawing, sizes and a usual
stock for the shelf, and how thick a plate is whose drawing does not say it. Not in it, on purpose: whatever moves a machine or stands for a measurement (zero, tool lengths, the probe, limits, the tool table), keys and logins.

### Quotes and invoices

**Quotes and invoices** in the menu, or **Put in a quote** under *Price*. One is written in the panel (`page/money/next_papers.js`), looked at over the 3D view, and printed or saved as a PDF by the browser's own printing.
Nothing is sent anywhere by itself. It takes the password, like the prices: who only looks sees none of it.

- **Nothing has to be typed first.** A new one has the open program on it, or a part to type over at an hour of the shop. Whatever nobody has said stands there in grey, as it will be on the paper: "Test shop", "Sample customer", today, 30 days, payment within
  30 days (`planner/usual.js`). What is typed takes its place and stays; `none` leaves the terms, the words on paying or the days out. As long as the shop or the customer is made up it is a sample: that stands at its foot, its number is `SAMPLE-1` and not
  one of the shop's own row, and it can be thrown away.
- **Your shop**: name, address, phone, a logo, a tax number, terms, how to pay (on invoices only), how many days a quote is valid and an invoice has. Typed once. A tax has a name and a rate that the shop types; none is assumed, and it is on all
  of the paper or on none of it.
- **The customer** is typed; the name offers those of earlier papers and brings the address back.
- **Parts**: from *Price*, the open program, any program of the list (its other sides are reckoned with it), or by hand. The open program brings its picture and its size. Several numbers (`1, 10, 50`) have a price each; the one that is ticked
  counts in the sum, the others are named below it. **Set-up once, on a line of its own** takes it out of the price of one. A price can be typed over; **Reckon again** goes back to the program and the prices of today. All of these reckon a program alike (see Price). A quote that is there already does not change by itself.
- **Extras and discounts** are free lines, an amount or a percentage of all that stands above it.
- **Only for the shop**, folded up at each part, is what the price is made of: minutes, what an hour costs, what is on top, and by how much a typed price is another one. It is not on what is printed, unless
  **Show the cost breakdown on the quote** (or **invoice**) is ticked: then it stands below each part, and adds up to what the paper asks for it (`madeOf()`). A set-up that somebody typed has a row of its own there. A new one begins without it, an invoice has it as its quote had.
  It changes no price, so it can be ticked on a finished one as well. A CSV never has it.
- **Without a connection** what is typed stays on the page, and is kept before the paper is finished or left; when that can't be, nothing is finished.
- **Finish it** gives it its number and its date. From then on no price and no word on it changes, whatever happens to prices or to the shop's head. **Copy as a new one** is for changes. A paper that isn't finished has no number, so throwing one away leaves
  no gap; an invoice is never deleted, only cancelled, and keeps its number. Where the two rows of numbers begin can be said until the first one is given.
- **From a quote**: Sent, Accepted, Not wanted; which of the numbers they take; **Make the invoice**, with what they take. The invoice can still be changed, and gets its number when it is finished. On an
  invoice is typed what was paid and when, and it says what is open.
- **The list** has both, the newest first, with how each stands: not finished, sent, accepted, not wanted, run out, paid in part, paid, overdue, cancelled. One field finds by customer, number, part, reference or state. **Save as CSV** is what the list
  shows, a line for each; **CSV** on a paper is its own lines, with the tax as the last one, which add up to its total. Dates are 2026-12-23, amounts have a point and no sign of the currency.

**Money** is whole cents. A price for one comes from `costOf()` (`page/money/quote_parts.js`), as under *Price*. What a paper comes to is worked out by the service alone (`sums()` in `papers.py`), exactly and not in floating point, and only `share()` there
rounds: a percentage of an amount, half a cent up. The tax is worked out once, on the sum.

**Where they are kept**: `papers/papers.json` beside the service's other settings, with a file for each picture, for their owner alone to read. Copy that folder to keep it safe. `server.py --demo` has a `demo.json` of its own there, so that trying things takes no number of a
real invoice. A LinuxCNC simulator uses `papers.json` like a mill does: after trying things there, delete the folder, and the numbers begin anew. In the online copy the browser keeps them. A file that can't be read is left as it is and nothing is written, so that no
number is given twice. Two pages at once: the second one is told that it was changed meanwhile, and shows it as it is then.

`GET /api/papers` gives the list, `?id=` one of them, `POST` does one thing (the top of `papers.py`). Not in it: several rates of tax on one paper, a new row of numbers each year, a credit note, reminders, part of an order on an invoice. No advice on tax or law: what has
to be on an invoice is another thing in each country.

### What tools cost

`planner/other-ways/tool_money.js` has the sums (no page in it), `page/money/next_tool_money.js` what is seen of them, `tool_costs.py` keeps what the shop says. A price that nobody has said is never made up: it is
named as missing, and the sum is without it.

- **On the Tools page**, in a tool's form under **What it costs**: a new one, a regrind and how many it takes, how many are in the drawer, from which number on to order; for a cutter with inserts its body, an
  insert, how many inserts, corners of each. **Prices** over the list shows the same fields for all tools; Enter goes to the next one. **Typical prices** puts in guesses by kind and size, in dollars only, marked as
  guesses until somebody types over them.
- **One edge** costs (new + regrinds) / (1 + how many regrinds), or a set of inserts / corners. The body of a cutter with inserts wears out for no job.
- **How long one lasts**, in minutes at a feed: a plain guess by what it is made of, its kind and the material (`LIFE`: a high-speed steel end mill 120 roughing in aluminum, 60 in steel; carbide 240 and 90); finishing twice as long.
  Round numbers on the careful side, from no maker's list. Before the guess count, in this order: what is typed for a material and kind of work; "Good for"; what the ones that were taken out lasted.
- **New one in** asks why: worn, chipped, broken, or nothing. What was worn corrects the guess for that tool and material; the guess counts as one more cutter, so that one doesn't turn it over. One that broke early
  says nothing of wear. The drawer is counted down, a corner of an insert counted on.
- **What broke** is written down with the run, the line and the cut. On the card a run that was stopped asks "T7 broke or chipped". It costs what was given for the cutter less what jobs have paid for its minutes, and the piece
  when that is scrap (its block and the hours so far are filled in, to be changed).
- **A job's share** is minutes / life x the price of an edge. For what breaks it pays by the minute: all that was lost with this tool in this material / (the minutes it has cut there + one life). **Tools** in the price
  opens to all of that, tool by tool, with where each number comes from, and says what the last runs of the program cost against the plan. For the other sides' programs the kinds of work are not known: they count as roughing, or as holes.
- **What breaks often**, twice or more and more than once in four lives, is said under the tool, in the price and in the report, with 80 % of its feed (of a tap: its speed) to try. That takes a click and is the same setting as "Always for" in the list of cuts;
  what broke before it is not held against it.
- **Ways to make it** show the money of one go: time by the hour, and cutters. One is called "Lowest cost" when it is not the quickest. Only where the hour and all tools of that way have a price. The cheapest is looked for among the ways that
  are worked out, not among all programs there could be.
- **This shop, Programs are chosen by: Cost** takes the cheapest of these ways by itself, when none was picked and nothing gets less good by it; planning takes as long as all of the ways. It goes by prices and lives that somebody has said and the plain guesses, never by
  what is worn, was learnt or broke: the same part gets the same program until somebody types another number. When a price is missing it stays with the time. Not for a second side made by itself, or a plate of different parts.
- **Costs** on the Tools page is the month: by tool, by job, what was taken out and why, what to order. **Save as CSV** has the same. It is reckoned with today's prices from the runs in the log, which holds the last 500: when a month
  began before that, it says so. A run of a number that has got another cutter since is reckoned with the one that is there now.

A run in the log says what its cutting was for (`work`, by the plan: clear, finish, drill). That is no price. In the demo and the online copy nothing wears or breaks; prices of tools are kept in the browser.

`test_tool_money.mjs`, `test_tool_costs.py`.

### The machine calls you

On a mill without a tool changer the program waits for a person at every tool. The console calls when it needs somebody (`alerts.py` decides in the service,
`page/run/next_alerts.js` is the page's part), whether a page is open or not:

| When | What it says |
|---|---|
| it waits for a tool | Put in T5, 3/8 end mill |
| it waits for the clamps to be moved | Move the clamps, PLATE waits for it |
| it waits for the part to be turned (a program for the whole part) | Turn the part, PLATE waits for it |
| it stands at another stop in the program (M0, M60, and M1 with optional stops on) | PLATE waits for you, its program stops here |
| the program is done | PLATE is done, 24 minutes (the minutes it ran, without the waiting); after a run in the air: PLATE went through in the air. Nothing is cut yet |
| it has not moved for 2 minutes, for a reason the console doesn't know: a spindle that doesn't come up to speed, a pause button somebody forgot | PLATE has stood still for 2 minutes. Look at it |
| LinuxCNC ended it with an error, or the machine's power went off | PLATE stopped with a fault, at T5 |
| E-stop during a run | E-stop while PLATE was running, at T5 |
| if you want it, 2, 5 or 10 minutes before a tool, a stop or the end | T5 in about 5 minutes |

A run in the air calls for its tools and stops like a cut. Each is said once. What you do at the machine yourself is not called:

- **Right after a start** nobody is called for 30 seconds: who pressed it stands there. If the machine still waits after them, it calls.
- **Stop and Reset on a page**, "One line at a time", and a run that another screen ended without an error message: no call. An E-stop is called also
  when it was pressed on a page, since everybody on the network may press that one; the page it was pressed on keeps quiet.
- Simulate, lines typed in and jogging are no runs, and nothing is called for them.
- With "A changer does it" as the time for a tool change (Tools page) it calls for a tool only when the change takes over 2 minutes.

**On every open page** there is a sound (one each for waiting, done, a fault and "soon"), a line at the top that stays until somebody presses **Seen**, and the tab's title and
icon. Seen on one page, it is gone on all of them; for who only looks, on their own page only. **Call me**, under Machine, has the switch for this page: *Sound* or *Quiet*. On a simulator without LinuxCNC a page is quiet until it is switched on. What the
browser has to allow:

- **Sound** comes only after the first tap on a page. During a run a page that was not touched yet says so at the top.
- **Notifications** (over other windows) and **a screen that stays on during a run** work only at a secure address: https, or `localhost` on the machine's own computer. At `http://` and
  the computer's number they don't, and a phone that goes to sleep makes no sound. *The login* says how to put HTTPS in front. The browsers of Android phones show no notifications from a page like this
  one at all. For a phone in the pocket, use an address:

**An address of your own** is called by the service itself, so that no page has to be open. Type it under Call me, *Keep it*, then *Try it*. It is sent in one of two ways:

- *Plain text*: a `POST` with the text and nothing else, as [ntfy](https://ntfy.sh) takes it. Choose a topic nobody can guess: whoever knows its name can read along.
- *JSON*: a `POST` with `{"message": TEXT, "text": TEXT, "content": TEXT, "kind": "tool"}`. The text is there three times because services look for it under different names. For Home Assistant make an automation that is started by a
  webhook; the text is `trigger.json.message`, and `kind` (`tool`, `clamps`, `turn`, `stop`, `done`, `fault`, `estop`, `soon`, `try`) can switch a lamp.

Nothing is set at first, and nothing is sent without it. What goes out is the short text, with the program's name in it, never the program, a drawing, an address or LinuxCNC's own message. The service waits 5 seconds for an answer,
10 in all, tries once more after a connection that failed or a server's error, follows no redirect, and does all that in a thread of its own: a cut and the pages never wait for it. If the last call did not get there, Call me
says why. Only who may run the machine can set it. The address can hold a secret: it is kept in `alerts.json` beside the service's other settings, by the tool table, readable by its account only; it is in no log, and no page gets it back, only its host, and
who only looks not even that. Over `http://` whoever listens on the network can read it, and the text.

**The minutes before** come from the program's own feeds, set right by how long this run and the page's plan really take. When the console is started again in the middle of a run it doesn't know how far the program is, and
says nothing before for the rest of that run. Nor does it always have the program's text any more: then it calls for every place where that run stands still, "PLATE stands still and waits for you", also when somebody pressed pause at the machine. A tool that comes less than that many minutes after a start is not said before either.

The console started again in the middle of a wait does not call for it a second time (it keeps what it called beside the run log), and says it when a run ended while it was off. `GET /api/alerts` gives the settings, `POST` changes them; the call that stands is `call` in the
stream of states. The online copy has no machine and calls no address. If LinuxCNC itself breaks down in the middle of a run, the state that it leaves can look like a run that goes on, and then nobody is called. `tests/linuxcnc/run-calls-check.sh` runs all this on LinuxCNC's own motion.
### The big view while it cuts

One screen to be read from three steps away, or on the phone in the pocket (`page/run/next_run.js`): the cut and its tool, how long until somebody is needed and what for, how long until the end, feed and
spindle with their overrides, a small live picture, and **Stop**. When it waits for a tool, for the part to be turned, for the clamps or at another stop, the whole screen turns amber and says that one thing,
with its button.

- **Opening it.** On a small screen (under 760 px wide, or a phone on its side) it opens by itself when a run begins. Elsewhere: **Big view** in the menu, or the button of that name over the 3D view while something runs.
  *Whole page* goes back, and so does the Escape key, which stops and starts nothing; the 3D view moves along, it is the same one. It has an address of its own, `/run`: there it stays open and shows what runs, also when it was started elsewhere (`#run` in the online copy).
- **On a phone** in it shows that address, also as a QR code that the page draws itself (`page/run/qr.js`). A console that answers only on its own computer says so instead: a phone needs `DP_WEB_HOST`, and that needs a
  password (*The login*).
- **What it says is what the page says.** The state comes from `condition()`, the button is the dock's (`mainNow()`: held to go on, a touch to stop), the times from the time line. Nothing can be begun here, only gone on with,
  paused or stopped. What needs more than one button, such as measuring a tool, leads to the whole page. Who only looks sees everything and no button that goes on; Stop and E-STOP work for everybody, as everywhere.
- **The times** are minutes of cutting: the program's own, times what programs usually take here (*What was cut before*), divided by the feed override. Rapid moves are counted as if the feed override slowed them too, and the
  time that somebody needs for a tool or a turn is not in them: how many tool changes are left stands beside the time until the end. With "A changer does it" (This shop) a tool needs nobody.
- **What needs somebody** (`page/run/run_now.js`): the program's tool changes and its stops. The stops are found by the service, the same ones it calls for (`stops` in `/api/program`).
- **The screen stays on** while it runs and this is open, where the browser can do that: at https or on the machine's own computer. At an http address a phone goes dark after a while; the view says so under *On a phone*.
- It works the same for a run in the air, a simulation on the machine or on the page, and a program with several holdings.

`tests/linuxcnc/run-view-page.sh` goes through all of it on the whole page, with the pretended machine: at a computer, on a phone, and for somebody who only looks.

### Photos of the clamped part

At Get ready (*Stock*, and the step of a holding), while it waits for the part to be turned, and at the end, **Take a photo** opens the phone's camera and **Choose a picture** takes one that is there. It is kept with the program, for that
holding, and the next time the same place says *So it was clamped last time*, with a word when the program was changed since. All of them are in 3 Program under **Photos**: there one is put on the setup sheet or taken out.

- The page draws a picture anew before it sends it (`page/get-ready/next_photos.js`): the right way up, at most 1280 pixels long, as a JPEG. So the place and whatever else a phone writes into its pictures stays behind, and the service
  (`photos.py`) takes out once more all that is not needed to draw it.
- At most 4 for a holding and 24 for a program, 500 KB each: then the oldest one makes room, and that is said.
- They are in `NAME.photos.json` beside the program. When the program is deleted they go along into `.deleted/`. A *.millpart* file has none in it, and git leaves them out: they show somebody's shop. Who may look at the console can see them.
- The online copy keeps them in the browser, with the visitor's own programs.

### The small pictures of the parts

The program button at the top left and each program of the list show their finished part: from the corner like the 3D view, with the side up that the program cuts, without vise, block or path. The left edge of the one in the button has
the colour that says where the program comes from.

- The page draws them itself, with a painter of its own that uses no canvas and leaves the big view alone (`page/library/small_paint.js`): some milliseconds, at a moment in which the page has nothing else to do, when a program is opened or
  made and there is no picture of its part yet (`page/library/next_small.js`; both come after the first picture of the page). 116 x 88 pixels, 1 to 2 KB.
- The service keeps each as `NAME.ngc.small.png` beside the program (`small_pictures.py`), under a **mark** that is worked out of the part's Python, its setup, its STEP file and how the parts of a plate lie. The mark is in the
  picture's address, so the one of an earlier version is never shown, and a browser keeps what it has. It takes only what is such a picture, byte by byte, and only from somebody who may run the machine. When the program is deleted the picture
  goes along; a *.millpart* file has none in it, and git leaves them out.
- The list asks only for those of the rows that are seen.
- A program without a part gets a picture of its cut block when it is opened, where the page can draw that (it needs WebGL). Until then it has a plain sign.
- The examples have theirs from the start, on a mill and in the online copy: `example_pictures.json`. After an example or the painter was changed, `examples/example_pictures.py`, run with build123d's Python, draws them again;
  `test_small_pictures.py` says when that was forgotten.

### The examples

69 parts, each with its block, its program and sizes to change. `examples/parts/NAME.py` is the part, `examples/make_parts.py NAME` makes its program again (into `examples/programs`), `examples/example_pictures.py` its small picture.
After a new one also `python3 program_list.py`; which come first in the list is `BEST` in `page/library/program_list.js`.

| Example | What it is | Holdings | Program |
| --- | --- | --- | --- |
| `angle_gauge` | Angle gauge: a half disc with an engraved scale from 0 to 180 degrees and an arm's pivot, edges broken | 2 | conversational |
| `angle_plate` | Angle plate with a web: two legs at a right angle, two slots for clamping bolts in each, a hole in the web to hang it by | 4 | G-code |
| `axle_hub` | Hub for a kart or cart axle: holds a wheel, a sprocket or a brake disc, by a clamping slit or a key. See [below](#usual-parts-by-their-sizes) | 4 | G-code |
| `bearing_block` | Bearing block for a 22 mm bearing: reamed for two dowels, four tapped holes, its number engraved, edges broken | 2 | conversational |
| `bearing_housing` | Housing for a ball bearing, 608 and 6000 to 6206: a square or round flange, or a pillow block, with fit, holding ring and screws | 2 | G-code |
| `bearing_seal_housing` | A housing for a 1-3/8 ball bearing, 5 x 4 x 3/4 aluminum, sealed by an O-ring under its cover | 2 | conversational |
| `belt_pulley` | Toothed belt pulley: GT2, HTD, T5, T10, XL and L, any number of teeth, with screws for its flanges | 3 | G-code |
| `bicycle_stem` | Bicycle stem, made lying on its side: a clamp with a split and two screws for the steerer tube, a half round seat for the handlebar, a window that saves weight | 5 | G-code |
| `brake_disc` | Brake disc with holes or slots for cooling and marks that show the wear, or the carrier that joins it to its hub | 1 | G-code |
| `bus_bar` | Bus bar or terminal bar in copper or aluminum: from the current or your own section, with holes for its bolts | 1 | G-code |
| `cam` | Plate cam for a roller: lift, angles and curve, or a table | 4 | G-code |
| `camera_plate` | Quick release plate for a camera: bevelled sides for the clamp, a slot for the camera's screw, two threads for stops, a recess for rubber | 2 | conversational |
| `cell_holder` | Holder for round cells or tubes: 18650, 21700 and others in rows or like honeycomb, with slots for the links and holes for its posts | 2 | G-code |
| `clock_wheel` | Clock wheel, or the pinion it drives, with cycloidal teeth of BS 978: any count, module and bore | 1 | G-code |
| `collet_block` | Square collet block: a bore right through with a seat at its mouth, a set screw, and a number at each of its four sides | 3 | conversational |
| `collet_rack` | Rack for ER collets or end mills: as many rows and columns of pockets as you like | 1 | conversational |
| `compass_rose` | Compass rose: eight points and a ring, carved into a round plate with a V tool, with a hole in the middle | 1 | G-code |
| `dished_tray` | Dished tray: a round hollow like the inside of a ball, a rounded rim, cut with a ball end mill | 3 | G-code |
| `drawer_pull` | Drawer pull with a bowed grip: rounded along its edges, two M4 threads in its feet | 3 | G-code |
| `drill_gauge` | Drill gauge: holes from 1/8 to 1/2 inch in steps of 1/16, each with its size engraved, edges broken | 2 | conversational |
| `drive_plate` | Plate with a square, hexagon or spline hole, its corners cleared for a round cutter | 1 | G-code |
| `drone_frame` | Drone frame from 3 mm plate: four arms with windows and motor mounts, held by tabs in a ring | 1 | G-code |
| `electronics_box` | Small case for a circuit board: a deep pocket, four posts in its corners with threads for the lid | 2 | G-code |
| `enclosure_lid` | Lid for the electronics box: a lip, sunk screws, openings for a plug and a cable | 2 | G-code |
| `enclosure` | Box with a lid for electronics: round a circuit board or inside sizes, with standoffs, a seal, and openings for plugs and glands | 4 | G-code |
| `first_cut` | The plate to cut first on a mill that ConvoMill has never run on: 3 x 2 in from a 1/2 bar, one side, three tools, light cuts, and then measured. [How](first-cut.md) | 1 | G-code |
| `first_cut_mm` | The same, 80 x 50 mm from a 12 mm bar | 1 | G-code |
| `flange_hub` | Round flange with a raised hub, a bore through it and a ring of screw holes | 3 | conversational |
| `front_panel` | Front panel for instruments: 19 in rack or your own size, with openings for meters, buttons, plugs and fans, and engraved words | 1 | G-code |
| `gear_rack` | Gear rack with holes to screw it on; its ends meet the next rack tooth for tooth | 2 | G-code |
| `gearbox_cover` | Gearbox cover: a bearing seat in the middle and one beside it, ribs between hub and rim, an O-ring groove, a bolt circle and two dowel holes | 2 | G-code |
| `gearmotor_bracket` | Bracket for a 37 mm gear motor, milled from a thick bar, with slots to tighten the belt | 3 | conversational |
| `gripper_finger` | Finger for a robot's gripper: a V across its tip, two steps, a slot and two counterbored holes, a key slot underneath | 2 | conversational |
| `heat_exchanger_plate` | Heat exchanger plate: a long channel winding to and fro, a groove for its seal, two threaded ports from below, screw holes round the edge | 2 | G-code |
| `heat_sink` | Heat sink: straight fins with slots between them, by its sizes or by the heat it has to carry off, with holes for usual parts | 1 | G-code |
| `hinge` | Hinge from solid metal: two leaves that go into one another, for a pin of a usual size, with sunk screws | 4 | G-code |
| `hydraulic_manifold` | Hydraulic manifold: a valve cavity on top, crossing bores, and a threaded port in each of its four sides | 6 | conversational |
| `intake_flange` | Intake flange for two oval ports: rounded entries, raised gasket faces, M8 studs | 2 | G-code |
| `kinematic_mount` | Mirror mount for a 1 in mirror: two fine threads to tilt it, a ball seat to turn on, two springs | 3 | conversational |
| `lever` | Lever, arm or link: two or three bores at any distance and angle, the arms pocketed | 3 | G-code |
| `motor_adapter` | Motor adapter, put together on the page with Build: change its numbers with Change the part | 2 | conversational |
| `motor_bearing_plate` | Mounting plate for a NEMA 23 motor, put together with Ready-made: its ring and its screws, and a bearing for its shaft in the middle | 2 | conversational |
| `motor_mount` | Mounting plate for a NEMA 17 motor: pilot bore, motor screws with sunk heads, four holes to bolt it down | 2 | G-code |
| `motor_plate` | Motor plate or bracket for NEMA 17, 23, 34 and servo motors, with slots to tighten a belt | 2 | G-code |
| `name_plate` | Name plate: two lines of letters with serifs, carved with a V tool, in a plate with round corners and two holes | 1 | G-code |
| `pillow_block` | Pillow block, the lower half: a half bore, slots in its feet, a grease port that meets the bore | 3 | conversational |
| `pipe_flange` | Pipe flange: ASME class 150 or EN PN16, slip-on or blind, 1/2 to 4 in, or a bolt circle of your own | 3 | G-code |
| `port_manifold` | Manifold block for air or oil: a bore through it, with ports for pipe fittings on top and in front | 4 | G-code |
| `pump_cover` | Pump cover: O-ring groove round a shallow chamber, and screw holes on a circle | 3 | G-code |
| `ring_gear` | Ring gear with teeth inside, and holes to screw it down: any size, module or diametral pitch | 3 | G-code |
| `sensor_mount` | Sensor mount, cut from four sides: a pocket on top, three M5 threads in the front, a cable slot in the right side, a seat below | 4 | conversational |
| `shaft_collar` | Shaft collar, 1/4 to 2 in or 6 to 50 mm: clamping in one piece, in two halves, or with a set screw | 4 | G-code |
| `shaft_coupling` | Rigid shaft coupling for two shafts, also of two sizes: clamping, or with set screws | 4 | G-code |
| `soft_jaw` | Soft jaw for a 6 inch vise: two counterbored screw holes and a step that holds thin parts | 1 | conversational |
| `spacer` | Spacer, washer, shim, bushing or standoff for any screw or shaft | 1 | G-code |
| `spindle_plate` | Mounting plate for a router's spindle: a big bore, four long slots to move it up and down, pockets that save weight, a name | 2 | conversational |
| `sprocket` | Sprocket for any usual roller chain, inch or metric: 9 to 60 teeth with bevelled sides, bore, keyway, hub, set screws, holes. See [below](#the-sprocket) | 3 | G-code |
| `spur_gear` | Spur gear in any size: module or diametral pitch, hub, bore, keyway. Its mate, a sector or a pair too | 3 | G-code |
| `star_knob` | Star knob: lobes round the rim, a rounded top edge, a counterbore and a hole for a 3/8 screw | 3 | G-code |
| `step_block` | Step block for the table, and the strap clamp whose heel stands on it | 2 | G-code |
| `stepped_cube` | Stepped cube: the same bores, one in the other, from all six sides until they meet | 6 | conversational |
| `strap_clamp` | Strap clamp for the mill table: a long slot for the stud, a step for the nose, rounded ends | 2 | conversational |
| `t_nut` | T-nut for the slots of a mill's table, inch and metric | 2 | G-code |
| `tool_post_holder` | Tool holder for a lathe's quick change post: four set screws, a dovetail behind | 3 | G-code |
| `tslot_plate` | T-slot fixture plate: two slots for 1/4 T-nuts, sunk screws at the corners, two pins, edges broken | 2 | G-code |
| `vise_jaw` | Soft jaw for a 4 or 6 in vise with its bolt holes: plain, with a step, or with a V | 2 | G-code |
| `window_cover` | Round cover with a window, put together with Ready-made: an O-ring groove round the window, six sunk screws | 3 | conversational |
| `work_stop` | Work stop for the mill table: a tongue for its slot, and a 1/2 rod at two heights | 4 | conversational |
| `wrench` | Open-end wrench with a size at each end, its sizes engraved | 1 | G-code |

### The sprocket

The example `sprocket` makes sprockets for one strand of the American chains 25, 35, 40, 41, 50, 60, 80 and 100, the British and metric 04B, 05B, 06B, 08B, 10B, 12B, 16B and 20B, and one whose pitch, roller and thickness are typed.

- **Teeth.** American: the tooth form of ASME B29.1 (seat, working curve, a short straight piece, topping curve), outside pitch x (0.6 + cot(180/N)), thickness 0.93 of the chain's inside width less 0.006 in. British and metric: ISO 606, its seat
  and one round flank, a quarter of the way from the smallest gap that the standard allows to the largest, the tips two fifths of the way from the least diameter to the greatest; thickness 0.93 of the inside width up to 12.7 mm pitch, 0.95 over it.
- **The bevel** on both sides, so that the chain's inner links slide on: 1/8 of the pitch deep at the tips, 1/2 of it wide, a round of 1.0625 times the pitch. ISO 606 has nearly the same (0.13 and 1). It is made with a ball end mill, the top one after the
  teeth, the lower one with the part turned over in soft jaws.
- **Bore, keyway, set screws** by the usual tables (ASME B17.1, DIN 6885). A bore with a keyway is milled as one opening and then bored to its size. **Hub**: a quarter longer than the bore is wide, never so wide that the chain's plates run on it.
  The size of a set screw in a metric hub is no standard's: it is the makers' habit.
- **How it is held.** With a hub: in the vise, then turned over with the hub in soft jaws that the program cuts. What is wider than the vise opens is clamped to the table at its sides first, and the program says so. A plate without a hub is bolted
  down on a plate of its own for its other side, through its bore: see *Bolted on a plate* above. It is cut out of plate of the next thickness that is sold, and its underside stays as it comes.
- The keyway's corners keep the cutter's radius: file them, or round the key. Broaching is not planned.
- `examples/sprockets.py [FOLDER]` builds 43 of them, holds them against the standards' formulas and makers' tables, lays a chain round each and lifts it off again; `test_sprocket.py` does ten. With FOLDER it writes the jobs for `check_sides.mjs` and `check_load.mjs`.

### Which cutters to buy first

For a converted knee mill of about 5 hp and 3750 rpm. Prices are rough, as seen in shops on the web in December 2026, in US dollars. Each step is one or two of the sets under **Bring in, Common sets**.

1. **Make most parts** (about 250 to 900). A 2 in face mill for inserts with its arbor and ten inserts (40 to 130; twice that and more from a tool dealer). Solid carbide end mills from 1/8 to 1/2 in, 4 flutes
   for steel (50 to 210 a set) or 3 flutes for aluminum (230 to 320). A drill index of 115 pieces in cobalt steel (135 to 350). A 90° spot drill and a 90° chamfer mill.
   When money is short, take 20 end mills of high-speed steel (100 to 260) in place of the carbide ones: slower, and they forgive more.
2. **Holes that fit, and threads** (about 200 to 470, without the thread mill). A thread mill with one tooth cuts many sizes, and needs no floating holder. Taps with a spiral point for holes right through (65 to 280 a set).
   Reamers 0.001 in over and under for dowel pins (130 to 190 a set of 14).
3. **Quicker, and special shapes, when a job asks for them.** Shoulder mills with inserts, 1/2 to 1 in (90 to 390 a set), for much steel to clear: from about 3/4 in on, inserts cost less to replace than
   a solid carbide cutter. Ball and corner-radius end mills for curved faces and rounded floors. T-slot, dovetail and key seat cutters one at a time.

What to mind on such a machine: a cutter with inserts must not go straight down, it starts beside the part or slopes in. A wide cutter needs power: 2 to 2 1/2 in is enough. Small carbide cutters want all the speed the spindle
has. Without a tool changer five cutters that do nearly everything are worth more than fifty: every other one is a walk and a minute.

## CATALOG page (`/current.html`)

The program files the keypad's CATALOG mode shows (the machine config's program folder, plus the
assistant's folder), with a search box (name or title; typing anywhere on the page goes there),
CONVOMILL / G-CODE filter and A–Z / NEWEST sort. Each row shows the name, type, the program's
title (its TEXT event or first comment), event or line count and date; the loaded one is marked.

Picking a file shows its listing (ConvoMill events decoded) and draws its toolpath in the preview
(labelled PREVIEW · name) without loading it; leaving the page shows the machine's program again.
**LOAD** (Enter, or double-click) puts it in the machine, **EDIT** loads it and opens the PROGRAM
editor (ConvoMill only), **DELETE** (tap twice) moves it to `.deleted/` in its folder. Loading is
refused while a program runs.

Messages (refusals, confirmations) appear in the header beside the state banner, never over the
controls; a refused button also flashes red.

## Workpiece and cutter in the preview

- **Workpiece:** the stock block is drawn as a shaded solid (top lighter than the sides) with the
  toolpath over it. It comes from the program's `NAME.cad.json` next to it in the catalog folder
  (`stock_bbox`, and `edges` for the finished part's outline when the CAD assistant made one).
  Without that file the block is estimated from the cutting moves plus the cutter radius, top at
  Z0, and drawn dimmer. **WORKPIECE** in the preview toolbar shows where it came from and sets
  the stock corners (program coordinates), saved into `NAME.cad.json`; **USE ESTIMATE** removes
  them again. The `.DP` file stays plain ConvoMill, so programs still go to and from the real
  control unchanged; catalog DELETE moves the `.cad.json` (and `.args`) along with the program.
- **Cutter:** drawn as a cylinder of its real diameter (from the machine's tool table): the tool
  in use at the line being run or simulated (from the program's T.. M6 changes), else the one in
  the spindle. The tool chip shows it, e.g. `T3 Ø0.25`.

## SOLID HD

The view the preview opens on (`simulator/metal/stock_hd.js`, needs WebGL2; without it the preview opens on
SOLID and the SOLID HD button is greyed out). SOLID cuts a grid of columns (up to 480 across) and meshes it, so rims and walls follow
the grid. SOLID HD uses the same renderer during playback and while paused.

- The viewer traces four rays per pixel directly
  through the stock box. Each ray advances through overlapping tool sweeps to the first remaining
  surface. A ray that goes all the way through shows the background. The cutting tool supplies
  the wall or floor normal. Zooming in reveals detail even below the height map's sample spacing.
- The viewer groups moves by XY patch once per program. The GPU stops at the playback position
  and shortens the current sweep to match the cutter. A patch can switch to a shorter list
  of visible cuts once a deeper move has finished covering it. Rewinding restores earlier cuts.
- The view follows XY arcs and helices from their centres and radii, including partway
  through a move. The path overlay and arcs in the XZ and YZ planes still use straight chords.
- If the index exceeds its memory limit, the readout shows **HD map** and the GPU uses a
  height map up to 4096 across. Fine detail may look stepped in this fallback.
- Compare's numbers, and the card's "too deep", are read from that height map, whatever is drawn. Its cuts are meshes, but for a corner
  rounding cutter's: that one's side is hollow, and flats in front of it would seem to cut into the round, so there every texel is
  worked out as in the picture. `test_height_map.py` draws the map with the page's shaders, without a page: a right edge is right, a
  true cut 0.007 in too deep or to a side is found.
- The same controls as SOLID are available, including FINAL, TO EVENT, RESET and the live cut.
- **Under the metal** (`HEADS`, `headOf()`): what the head of a T-slot, key seat, slitting or dovetail cutter takes away is traced too, with the metal over it: a disk, or a
  cone, between two heights, along lines, arcs, ramps and helices, in this holding and those before it, played, at a turn and with the marks of the teeth. How high the head is
  comes from the tool's words, `[TSLOT H0.234 N0.25]`, a dovetail cutter's angle from `60-deg dovetail`. Where nobody has said it, and of thread mills, only what the neck opens is shown.
  That is a shader of its own, built beside the page when the first program with such a cutter is opened, about a fifth to a half longer than the plain one; all other programs are
  drawn as before. Until it is there the view says `What is cut under the ledges is still being drawn: up to a minute the first time`. The height map (COMPARE, small pictures, SOLID HD before its shader is there) has one
  height at each place and no ledges. `test_under_metal.py` draws slots and grooves with every kind of the page's shader that the page may take for them, in the first holding and after turns, without a page, and holds every ray against the cutter's formula. `test_round_slot.py` does the same for the marks of the teeth in the round ends of a slot, where a wall must not be lit as a floor.
- Not yet: the rapid gouge count (a rapid that cuts still paints red).

## FINISH

FINISH uses the SOLID HD geometry and adds a visual estimate of tooth marks. Select a tool to
compare **FLUTES**, **FEED** and **RPM**. These controls affect only the preview. An asterisk
marks a tool with comparison settings. DEFAULTS clears the comparisons. TOOLS saves a count
of 1–12 in the tool comment as `[FLUTES 4]`, for example. With AUTO the preview recognizes
descriptions such as `4-flute` and assumes two edges when the count is unknown.

- The readout shows inches per tooth, computed as programmed inches per minute divided by
  RPM and flute count. The idle readout samples a pass of the selected tool. Each sweep uses
  its own values, including plunge and frame/circle finish feeds. SIM SPEED only changes time.
- **MARKS** starts at 25× spacing for inspection (the offline build, whose start page is the new interface and whose `current.html` is this one, starts MARKS and SPIN at 1×
  and WEAR at 3 µm, and it opens in SIMULATE on FLUTE 3D: `VIEW_DEFAULTS` in `online-copy/build.py`). Choose 1× for nominal spacing and zoom in.
  Marks smaller than the screen can resolve fade into the surface. Their shading is enhanced
  and leaves stock dimensions unchanged. Rapids, unknown feeds and stopped spindles get no
  finish marks. Constant surface speed, inverse time and feed per revolution are unsupported.
- During SIMULATE, **SPIN** shows rotation at 1/100 speed by default. Use 1× for programmed
  rotation, 1/500 for slower inspection, or HIDE to inspect the workpiece. The angular position
  follows the timeline through pauses and seeks, including spindle direction and rapids.
  At high rotation rates the display blends the flutes into their swept envelope to limit
  strobing. The simulated cutter uses the table diameter and tip profile with a representative
  30° helix, flute grind and shank. The preview assumes equal tooth spacing and ideal motion.
- This view does not predict measured roughness, chatter, tool wear, runout or material effects.
  It uses no spindle encoder and sends no commands to the machine.

### FLUTE 3D · tooth cuts on the part

Select **FLUTE 3D** for the whole part during SIMULATE, while held, or at FINAL.
The first use may show LOADING while the GPU compiles the cutter model. Roll the
wheel or pinch above a cut, or double-click repeatedly for 5× zoom at the pointer.
The scale bar measures distance in the screen plane. Right-drag pans and FIT
restores the whole part. TOOL can hide the cutter for inspection.

- **PITCH 1×** is the nominal spacing. Higher settings exaggerate the geometry
  by slowing the simulated rotation for inspection. The adjacent readout flags
  enlarged spacing. TOOL SYNC follows this same rotation. The controls in this
  strip affect only the preview. SIM SPEED changes playback time.
- The GPU tests whether a rotating edge crossed each point within the completed
  portion of each pass. It intersects the camera ray with the remaining material
  after overlapping cuts, including the unfinished move. It calculates the
  surface again on zoom or rewind. Lighting boosts the contrast of small slopes
  once individual teeth are resolved.
- Level lines and XY arcs use the programmed feed and spindle direction, equal
  tooth spacing and a 30° helix for flat, ball and bull ends. **DISH** sets an assumed
  angle for flat end mills. At 0° a perfect level end leaves a flat floor.
  A positive angle raises the centre and lets the rim leave floor scallops.
- **PEAKS** starts on. Fine lines follow convex changes in the rendered surface
  normals and fade when the marks are too small to resolve. Switch it off to
  inspect the same geometry under the usual lighting.
- **WEAR** applies to the selected flat end mill. IDEAL is the default. Selecting
  1, 3 or 8 µm models that much axial recession at the outer corner, a narrow
  bevel and a 0.2 mm relief band. The lowest lip stays at the programmed depth.
  Other lips sit a tenth of the selected amount higher (`LIP_STEP`), so at ordinary
  feeds all of them mark the floor and the lowest leaves the deepest line of each turn. A separate sheen emphasizes the curved wipe from the low
  lip. These are illustrative settings for comparing cuts, independent of the
  machine tool table. DEFAULTS clears all preview overrides.
- Ramps, plunges, rapids, other tools and moves missing feed or RPM use the HD
  sweep. A job too large for the GPU index uses the HD map without tooth detail.
  This model uses browser floating-point precision. It does not predict tool life,
  runout, chatter, actual roughness or material deformation. Use the separate
  TOOTH CUT inspection for numerical estimates on a steady wall.

### Surface finish · the same on the new page

**Surface finish** under **View** is a checkbox, off by default and kept in the browser (`simulator/tool-marks/next_finish.js`). It shows the FLUTE 3D marks at true size,
with flat ends taken as 1° hollow so that floors have their marks too, and no wear. There are no other controls. A tool table that does not say how many
teeth a cutter has gets 2, and the line at the bottom of the view names those tools. **Zoom in** goes to a place where the marks show well.

- Only a picture at rest has them (`setCalm()` in `stock_hd.js`, `fine` in the viewer). While the view turns, a run moves or the time line is dragged, the plain cut
  is drawn. The marks are traced strip by strip, so the page stays alive, and the picture with them appears when it is complete.
- The shader is compiled the first time the box is ticked, beside the page where the browser can do that (`KHR_parallel_shader_compile`). A graphics card
  that can't compile it gets the FINISH shading. Without WebGL2 there is no checkbox.
- In a program with several holdings the marks are those of the holding in the view. What the ones before it cut stays plain. Compare and Part have no marks.
- The slopes on walls are lit three times steeper than FLUTE 3D does (`uRelief`), as there are no PEAKS lines here. The shape itself is not enlarged.

### Cutter's load · how hard the cutter works

**Cutter's load** under **View** is off by default and kept in the browser (`page/cuts/next_load.js`). It draws the way of the cutter in the 3D view in five colors (`simulator/load_colours.js`): in the
air, light, working, at its limit, too much. A scale beside it lights up the step it is on while the program is played, and says of the place under the pointer, or of one that a finger pressed: how much of
what the cutter stands, how wide and deep it cuts, the feed, the tool and the cut. The band along the lower edge of the time line, and a line under each cut in **2 Cuts**, come with it. What is too much for a cutter is there without the button, in red.

- `planner/speeds-and-feeds/load_along.js` goes through the finished moves in a map of heights, holding by holding, so it works for any program whose block and tools are known. The measure is that of
  `part_load.js`: 1 is as much as the planner lets a cutter take before it goes slower, a slot at its usual depth and feed is 0.8. Light ends at 0.25, *at its limit* begins at 0.85, and too much is over
  1.36, where `for-developers/check_load.mjs` calls a cut too heavy. The spindle's power counts in the same way: 1 is the 65 % of its plate that the planner counts on.
- Drills are held against their usual feed a turn. Pointed cutters are held against what an end mill as wide would stand. Of taps, thread mills, T-slot and dovetail cutters nobody knows here how
  much metal they take: a tap is held against the speed that it should have, the others against speed and feed, and the panel says that the rest is not reckoned.
- An earlier holding's cuts are gone from the piece, also from below. What was cut from the side under metal that still stands is not known: there it says a little too much.
- It is reckoned in a worker of its own (`planner/background/load_away.js`), begun when the program has been open for a moment, and kept in the browser (IndexedDB) under all that it was made from.
- `for-developers/load_table.mjs` adds the minutes up for all examples, by kind of cut.
- The cut that is open in the list keeps these colors and is drawn thicker. **Part** and **Compare** have colors of their own: *Cutter's load*, pressed there, goes back to **Cut**.
- On a phone a press near the way is for the scale, and the panel for the hole or pocket that was pressed opens beside the way, or with the colors off. A mouse presses the part as always.

### TOOTH CUT · sidewall detail

From FINISH, open **TOOTH CUT** for a separate slow replay of nine edge contacts.
Pick a level straight or circular **PASS**, the left or right wall looking along feed,
and a height within the stock along the cutting edge. Matching conditions are grouped.
The gold marker follows the cutting edge in contact. **+1 CUT** completes one contact,
and the slider seeks within the sample. These controls leave program playback alone.

- **SECTION** shows the middle of the axial band. **PIN PROFILE** saves the finished
  section in purple for comparison against changes to flute count, feed, RPM, pass or
  height. Both curves share the same scale. **BACK TO PART** clears the pin.
- The wall is unrolled and the smooth tool profile removed. The display fits eight
  tooth spacings across and magnifies radial relief independently. **PITCH** measures
  spacing along the wall, which can differ from centreline feed per tooth on arcs.
  **CUSP** is the ideal radial peak-to-valley height at the centre of the band.
- Each axial row uses the radius of the flat, ball or bull end at that height.
  The model tracks translation, spindle rotation, path curvature and a 30° helix.
  It takes the minimum radial material remaining after each edge crosses each sample.
  Straight motion gives a trochoid. On a circle the tooth velocity relative to the
  wall also includes rotation of the local tangent.
- This is a steady local cut with equal teeth and an initial radial allowance of three
  cusp heights. The replay skips rotation outside the contact window. Entry, exit,
  prior passes and actual stock engagement are outside this model. It does not change
  the whole-part surface or predict measured Ra. Unsupported offsets and chip loads
  are flagged. Floor marks in FINISH remain a lighting estimate.

## Measurements (WSL2 on the development PC, 2026-12-13)

Memory and processor time of the older page with a LinuxCNC sim, before most of what is described here was built. PSS memory (shared pages split fairly), CPU in % of one core.
WSL gives WebKit no GPU, so its "GPU path" renders WebGL in software. Nothing was measured on a real machine's computer yet.

| Console | Memory idle | CPU idle | Memory running | CPU running |
|---|---|---|---|---|
| 2D canvas (no GPU), window + service | ~190 MB | 0.6 % | ~235 MB | 10.7 % |
| WebGL in software (WSL only) | ~445 MB | 0.1–4 % | ~510 MB | 287 % |

## Where a program comes from, STEP files, DXF and SVG drawings

The program lists show it in colour: **Prompt** (the assistant made it from words or a picture; the request is kept in
the program's .cad.json as made_from), **STEP** (its part is a STEP file, kept as NAME.cad.step beside the program),
**DXF** (its part is made from a flat drawing, kept as NAME.cad.dxf), **SVG** (the same from a drawing program, NAME.cad.svg), **Built here** (its part was put together on the page), **One plate** (several parts that are cut out of one plate),
**Python** (its part is a build123d script) and **G-code only** (no part: nothing to compare the cut with).

The new interface takes a STEP file with its button or dropped on the page. It picks the side with the least hidden from
above (planner/read-files/step_design.js), writes a part script with step() in it (planner/python/mill.py), and makes the program with
makeProgram(); side, turn, size, material and block can be changed and the program made again, or a second one for another
side. **Program** on the card says what is written: G-code, which can cut deep and lightly and is done sooner, or the control's conversational events, to read
and change there. What new programs are is said once for the machine, in the menu (**New programs are** G-code or Conversational; `machine: {kind: 'dp'}` in `/api/tools`, G-code until somebody says otherwise);
a choice on the card counts for that part alone; made again as the other kind, the program takes the place of the old one
(which is kept as a deleted file). The part is in the view while its program is planned. Where some metal can't be got at, the program is made all the same and
the card says what stays on, and where (`leave: true` in `makeProgram`). It is named after the drawing: eight letters for conversational ones, as the control has them,
up to twenty for G-code. **Pick it in the view** takes the side from a click on the part, which is then shown as it will lie. A program that has no part can be held against a STEP file instead: the page looks for how the drawing lies in it.

**To take it along**: under Print or save, **All of it (.millpart)** is one file with the program, its part, drawing and choices and the programs of its other sides
(`part_pack.py`): made at a desk or in the public copy, opened with Programs, Open a file on the one at the mill. Nothing there is written over: a name that is taken gets a number,
also where the other sides name it. A program keeps what its tools were (`made_with` in the .cad.json): where T7 is another cutter in this tool table, the card says so, with a button that makes the program again for the tools here.

**Several parts** (`next_bodies.js`): an assembly opens with its largest part, and its card lists all that are in the file, with the names they have in the
drawing, their sizes and how many there are of each. **Make it** writes a program for one, **Make all of them** for each that has none, the best side up and in
the same material; they are named after the parts. `step(body=2)` in the Python is the next smaller one. Several STEP files picked or dropped at once are made
one after the other as well.

### DXF: a plate from a flat drawing

The same button and the same drop take a DXF drawing: the outline of a plate with its holes, slots and pockets. The card shows
its picture and asks what a flat drawing can't say: **how thick** the plate is, and for each kind of shape in it ("4 holes
⌀0.257", "Pocket 2 × 1 R0.25") whether it goes **through** (the default) or **how deep**. **Make it** writes the part as build123d
Python, and the program is made from that part like any other: block, zero, material, sizes, check, other side and G-code.
As soon as everything asked has an answer the plate is in the view, too, and follows what is changed.

- **Read** (`planner/read-files/dxf.js`): text DXF from R12 to R2018: LINE, ARC, CIRCLE, ELLIPSE, LWPOLYLINE and POLYLINE with bulges, SPLINE,
  and blocks with their scale, turn, rows and nesting. Ellipses and splines become arcs within 0.0002 in that go over into each
  other without corners. Lines are joined in any order and either way round, ends up to 0.0008 in apart without a word, up to
  0.02 in with one; lines drawn twice count once, a circle drawn as many short lines is round. What is left out is said on the
  card: loose ends (with their place), texts, dimensions, hatches, layers that are switched off, center, hidden and bend lines. Binary DXF
  and DWG get a message, and so does a file with more than 60,000 lines or 2,500 closed shapes, or one that takes over 12 s.
- **Units:** what the file says, unless a part of that size makes no sense; without it by its size and holes. "Drawn in" on the
  card changes it.
- **The part** (`planner/read-files/dxf_design.js`): the biggest closed outline is the plate (another one can be chosen, the frame of a drawing
  sheet is not taken); what lies in it is cut. Depths count from the plate's top. What has a hole or another shape in it, and
  what is on a layer called POCKET or CBORE, must be given a depth; a shape in a pocket stays as an island, a round one is a hole
  in its floor. A line right across the plate parts it into areas, and each can be cut down. A shape may run out over the edge.
- **What the drawing says is filled in:** a layer's name with a depth (`POCKET_0.25`, `0.25 DEEP`, `Z-6.35`, `THRU`), the height an item is
  drawn at, a note such as `1/2 THK` or `MATERIAL: 6061`.
- **Holes** of a tap drill's size, or drawn as large as the thread, can be made **threaded** (`tapped_hole()`); drawn as two circles, or on a
  layer called TAP, they are from the start. Any shape can be **carved with a V tool** (V-carving, above). A circle round a hole is a counterbore, or a countersink of 82 or 90°. A blind hole of
  a drill's size gets the drill's point.
- **The script** needs no file and nothing but build123d and `mill`. Its sizes stand by name at the top, so they are fields on
  the card afterwards; holes are lists of points. The numbers are the drawing's own when its zero lies on the plate, else X0 Y0
  is the plate's left front corner; the long side is turned along X. As long as only thickness and depths are changed in it, the
  card still offers the drawing's own fields.

### SVG: a logo or a drawing from a drawing program

An SVG file goes the same way, with the same button and drop: `planner/read-files/svg.js` reads it into what `dxf.js` gives of a DXF, and all after it is the same.

- **Read:** paths with all their commands, rectangles, circles, ellipses, lines and polygons, in groups with transforms, copied with `use`, styled by attributes or
  style sheets. Texts must be turned into paths in the drawing program: those that are not are named on the card and left out, as are pictures. Masks are not applied, and it says so. An outline that
  crosses itself is taken for what is filled of it.
- **Lines can be engraved** (also of a DXF): *Engraved along its line* for a closed one, and the loose lines on the plate, which are else left out, have a row of their own. It writes `engrave_lines()`: see Engraving.
- **What is filled is a shape, what is a line is a line.** Of a filled shape the holes (the inside of an O) and what is white in it stay. Lines without a fill are read as those of a
  DXF: a plate drawn as an outline with circles in it gives a plate with holes. A layer's name says how deep, as in a DXF (`POCKET_0.25`).
- **How big:** by the file's width and unit (mm, cm, in, px at 96 to an inch, pt). A logo has no size of its own: **What is drawn is wide** on the card makes it as wide as
  typed, and "Drawn in" takes one of its units as an inch or a millimetre.
- **The plate:** an outline round all of it, as in a DXF. When there are several filled shapes and nothing round them, or some in the empty middle of another (a ring with letters
  in it), it is a logo: then the plate is **a rectangle round all of it**, with a rim to type, or the page of the drawing. "The part is" changes it.
- **What is asked:** the thickness, and for each filled shape whether it is carved with a V tool (the default, and at most how deep), cut to a depth or right through.
  **All shapes** answers for all of them at once. A drawing with more than four kinds of filled shapes, or with some that lie half over others, asks once for all of a colour. When only dots are filled in a plate they are holes.
- **Its script** has the outlines in it, as a DXF's has, written short with `drawn_face()` of `mill.py`: points for straight lines, and four numbers for an arc through one point to another.
- Nothing in a file is run or fetched: scripts, links and entities are passed over. Limits and messages are those of a DXF; a compressed one (.svgz) has to be saved plain.

`tests/test-data/emblem.svg` (a logo) and `tests/test-data/bracket.svg` (a plate) are drawings to try it with.

### Build: a part from a few numbers

**Build** (New, *Just a block of metal*) is for a part without a drawing, without Python and without the assistant: a plate with four tapped holes, a
bolt circle, a pocket and a part number in two minutes. The big window is where the work is done; the panel at the left has the list, the plate first and then a line for each shape, and the one that is picked is open with its numbers.

**In the big window** (`page/build-by-hand/next_build_big.js`; what a press or a pull does to the numbers: `page/build-by-hand/build_hands.js`; what is drawn: `page/build-by-hand/build_picture.js`; how it looks: `page/build-by-hand/build_big.css`):

- **Two looks**, one switch: *From above*, exact, with the sizes on it, and *3D*, the part as the page builds it, with the lines of the picked shape over it. The same hands work in both. In 3D a press picks a shape and only the picked one is pulled, so that the view can still be turned from anywhere else. What a press meets there is reckoned from the form (`shapeSeen()`), not from the picture, which comes a moment later. Engraved and carved letters are no part of the body, so they are laid over it; and while something is red, which keeps the picture from following, all shapes are outlined.
- **The bar** has the features: press one, then press on the plate, or draw it (a pocket, pad or step from corner to corner, a slot from end to end, a hole or a circle of holes from the middle outward, a row from its first hole to its last). It has sensible sizes, smaller beside an edge and shallower in a pocket, and the cursor is in the number that matters most. By the keyboard (Tab, Enter) it goes where there is room.
- **Steps** (`stepAt()`): 0.05 in or 1 mm; finer when it is seen big or with Shift, coarser on a very big plate. **Catching** (`move()`, `grab()`): the middle of the plate, in line with another shape or its edge, as far from one side as another is from the other, as far from one edge as from the next, between two and as far on as two are apart. A press that puts a shape catches in the same way (`putAt()`), so that one goes right on the middle also when that lies between two steps. A green line shows what was caught; Shift catches nothing.
- **What a press will do is seen before it** (`page/build-by-hand/build_under.js`, `under()`): a two-way arrow over a grip or a side that changes the size, turned the way it goes on the screen, also in 3D and on a slot that lies askew; crossed arrows inside a shape, which moves it; a hand where a pull moves the view. In the picture the grip gets bigger and yellow, the side thick, the shape's rim brighter. The pointer stays so for the whole pull.
- **Grips** on the picked shape, and on the plate's right and upper edge. A shape that is not picked shows them faintly under the mouse and they can be taken at once; its sides can be taken all along, a round one at its whole rim. The grips of a shape under 40 pixels stand beside it, so that its middle always moves it. With a finger they are bigger, and only those of the picked shape are taken. While something is pulled, its size or its place stands beside the pointer, and its distances from the edges. A number in the picture is typed where it stands. Enter keeps a number, there and at the left, and gives the keys back to the picked shape; only the button makes the part.
- **What can't be made** is red at the shape, with the words of the list. It may be let go there. A shape whose sizes do not go together (a corner bigger than the pocket) stays in the picture, dashed (`ghost` in `look()`).
- **All six sides** (`page/build-by-hand/build_sides.js`): a row of six words says which side is worked on; a dot stands at those that have something. In 3D a press on a face takes its side, and a shape that is being put goes to the side under the pointer
- **A row of one's own blocks** (*How many*; `answeredOwn()` in `own_blocks.js`) lies round the place where the first one was put, and is pushed as far as it takes to lie on the plate. Where the plate has no room for it, it stays round that place and is red.
- **One's own building blocks on the sides** (`page/build-by-hand/own_blocks.js`): a block goes on the side that is looked at, as it is seen there. In a part that is much thicker there than the plate it was built in (over an inch, and the plate less than 0.9 of it) its through holes go as deep as that plate was thick (`deepAs()`), and a hole deeper than a thin plate goes through it. Marked shapes are always of one side; *Copy to* puts them on another one, in the same place, or in its middle when that is beside it (`copiedTo()`). Of a whole part that is kept, `shapes` has what is on its top and `edge` all that goes only with its plate: steps and slots at the edge, and what is on the other sides (`on`), which comes back as one block a side.
  (`toFace()`; `shapeSeen()` says which side a place of the part looks to, also a wall that was set back, when nothing is in its way). Each side is drawn as somebody sees it who looks at it: X to the right, Y up, from its own lower left corner or its middle, depths counted from it.
  What is on the other sides is seen faintly (`hidden` in `look()`), and things catch in line with it. The list is grouped by side, and *Side* moves a shape to another one. Undo goes to the side where something has changed. A shape keeps its side as `on`; for the top nothing is written, so
  that older forms and their scripts are as they were. A round plate, or one with an outline, has only a top and a bottom; raised pads and the photo are for the top.
- **Undo and redo** (Ctrl+Z, Ctrl+Y, two buttons) are for all that is done in Build, also typed numbers, the unit and *Start over*: `createPast()` keeps the form after each step. A number that is typed or an arrow key that is held is one step. They last until the page is loaded anew.
- Arrow keys move, Delete takes out, another wish in the middle of a pull (Undo, the other look, the list) only ends the pull, with all as it was before it. Esc lets go: first of what is being put or typed, then of what is picked, then it is Back.
- The wheel and two fingers zoom, the middle button, two fingers or a pull beside all shapes move the picture, *Fit* brings all of it back. On a phone the window is the upper half and the numbers are under it.

- **The plate** is a rectangle, with a corner radius if wanted, or round, in inches or millimetres. Lengths are typed as people write them: `1.25`,
  `1 1/4`, `1-1/4`, `.5`, `0,5`, `1/2"`, and `6 mm` on a plate in inches. **Places count from** the left front corner or the middle, one switch for all.
- **There are** holes, a pocket, a slot, a T-slot (for 1/4 to 5/8 in bolts, from one side of a plate with straight sides to the other), a V groove (60°, 90° or 120°, along X or Y, from side to side), a step (a lower strip along an edge, or a corner), a raised pad (all round it is lower), a ring groove or a text: engraved in single lines, or carved or cut out in the letters of a font. A new
  shape has good sizes and lies where there is room. A row opens into its few fields; it can be copied, moved up and down, and removed.
- **Holes** are in one place, in a row, a grid, on a bolt circle or in the four corners; drilled, threaded (UN, metric, pipe), reamed, or for a screw:
  choosing `1/4` or `M6` fills in its hole and the head's counterbore or countersink. Through, or to a depth.
- **Depths count from the surface a shape begins in**: a hole in a pocket begins at the pocket's floor, a pocket beside a raised pad at the
  lower surface round it. The order in the list does not matter, and the row says how far down it begins.
- **What can't be is said at once at its field**, in red: a hole over the edge, a pocket deeper than the plate, holes that run into each other, a
  thread whose drill would come out at the bottom, a text over a wall, a slot that cuts the plate in two. Amber is only worth knowing: metal thinner than 1 mm (0.04 in).
- **Between the sides** (`look()` goes over all of it three times, since a cut from one side can move where another begins): a hole in a wall that a step from above has set back begins at that wall; one that lies half over the edge of what another side took away, or where nothing is left, is refused.
  A thread that runs into another thread, or of which another hole leaves less than three turns whole, is refused; one that is cut through further in is warned of, with the depth that is enough; a set screw that ends in its cross hole is as it should be, and the row says what it runs into. Amber are
  walls thinner than 1 mm between cuts of two sides, and a drill that only grazes another hole. That it all falls into pieces is said when it is to be made (`piecesLeft()`, counted in cells).
- Block, vise or clamps, and material are those of a drawing; sharp edges are broken from the start (0.01 in, 0.2 mm). **Make it** builds the part, plans the
  program and checks it like any other. **Change the part** on the card of the program brings all fields back, so one more hole is a matter of seconds.
- An unfinished part stays in the browser: a page that is loaded again shows it, and Build takes it up again.

**Trace a photo** (*Photo* in the bar, or *A photo of a part to trace* under New; dropped or pasted while a part is built; on a phone from its camera): a gasket or an old broken part lies on a sheet of paper, and its edges and holes are
pressed in the photo instead of being measured one by one. `page/photo/next_photo.js` is what is seen of it, `page/photo/photo.css` how it looks.

- **It stays in this browser** (IndexedDB, the last eight, 40 MB: `page/photo/photo_kept.js`), also over a reload, and with all that was typed when the page goes away while its size is still being asked (`asked` beside the form, `askedOf()`). Only when *Keep the photo with the program* is ticked a small one goes to the program's photos (`photos.py`). The form, and so the
  script's second line, has only numbers of it: where it lies and how big it is (`page/photo/photo_notes.js`).
- **Its size** (`page/photo/photo_flat.js`): the four corners of a sheet are found (`findSheet()`), measured along its edges to a small part of a pixel, and can be pulled, with a glass beside the finger; they go back to the edges by themselves. The
  corners give the homography, so that a photo from the side is true as well. Which sheet it is (Letter, A4, Legal) and which way it lies is seen by its proportions; it is marked under *Which sheet is it?*, and somebody has to look, as A5, A4 and A3 have the same ones. How far the phone was, when somebody types it, is held against the lens: where the two do not go together it says so, names the sheet that would fit, and puts *Check it* first (`distanceSays()`). Its edges, straight in truth, also say how the lens bends lines, and that is taken out. Or a line of a
  known length: true only for a photo from straight above. *Check it* holds a second known size against it and says how many percent it is off.
- **The part's face stands above the paper**, so it looks bigger: by 1.6 percent for 1/4 in at 16 in. The corners and the lens (its focal length out of the JPEG's notes, else that of an ordinary phone, or how far away somebody says the phone was) say where the camera was, and the plan is laid as
  high as the part is thick (`raised()`). In a thick part the lower rims are taken for what they are (`lifted()`).
- **Edges** (`page/photo/photo_edges.js`, in a worker, `photo_worker.js`): Canny's edges to a part of a pixel, chained; circles by least squares, rectangles and slots, else the cheapest way to cut the chain into lines and arcs. No library. A shadow of one lamp is the part's edge once more, moved the same way everywhere: `page/photo/photo_shadow.js` finds that way and takes the shadow's edges out; where the part has lost its outline by that (it is as dark as its shadow), the picture is taken as it is. Two edges with ink between them and paper on both sides are a line of a drawing: its middle counts. `page/photo/photo_shapes.js` says which size is likely meant
  (drills, screws, round numbers; what was read is always beside it), which holes are alike and in which pattern (in the corners, a row, a grid, a bolt circle), and makes shapes of the form. The outline becomes the plate, turned so that its longest edge lies along X or Y.
- **An outline of lines and arcs** is a third form of the plate, and a pocket can have it too (`page/build-by-hand/build_free.js`): its corners are grips (two presses on its edge make one more, on a corner one less), its length and width can be typed, its script has it as `drawn_face([...])`.
- What was read says so in the Python (`# read from a photo, check it: diameter 0.2566`) as long as nobody has typed another number there.
- **How good it is**, by photos drawn in code (`tests/helpers/drawn_photo.mjs`: at an angle, noise, a shadow, uneven light, the lens's bend): outlines and big holes within 0.5 percent, middles of holes within 0.01 in on a plate 6 in long. A 1/4 in hole in good light is within 1 percent; with
  a hard shadow in it, or in a part 1/2 in thick, it is within 3 percent; with both, one of four has come out 7 percent small. Then it says that they differ, and *All 4* takes the size in their middle. All of that comes from photos drawn in code: it was never held against a photo of a real part yet. It ends where the part is about as bright as the paper, where metal shines like a mirror, and at more than about 35 degrees from straight above.
- `page/photo/photo_example.jpg` is an example to try, drawn by `tests/helpers/photo_example.mjs`. Tests: `test_photo_flat.mjs`, `test_photo_edges.mjs`, `test_photo_shadow.mjs`, `test_photo_shapes.mjs`, `test_build_free.mjs`, and `test_build_free.py`, which builds outlines in build123d and cuts them.
- **With ready-made shapes**: a motor or a bearing is put on a traced plate, or in a traced opening, as on any other; it catches at traced holes and they at it. Only one of the two is in the hand at a time: *Edge* puts away the panel and what is held from it, and *Ready-made*
  ends the pressing of edges. `test_build_both.mjs` does both in random order (put, turn, trace, undo, the other unit, read back), `test_build_both.py` builds and cuts such parts, and measures the bearing's seat on LinuxCNC's moves.
- **The bar** begins with *Ready-made* and *Photo*. Where it has less than about 1000 pixels each feature has its word under its sign; where that is still too long, as on a phone, it fades at the end where it goes on, and a finger or the wheel moves it sideways.

What is on another side stands after `part = look_at("front", part, (length, width, thickness))`, in the same words as on the top. The script (`page/build-by-hand/build_design.js`) is meant to be read: sizes by name at the top, places as lists worked out from them, `tapped_hole()`,
`reamed_hole()`, `engrave()`. Its second line keeps the form as it was typed, with a mark of the rest of the script. The numbers may change (the
sizes under the card do that, and the script is then written anew, as a hole may lie in another pocket now); once anything else in the Python was changed by
hand, the mark no longer fits and the program is an ordinary one, whose form is not offered any more. `page/build-by-hand/next_build.js` is the list at the left.

`test_build.py` types random parts (`tests/helpers/built_parts.mjs`), builds them and holds volume, holes, threads and fits against what the form says,
worked out once more in another way: `BUILT_PARTS=200` for 200 of them. `test_build.mjs` has the messages, the script, the list and the big window, on a page
made of nothing but `tests/helpers/fake_page.mjs` and `tests/helpers/build_window.mjs`; `test_build_hands.mjs` has the reckoning without a page: steps, catching, grips, pressing in 3D, going back; `test_build_under.mjs` what lies under the pointer.

`test_dxf.py` draws plates with known answers (`tests/test-data/flat_drawings.py`, needs ezdxf, which build123d brings) in all versions and
manners of DXF, builds them, and holds volume and holes against what was drawn: `DXF_DRAWINGS=200` for 200 of them.

### Changing sizes

The fields under a part's card are the plain numbers at the top of its Python (`page/part/part_sizes.js`), and for a part in Python (an example, a script) its material. `page/part/next_sizes.js` makes it again; an example stays as it is
and gets a program beside it.

- *Choices*: a text whose comment says what there is, `chain = "40"  # Chain: 25 | 35 | 40`, is a list, and `bevel = True  # Sides bevelled` is yes or no. The comment line over a group of sizes is its title: `# More: clamps` is folded away, and
  `# Own hub, for hub = own` (or `= own or bolted`) is there only with that choice. A line `# typed_in is for: high, long` names the lengths that a choice of mm or inch (or bar or psi) is for: choosing the other one turns the numbers over, and the part stays as big as it was.
- *mm in place of inch*, in all forms that make a part (`page/part/both_units.js`): what somebody typed is kept with its unit and turned over from there, never from the rounded number, so it comes back as the very text. A script has the number to nine
  places (`shaft = 0.236220472`), its field shows 0.2362. What a maker takes as usual (the key, the screw, the step that a hub goes up in) goes by the size, `made_in(shaft, typed_in)` in `machine_parts.py`: 20 mm is metric and 3/4 in is not, whichever
  unit they are typed in. In a new maker say what the choice is for, take lengths as `size * one` with `one` of `typed()`, and let nothing but words go by the unit: `test_both_units.py` builds every maker in both units and holds one against the other.
  A part that was kept while its maker still went by the unit gets a line `bore_in, bore, ... = as_made("inch", 0.75, bore_in, bore, ...)` under its sizes when its unit is changed (`keptAsMade()` in `part_sizes.js`): the rest of its Python goes on
  in the unit it was made in, so the key and the hub stay. With another bore typed, that one says which is usual.
  Built by hand (`inUnits()`), a drawing read in another unit (`readAs()`) and the sizes of a photo have only the text of the field: the shortest number that comes back, less than 0.00005 in off. A new plate with nothing typed and nothing on it takes the
  round numbers of the other unit instead.
- *What does not go together* the part's own Python says, before it builds anything: `need(bore < hub, "too big for this hub", "bore")` (`mill.py`). The page puts it at the field of that name (`saidOf()`).
- *What can't be meant* is refused at its field before anything is built: less than nothing, 5.5 slots (`oddSizes()` in `page/part/size_sense.js`). What the kernel says of a part that can't be built is said in plain words, with the size that was
  typed (`whyNot()`), and a part that would fall into pieces is not planned (`piecesOf()`).
- *Another material*: the cuts keep their tools, speeds and feeds that somebody had typed for the metal before do not go along (`forMaterial()`).
- *What came of it* stands over the panel, wherever that is scrolled to, with the way back beside it.
- *What is typed and not made yet* waits with its part (Earlier states of a part). Sizes that made a program beside an example wait no more at the example: `changed` in the request, `PartHistory.made()`.
- **Make** in the assistant's box makes the changed sizes when nothing is typed there; it is the bright button only while something is.

### Ready-made shapes: motors, bearings, O-rings and the like

**Ready-made** in the bar of Build opens a panel (`page/build-by-hand/next_ready.js`, looks: `ready.css`, drawings: `shapes_signs.js`): 743 things to mount or to seal, in nine groups, with a search (`608`, `6203-2RS`, `nema 23`, `fan 120`, `-128`, `o-ring 90 x 3`) and those used last on top. One is pressed, then the plate, as any other
feature. It catches with its middle, and is one thing: moved, turned (*Turn 90°*, the R key, or any angle), copied, taken out and undone as one. What is only there to be seen, the motor's flange or the bearing's inner ring, is a thin dashed line.

- **At the left** stand only the questions the table can't answer. A motor: holes threaded or plain, its ring right through or sunk. A bearing: *Press*, *Slide* or *Loose*, each with a sentence; to a shoulder or through; a groove for a circlip over it. An O-ring: where the pressure comes from. A pin: press or slip.
  Under them stands what comes out: *The bore becomes 21.972 to 21.993 mm, N7*. *Another size* takes another one from the panel in the same place, and keeps what was chosen: right through, how many holes, what a ring goes round. *Take apart* makes plain holes and pockets of it, and what must be right goes along as `hold_size()`, also into the other unit, and stands under its numbers. (Not of a hex pocket with drilled corners, nor of a bore with a groove.)
- **O-rings** are found by their number, or by the hole they go round: the panel lists the grooves that lie closest round it, some of each thickness. In millimetres the ring's inside diameter is typed.
- **The fits**: a bearing is pressed into N7, slides in H7 and is loose in G7; a metric pin (m6) is pressed into M7 and slips in F7; in inches the pin's own limits. Such a size is held: reamed when there is a reamer whose own size is within the limits, else bored, and finished to the middle of them.
  It is in *Sizes that must be right*, and on the drawing as `⌀22 N7 (21.993/21.972)`.
- **Numbers of the other unit** are not rounded: on a plate in inches a 22 mm bearing is `22 / 25.4` in the script, and `7 mm` stays `7 mm` in its field.
- **What can't be** is red, with a reason, as with any feature: a plate too thin for the bearing, holes over the edge, a shape that lies half over a pocket's edge. Amber: two motors, fans or push buttons that have no room beside each other though their holes have, a plate too thin for a pin or too thick for a button's nut.
- **Two of one size with different fits**, a bearing pressed in and the same one that slides, or a pin pressed here and slipping there: the planner holds a size, not a place, so each is drawn at the middle of its own limits (`39.9795` and `40.0125` for 40 mm) and comes out right.
  Only slide beside loose are too near each other for that: amber.
- **The table** is `page/build-by-hand/shapes_data.js`, 120 KB, fetched when the panel opens for the first time. Each line has its sizes in the standard's own unit and says where they come from (`FROM`), which the panel shows over each list. A few say that makers differ, and to measure first. Sizes nobody
  could be sure of are not in it: fixture plates with fitted bores, 19 inch racks, keyways, sockets of odd shapes.
- **In the script** it stands by its name: `bearing = dict(outside=22 / 25.4)      # 608 bearing: 8 x 22 x 7 mm`, and in the form with its line of the table (`row`). So a part that is opened again needs no table, and stays as it was when the table changes. A line that comes with a form is
  cleaned (`cleanRow()`).

`page/build-by-hand/shapes.js` makes of a line what is asked (`asksMade()`), the cuts (`makeOf()`) and the lines of the script (`linesOf()`); `look()` in `build_design.js` looks at those cuts as at all others. A new kind of thing is a line in the table, and when it is made in a new way a branch in these three.

`test_shapes.mjs` holds the table against its own rules: the fits once more from the rule of ISO 286, bore, shoulders and seat against each other, the squeeze of an O-ring (15 to 30 %) and the room in its groove, square against bolt circle; and puts every line on a plate in both units. `test_next_ready.mjs` is the
panel. `test_shapes.py` makes a program of some of every group, and measures bores, distances and depths on the moves of LinuxCNC's own interpreter against the standard's numbers. `test_bore_groove.mjs` has the groove. Never tried on a real machine.

### Usual parts, by their sizes

**A usual part, by its sizes** under New shows parts whose sizes come out of tables: choose the pipe, the shaft or the motor, and the rest follows. `page/new-part/part_kinds.js` has them in groups, each with a line and the words it is found by, there and in the library's *Find*. Each is an
example (`examples/parts/NAME.py`) whose first lines are choices with a value that works. What does not go together is said at its field with `need()`. A new kind is an example, a line in `KINDS`, and rows in `examples/makers_table.py`.

| Kind | Where its sizes are from |
|---|---|
| `pipe_flange` | ASME B16.5 class 150, 1/2 to 4 in: a maker's table and a chart in millimetres, which agree. The thickness of a flat face leaves out the 0.06 in of the raised one. EN 1092-1 PN16, DN 15 to 100: the standard's table and three makers' tables. DN 65 has 8 holes in the standard of 2018, older ones have 4 |
| `bearing_housing` | the table of *Ready-made* (three or four catalogs, ISO 286, DIN 472). Walls and screws are our own rule: a screw for the size of the bearing, metal round it for its head. The groove for a holding ring is left out by itself with bearings under 35 mm outside: it is 1.1 or 1.3 mm wide, and the usual thinnest key seat cutters have 1/16 in |
| `motor_plate` | the table of *Ready-made* (drawings of several makers). Plate, slots and foot are our own rule |
| `shaft_collar`, `shaft_coupling` | our own rule, from what the clamping screw's head needs. It comes to what makers have: 1/2 in: 1-1/8 x 13/32, 3/4 in: 1-1/2 wide, 12 mm: 28 x 11. The couplings of 1/2 and 3/4 in are as wide and long as a maker's |
| `t_nut` | DIN 508, 8 to 22 mm: three makers' tables. 7/16, 9/16, 11/16 and 13/16 in: ASME B5.1, from one source, and within 0.05 in of what a maker sells. 5/8 in: two makers, that standard has no such slot |
| `vise_jaw` | bolts 2-1/2 in apart (4 in vise, 3/8 in) and 3-7/8 in (6 in vise, 1/2 in): two makers. How far they are from the underside, 0.687 and 0.937 in, is from one: measure yours |
| `step_block` | our own sizes, about as clamping sets have them |
| `enclosure`, `front_panel` | Seal: the grooves of *Ready-made* (AS568, five tables; metric, three makers), closed by a flat lid. D-sub: CECC 75 301-802 out of a maker's catalog, its screws' distance in another maker's too. The 24 mm housing: one maker's drawing. Glands screw into the wall: M12, M16, M20, M25 x 1.5. Meters: DIN 43700. Rack: EIA-310. Raspberry Pi: its maker's drawings (for the Zero another table has 22 mm where we have 23). Arduino Uno: one source. Walls, standoffs and lid are our own rule |
| `heat_sink` | By the heat: a table of volumes (500 to 800 cubic centimetres for a degree and a watt in still air, 150 to 250 at 1 m/s, 80 to 150 at 2.5 m/s), which two sources print. It is rough, and the part says so. Solid state relay, 47.6 mm: two makers. SOT-227, 30.2 mm: one source |
| `bus_bar` | Inch bars in copper: the Copper Development Association's table, 30 °C over 40 °C air, 60 Hz. Metric bars: DIN 43671 for bare copper (two makers print it) and DIN 43670 for aluminum (one), 65 °C in 35 °C air. Aluminum in inches is reckoned: 0.78 of copper, as the two DIN tables have it. Bolts are our own rule |
| `cell_holder` | cells as big as they get with their sleeve, from data sheets: 18.6, 21.3, 26.5, 32.7, 46.3 mm. They differ: measure yours |
| `port_manifold` | NPT: the taps' own depth (ASME B1.20.1). G: ISO 228 for the thread, two tables; how deep is ours. SAE: the table of ISO 11926-1 with the O-ring's mouth. The wall for the pressure: from the bore and the pressure, with a quarter of what 6061-T6 stands |
| `hinge` | our own rule: a wall round the pin of nearly half its thickness, the leaf three quarters of it |
| `axle_hub` | Bolt circles (`BOLT_PATTERNS`): 2-7/8, 3.228, 5-1/4, 4, 2-13/16 (four screws) and 2-1/2 in (three, American kart wheels), 58, 67 and 114 mm from two sellers or makers each; 3 in from one. Some hubs for 114 mm discs are sold with 115 mm: measure. Keys: ANSI B17.1; metric kart axles from 30 mm on have 8 mm keys whatever their size (two makers), some have 6 mm. Length, flange and the hub's diameter are our own rule, from what the clamping screw's head needs |
| `brake_disc` | Outside, thickness and screws are typed. The holes, the slots, the ring for the pads and the marks are our own rule |
| `spacer` | Outside of the washers: ISO 7089 (two sources); inch, the narrow ones of ASME B18.22.1: #6, #8 and 3/4 from two, the others from one. Pressed in: p6 of ISO 286 |
| `lever` | Walls, rim and web are our own rule |
| `cam` | Cycloidal, harmonic and even speed by their formulas; the table's numbers by a closed smooth curve that never goes past them, so that the roller stands still where the lift stays the same. The cam is as small as it can be with the roller pushed no steeper than 30 degrees and the curve gentle enough for it |
| `drive_plate` | Splines with straight sides: ISO 14, light and medium row, from its two editions |
| `wrench` | Openings: ISO 691, class 1, the same in its editions of 1997 and 2005. Heads a little smaller than ISO 3318 allows |

- **The slit of a collar or coupling** is as wide as a stout end mill needs, 0.1 to 0.27 in, where a maker's saw leaves 0.06: a cutter that thin would take hours in steel. A collar is cut from the top, a coupling's slit from both ends.
- **One half of a collar** is its own other half, turned half round. Its bore is truly round only when the two are screwed together and finished.
- **What several of them need** is in one place, `planner/python/machine_parts.py`: screws and the room for their heads, keyways, bolt circles, clamping screws, bores with a fit, seals, plugs and ports. `screw_room("1/4-20")`, `usual_key(25, "mm")`, `keyed_bore(D, long, "H7", wide, deep)`, `bolt_circle(3, 6, 0.27, 0.5)`, `screw("M4").hole`, `screw_hole("M4", 5, "flat", at=[...])`, `cord("2 mm").deep`, `opening("D-sub 9", at, "-Y", 5)`, `port("1/4 NPT").room`, `port_hole("SAE 6", at, "+Z")`. `mill.py` hands them on, so a script of one's own can have them.
- **The box** has round corners inside, so wide that the lid's screws stand beside them, outside of the seal, and the cord nowhere bends sharply. A stout end mill clears it. Box and lid are two parts from the same sizes: *Make: box*, then *Make: lid*. Openings are made with the box on its side; over 80 mm (3.15 in) deep it is refused.
- **G threads** are drilled only and tapped by hand: their flanks stand at 55 degrees, and the thread mills in the tool table cut 60. **The mouth of an SAE port**, where its O-ring lies, is not in the program: its wall stands at 12 or 15 degrees, and an end mill leaves metal there. The part says its sizes for a port tool.
- **A hinge** is milled from solid metal: round its knuckles standing on end, the gaps between them lying down.
- **Not made**: openings for snap-in plugs (they click into thin sheet), and V-belt pulleys. Their groove runs round the rim under its edge, and nothing that comes from above gets there; it is lathe work. A keyway in a coupling is not planned: narrow and that deep, it is broached.
- **A hub's slit** goes right through hub and flange, as in the hubs of karts, opposite the key. It is as wide as an end mill needs that goes so deep, 0.13 to 0.5 in. Where the bolt circle lies over the axle (58 mm and a 50 mm axle) the axle stops at a floor, the slit ends there, and the threads go into the floor.
  Long hubs get two clamping screws. Beside a flange that stands far out, as for 5-1/4 in, there is one: what cuts the seat of a lower one's head would run into the flange. The page still says when a tap or drill has to stick out far to pass the flange.
- **A hub's wheel screws**: where the hub stands over their circle the threads come from the flat side and end in the flange, which gets thicker for that. Over it they would come out in the hub's side.
  Between the axle and the seat of the clamping screw's head at least 0.09 in is left.
- **A hub's keyway** goes deeper than the key by the cutter's radius: its round corners lie beyond the key, and nothing has to be filed. How long the bore may be follows from the end mill, eight times its diameter; what is longer is work for a broach, and it says so. The slots of a spline are made in the same way.
- **The set screw over a key** is no wider than the key, so that its hole stays between the keyway's sides.
- **A brake disc and a wrench** are cut from one side, out of plate that has their thickness, and cut free of a ring at the end. So their faces stay as the plate's.
- **Also not made**: shims under 0.03 in (scissors or a punch), spacers longer than 2.5 times their width and standoffs threaded deeper than a tap goes (lathe), brake discs with a hollow in the middle, cams for a flat follower or with a groove, helical splines and those with an involute, box-end wrenches.
- **Proof**: `examples/makers.py [KIND ...] [--to FOLDER]` builds eight to ten sizes of each, measures them on the solid against what makers' lists say, and tries what has to be refused; `test_makers.py` does two of each and every choice. With `--to` it writes the jobs for `check_sides.mjs`, `check_load.mjs` and
  `check_ribs.mjs`. Nothing of it was cut on a real mill.
- **Proof of hubs, discs, spacers, levers, cams, drive plates and wrenches**: `examples/motion_parts.py [KIND ...] [--to FOLDER]` builds eight or nine sizes of each. A roller is laid on each cam at every fifth degree and has to stand as high as was asked for; a nut goes into each opening and does not turn in it; a bar or a splined shaft goes into each drive plate, and a bigger one does not.
  It also tries what has to be refused. `test_motion_parts.py` does three of each. With `--to` it writes the jobs for `check_sides.mjs`, `check_load.mjs` and `check_ribs.mjs`. Nothing of it was cut on a real mill.

### Gears, racks and belt pulleys

**Gears, belts and chains** are a group of the [usual parts](#usual-parts-by-their-sizes) under New, each an example with its sizes: `spur_gear`, `ring_gear`, `gear_rack`, `belt_pulley`, `sprocket`, `clock_wheel`. All but the sprocket are a list of sizes and one call:
`part = spur_gear(teeth, size, ...)`. The work is done in `planner/python/gear_teeth.py`, which `mill.py` hands on, so a script of one's own can have them too. What can't be is said at its field with `need()`'s words: `At bore: too big for these teeth: at most about 2.1 in`.

- **The teeth** are the true form. A spur gear is what a rack cuts that rolls along it: an involute and, in the root, the curve of the rack's rounded tip. A ring has the involute from the inside. Curves become arcs, tangent to one another, within 0.002 mm (0.00008 in), so the program has G2 and G3 and no small straight moves.
- **The root is made for an end mill** (`Teeth._rack()`): the rack's tip is as round as the end mill, and goes as much deeper as that needs. So nothing is left in the root, and the mate has its room. By itself it is the biggest usual end mill that goes through with room for a last cut along either flank (`roomy()`). At 20 degrees:

  | Teeth | End mill | Teeth | End mill |
  |---|---|---|---|
  | 4 DP | 3/16 in | module 5 | 4 mm |
  | 6 DP | 1/8 in | module 4 | 3 mm |
  | 8 DP | 7/64 or 3/32 in | module 3 | 2.5 mm |
  | 10 DP | 5/64 in | module 2 | 1.5 mm |
  | 12 DP | 1/16 in | module 1.5 | 1 mm |
  | 16 DP | 3/64 in | module 1 | 0.8 or 0.5 mm |
  | 24 DP | 1/32 in | module 0.8 | 0.5 mm |

  At 14.5 degrees one a size bigger goes, at 25 one or two sizes smaller. Smaller teeth are refused, with the reason. The note says how many times its diameter it goes deep.
- **Few teeth**: with *Profile shift: by itself* the root is never undercut (`x`), and the tips keep 0.2 modules of width. At 14.5 degrees that begins under 33 teeth, so such a gear is bigger than a stock one, which has thin roots: *none* makes it as those are.
- **The mate**: the distance, the contact ratio and the play are said, and *Make: its mate* makes it, with its own shift. A pair is two programs; *Several parts from one plate* cuts both together. The tips of a ring's teeth are shortened until they pass the pinion's root (`clear_tips()`).
- **A sector** is a gear with *Only so many teeth*.
- **Play** by itself is about 0.02 mm + 0.014 modules for each gear, a little under a maker's list for stock gears.
- **To measure**: `size_to_check()` and `say_note()` in `mill.py` keep what a drawing can't know: over pins, span over teeth, root, distance. They stand on the part's card, on the setup sheet under *Sizes to check* and in the drawing's notes (`planner/part_says.js`). The drawing gives no sizes for each flank: `teeth` in what `collect()` answers says where they are.
- **How long it takes** is said under the sizes as soon as one is changed, before *Make it*: `page/part/gear_time.js` reckons it from the metal between the teeth and what the end mill that fits there may take a minute, and puts that right by the program that is there.
  It is rough: within twice or half of what the planner's programs take. Over four hours it says why, and what is quicker.
- **Belt pulleys** (`BELTS`): XL and L as ISO 5294, T5 and T10 as DIN 7721 / ISO 17396 (narrow grooves up to 20 teeth), HTD as JB/T 7512.2, all with the outside that makers print. The corner at the bottom of straight grooves is the end mill's, as long as the belt's tooth stays clear of it. **The GT2 groove is not published**: depth and outside are the maker's, the curve is as near as public numbers get, and the page says so.
  GT2 3 mm and 5 mm, and GT3 8 mm, are left out, as no numbers were found for their curves. Flanges are rings of their own (*Make: a flange*), screwed on with three screws.
- **Open sources.** These numbers of the pulleys want a second look before somebody relies on them:
  - *HTD*: the form of the groove (depth, both radii, width) stands on one source, a national standard of 1994. The pitch line and the outside are sure. The one to buy is ISO 13050:2022, its part on profile system H.
  - *T5 and T10 up to 20 teeth* (the narrow groove): its two widths stand on one source. *Over 20 teeth* two sources have the same widths, angle and radii, but not the same depth: 1.95 and 3.4 mm here, 1.8 and 3.2 mm in a maker's drawing.
  - *The belt's tooth of T5 and T10*, against which the end mill's corner is held: its height (1.2 and 2.5 mm) is in ISO 17396, its width at the foot (2.65 and 5.3 mm) was found in no source. That of XL and L is sure now: ISO 5296 and a belt maker's data sheet have the same.
  - *GT2*: as said above.
- **Clock wheels**: BS 978 part 2: arcs on radial flanks, the height by the epicycloid. Round tips from 10 leaves, a third ogive for 8 and 9, a full one for 6 and 7.
- **Keyways** by ANSI B17.1 and DIN 6885.

**G-code or conversational**: the examples are G-code. As conversational programs a spur gear, a rack, a pulley and the example ring came out whole; two smaller rings (40 teeth of module 1, 45 of module 3) did not: one was refused and one leaves metal between its teeth, and the page says so. Take G-code for rings.

**The bevel at the tips' corners** gets smaller by itself where a tooth's tip is too narrow for it (few or small teeth), and the part's words say so: a flat of 0.1 modules stays between the two (`bevel_room()`). An outline that crosses itself is refused by `drawn_face()` in `planner/python/mill.py`, whoever drew it: a body made of one has no inside that anybody can tell, and its program cut the teeth away.

**A sector** (`kept`) has a round middle that grows with the bore, but never over the teeth. **Without a shift** few teeth have an undercut root, as a rack would leave it: the flank begins where the root's curve comes out of the tooth.

**Not made**: helical, herringbone, spiral bevel, hypoid gears and worm wheels: a cutter from above can't reach the undersides of teeth that wind round. Straight bevel gears are not made either: one was tried (20 teeth, module 4, 45 degrees, 10 mm wide). Its flanks can be reached from above, but a 2 mm ball end mill takes over four hours for it, and metal is left between the teeth. A gear in a plate with other things is not in Ready-made; its search says where gears are.

**Proof**: `examples/gears.py` builds 47 of them, holds them against makers' tables, and turns 13 pairs against each other by the points of the outlines as they are built: none runs into the other, and the play is what was asked within 0.012 mm. `test_gears.py` has the tables and some of that. The planner took the spaces between teeth for wide open, as `narrowest()` looks straight across and their walls lean away from each other: it chose a cutter just as wide as the space, which left metal in it. `bayOf()` in `planner/pockets/part_pockets.js` measures them by the biggest circle at their bottom. With FOLDER it writes the jobs for `check_sides.mjs` and `check_load.mjs`: the programs of 21 of 22 cut nothing away from the part, have no rapid through metal and leave nothing; the other one is a thin ring whose underside stays uncut, and says so.

**The load of thin cutters.** `lightCut()` in `planner/pockets/part_adaptive.js` plans a cutter two diameters deep in steel with a side cut that comes to 2.3 times what a slot of the usual depth takes. `easeCuts()` holds that back afterwards, where the squares of its map are fine enough to see it; for slices 0.005 to 0.01 in wide they often
were not. So a cutter under 0.2 in, or one 7 1/2 diameters deep, is planned within the limit from the start, and the map is finer for thin cutters (`mostLoad()`). From 1/4 in on, down to 4 1/2 diameters, the light, quick cuts stay as they were: held to the limit they would be half as wide, and slower than full layers. A 1/2 in cutter
0.94 in deep and 0.06 in from the side comes to 1.5 times in `check_load.mjs`. That has squares of 0.004 in at the finest by itself, two or three for a thin cutter's slice, and then finds more than there is: look again with `CELL=0.002` or `0.0015` before believing it. None of the 22 gears is over the line of 1.7 then.
*Tried and left:* a slice up to a half thicker, with the feed held back wherever the map finds more than the limit. Six of seven gears then took up to 15 % less and ten sprockets
as long as before, but the gear with 64 teeth 16 DP went from 335 to 480 minutes, as the quicker corners led to another, thinner cutter for the last cut round the teeth; and the hardest moments went up from 1.54 to 1.66.
Whoever takes it up again begins with how that last cutter is chosen.

**Where the minutes go** (steel, as `check_load.mjs` counts them): nearly all to the cutter that goes to the bottom of the spaces. There it is about as wide as the space, so it is a slot, layer by layer, and what a cutter may take a minute falls with the third power of its width. What a thicker one can reach it does before.
`lightRest()` takes the metal between teeth space by space, from the side where there is room, and only the very bottom in layers.

| | before | now |
|---|---|---|
| spur, 20 teeth 6 DP, 1/2 in wide | 64 min | 75 min |
| spur, 36 teeth 12 DP, 1/4 in | 118 | 159 |
| spur, 32 teeth 8 DP, 1/2 in | 87 | 128 |
| spur, 45 teeth 24 DP, 0.1 in | 134 | 146 |
| ring, 48 teeth 12 DP, 1/4 in | 222 | 256 |
| ring, 60 teeth 8 DP, 1/2 in | 752 | 598 |
| rack, 10 teeth 8 DP, 3/8 in | 30 | 30 |

Most of the earlier times were as short as that by the load that was too high. Teeth wider than twelve times their end mill are refused. Nothing of this was cut on a real machine.

### The drawing of the part, and the measuring report

**Drawing**, beside the setup sheet in 3 Program, is the part with its sizes on paper: for a customer to sign and an inspector to measure by. It is worked out
from the part each time; only what somebody changed on it is kept.

- **The views** (`planner/make-drawings/draw_views.js`): the edges are those of the part's own faces, seen or hidden by what lies before them; round ones are true arcs. Top, front and side in third
  angle, or first; another side only when something is made there; a section through the middle of the main bore or of the most hollows, which grazes no other hole; a picture of the part, with what is engraved.
- **The sizes** (`planner/make-drawings/draw_sizes.js`): along each axis every flat wall and every middle is a knot, and a size ties two of them together. One that ties nothing new is not given, so no
  size is there twice. They count from the part's zero when that is a corner or the middle, else from a corner. With more than five places along an axis they stand in a row, with many holes in a table by letters.
  T-slots and dovetails are said as what they are. An outline of many small arcs is said once, as a smooth outline out of the file; engraved texts of one height once, as drawn.
  Slanted and curved surfaces that have no plain size are left to the 3D model, and the drawing says so.
- **The paper** (`planner/make-drawings/draw_layout.js`): the smallest page of letter, 11 x 17 and up (A4 and up in millimetres) on which it can be read, and the biggest scale that has room.
  `planner/make-drawings/draw_notes.js` looks for the way of each note's leader: through no words, engraved letters, other holes, other leaders or marks of the section, and along no line.
- **On the page** (`page/drawing/next_drawing.js`): drag a size to move it, tap it to leave it out, *Add a size* between two edges (`draw_pick.js`), *Write a note*. Kept as `part_drawing` in the part's `.cad.json`
  (`part_drawing.py`), also over new sizes and in a `.millpart`. The head of the shop is what `/api/shop` gives as `head` (a list of lines); without one it is typed in here and kept in the browser.
- **Files** (`planner/make-drawings/draw_out.js`): *Print or PDF* goes through the browser ("Actual size" there), SVG, and DXF (R12) with the views at true size and each kind of line on its own layer.
- **As a picture** (`page/drawing/next_pictures.js`): *Save as PNG* and *Save as JPG*, here and on the setup sheet, beside Print. The drawing gets 300 dots an inch of its own page, the setup sheet 200, a file for each page
  (`NAME-drawing-revB.png`, `NAME-setup-1.png`; the revision is the drawing's, when it has one). The size on paper is written into the file, so that it prints as big as it is. All of it happens in the browser. A phone
  has no room for more than some 16 million dots: a big drawing gets fewer there, and the page says how many. Where a phone or another touch screen has a share sheet, a *Share* button comes when they are made (browsers allow that only over https).
  `page/drawing/picture_draw.js` lets the browser lay the sheet out in columns as big as the paper, so that it breaks where the print does, and paints the letters, lines and pictures one by one: an SVG with the page
  inside (`foreignObject`) is known to lose pictures in Safari. A sheet in millimetres goes on A4, else on Letter. `test_picture.mjs` tests sizes, names, pages and bytes; tried in Chrome only, also as a phone, not in Safari or Firefox.
- **Measuring report**: the same drawing with its sizes numbered, and a list with an empty column. What *Measure it with the probe* has found since the page was opened stands in it where what, size and place are the same.
- **Tests**: `test_draw.mjs` finds the holes and walls of every part in `tests/test-data/parts/` once more by other means (`tests/helpers/draw_check.mjs`) and reads the drawing's numbers back: each hole once, with its size, at its place; nothing on anything else. `meetings()` there counts lines through words, leaders over each other and the like, over all parts in `fixtures/`, the examples and forty real parts.

### Sheet metal: a drawing for the laser

A part of one thickness, flat or bent, can go to a shop that cuts it with a laser and bends it. The card then says "Sheet part, 0.125 in,
3 bends" and has a button, **Drawing for the laser**; for any other part the same page is under Print or save, and says why not. Milling the
part goes on beside it as ever.

- **What it is** (`planner/python/sheet_metal.py`, run with the part's own Python): the faces of one side of the sheet, over their smooth edges;
  each has to have its other side one thickness behind it, all edges have to be cut square through, and flats and bends times
  thickness have to come out as the volume of the solid. Every wall has to go from one side of the sheet to the other: a small pocket or
  a stud on a big sheet hardly shows in its volume. Only planes and round bends can be laid flat. Refused, with the reason: cones and
  pressed forms, rounded or chamfered edges, pockets and steps, corners drawn without a radius, bends with no flat between them,
  hems, a hole drilled through a bend, tubes and boxes with joined corners, and a flat that would lie on itself. An opening cut
  square to the sheet across a bend, as a relief cut or a slot, is fine. Countersinks and counterbores are cut as their hole, and the page
  says what is made afterwards. Up to 1/2 in thick.
- **How long a bend is in the flat** (`page/sheet-metal/sheet_flat.js`): angle x (inside radius + K x thickness). K is 0.33 to 0.50 to begin with, by material
  and by the radius against the thickness: usual values for bending in air. **The bending shop decides:** its K-factor, bend allowance or
  bend deduction is typed for each angle and radius, and kept in this browser for the next part of that material and thickness.
- **The files:** a DXF (R12, true size, units in its header, no kerf taken off) with closed outlines and holes on layer `CUT`, arcs as arcs and round holes as
  circles, bend lines on `BEND`, declared engraving (`engrave()`) on `ENGRAVE`; the page to print, with the bends numbered (angle, up or down, inside
  radius, where the line is) and the sizes to measure on the bent part, the same for every other part on the sheet; and the flat as a STEP file. Seen from the side to which most bends go
  up, or that is engraved; **Seen from the other side** turns it over. For a shop that wants nothing but cut
  lines the DXF comes without the other layers.
- **Several:** a number of copies, and other STEP files of the same thickness, on one sheet or as many as it takes, with a gap
  (`page/sheet-metal/sheet_dxf.js`, with the places from `planner/several-parts/part_nest.js` or in plain rows, whichever takes less). They lie as rectangles, and may be turned
  by 90°. Without a size the sheet is as big as they need. One DXF for each sheet.
- **Looked at first** (`page/sheet-metal/sheet_check.js`), each with the usual rule, never as a refusal: a hole smaller than the thickness; a hole nearer to a bend than twice
  the thickness; a flange shorter outside than four times the thickness and the radius; two bends that close together; a bend that ends beside flat
  sheet, or at a corner beside another one, without a relief cut; a very tight or very wide radius; a number of the bending shop that comes to an
  odd K-factor (a deduction counts from the sharp corner outside, also over 90°).
- **Not done:** hems, drawings of the bending steps, sheet that is not yet a solid, nesting by the parts' real outlines, and lead-ins, which the
  laser's own program makes.

`test_sheet_metal.py` holds parts drawn with build123d's own sheet tools against all of this: known flats, points of the flat folded back onto the
solid, and the DXF read by another reader.

## What lies beside the page

A folder in `add-ons/` with an `add_on.js` in it is part of the page, and without the folder nothing is missing: the service names those that are there in the page's head
(`page_files.py`), and `page/add_ons.js` fetches them. The online copy takes none along. Each has its own README and its own tests (`tests/`).

A program written by hand, conversational or G-code, is held against the table in the same way (`otherThanSaid()` in `tool_remarks.js`), on its card and again under Get ready: "The program says T3 is a 1/4 ball end mill. In your tool table it is a flat one". What comes behind a dash in such a remark is what the tool does, not what it is (`T11 3/4 BORING BAR - G2 CBORE`).
