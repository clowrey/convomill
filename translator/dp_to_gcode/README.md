# The translator itself

A Python package: `from dp_to_gcode import translate`.

**Begin with** [events.py](events.py) and [emit.py](emit.py).

| | |
|---|---|
| [events.py](events.py) | every step and every letter of the format, with where that is known from |
| [parser.py](parser.py) | reads the lines |
| [executor.py](executor.py) | goes through the program: repeats and subprograms |
| [state.py](state.py) | what holds from line to line: tool, feed, units |
| [geometry.py](geometry.py) | shifting, turning, mirroring |
| [emit.py](emit.py) | **writes the G-code of each step** |
| [ext_cycles.py](ext_cycles.py) | the added cycles (step X) |
| [eia.py](eia.py) | lines of plain G-code in between |
| [diagnostics.py](diagnostics.py) | errors and warnings |
| [cli.py](cli.py) | the command line |
| [\_\_init\_\_.py](__init__.py) | `translate()`, for other Python programs |
