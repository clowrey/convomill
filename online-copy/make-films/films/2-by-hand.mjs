// Build a part by hand and choose how it is made. Its storyboard: README.md in the folder above.
export default {
  name: 'ConvoMill 2 - Build a part by hand', seconds: 62,
  title: 'Draw a part by hand and cut it | ConvoMill',
  about: 'No CAD program needed: a plate, a pocket, a circle of holes, a bore and a slot are pulled into place with the mouse. ConvoMill makes the program and offers other ways to make the same part, each with its minutes. The film takes the one that is done soonest, with one end mill for all of the holes, and plays it.',
  async play(f) {
    f.chapter('Draw the part');
    f.say('A new part, from nothing but a block of metal.');
    await f.hold(0.4);
    await f.click('#b-new', { after: 0.5 });
    await f.click('Just a block of metal', { within: '#new', loads: true, after: 0 });
    await f.until(`!!document.querySelector('#big svg') && document.querySelector('#big .bb-win').getBoundingClientRect().width > 100`, 20);
    await f.rest(1.5);
    f.say('A plate, seen from above. Take a feature from the bar and pull it where it belongs.');
    await f.hold(0.7);
    const [L, W] = await f.run(`['Length', 'Width'].map((t) => Number([...document.querySelectorAll('#panel input')].find((q) => q.getClientRects().length && (q.closest('label') || q.parentElement).innerText.trim().startsWith(t)).value))`);
    // where a place of the plate is on the page, as the big window lays it out (fit() in next_build_big.js)
    const o = await f.run(`(() => { const r = document.querySelector('#big .bb-win').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`), s = Math.min((o.w - 96) / L, (o.h - 164) / W);
    const at = (x, y) => [o.x + 34 + (o.w - 96) / 2 + (x - L / 2) * s, o.y + 124 + (o.h - 164) / 2 + (W / 2 - y) * s];
    const bar = (t) => f.click(t, { within: '#big', after: 0.1 });
    await bar('Pocket'); await f.drag(at(0.5, 2.5), at(2.0, 1.1), 1);
    await bar('Row / circle'); await bar('Circle of holes'); await f.drag(at(2.95, 1.8), at(3.5, 1.8), 0.8);
    await bar('Hole'); await f.move(...at(2.95, 1.8)); await f.press();
    await f.field('Diameter', 0.625);
    await bar('Slot'); await f.drag(at(0.7, 0.55), at(1.8, 0.55), 0.8);
    f.say('In 3D it is there at once.');
    await f.click('3D', { within: '#big', loads: true, after: 0 }); await f.rest(3); await f.hold(0.6);
    await f.turn({ by: { az: 30, el: 6 } }, 1.6);
    f.chapter('Make it');
    f.say('What the block is and how it is held can be said. What is not said is worked out.');
    await f.click('#begin-foot button:last-child', { after: 0.9 });
    await f.click('#begin-foot button:last-child', { after: 0.6 });
    const was = await f.run(`document.getElementById('prog-name').textContent`);
    await f.click('Make it', { within: '#begin-foot', loads: true, after: 0 });
    await f.work(`document.getElementById('prog-name').textContent !== ${f.J(was)} && document.getElementById('doing').hidden && nextApp.stage.line.at.length > 1`, { show: 1 });
    await f.rest(6);
    await f.hold(0.6);
    f.say('The same part can be made in several ways, each with its minutes.');
    await f.click('2 Cuts', { within: '#levels', loads: true, after: 0 });
    await f.until(`document.querySelectorAll('.ways .way').length > 2`, 400);
    await f.ways();
    await f.hold(1);
    f.say('One end mill for all of the holes: fewer tool changes. Each way says how long it takes.');
    await f.click('One end mill for the holes', { within: '.ways', loads: true, after: 0 });
    await f.work(`(document.querySelector('.ways .way.on') || { innerText: '' }).innerText.startsWith('One end mill') && document.getElementById('doing').hidden`, { show: 0.8 });
    await f.ways();
    await f.hold(0.8);
    f.chapter('Watch the cut');
    f.say('The whole cut, from the block to the part.');
    await f.finish(await f.cut({ seconds: 18 }));
  },
};
