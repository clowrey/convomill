# Building a part by hand

Press where a hole goes, pull a pocket to size, or type the number.

**Begin with** [next_build.js](next_build.js) and [build_design.js](build_design.js).

## On the page

| | |
|---|---|
| [next_build.js](next_build.js) | the list at the left with its fields, and going back |
| [next_build_big.js](next_build_big.js)<br>[build_big.css](build_big.css) | the big window: the bar of shapes at the top, the six sides, and the plan of the one that is looked at |
| [build_picture.js](build_picture.js) | draws the plan with its sizes and grips |
| [build_hands.js](build_hands.js) | what a press or a pull does to the numbers, and where things catch |
| [build_under.js](build_under.js) | what lies under the pointer, and what a pull there would do: size, move or view |

## What the part is

| | |
|---|---|
| [build_design.js](build_design.js) | the plate and all that can be on it; what can't be, in words; the Python that makes it |
| [build_sides.js](build_sides.js) | the six sides: where a place of a side lies on the part, and what is cut away there from another one |
| [build_free.js](build_free.js) | an outline of any lines and arcs |
| [build_text.js](build_text.js) | a text on the part |

## Ready-made shapes

| | |
|---|---|
| [next_ready.js](next_ready.js)<br>[ready.css](ready.css) | their panel, with the search |
| [shapes.js](shapes.js) | makes holes and pockets of a motor, a bearing, an O-ring |
| [shapes_data.js](shapes_data.js) | the table of motors, bearings, O-rings, pockets for nuts and slots for bolts. **A size is wrong or missing: here** |
| [shapes_signs.js](shapes_signs.js) | their small drawings |

## One's own building blocks

| | |
|---|---|
| [own_blocks.js](own_blocks.js) | what one is: kept from a part, turned, mirrored, in the other unit, on any side, taken apart; and shapes copied to another side. The two that are there from the start |
| [own_kept.js](own_kept.js) | where they are kept, and the file to give one away. On the server: [own_blocks.py](../../server/shop/own_blocks.py) |
| [next_own.js](next_own.js)<br>[own.css](own.css) | marking several shapes, the box for the name, the group *Mine* |

**A new screw or thread:** its hole, its head and its tap drill are in [planner/holes](../../planner/holes/).
