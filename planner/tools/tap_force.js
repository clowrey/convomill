// tap_force.js - can this spindle turn this tap? A tap's feed is its thread's pitch and can't be made smaller: where a small motor stands still, the feed goes on and the tap breaks.
// Lengths are inches, turning forces inch-pounds. No page here.

// what makers of taps reckon with, pitch x pitch x diameter x what the metal stands / 8, is for a new one. A dull one, and chips in its flutes, take about a third more
const DULL = 1.3, PIPE = 2;             // (a pipe tap cuts with all of its teeth, not only with those of its tip)
const SHORT = 1.5;                      // for the few seconds of a thread a motor gives half as much again as it does all day

/** what it takes to turn it. mat: a row of MATERIALS; t: {major, pitch, npt} */
export const tapTakes = (mat, t) => DULL * (t.npt ? PIPE : 1) * t.pitch * t.pitch * t.major * (396000 / mat.power) / 8;
/** what the spindle gives at such a speed. power(rpm): horsepower at the tool */
export const spindleGives = (power, rpm) => SHORT * power(rpm) * 63025 / rpm;
/** the speed to tap at: this one, or that of the low gear (0: there is none) where only that is strong enough; null: this spindle can't */
export function tapSpeed(mat, t, rpm, power, low) {
  const needs = tapTakes(mat, t), slow = low && rpm > low ? Math.floor(low / 10) * 10 : rpm;
  return spindleGives(power, rpm) >= needs ? rpm : spindleGives(power, slow) >= needs ? slow : null;
}
