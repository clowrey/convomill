// text_on_part.js - the text that finds its own place on a part ("Text on it" under How it is cut), in the letters of a font: its line in the
// part's Python, and which letters can be chosen. In single lines it is engrave("PN 1042"): part_cuts.js. What is said is then {text, font},
// with kept: the letters of somebody's own font. No page here.
import { SIGN_FONTS, fontCalled, isOther, keepLetters, keptFont, placeLetters } from './sign_text.js';

const LINE = /^carve_text\("([^"\\\n]*)", font=(?:"([^"\\\n]*)"|own_font\((\{.*\})\))(?:, face="([-+][XYZ])")?\)[ \t]*(?:#.*)?$/;
/** {text, font, kept} of a line that is such a text on this side; null: it is none */
export function carvedSaid(row, face = '+Z') {
  const m = row.match(LINE);
  if (!m || (m[4] || '+Z') !== face) return null;
  if (m[2] !== undefined) return { text: m[1], font: m[2] };
  try { const kept = keptFont(JSON.parse(m[3])); return kept && { text: m[1], font: kept.name, kept }; } catch { return null; }
}
export function carvedLine({ text, font, kept }, face = '+Z') {
  const own = !SIGN_FONTS.includes(font);
  return `carve_text("${text}", font=${own ? `own_font(${JSON.stringify(keepLetters(font, [text], kept))})` : `"${font}"`}${face === '+Z' ? '' : `, face="${face}"`})`;
}
export const sameText = (a, b) => (a.text ?? a) === (b.text ?? b) && (a.font || '') === (b.font || '');
/** the letters to choose from, [[value, words]]: '' single lines, '+' a file; said: what it is now */
export const letterChoices = (said) => [['', 'Single lines'], ...[...new Set([...SIGN_FONTS, ...(said.font ? [said.font] : [])])].map((q) => [q, `Carved, ${q}`]), ['+', 'Your own font\u2026']];
/** what can't be cut of it, in words for the page; '' when all is there */
export function lacksOf({ text, font, kept }) {
  if (!font) return '';
  const it = fontCalled(font, text, kept), missing = it ? placeLetters(text, it).missing : [];
  return !it ? 'This font is not on this computer: choose its file' : isOther(text) ? 'This writing can\'t be laid out here' : missing.length ? `There is no letter for ${missing.slice(0, 6).join(' ')} in this font` : '';
}
