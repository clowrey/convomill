# What you see in the browser

Everything on the screen: the page, its panels and its drawings. Plain HTML, CSS and JavaScript, nothing is built first. It asks [planner/](../planner/) for programs, [simulator/](../simulator/) for the 3D view, and [server/](../server/) for the machine and what is kept.
The page has three steps, **1 Part**, **2 Cuts** and **3 Program**. Each has a folder here, and so has everything else that opens.

**Begin with** [page.html](page.html) and [page.js](page.js).

## The page itself

| | |
|---|---|
| [page.html](page.html) | what stands where. It is said there and nowhere else |
| [page.js](page.js) | puts all parts of the page together. The big button, and *Simulate* (`play()`), are decided here |
| [page.css](page.css) | how it looks: colors, sizes, the phone |
| [next_sections.js](next_sections.js)<br>[next_sections.css](next_sections.css) | the bar at the top, the three steps, the menu |
| [next_doing.js](next_doing.js) | what is being made just now, step by step, with ticks, how far it is and what was worked out so far |
| [next_waiting.js](next_waiting.js) | what you have changed and not made yet |
| [next_back.js](next_back.js) | the way back to where you were |
| [shows_itself.js](shows_itself.js) | when a part that was opened may turn round once in the 3D view, and what ends that |
| [switches.js](switches.js) | what is built and not shown for now |
| [plain_texts.js](plain_texts.js) | what the server and the planner say, in the words of the page |
| [dragscroll.js](dragscroll.js) | lists scroll when you drag them with a finger |
| [logo.svg](logo.svg) | the sign |

## Loading, and talking with the server

| | |
|---|---|
| [link.js](link.js) | the stream of the machine's state, and an answer that is asked for until it has come |
| [later.js](later.js)<br>[next_later.js](next_later.js) | what is fetched after the first picture, so that the page opens fast |
| [first_look.js](first_look.js) | the part in the view before all the rest is there: only in the online copy |
| [timeline_drag.js](timeline_drag.js) | the time line under a mouse or a finger |
| [breath.js](breath.js) | long work in steps, so that the page answers in between |
| [add_ons.js](add_ons.js) | what a shop has beside the page, in a folder `add-ons/` at the top |
| [login.html](login.html)<br>[login_page.js](login_page.js) | the page to log in |
| [login.js](login.js) | the small sign that says whether you may only look or also run the machine |

**Folders**

| | |
|---|---|
| **The three steps** | |
| [part/](part/) | Step 1: the part, its block, and how it is held |
| [cuts/](cuts/) | Step 2: the cuts |
| [program/](program/) | Step 3: the program |
| **Ways to begin** | |
| [new-part/](new-part/) | Beginning a new part |
| [build-by-hand/](build-by-hand/) | Building a part by hand |
| [photo/](photo/) | Tracing a photo of an old part |
| **At the machine** | |
| [get-ready/](get-ready/) | At the machine, before the cut |
| [run/](run/) | The start button, the big view, what was cut |
| **The shop** | |
| [tools/](tools/) | The tools of the shop |
| [shop/](shop/) | Setting up the shop, and the shelf |
| [today/](today/) | Today's jobs |
| [money/](money/) | What it costs |
| **Papers and lists** | |
| [drawing/](drawing/) | The drawing of the part, on the page |
| [library/](library/) | The list of programs |
| [sheet-metal/](sheet-metal/) | Bent parts for the laser shop |
| **Help, and what runs behind it** | |
| [help/](help/) | The handbook |
| [assistant/](assistant/) | The assistant's box |
| [part-engine/](part-engine/) | Makes the solid part from its Python |
