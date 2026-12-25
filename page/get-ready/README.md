# At the machine, before the cut

Zero, tool lengths, jogging, and trying the program in the air.

**Begin with** [next_probe.js](next_probe.js) and [jog.js](jog.js).

## Zero

| | |
|---|---|
| [next_finder.js](next_finder.js) | with an edge finder |
| [next_probe.js](next_probe.js) | with a touch probe |
| [next_found.js](next_found.js) | finding the piece again after it was turned or clamped anew |

## Tools, and before you start

| | |
|---|---|
| [next_setter.js](next_setter.js) | a tool's length on a tool setter |
| [next_air.js](next_air.js) | run it in the air first |
| [next_photos.js](next_photos.js) | photos of the clamped part |

## Moving and measuring

| | |
|---|---|
| [jog.js](jog.js) | moving the axes by button |
| [next_inspect.js](next_inspect.js) | measuring the finished part with the probe |
| [next_check.js](next_check.js) | checking the mill itself |
| [next_touch.js](next_touch.js) | fields that all of these share |

The moves are made in [server/measuring](../../server/measuring/). What is still to do before the start is put together in [page.js](../page.js).
