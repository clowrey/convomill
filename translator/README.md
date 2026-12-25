# Conversational programs to G-code

A conversational program (`.dp`) is a list of numbered steps such as `(4) CIRCLE MILL`. This makes G-code of it, for LinuxCNC and for the page. [All it can do, and which codes are guesses](../docs/translator.md).

**Begin with** [dp2ngc.py](dp2ngc.py) and [dp_to_gcode/emit.py](dp_to_gcode/emit.py).

| | |
|---|---|
| [dp2ngc.py](dp2ngc.py) | `python3 dp2ngc.py PROGRAM.dp > PROGRAM.ngc`. The INI names it, too |

**Folders**

| | |
|---|---|
| [dp_to_gcode/](dp_to_gcode/) | The translator itself |
