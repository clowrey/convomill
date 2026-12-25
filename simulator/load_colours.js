// load_colours.js - the colours for how hard the cutter works, and their words: on its way in the 3D view, along the time line, in the list of cuts. Grey, blue, yellow, orange, red: people who
// see no red or no green tell them apart by how light they are and by blue against yellow (all ten pairs were reckoned for the three kinds of color blindness). Red is drawn thicker besides.
import { AIR, EASY, WORKS, FULL, TOO_MUCH, UNKNOWN } from '../planner/speeds-and-feeds/load_along.js';

export const LOAD_COLOURS = { [AIR]: '#868b94', [EASY]: '#3b8cf0', [WORKS]: '#f0cf5a', [FULL]: '#f08a1c', [TOO_MUCH]: '#d1164a', [UNKNOWN]: '#50545c' };
export const LOAD_WORDS = { [AIR]: 'in the air', [EASY]: 'light', [WORKS]: 'working', [FULL]: 'at its limit', [TOO_MUCH]: 'too much', [UNKNOWN]: 'not known' };
/** the same as numbers from 0 to 1, for the 3D view */
export const LOAD_RGB = [AIR, EASY, WORKS, FULL, TOO_MUCH, UNKNOWN].map((k) => [1, 3, 5].map((i) => parseInt(LOAD_COLOURS[k].slice(i, i + 2), 16) / 255));
