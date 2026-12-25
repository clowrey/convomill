// plain_texts.js - what the machine service and the planner say, in the words of the new page. They speak to several pages: some of what they say
// names a button that is only on the older one ("press HOME", "on TOOLS", "RESET first"), or a word of the part's Python. Whoever shows such a text
// on the new page sends it through inPlain(). What it doesn't know stays as it is. Pure: no DOM (test_plain_texts.mjs).
const axes = (list) => list.split(/,\s*/).join(', ').replace(/, ([XYZ])$/, ' and $1');
const RULES = [
  // the machine: why something is not done now
  [/E-STOP is active(?: — release E-STOP and click POWER)?/, 'The E-stop is on. Release it, then turn the power on'],
  [/Machine power is OFF(?: — click POWER(?: first)?)?/, 'The power is off: turn it on first'],
  [/POWER ON FAILED \(CHECK E-STOP\)/, 'The power did not come on. Is the red button on the machine released?'],
  [/POWER ON FAILED: /, 'The power did not come on: '],
  [/Axes not homed \(([XYZ, ]+)\) — jog to the reference marks and press HOME first/, (_, a) => `${axes(a)} ${a.length > 1 ? 'are' : 'is'} not homed: jog slowly to the marks, then home`],
  [/Axes not homed \(([XYZ, ]+)\) — click HOME first/, (_, a) => `${axes(a)} ${a.length > 1 ? 'are' : 'is'} not homed: home the machine first`],
  [/NOT REFERENCED — no travel limits\. Jog slowly to the reference marks, then press HOME/, 'Not homed yet, so it does not know where its travel ends. Jog slowly to the marks, then home'],
  [/^NOT REFERENCED$/, 'NOT HOMED'],
  [/ \(NOT REFERENCED: step capped at ([\d.]+)\)/, ' (not homed: $1 at most in one step)'],
  [/Cannot (.+?) while (?:the )?machine is (?:paused|in tool change|[a-z]+) — RESET first/i, (_, what) => `${{ jog: 'It can\'t be jogged', 'start spindle': 'The spindle can\'t be started', 'run MDI': 'A line can\'t be run' }[what] || 'That can\'t be done'} while a program is running or waiting: let it end, or press Reset`],
  [/(\S+) is running: RESET first/, '$1 is running: let it end, or press Reset'],
  [/The machine is \w+: RESET before loading another program/, 'A program is running or waiting: let it end, or press Reset, before another one is opened'],
  [/SIMULATE is on — press LIVE to move the machine/, 'A simulation is on: end it first'],
  [/Overtravel active \(([^)]*)\) — jog away from the limit/, 'At the end of its travel ($1): jog the other way'],
  [/^([XYZ]) axis is in overtravel \([^)]*\) — jog away from limit/, '$1 is at the end of its travel: jog the other way'],
  [/GO HOME refused: on this machine Z 0 is below the tool, and it would drive down\. Jog the axes instead/, 'Go home would drive the tool down on this machine. Jog the axes instead'],
  [/Rapid to machine home: Z up first, then X and Y\. STOP JOG \(Esc\) stops it/, 'Going home, quickly: Z up first, then X and Y. Stop jog, or Esc, stops it'],
  [/Pick a step \(or CONT\) and press an axis/, 'Choose a step and press an axis. CONT: it moves as long as you hold the button'],
  [/^MOTION READY$/, 'READY'],
  [/HOME sets machine zero at the current position\. Are X, Y and Z each on their reference marks\?/, 'Home is set where the machine stands now. Are X, Y and Z each at their marks?'],
  [/HOME ([XYZ]) sets \1 machine zero at the current position\. Is \1 on its reference mark\?/, 'Home of $1 is set where it stands now. Is $1 at its mark?'],
  [/HOME moves (.+?) to (its|their) home switch(es)?\./, '$1 will move to $2 home switch$3.'],
  [/It sets zero for (.+?) at the current position\./, 'Home of $1 is set where the machine stands now.'],
  [/Already referenced: work offsets and soft limits will move\./, 'It was homed before: zero and the ends of the travel move with it.'],
  [/^CYCLE START BLOCKED$/, 'It did not start. Press Reset, look at the machine, and try again'],
  [/^NO TOOLPATH LOADED$/, 'There is nothing to show in this program'],
  [/Program input is inhibited \(PI1\)(?:: set PI0 .*)?$/, 'Programs are locked against changes (PI1). The lock is under SET UP on the full page, current.html'],
  // the planner: what can't be made, and what helps
  [/FACE the top, or skip this too/, 'cut the top flat as well, or leave this out too'],
  [/FACE the top/, 'cut the top flat as well'],
  [/cut the OUTLINE/, 'cut the way round the part as well'],
  [/blue in COMPARE/, 'it is blue under View, Compare'],
  [/, or declare method="hand_tap"/, ', or choose "tapped by hand" in the list of cuts'],
  [/: give a drill_depth, or thread mill it/, ', or the thread is milled'],
  [/: give a drill_depth$/, ''],
  [/cut it from the other side, in a second setup\(\)/, 'cut it from the other side, with a second program'],
  [/ on TOOLS\b/g, ' on the Tools page'],
  [/ in its comment on the Tools page/, ' in its words on the Tools page'],
];
export function inPlain(text) {
  let t = String(text ?? '');
  for (const [from, to] of RULES) t = t.replace(from, to);
  return t;
}
