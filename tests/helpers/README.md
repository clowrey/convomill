# What the tests share

## A page that isn't there

| | |
|---|---|
| [fake_page.mjs](fake_page.mjs) | as much of a browser as the page needs |
| [page_run.mjs](page_run.mjs) | the whole page, run without a browser |
| [build_window.mjs](build_window.mjs) | the window of *Build* |
| [cuts_page.mjs](cuts_page.mjs) | the list of cuts, with a real planner |
| [view_run.mjs](view_run.mjs)<br>[pretend_gl.mjs](pretend_gl.mjs) | the 3D view on a pretend graphics card |

## Judges that don't ask the planner

| | |
|---|---|
| [plate_check.mjs](plate_check.mjs) | a plate with several parts |
| [draw_check.mjs](draw_check.mjs) | a drawing against its part |
| [held_by_all.mjs](held_by_all.mjs)<br>[height_map.mjs](height_map.mjs)<br>[under_metal.mjs](under_metal.mjs)<br>[round_slot.mjs](round_slot.mjs) | the colors of *Compare*, without a page |
| [tip_walk.mjs](tip_walk.mjs) | does a probe hit anything on its way? |

## Making things to test with

| | |
|---|---|
| [built_parts.mjs](built_parts.mjs)<br>[tee_plates.mjs](tee_plates.mjs)<br>[shape_parts.mjs](shape_parts.mjs) | parts by chance, as people build them |
| [side_forms.mjs](side_forms.mjs)<br>[blocks_on_sides.mjs](blocks_on_sides.mjs) | parts with something on several sides, and with one's own building blocks there |
| [drawn_photo.mjs](drawn_photo.mjs)<br>[photo_example.mjs](photo_example.mjs) | photos that nobody took |
| [moves_of.mjs](moves_of.mjs)<br>[read_ngc.mjs](read_ngc.mjs)<br>[served_moves.mjs](served_moves.mjs)<br>[served_moves.py](served_moves.py) | the moves of a program |
| [where.mjs](where.mjs) | finds a file by its name, wherever it lies |
| [pretend_claude.py](pretend_claude.py) | an assistant that isn't one |
