// A part with something on four sides: the vise, the turns, finished. Its storyboard: README.md in the folder above.
export default {
  name: 'ConvoMill 4 - A part cut from four sides', seconds: 48, engine: false,
  title: 'A part cut from four sides in an ordinary vise | ConvoMill',
  about: 'This sensor mount has a pocket on top, a seat below, threads in its front and a slot in its right side. ConvoMill works out in which order it goes into the vise, which side is up each time and what it stands against. The film plays all of it, with every turn in the vise.',
  service: [['catalog', { action: 'load', name: 'sensor_mount.dp' }]],
  async play(f) {
    f.chapter('The part');
    f.say('A pocket on top, a seat below, threads in the front, a slot in the right side.');
    await f.until(`/All of it is made/.test(document.getElementById('card').innerText)`, 60, 'the check of the cut');
    await f.hold(1);
    await f.turn({ by: { az: -60, el: -14 } }, 4);
    await f.hold(0.3);
    await f.turn({ by: { az: 75, el: 14 } }, 4.4);
    await f.hold(0.5);
    f.chapter('How it is held');
    f.say('Four holdings in the vise, worked out by themselves.');
    await f.click('2 Cuts', { within: '#levels', loads: true, after: 0 });
    await f.ways();
    await f.hold(2.5);
    await f.move(330, 560);
    await f.scroll('.level[data-for="cuts"] .scroll', 420, 2);
    await f.hold(2.2);
    await f.scroll('.level[data-for="cuts"] .scroll', 0, 1.4);
    f.chapter('Its top');
    f.say('First its top, then it is turned over. Each time the page says how.');
    const cut = await f.cut({ seconds: 26, az: -35, chapters: { turn1: 'The other sides' } });
    f.say('Finished from all four sides.');
    await f.finish(cut, { az: -60, seconds: 4 });
  },
};
