# The copy in the browser

[convomill.pages.dev](https://convomill.pages.dev): the whole console, without a machine and without a server.

**Begin with** [build.py](build.py).

| | |
|---|---|
| [build.py](build.py) | `python3 build.py OUT` writes everything into one folder (what: below) |
| [by_version.py](by_version.py) | a folder for each version, so that old and new never mix |
| [first_answers.py](first_answers.py) | the first picture, ready before Python runs |
| [prebuilt.py](prebuilt.py) | the parts of the examples, built beforehand |
| [host.py](host.py) | runs the server inside the page |
| [offline.js](offline.js)<br>[offline_host.js](offline_host.js)<br>[offline_worker.js](offline_worker.js) | the page's side of that |

## What build.py copies
- [page/](../page/), [planner/](../planner/), [simulator/](../simulator/) and [classic/](../classic/): what a browser loads.
- From [server/](../server/) and [translator/](../translator/) the Python that `host.py` needs, without the assistant.
- From [linuxcnc/](../linuxcnc/) the practice machine's settings and tools, and a few lines of the subroutines.
- From [examples/](../examples/) the programs and their small pictures. Only the program that opens first is in `bundle.json`, which a visitor waits for. The others go into `programs/` and come later: when one is opened, or by themselves behind everything.

So a change in any of these is online only after a new build.

**Folders**

| | |
|---|---|
| [make-films/](make-films/) | Films of the page |
