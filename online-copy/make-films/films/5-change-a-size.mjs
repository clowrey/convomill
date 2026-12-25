// Change a size: made anew, with its drawing, its setup sheet and its price. Its storyboard: README.md in the folder above.
export default {
  name: 'ConvoMill 5 - Change a size, get the drawing and a price', seconds: 62,
  title: 'Change one size: new part, drawing, setup sheet and price | ConvoMill',
  about: 'A heat sink gets seven slots instead of five. One number is typed, and ConvoMill makes the part, the program and its check anew. The film plays the cut, then shows the drawing with its sizes, the setup sheet for the machine, and the price as a quote. The prices in it are made up.',
  service: [['catalog', { action: 'load', name: 'heat_sink.ngc' }]],
  async play(f) {
    f.chapter('Change a size');
    f.say('A heat sink with five slots. It is to have seven.');
    await f.hold(0.7);
    await f.field('Slots between them', 7);
    f.say('Not saved, it says at the top, and Make it makes a new part of it: the old one stays as it was.');
    await f.hold(1);
    const was = await f.run(`document.getElementById('prog-name').textContent`);
    await f.click('Make it', { within: '#panel', loads: true, after: 0 });
    await f.work(`document.getElementById('prog-name').textContent !== ${f.J(was)} && document.getElementById('doing').hidden && nextApp.stage.line.at.length > 1`, { show: 1.1 });
    await f.rest(6);
    f.say('Made anew: the part, its program, and the check of the cut.');
    await f.hold(1);
    const cut = await f.cut({ seconds: 22, most: 24, step: 0.09 });
    await f.finish(cut, { az: -40, seconds: 1.6 });
    f.chapter('Drawing and setup sheet');
    f.say('The drawing, with its sizes.');
    await f.click('3 Program', { within: '#levels', after: 0.6 });
    await f.click('Drawing', { within: '#files', loads: true, after: 0 });
    await f.rest(4); await f.hold(2.6);
    await f.key('Escape', 27); await f.hold(0.2);
    f.say('The setup sheet: the block, how it is held, the zero and the tools.');
    await f.click('Setup sheet', { within: '#files', loads: true, after: 0 });
    await f.rest(3); await f.hold(2.6);
    await f.click('#sheet-close');
    f.chapter('Price');
    f.say('The price for ten, and a quote for the customer.');
    await f.click('Price', { within: '#price', loads: true, after: 0 }); await f.rest(1);
    await f.field('How many are wanted', 10, { within: '#price' }); await f.rest(1);
    await f.click('Put in a quote', { within: '#price', loads: true, after: 0 }); await f.rest(2); await f.hold(1);
    await f.click('Look at it', { within: '#papers', loads: true, after: 0 }); await f.rest(3); await f.hold(3);
  },
};
