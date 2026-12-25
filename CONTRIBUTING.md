# Changing the code

How ConvoMill is laid out, how to run and test it, and the rules that hold for it.

## Run and test

```sh
bash run.sh --demo --no-window --port 8094     # a pretend machine: needs only Python 3.10 or newer
bash tests/check.sh                            # before every commit; several minutes. --quick skips the end-to-end run
```

- `check.sh` must end with `check.sh: all passed`. It runs the console service, the page logic and simulator engine, the core, the translator, a privacy check
  (`for-developers/privacy_check.py`) and every `examples/programs/*.dp` through LinuxCNC's own interpreter. It needs LinuxCNC ([Running it](docs/running.md)), [Node.js](https://nodejs.org)
  (24 is what we use) and `python3-requests`: what is missing is named, and its part left out. Tests that build parts are left out as well when there is no
  [build123d](https://build123d.readthedocs.io) in `~/build123d-venv`.
- Restart the service after changing `server.py` or anything under `server/machine/`. Page files (`page/`, `planner/`, `simulator/`) only need a reload in the browser.
- Add tests for what you build: the service in `server/test_*.py` (mock machine, temporary folders, never the repository's own data files), page logic in `test_*.mjs`
  (`node --test`). A test that sets a password points `DP_WEB_LOGIN` at a file of its own.
- `node for-developers/check_sides.mjs` and `check_load.mjs` hold finished programs against the part and against what a cutter stands, without asking the planner. Their first lines say how.

## How it is built

No framework and no build step: small ES modules in the page, Python's standard library in the service. The first lines of each file say what it is for.

| File | What it does |
|---|---|
| `server/server.py` | the service: the machine's state as a stream (`/api/events`), programs, tools, drawings, settings. One `WebConsole` stands before the machine and the core |
| `server/login.py`, `hardware.py` | who may look and who may run the machine, and whether there is a real one |
| `page/page.html` | the page. What stands where is said there and nowhere else; `page.js`, `page.css`, and a file `next_*.js` for each panel |
| `page/new-part/new_part.js`, `build_*.js` | beginning a new part, and building one by hand |
| `page/build-by-hand/shapes*.js`, `photo_*.js` | the ready-made shapes with their table of sizes, and the tracing of a photo |
| `planner/*/part_*.js` | the planner: `part_cam.js` first, a file for each kind of cut, `part_whole.js` for all sides in one program, `part_load.js` for what a cutter has to take, `part_check.js` holds the cut against the part. No page in them, so node runs them, too |
| `planner/make-drawings/draw_*.js` | the drawing of a part |
| `planner/usual.js` | the values that count until somebody types their own |
| `classic/older-page/index.html` | the older page (`/current.html`): `app.js`, `editor.js`, `catalog.js`, `jog.js`, `mdi.js`, `tools.js`, `setup.js`, `status.js` |
| `examples/parts/` | the examples, each in Python. `examples/make_parts.py NAME` makes its program again |
| `simulator/viewer.js`, `stock_hd.js` | the 3D view, and the cut in it |
| `server/folders.py` | where everything lies: the folders behind the addresses, of the Python modules, of the programs |
| `server/machine/lcnc_backend.py` | `LinuxCNCBackend` for LinuxCNC, `MockBackend` for the demo and the tests |
| `server/machine/console_core.py`, `ini_file.py`, `sim_timing.py` | the conversational control's modes and events; what a machine's INI says; the simulation's speeds |
| `translator/`, `linuxcnc/subroutines/` | `.dp` programs to G-code, and the subroutines they call |

[The console in detail](docs/console.md) has a chapter for each part of it. A change of what it says belongs in the same commit.

## Rules

**On the page**

- **Short and plain words.** It is for people who are not machinists. Nothing new on the screen that isn't needed.
- **Everything works before anything is typed.** What nobody has said has a sensible value, shown in grey, and a result that rests on such values says so. What is typed takes its place and stays.
  The values are in `planner/usual.js`. The exception is what moves a machine or stands for a measurement: zero, tool lengths, the probe, limits, the tool table. That is asked for and never made up.
- **Nothing covers the controls.** No dialogs or messages that lay themselves over the page. Small panels that somebody opens are fine.
- **It fits 1920 x 1080** without scrolling the page; lists scroll inside their panel. Under 760 px wide it is laid out for a phone.
- **What is changed and not made yet says so.** What can't be taken back asks once more.
- **Dark colors from the CSS variables.** What is picked is shown by color only (`#fbbf24`). Buttons in a row have the same size, and are big enough for a finger.
- **The page shows what the service says; the service writes the files.**

**For the machine**

- **Whatever can move it** runs only when the machine is on, homed and idle, and else refuses and says why.
- **Moving while a button is held needs a heartbeat.** The page sends `cont_hold` about every 100 ms, and the service stops the axis when that stays away for 0.4 s (`JOG_HOLD_S`).
- **Every request passes `admit()`** in `login.py`. What is on none of its lists takes the password. Never put anything on `STOPS` that can start or change something, never weaken
  what `hardware.py` says about real machines. `refused()` in `server.py` keeps other web pages out.
- **A plan that can't be cut safely is refused,** not made to fit: no rapid through metal, no cut into the part, no plunge that a tool can't do. A check is never weakened to get a result.
- **G-code and conversational programs both have to work,** or the page says that something is there for G-code only.
- **Codes of the conversational format are not guessed.** What is not known for certain is marked, and the translator warns ([Guesses](docs/translator.md#guesses)).

**Names and privacy**

- The project is called ConvoMill. Makers and models of controls are not named anywhere: code, comments, page, commits.
- No user paths, e-mail or network addresses. `for-developers/privacy_check.py` finds them; a line that has to name a pattern on purpose carries `privacy: ok`.
- No "generated with" and no `Co-authored-by` lines for tools, in commits or files.

## The offline page

The whole console as one folder of static files, with the service running in the browser on the pretend machine. This is what convomill.pages.dev serves.

```sh
python3 online-copy/build.py OUT      # put OUT on any static host
python3 online-copy/prebuilt.py OUT   # optional, needs build123d: the examples' parts, so that they show without waiting
```

The build takes the files that git knows. It refuses to finish if its output holds a user path, an e-mail or network address, or a word from
`~/.config/convomill-offline/private-terms.txt` (kept outside the repository).

## Licence

What you add comes under the licence of the project: GPL, version 3 or later ([LICENSE](LICENSE)). What it takes from others is named in [THIRD_PARTY.md](THIRD_PARTY.md).
