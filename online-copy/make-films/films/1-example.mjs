// Pick an example and cut it. Its storyboard: README.md in the folder above.
export default {
  name: 'ConvoMill 1 - Pick an example and cut it', seconds: 58, engine: false,
  title: 'Pick a part and watch it being cut | ConvoMill',
  about: 'ConvoMill comes with a shelf of finished parts. This one is a chain sprocket with 20 teeth. The film picks it from the library, looks at it, shows which tools cut it and how long each of them takes, and then plays the whole program from the raw block to the finished part.',
  async play(f) {
    f.chapter('Pick a part');
    f.say('The library has finished parts to begin with, each with its drawing, its cuts and its tools.');
    await f.hold(0.5);
    await f.click('#b-lib', { loads: true, after: 0 });
    await f.until(`document.querySelectorAll('#cat-list button').length > 5`, 20);
    await f.rest(3);
    await f.hold(0.7);
    await f.scroll('#cat-list', 430, 1.4);
    await f.click('Sprocket', { within: '#cat-list', loads: true, after: 0.1 });
    await f.until(`/sprocket/i.test(document.getElementById('prog-name').textContent) && nextApp.stage.line.at.length > 1`, 30);
    await f.until(`/All of it is made/.test(document.getElementById('card').innerText)`, 60, 'the check of the cut');
    await f.rest(1);
    f.say('A sprocket for a roller chain, with 20 teeth. Pull the view to see it from another side.');
    await f.hold(0.6);
    await f.drag([1150, 430], [930, 470], 1.7);
    f.say('Eight tools, and how long each of them cuts.');
    await f.click('2 Cuts', { within: '#levels', loads: true, after: 0 });
    await f.ways();
    await f.hold(1.6);
    f.chapter('The whole cut');
    f.say('Simulate plays the whole program, tool by tool. Nothing moves on the machine.');
    const cut = await f.cut({ seconds: 30, most: 40, chapters: { T147: 'The teeth', turn1: 'The other side' } });
    f.chapter('Finished');
    f.say('Finished.');
    await f.finish(cut, { seconds: 4 });
  },
};
