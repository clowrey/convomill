# Holes, and where their depth is decided

Finds the round holes of a part.

**Begin with** [part_holes.js](part_holes.js).

| | |
|---|---|
| [part_holes.js](part_holes.js) | which holes there are, how wide, how deep, open or not |
| [part_bored.js](part_bored.js) | all plain holes with one end mill in place of a drill for each size |
| [screw_sizes.js](screw_sizes.js) | **screws and threads. A new size: here,** and its thread also in [mill.py](../python/mill.py) |

**How deep a drill or a tap goes,** spotting, peck drilling, reaming and threads: `planHoles()` in [part_cam.js](../part_cam.js), one folder up. The speeds: [speeds-and-feeds](../speeds-and-feeds/).
