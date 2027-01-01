# Speeds, feeds and time

**Begin with** [part_materials.js](part_materials.js).

| | |
|---|---|
| [part_materials.js](part_materials.js) | **the table of materials: speeds, feeds, how deep.** A speed is wrong: here |
| [part_load.js](part_load.js) | how much metal each cutter has to take, and slower where that is too much |
| [part_quicken.js](part_quicken.js) | faster where a cutter has nothing to cut for certain, only a thin slice, or a slot that is shallow |
| [part_travel.js](part_travel.js) | less way through the air: a shorter order, lower lifts, and the feed begins nearer to the metal |
| [slow_in_time.js](slow_in_time.js) | slow already when the slower move begins: LinuxCNC takes a slight bend at the faster feed |
| [load_along.js](load_along.js) | how hard the cutter works at every place of a finished program, whoever wrote it. It only looks |
| [machine_time.js](machine_time.js) | how long the machine really takes for a move |
