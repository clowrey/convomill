// Several parts out of one plate. Its storyboard: README.md in the folder above.
export default {
  name: 'ConvoMill 6 - Several parts from one plate', seconds: 60,
  title: 'Three different parts from one plate | ConvoMill',
  about: 'A star knob, a heat sink and a bearing housing are laid side by side on one plate and cut with one program. ConvoMill places them, and one tool does its work on all of them before the next one comes. Small bridges hold the parts in the plate until it is done. The film plays the whole cut.',
  async play(f) {
    f.chapter('Choose the parts');
    f.say('Different parts side by side, cut with one program.');
    await f.hold(0.4);
    await f.click('#b-new', { after: 0.5 });
    await f.click('Several parts from one plate', { within: '#new', loads: true, after: 0 });
    await f.rest(3);
    for (const n of ['star_knob', 'heat_sink', 'bearing_seal_housing']) { await f.choose('#nest select', n, { loads: true, after: 0.2 }); await f.until(`document.getElementById('nest').innerText.includes('${n}') && document.getElementById('doing').hidden`, 120); await f.rest(1.5); await f.hold(0.5); }
    await f.hold(0.6);
    await f.turn({ by: { az: 40 } }, 3);
    f.say('How big the plate is, and how it is held.');
    await f.click('#begin-foot button:last-child', { after: 1.2 });
    await f.click('#begin-foot button:last-child', { after: 1 });
    const was = await f.run(`document.getElementById('prog-name').textContent`);
    await f.click('Make it', { within: '#begin-foot', loads: true, after: 0 });
    await f.work(`document.getElementById('prog-name').textContent !== ${f.J(was)} && document.getElementById('doing').hidden && nextApp.stage.line.at.length > 1`);
    await f.rest(6);
    await f.hold(1.2);
    f.chapter('Watch the cut');
    f.say('Each tool does its work on all of the parts before the next one comes.');
    await f.finish(await f.cut({ seconds: 28, most: 36, zoom: 0.96, to: 46, chapters: { T7: 'Round the three parts' } }));
  },
};
