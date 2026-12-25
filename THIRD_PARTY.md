# Software by others

ConvoMill's own code is under the GNU General Public License, version 3 or later (see `LICENSE`). Apart from what the next
sections name (LinuxCNC, the letters), it holds no copies of the projects below: they are installed beside it, or the page downloads them when a part is
built. Each keeps its own licence. Licences as published with these versions, read on 2026-12-22.

## In this repository, from LinuxCNC

[LinuxCNC](https://github.com/linuxcnc/linuxcnc) is under the GPL, version 2 or later.

- `linuxcnc/ngcgui/pyngcgui.ui` is a copy of its sample `pyngcgui_popupkeyboard.ui`.
- `classic/gcode-engine/` is written after its interpreter, so that both do the same: `cycles.js` follows `interp_cycles.cc`, and `cutcomp.js` its cutter
  compensation and `interp_queue.cc`, function by function.

## What comes with it

| Project | What for | Licence |
|---|---|---|
| [DejaVu fonts](https://dejavu-fonts.github.io) 2.37: outlines of 350 letters of DejaVu Sans and DejaVu Serif, here called Sans and Serif | letters for carved signs (`planner/letters/sign_fonts.js`) | Bitstream Vera licence, its text is at the top of that file; DejaVu's changes are in the public domain |

## What the machine's computer needs

| Project | What for | Licence |
|---|---|---|
| [LinuxCNC](https://github.com/linuxcnc/linuxcnc) 2.9.4 | runs the machine; its Python module `linuxcnc`, its interpreter `rs274` | GPL-2.0-or-later; some of its files LGPL-2.0, GPL-3.0-or-later |
| [Python](https://www.python.org/) 3 | the service | PSF-2.0 |
| [PyGObject](https://gitlab.gnome.org/GNOME/pygobject) and WebKitGTK | only for the full-screen window (`kiosk.py`) | PyGObject LGPL-2.1-or-later; WebKitGTK: see its own licence files |
| [requests](https://github.com/psf/requests) | only for the assistant | Apache-2.0 |
| [python-sounddevice](https://github.com/spatialaudio/python-sounddevice) | only for the assistant's microphone | MIT |

`linuxcnc/get-linuxcnc/setup-rs274.sh` fetches LinuxCNC and the libraries it needs from the Linux distribution's own package archive.

## What the page downloads (part engine, offline page)

From cdn.jsdelivr.net and files.pythonhosted.org, at the versions named in `part_files.js`, `part_worker.js` and `offline.js`.

| Project | Version | Licence |
|---|---|---|
| [Pyodide](https://github.com/pyodide/pyodide) (Python in the browser) | 314.0.8 for parts; 0.29.0 for the service in the offline page (`offline.js`) | MPL-2.0; the Python in it PSF-2.0 |
| [build123d](https://github.com/build123d/build123d) | 0.15.0 | Apache-2.0 |
| [nanocct](https://github.com/build123d/nanocct) (holds Open CASCADE Technology) | 8.0.2.2 | Apache-2.0; Open CASCADE LGPL-2.1-only with the OCCT exception; more in its own notice |
| [ocpsvg](https://pypi.org/project/ocpsvg/) | 0.8.0 | Apache-2.0 |
| [ocp_gordon](https://github.com/gongfan99/ocp_gordon) | 0.4.0 | Apache-2.0 |
| [bd_materials](https://github.com/bernhard-42/bd_materials) | 0.2.6 | Apache-2.0 |
| [anytree](https://github.com/c0fec0de/anytree) | 2.13.0 | Apache-2.0 |
| [ezdxf](https://github.com/mozman/ezdxf) | 1.4.5 | MIT |
| [svgpathtools](https://github.com/mathandy/svgpathtools) | 1.8.0 | MIT |
| [svgelements](https://github.com/meerk40t/svgelements) | 1.9.6 | MIT |
| [svgwrite](https://github.com/mozman/svgwrite) | 1.4.3 | MIT |
| [trianglesolver](https://pypi.org/project/trianglesolver/) | 1.2 | MIT |
| [pyparsing](https://github.com/pyparsing/pyparsing) | 3.3.2 | MIT |
| [fonttools](https://github.com/fonttools/fonttools) | 4.62.1 | MIT |
| [webcolors](https://pypi.org/project/webcolors/) | 24.8.0 | BSD-3-Clause |
| [NumPy](https://github.com/numpy/numpy) | 2.4.6 | BSD-3-Clause, with parts under 0BSD, MIT, Zlib and CC0-1.0 |
| [SciPy](https://github.com/scipy/scipy) | 1.18.0 | BSD-3-Clause, with parts under licences listed in its package |
| [typing_extensions](https://github.com/python/typing_extensions) | 4.16.0 | PSF-2.0 |

## Services, only when the assistant is set up

It is off until somebody gives it a key or a login, and the offline page has none.

| Service | What is sent |
|---|---|
| Gemini, by Google (`generativelanguage.googleapis.com`), with your own key in `GEMINI_API_KEY` | what you type and say, your pictures, and the part and program they are about |
| Claude, by Anthropic, through [Claude Code](https://code.claude.com) and its login on this computer | what you type, your pictures, and the part and program they are about |

## Only for tests

[Node.js](https://github.com/nodejs/node) runs the page's tests.
