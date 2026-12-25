// login_page.js - login.html: log in, set the password at the machine itself, log out here and everywhere. E-stop and Stop work for everybody.
import { askLogin, pageAfter } from './login.js';

const $ = (id) => document.getElementById(id);
const then = pageAfter(location.search);
let changing = false;

const note = (text, good = false) => { $('note').textContent = text || ''; $('note').className = good ? 'good' : ''; };

function show(who) {
  const no = !who || !('may' in who);                 // a copy without a login, or nobody there
  const sets = !no && who.here && !who.broken && (changing || !who.set);
  $('title').textContent = no || (who.may === 'run' && !changing) ? 'ConvoMill' : sets ? (who.set ? 'Change the password' : 'Set a password') : who.set && !who.broken ? 'Log in' : 'No password yet';
  $('says').textContent = no ? (who && who.message) || 'Nothing to log in to here.'
    : who.broken ? 'The file with the password can\'t be used, so nobody gets in. Set a new one on the machine\'s computer: python3 server/server.py --set-password'
      : sets && !who.set && who.real ? 'Until a password is set, this machine can be watched and stopped, nothing else.'
        : sets ? (who.set ? 'Every login ends with it.' : 'This is a simulated machine: without a password whoever opens this page can use it.')
          : !who.set && who.real ? 'This machine can be watched and stopped, nothing else, until a password is set. That is done at the machine: open http://127.0.0.1' + (location.port ? ':' + location.port : '') + '/login.html on its own screen, or type python3 server/server.py --set-password there.'
            : who.may === 'run' ? (who.set ? 'You are logged in.' : 'No password is set, and none is needed: this is a simulated machine.')
              : who.may === 'look' ? 'Everybody may look. Running the machine and changing things takes the password.' : 'It takes the password.';
  $('in').hidden = no || sets || !who.set || who.broken || who.may === 'run';
  $('new').hidden = !sets;
  $('old-box').hidden = !sets || !who.set;
  $('looking').checked = !no && who.looking === 'password';
  $('on').hidden = no || !who.may;
  $('on').href = then;
  $('on').textContent = !no && who.may === 'look' ? 'Only look' : 'To the machine';
  $('change').hidden = no || sets || !who.set || !who.here || who.may !== 'run';
  $('out').hidden = no || !who.in;
  $('out-all').hidden = no || !who.set || who.may !== 'run';
  const first = !$('in').hidden ? $('word') : sets ? (who.set ? $('old') : $('new-word')) : null;
  if (first) first.focus();
}
const again = async () => { const who = await askLogin(null); show(who); };

$('in').onsubmit = async (e) => {
  e.preventDefault();
  note('');
  const r = await askLogin({ action: 'login', password: $('word').value });
  $('word').value = '';
  if (r && r.ok) { location.replace(then); return; }
  note((r && r.message) || 'That did not work');
  $('word').focus();
};
$('new').onsubmit = async (e) => {
  e.preventDefault();
  if ($('new-word').value !== $('again').value) { note('The two are not the same'); return; }
  note('');
  const r = await askLogin({ action: 'set', password: $('new-word').value, old: $('old').value, looking: $('looking').checked ? 'password' : 'free' });
  if (!r || !r.ok) { note((r && r.message) || 'That did not work'); return; }
  for (const id of ['new-word', 'again', 'old']) $(id).value = '';
  changing = false;
  show(r);
  note('The password is set.', true);
};
$('change').onclick = () => { changing = true; note(''); again(); };
for (const [id, action] of [['out', 'logout'], ['out-all', 'logout_all']]) $(id).onclick = async () => { const r = await askLogin({ action }); note(r && r.message, !!(r && r.ok)); again(); };
const stop = async (cmd, done) => {
  const r = await fetch('/api/cmd', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cmd }) }).then((q) => q.json()).catch(() => null);
  note(!r ? 'It did not get through: use the E-stop on the machine' : r.ok ? done : r.message, !!(r && r.ok));
};
for (const [id, cmd, done] of [['b-estop', 'estop', 'E-stop is on'], ['b-stop', 'motion_stop', 'Stopped']]) {
  $(id).addEventListener('pointerdown', () => stop(cmd, done));                         // at the touch
  $(id).addEventListener('click', (e) => { if (!e.detail) stop(cmd, done); });          // from the keyboard, or a screen reader
}
again();
