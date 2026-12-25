// Bring in a 3D model and cut it. Its storyboard: README.md in the folder above.
export default {
  name: 'ConvoMill 3 - From a STEP file to the finished part', seconds: 48,
  title: 'From a STEP file to a finished part | ConvoMill',
  about: 'A 3D model from any CAD program, as a STEP file, becomes a milling program in three steps: open it, look at how it is held, make it. ConvoMill finds the pockets, holes and outline by itself, chooses the tools and holds the finished cut against the model. Then the film plays the whole cut.',
  async play(f) {
    f.chapter('Open the file');
    f.say('A part from any CAD program, as a STEP file.');
    await f.hold(0.5);
    await f.click('#b-new', { after: 0.7 });
    await f.file('A drawing or 3D model', 'films/parts/motor_plate.step', { within: '#new', after: 0 });
    await f.work(`document.querySelector('#begin-foot button:last-child') && !document.querySelector('#begin-foot button:last-child').disabled && document.getElementById('doing').hidden`, { show: 1 });
    await f.rest(4);
    await f.hold(1.4);
    await f.turn({ by: { az: 75, el: -6 } }, 4);
    await f.hold(0.4);
    f.chapter('Make it');
    f.say('Its material, its block and how it is held.');
    await f.click('#begin-foot button:last-child', { after: 1.2 });
    await f.click('#begin-foot button:last-child', { after: 1 });
    const was = await f.run(`document.getElementById('prog-name').textContent`);
    await f.click('Make it', { within: '#begin-foot', loads: true, after: 0 });
    await f.work(`document.getElementById('prog-name').textContent !== ${f.J(was)} && document.getElementById('doing').hidden && nextApp.stage.line.at.length > 1`);
    await f.rest(6);
    f.say('Made, and held against the model: the cut matches the part.');
    await f.hold(1.4);
    await f.click('2 Cuts', { within: '#levels', loads: true, after: 0 });
    await f.ways();
    await f.hold(1.8);
    f.chapter('Watch the cut');
    f.say('The whole cut, from the block to the part.');
    await f.finish(await f.cut({ seconds: 23 }));
  },
};
