# A G-code reader in JavaScript

Reads G-code as LinuxCNC does, to the last digit. No page uses it today. It is kept, with the tests that hold it against LinuxCNC. [All about it](../../docs/gcode-engine.md).

**Begin with** [index.js](index.js).

| | |
|---|---|
| [index.js](index.js) | `simulate()`: a program in, its moves out |
| [interp.js](interp.js) | goes through the program |
| [parser.js](parser.js) | takes a line apart |
| [cycles.js](cycles.js) | drilling cycles |
| [cutcomp.js](cutcomp.js) | cutter compensation |
| [canon.js](canon.js)<br>[canontext.js](canontext.js) | what comes out, also as LinuxCNC prints it |
| [tools.js](tools.js) | its tool table |
| [ldtrig.js](ldtrig.js) | sine and cosine, rounded as LinuxCNC does |
| [util.js](util.js) | small helpers |
