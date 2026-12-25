// photo_worker.js - photo_work.js beside the page, so that nothing stands still while a photo is reckoned with (next_photo.js starts it).
import { createPhotoWork } from './photo_work.js';

const work = createPhotoWork((m, give) => self.postMessage(m, give || []));
self.onmessage = (e) => { try { work(e.data); } catch (x) { self.postMessage({ no: e.data.no, error: String((x && x.message) || x) }); } };
