# A pretend mill for LinuxCNC

A whole mill without motors. `bash run.sh` starts it. Nothing moves.

**Begin with** [practice-machine.ini](practice-machine.ini).

| | |
|---|---|
| [practice-machine.ini](practice-machine.ini) | the mill: how far, how fast, which files |
| [practice-machine.hal](practice-machine.hal) | its wires: each motor just says that it is there |
| [tool.tbl](tool.tbl) | its tool table with 517 tools |
| [make_tools.py](make_tools.py) | writes that table |
| [pretend_probe.py](pretend_probe.py) | a pretend touch probe, a block and a tool setter |
