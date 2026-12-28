# Between the page and the machine

A small web server in Python, with nothing to install. It hands out the page, talks with LinuxCNC (or with a pretend machine), and keeps programs, tools and settings.

**Begin with** [server.py](server.py).

| | |
|---|---|
| [server.py](server.py) | every address of the page, and the machine's state as a stream |
| [run-web.sh](run-web.sh) | starts it: `--demo` with a pretend machine, `--attach` beside a LinuxCNC that runs |
| [kiosk.py](kiosk.py) | the window without a browser round it |
| [login.py](login.py) | who may only look, and who may run the machine |
| [hardware.py](hardware.py) | can anything really move behind it? |
| [connections.py](connections.py) | how many may be open at once |
| [page_files.py](page_files.py) | sends the files of the page, packed and by version |
| [long_work.py](long_work.py) | long programs, without anybody having to wait |
| [phone_address.py](phone_address.py) | the address for a phone |
| [usual.py](usual.py) | reads [planner/usual.js](../planner/usual.js) |
| [app_version.py](app_version.py) | which version this is, out of [VERSION](../VERSION), and the comment that says it in a saved G-code file |
| [folders.py](folders.py) | **where everything lies:** the folders behind the page's addresses, of the Python modules, of the programs |
| [settings.py](settings.py) | where a shop's settings are |
| [switches.py](switches.py) | reads [page/switches.js](../page/switches.js) |

**Folders**

| | |
|---|---|
| [machine/](machine/) | LinuxCNC, and the pretend machine |
| [measuring/](measuring/) | Touch probe, tool setter, checking the mill |
| [tools/](tools/) | The tool table, and what is known of tools |
| [programs/](programs/) | The programs, and what is kept with them |
| [shop/](shop/) | Jobs, papers, the shelf |
| [assistant/](assistant/) | The assistant |
