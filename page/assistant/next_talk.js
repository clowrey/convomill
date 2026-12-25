// next_talk.js - "Talk" without a Gemini key: the browser's own speech recognition writes what is said into the box, to be read and sent with
// Make. Some browsers can do it on the computer itself; most send the sound to their maker, so that is asked once, before the first time.
// (With a Gemini key "Talk" stays what it was: the mill's own microphone, and Gemini hears it.)

const ASKED = 'talk-through-the-browser';
export const NONE = 'To talk, put in a Gemini key (Keys and cost), or use a browser that can write down speech: Chrome, Edge or Safari';
const WRONG = {
  'not-allowed': 'The browser did not let this page use the microphone',
  'service-not-allowed': 'This browser does not write down speech here',
  'audio-capture': 'There is no microphone',
  network: 'The browser found nobody to write it down: no internet, or this browser has no such service',
  'language-not-supported': 'This browser does not write down that language',
};
/** what is in the box already, and what was said, with one space between */
export const joined = (was, said) => [was.trim(), said.trim()].filter(Boolean).join(' ');

/** ctx: {win: window, box: the text field, say, ask(message, yes): Promise, redraw(), safe: the page came over HTTPS or from this computer} */
export function createTalk(ctx) {
  const { win, box } = ctx, Speech = win.SpeechRecognition || win.webkitSpeechRecognition || null;
  let on = null, was = '', starting = false;
  const kept = () => { try { return win.localStorage.getItem(ASKED) === 'yes'; } catch { return false; } };
  const keep = () => { try { win.localStorage.setItem(ASKED, 'yes'); } catch { /* it asks again the next time */ } };
  /** whether this browser does it without sending the sound anywhere */
  async function here(lang) {
    try { return typeof Speech.available === 'function' && (await Speech.available({ langs: [lang], processLocally: true })) === 'available'; } catch { return false; }
  }
  async function start() {
    if (!Speech) { ctx.say(NONE); return; }
    if (starting) return;
    starting = true;
    try {
      const lang = win.navigator.language || 'en-US', local = await here(lang);
      if (!local && !kept()) {
        if (!await ctx.ask('Your browser writes down what you say. For that most browsers send the sound to their maker: Chrome to Google, Edge to Microsoft, Safari to Apple. All right?', 'Yes, listen')) return;
        keep();
      }
      const r = new Speech();
      r.lang = lang;
      r.continuous = true;
      r.interimResults = true;
      if (local) r.processLocally = true;
      was = box.value;
      let heard = false, wrong = false;
      r.onresult = (e) => {
        if (on !== r) return;
        heard = true;
        box.value = joined(was, Array.from(e.results, (x) => x[0].transcript).join(' ').replace(/\s+/g, ' '));
        box.dispatchEvent(new win.Event('input', { bubbles: true }));
      };
      r.onerror = (e) => {
        if (e.error === 'aborted' || e.error === 'no-speech') return;
        wrong = true;
        ctx.say(WRONG[e.error] ? `${WRONG[e.error]}${e.error === 'not-allowed' && !ctx.safe ? '. Over the network it takes HTTPS for that' : ''}` : 'The browser could not write it down');
      };
      r.onend = () => { if (on !== r) return; on = null; ctx.redraw(); if (heard) box.focus(); else if (!wrong) ctx.say('Nothing was heard'); };
      on = r;
      try { r.start(); } catch { on = null; ctx.say('The browser could not write it down'); }
    } finally { starting = false; ctx.redraw(); }
  }
  return {
    /** whether Talk goes this way: there is no Gemini key to hear it */
    takes: (ai) => !!on || !(ai && ai.has_api_key),
    get on() { return !!on; },
    press() { if (on) on.stop(); else return start(); return undefined; },
    /** it was sent: what comes after that is not written into the empty box */
    end() { if (on) { const r = on; on = null; r.abort(); ctx.redraw(); } },
  };
}
