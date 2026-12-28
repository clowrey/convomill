# The copy in the browser

[convomill.pages.dev](https://convomill.pages.dev): the whole console, without a machine and without a server.

**Begin with** [build.py](build.py).

| | |
|---|---|
| [build.py](build.py) | `python3 build.py OUT` writes everything into one folder (what: below). For a public copy then `prebuilt.py` and `by_version.py`: each says at its top how |
| [smaller.py](smaller.py) | scripts without their comments, a fifth less to fetch |
| [by_version.py](by_version.py) | a folder for each version, so that old and new never mix |
| [first_answers.py](first_answers.py) | the first picture, ready before Python runs |
| [prebuilt.py](prebuilt.py) | the parts of the examples, built beforehand |
| [host.py](host.py) | runs the server inside the page |
| [offline.js](offline.js)<br>[offline_host.js](offline_host.js)<br>[offline_worker.js](offline_worker.js) | the page's side of that |

## What build.py copies
- [page/](../page/), [planner/](../planner/), [simulator/](../simulator/) and [classic/](../classic/): what a browser loads.
- From [server/](../server/) and [translator/](../translator/) the Python that `host.py` needs, without the assistant.
- From [linuxcnc/](../linuxcnc/) the practice machine's settings and tools, a few lines of the subroutines, and all of them as files: a program that calls them takes them along when it is saved.
- From [examples/](../examples/) the programs and their small pictures. Only the program that opens first is in `bundle.json`, which a visitor waits for. The others go into `programs/` and come later: when one is opened, or by themselves behind everything.

## What a visitor waits for
1. The page and one style sheet. It is painted then, still empty.
2. [page/first_look.js](../page/first_look.js), which needs only the 3D view, and the answers that [first_answers.py](first_answers.py) made: the part is seen and can be turned.
3. [page/page.js](../page/page.js) and all its modules. They were fetched meanwhile, behind the others.
4. Python for the service: when the page stands, on a quick line behind the exact picture (they hold each other up), and at the first touch on a line that is paid for by the megabyte. Whoever needs it earlier gets it at once.
5. The 50 MB that build a part: when somebody makes or changes one, or by themselves on a quick line ([soon.js](../page/part-engine/soon.js)).

[test_first_chain.py](../tests/online-copy/test_first_chain.py) fails when 1 to 3 grow.

So a change in any of these is online only after a new build.

**Folders**

| | |
|---|---|
| [make-films/](make-films/) | Films of the page |
