// next_whole_hud.js - the words over the 3D view for a program that cuts a part from several sides: which holding is in the view, what to do at a turn, and what
// COMPARE found, for one holding or for the whole piece.
import { titleOf } from './next_whole.js';
import { onlyCorners, onlySpecks } from '../../planner/read-files/step_design.js';
import { wholeLeft, unknown } from '../../simulator/compare/whole_held.js';

/** at a turn: what to do. s: the station it leads to (stationsOf() in whole_view.js), was: the one before it */
export function turnWords(s, was) {
  if (was && was.h === s.h) return 'Take this part out and put the next one in, in the same way.';
  const say = String(s.h.say || s.h.stand || '').trim();
  if (say && (s.h.fixture || (s.h.how || {}).cut)) return say;
  return /^turn the part over/i.test(say) ? say : `Turn the part over${say ? `. ${say}` : `, ${s.h.words.toLowerCase()}`}`;
}
/** What COMPARE says. r: {gouge, left, under, later, mine, whole} (next_stage.js; mine: this holding beside the others, whole: all of them, each with now, stays and then: heldByAll() in whole_held.js); s: the station in the view; check: {done, words} of the whole part, len(inches) */
export function heldWords(r, s, check, len) {
  if (r.whole) {
    const deep = r.whole.filter((q) => q.gouge).sort((a, b) => b.gouge - a.gouge)[0], { left: stays, row, but } = wholeLeft(r.whole, check, len), left = check && !check.done ? `${check.words} (blue)` : stays ? `${len(stays)} left on (blue), seen with its ${row.h.side.toLowerCase()} up` : '';
    const found = [deep ? `${len(deep.gouge)} too deep with its ${deep.h.side.toLowerCase()} up (red)` : '', left].filter(Boolean).join('. ');
    return `The whole piece, after all ${r.whole.length} holdings: ${found || `all of it is made${but || ', nothing is too deep'}`}`;
  }
  // (what another holding takes away is not left on)
  const m = r.mine, on = m ? m.now : r.left, stays = m && m.stays ? m.stays.left : 0, left = !on ? '' : m && m.then ? `${len(on)} left for holding ${m.then} (blue)${stays && !onlySpecks(m.stays) && !(m.h && !unknown(m, check).left) ? `, ${len(stays)} stays` : ''}` : `${len(on)} left on (blue)${!stays ? '' : m.h && !unknown(m, check).left ? (check.known.some((q) => q.ream && q.face === m.h.face) ? ', the drill\'s size under the depth that is reamed' : ', the round of the cutter in sharp inside corners') : onlySpecks(m.stays) ? ', only specks' : check && check.corners && onlyCorners(m.stays, 0.5) ? ', the round of the cutter in sharp inside corners' : ''}`;
  const found = [r.gouge ? `${len(r.gouge)} too deep (red)` : '', left].filter(Boolean).join('   ') || 'matches the part from this side';
  return `${titleOf(s.h)}: ${found}${r.under >= 0.002 ? `. ${len(r.under)} underneath ${r.later ? `is cut in holding ${r.later}` : 'stays, for another side (striped)'}` : ''}`;
}
/** The finished part of a program with several holdings, at rest: what the picture has of it. unseen: the stage's ('coming': the other holdings' cuts come in a moment, 'missing': never) */
export const doneWords = (s, unseen) => (!unseen ? `Finished, ${s.h.words.toLowerCase()}` : `The first holding. ${unseen === 'coming' ? 'The finished part comes in a moment' : 'This display can\'t draw what the others cut'}`);
/** the same for any other place: what has to be said behind the words for it, or '' */
export const lackWords = (stage) => (stage.colours ? { coming: 'The colours come in a moment', 'others coming': 'The colours on its other sides come in a moment', missing: 'This display can\'t show the colours', 'others missing': 'This display shows the colours on one side only' }[stage.colours] : stage.unseen !== 'coming' ? '' : stage.home || stage.out ? 'The finished part comes in a moment' : 'What was cut before comes in a moment');
/** COMPARE's words without the names of colours that are not in the picture */
export const uncoloured = (t, stage) => (stage.colours ? t.replace(/ \((?:blue|red|striped)\)/g, '') : t);
/** all of it. ctx: {stage, compared: what COMPARE found last, or null, check, len}; '' when there is nothing to say of holdings */
export function holdingHud({ stage, compared, check, len }) {
  const s = stage.stations[stage.at];
  if (!s) return '';
  if (stage.turning) return turnWords(s, stage.stations[stage.at - 1]);
  if (stage.showing === 'compare' && compared && (!s.h.fixture || !compared.whole)) return heldWords(compared, s, check, len);
  // (nothing holds it in the picture then: that is for somebody to make)
  return titleOf(s.h) + (s.part ? `, part ${s.part}` : '') + (s.h.how.kind === 'soft' && !s.h.how.cut && !s.h.fixture ? '. This program does not cut these jaws, so they are not in the picture' : '');
}
