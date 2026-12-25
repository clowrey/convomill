# Makes the solid part from its Python

Every part is a small Python program (build123d). It runs in the browser, shut in by itself, never on the machine's computer.

**Begin with** [part_engine.js](part_engine.js).

| | |
|---|---|
| [part_engine.js](part_engine.js) | starts Python and hands back the part |
| [part_worker.js](part_worker.js) | the Python side of it |
| [part_files.js](part_files.js) | which files of Python are fetched, each checked |
| [part_kept.js](part_kept.js) | parts that were made before are kept |
| [soon.js](soon.js) | when all this is loaded before anybody has asked |
| [prebuilt.json](prebuilt.json) | which parts come ready-made with the online copy; empty here |
| [part.js](part.js) | the field with the part's Python, and *Compare* |

The words such a part can use, like `thread()`: [planner/python](../../planner/python/).
