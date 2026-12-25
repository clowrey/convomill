// screw_sizes.js - the sizes of threads and screws: a new one goes in here, and its thread in mill.py as well (DRILLS, COARSE, METRIC_COARSE), for parts written in Python.
//   THREADS        what a hole is tapped or thread milled for (part_cuts.js, build_design.js)
//   DRAWN_THREADS  what a circle in a flat drawing may be meant for (dxf_design.js): fewer, because a drawing says only a diameter. test_dxf.mjs holds the inch ones against mill.py
//   SCREWS         the hole that a screw goes through, and the room for its head (build_design.js)

// ------------------------------------------------------------------ threads
// name, outside diameter, pitch, tap drill (as THREADS in mill.py), all in inches
const UN = [['#2-56', 0.086, 56, 0.07], ['#4-40', 0.112, 40, 0.089], ['#6-32', 0.138, 32, 0.1065], ['#8-32', 0.164, 32, 0.136], ['#10-24', 0.19, 24, 0.1495], ['#10-32', 0.19, 32, 0.159],
  ['1/4-20', 0.25, 20, 0.201], ['1/4-28', 0.25, 28, 0.213], ['5/16-18', 0.3125, 18, 0.257], ['5/16-24', 0.3125, 24, 0.272], ['3/8-16', 0.375, 16, 0.3125], ['3/8-24', 0.375, 24, 0.332],
  ['7/16-14', 0.4375, 14, 0.368], ['7/16-20', 0.4375, 20, 0.3906], ['1/2-13', 0.5, 13, 0.4219], ['1/2-20', 0.5, 20, 0.4531], ['5/8-11', 0.625, 11, 0.5313], ['5/8-18', 0.625, 18, 0.5781],
  ['3/4-10', 0.75, 10, 0.6563], ['3/4-16', 0.75, 16, 0.6875]].map(([name, major, tpi, drill]) => ({ name, major, pitch: 1 / tpi, drill }));
const PIPE = [['1/16-27 NPT', 0.3125, 27, 0.246], ['1/8-27 NPT', 0.405, 27, 0.339], ['1/4-18 NPT', 0.54, 18, 0.4375], ['3/8-18 NPT', 0.675, 18, 0.5781], ['1/2-14 NPT', 0.84, 14, 0.7188]].map(([name, major, tpi, drill]) => ({ name, major, pitch: 1 / tpi, drill, pipe: true }));
const FINE_METRIC = [[2, 0.4], [2.5, 0.45], [3, 0.5], [4, 0.7], [5, 0.8], [6, 1], [8, 1.25], [8, 1], [10, 1.5], [10, 1.25], [12, 1.75], [12, 1.5], [14, 2], [16, 2], [16, 1.5], [20, 2.5]]
  .map(([d, p]) => ({ name: `M${d}x${p}`, major: d / 25.4, pitch: p / 25.4, drill: (d - p) / 25.4, metric: true }));
export const THREADS = [...UN, ...FINE_METRIC, ...PIPE];

// as mill.py's thread_spec() has them (test_dxf.mjs holds the two together): [name, outside, tap drill], inches
const DRAWN_INCH = [['#4-40', 0.112, 0.089], ['#5-40', 0.125, 0.1015], ['#6-32', 0.138, 0.1065], ['#8-32', 0.164, 0.136], ['#10-24', 0.19, 0.1495], ['#10-32', 0.19, 0.159], ['1/4-20', 0.25, 0.201], ['1/4-28', 0.25, 0.213],
  ['5/16-18', 0.3125, 0.257], ['5/16-24', 0.3125, 0.272], ['3/8-16', 0.375, 0.3125], ['3/8-24', 0.375, 0.332], ['7/16-14', 0.4375, 0.368], ['7/16-20', 0.4375, 0.3906], ['1/2-13', 0.5, 0.4219], ['1/2-20', 0.5, 0.4531],
  ['5/8-11', 0.625, 0.5313], ['5/8-18', 0.625, 0.5781], ['3/4-10', 0.75, 0.6563], ['3/4-16', 0.75, 0.6875]];
const DRAWN_METRIC = [[3, 0.5], [4, 0.7], [5, 0.8], [6, 1], [8, 1.25], [10, 1.5], [12, 1.75], [14, 2], [16, 2], [20, 2.5]].map(([d, p]) => [`M${d}`, d / 25.4, (d - p) / 25.4]);
export const DRAWN_THREADS = [...DRAWN_INCH, ...DRAWN_METRIC];

// ------------------------------------------------------------------ screws
// [name, hole for it, its head's counterbore: across, deep, a flat head: across]
const INCH_SCREWS = [['#4', 0.1285, 0.219, 0.122, 0.255], ['#5', 0.1405, 0.25, 0.135, 0.281], ['#6', 0.1495, 0.281, 0.148, 0.307], ['#8', 0.177, 0.3125, 0.174, 0.359], ['#10', 0.201, 0.375, 0.2, 0.411], ['1/4', 0.266, 0.4375, 0.26, 0.531],
  ['5/16', 0.332, 0.53125, 0.323, 0.656], ['3/8', 0.397, 0.625, 0.385, 0.781], ['7/16', 0.4531, 0.71875, 0.448, 0.844], ['1/2', 0.5313, 0.8125, 0.51, 0.938]];
const METRIC_SCREWS = [['M3', 3.4, 6.5, 3.4, 6.7], ['M4', 4.5, 8, 4.4, 9], ['M5', 5.5, 10, 5.4, 11.2], ['M6', 6.6, 11, 6.4, 13.4], ['M8', 9, 15, 8.6, 17.9], ['M10', 11, 18, 10.6, 22.4], ['M12', 13, 20, 12.6, 26.9]];
export const SCREWS = [...INCH_SCREWS.map((q) => [...q, 'inch']), ...METRIC_SCREWS.map((q) => [...q, 'mm'])].map(([name, hole, head, sink, flat, units]) => ({ name, hole, head, sink, flat, units }));
