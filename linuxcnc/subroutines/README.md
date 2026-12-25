# What a conversational program calls

G-code that does one thing each: a hole, a pocket, a thread. The program says `o<dp_circle> call ...` and LinuxCNC finds `dp_circle.ngc` here, so **the names must stay**. All their numbers: [docs/subroutines.md](../../docs/subroutines.md).

**Begin with** [dp_hole.ngc](dp_hole.ngc).

| | |
|---|---|
| [dp_hole.ngc](dp_hole.ngc) | one hole: drill, peck, tap, bore |
| [dp_bolt_circle.ngc](dp_bolt_circle.ngc)<br>[dp_hole_line.ngc](dp_hole_line.ngc)<br>[dp_hole_grid.ngc](dp_hole_grid.ngc) | holes in a circle, a row, a grid |
| [dp_circle.ngc](dp_circle.ngc)<br>[dp_frame.ngc](dp_frame.ngc)<br>[dp_polygon.ngc](dp_polygon.ngc)<br>[dp_ellipse.ngc](dp_ellipse.ngc) | round, square, many-sided and oval pockets and outlines |
| [dp_cavity_rect.ngc](dp_cavity_rect.ngc)<br>[dp_cavity_hemi.ngc](dp_cavity_hemi.ngc)<br>[dp_cavity_toroid.ngc](dp_cavity_toroid.ngc)<br>[dp_cavity_swept.ngc](dp_cavity_swept.ngc) | hollows: square, round, ring, swept |
| [dp_oval_bowl.ngc](dp_oval_bowl.ngc)<br>[dp_stadium_bowl.ngc](dp_stadium_bowl.ngc)<br>[dp_dish_sphere.ngc](dp_dish_sphere.ngc)<br>[dp_cone_bore.ngc](dp_cone_bore.ngc) | bowls, dishes and cones |
| [dp_slot.ngc](dp_slot.ngc)<br>[dp_trochoid_slot.ngc](dp_trochoid_slot.ngc)<br>[dp_keyway.ngc](dp_keyway.ngc)<br>[dp_tslot.ngc](dp_tslot.ngc) | slots |
| [dp_face_mill.ngc](dp_face_mill.ngc)<br>[dp_rect_boss.ngc](dp_rect_boss.ngc)<br>[dp_circ_boss.ngc](dp_circ_boss.ngc)<br>[dp_chamfer.ngc](dp_chamfer.ngc) | the top, raised pads, chamfers |
| [dp_helix_bore.ngc](dp_helix_bore.ngc)<br>[dp_thread_mill.ngc](dp_thread_mill.ngc)<br>[dp_npt_thread_mill.ngc](dp_npt_thread_mill.ngc) | round and round: bores and threads |
| [dp_probe.ngc](dp_probe.ngc) | a touch probe |
