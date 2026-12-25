// The film: its scenes in order. film.html?lang=vi reads timing.vi.json; without ?lang= it is timing.en.json.
import { createFilm } from './lib/film.js';
import { siphonScene } from './scenes/siphon.js';

const lang = new URLSearchParams(location.search).get('lang') ?? 'en';
await createFilm({ scenes: [siphonScene], lang });
