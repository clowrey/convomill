// live_page.mjs - an operator at the console's whole page without a browser (page_here.mjs), who presses its buttons (probe_page.mjs, setter_page.mjs).
//   const page = await open(); ... page.end()        node PAGE.mjs WEBDIR PORT; PAGE_COOKIE: that of a login
import { S, $, wait, until, show, errors, base, get } from './page_here.mjs';

export async function open() {
  const button = (t, root) => root && root.querySelectorAll('button').find((b) => t.test(b.textContent) && !b.disabled);
  const press = async (t, root) => { const b = await until(`the button ${t}`, () => button(t, root())); b.click(); await wait(400); };
  const hold = async (b) => { b.fire('pointerdown'); await wait(750); b.fire('pointerup'); };
  await import(`${S}page/page.js`);
  return {
    $, wait, until, button, press, hold, errors, document, get, base, show, state: () => globalThis.nextApp.getState(), main: $('b-main'), checks: () => $('checks'), said: () => $('msg').textContent,
    end() { for (const e of errors) console.log(`page error: ${e && e.stack}`); process.exit(errors.length ? 1 : 0); },
  };
}
