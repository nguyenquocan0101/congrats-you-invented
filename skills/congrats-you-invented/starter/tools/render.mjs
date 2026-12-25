#!/usr/bin/env node
// Draws the pages of this folder in a hidden Chrome on the graphics card: frames, contact sheets, films.
//
// The page sets window.film = { ready, canvas, duration, draw(t, { samples, shutter }) }. A frame depends
// only on its second t, so a film can be cut into parts that are drawn at the same time and joined afterwards.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const USAGE = `Draw frames and films of a page in this folder. Paths are relative to the starter folder.

  node tools/render.mjs frame film.html 1.2,3.4 [samples=20] [width=540]
      single frames          -> out/film-1.20.jpg, out/film-3.40.jpg
  node tools/render.mjs sheet "film.html?lang=vi" 0:20:1 [cols=8] [width=200] [samples=8]
      [out=out/film-vi-sheet.jpg]
      contact sheet, from:to:step or a list of seconds; give out= to keep several of one page
  node tools/render.mjs film film.html out/film.mp4 [sound=out/sound.wav] [samples=20] [fps=30]
      [from=0] [to=<end>] [jobs=4]
      the film; from and to are seconds, jobs is how many parts are drawn at the same time

  samples = sub-frames averaged into one frame. 8 is fine for a look, 20 gives smooth shadows and blur.`;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'out');

const OPTIONS = {
  frame: { samples: 20, width: 0 },
  sheet: { samples: 8, width: 200, cols: 8, out: '' },
  film: { samples: 20, fps: 30, from: 0, to: null, jobs: 4, sound: '' },
};

const PAGE_TIMEOUT_MS = 120_000;
const MAX_CANVAS_SIDE = 16_384;
const SHEET_LABEL_HEIGHT = 20;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ttf': 'font/ttf',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
};

/** An error that the user can act on; printed without a stack. */
class Stop extends Error {}

// ── Command line ───────────────────────────────────────────────────────────────────────────────────────────

/** Splits the arguments into plain ones and name=value options; unknown options and bad numbers stop it. */
function parseArguments(argv) {
  const [command, page, ...rest] = argv;
  const defaults = OPTIONS[command];
  if (!defaults) throw new Stop(`Unknown command "${command}".\n\n${USAGE}`);
  if (!page) throw new Stop(`Which page?\n\n${USAGE}`);
  const options = { ...defaults };
  const plain = [];
  for (const argument of rest) {
    const [, name, value] = /^([a-z]+)=(.*)$/s.exec(argument) ?? [];
    if (!name) {
      plain.push(argument);
      continue;
    }
    if (!(name in defaults)) {
      throw new Stop(`"${command}" has no option "${name}". It has: ${Object.keys(defaults).join(', ')}.`);
    }
    options[name] = typeof defaults[name] === 'string' ? value : Number(value);
    if (Number.isNaN(options[name])) throw new Stop(`${name}=${value} is not a number.`);
  }
  for (const name of ['samples', 'cols', 'jobs', 'fps']) {
    if (name in options && !(Number.isInteger(options[name]) && options[name] >= 1)) {
      throw new Stop(`${name} must be a whole number, 1 or more.`);
    }
  }
  return { command, page, plain, options };
}

/**
 * Reads "1.2,3.4" or "from:to:step" into a list of seconds. Takes several arguments, because PowerShell turns
 * an unquoted 1.2,3.4 into two of them.
 */
function parseSeconds(texts) {
  const seconds = texts
    .flatMap((text) => text.split(','))
    .flatMap((text) => {
      if (!text.includes(':')) return [Number(text)];
      const [from, to, step] = text.split(':').map(Number);
      if (!(step > 0)) throw new Stop(`"${text}" should be from:to:step, for example 0:20:1.`);
      return Array.from({ length: Math.floor((to - from) / step + 1e-6) + 1 }, (_, i) => from + i * step);
    });
  if (!seconds.length || seconds.some((t) => !Number.isFinite(t))) {
    throw new Stop('Give the seconds as a list (1.2,3.4) or as from:to:step (0:20:1).');
  }
  return seconds;
}

/** film.html?lang=vi -> film-vi, the start of the output file names. */
function outputName(page) {
  const url = new URL(page, 'http://x/');
  return [path.basename(url.pathname, '.html'), ...url.searchParams.values()]
    .join('-')
    .replace(/[^\w.-]/g, '_');
}

// ── Local server: hands out the files of the starter folder and takes the finished frames ──────────────────

async function startServer() {
  const receivers = new Map(); // job number -> async function(jpeg)
  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, 'http://x/');
    if (request.method === 'POST') {
      try {
        const chunks = [];
        for await (const chunk of request) chunks.push(chunk);
        const jpeg = Buffer.concat(chunks);
        if (!jpeg.length) throw new Error('empty frame');
        await receivers.get(url.searchParams.get('job'))(jpeg);
        response.end('ok');
      } catch (error) {
        response.statusCode = 500;
        response.end(String(error));
      }
      return;
    }
    if (url.pathname === '/favicon.ico') {
      response.statusCode = 204;
      response.end();
      return;
    }
    const file = path.join(ROOT, decodeURIComponent(url.pathname));
    if (!file.startsWith(ROOT + path.sep) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
      response.statusCode = 404;
      response.end();
      return;
    }
    response.setHeader('content-type', MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream');
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}/`, receivers, close: () => server.close() };
}

// ── Browser ────────────────────────────────────────────────────────────────────────────────────────────────

const GRAPHICS_BACKEND = { win32: 'd3d11', darwin: 'metal' }[process.platform] ?? 'gl';

const BROWSER_FLAGS = [
  `--use-angle=${GRAPHICS_BACKEND}`,
  '--ignore-gpu-blocklist',
  '--enable-gpu',
  '--force_high_performance_gpu', // laptops: the fast card, not the one in the processor
  '--enable-unsafe-swiftshader', // no usable card: draw slowly (with a warning) instead of not at all
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
];

/** Opens the installed Chrome, else the Chromium that Playwright downloaded. */
async function openBrowser() {
  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch {
    throw new Stop(`Playwright is missing. Run "npm install" in ${ROOT}`);
  }
  const reasons = [];
  for (const channel of ['chrome', 'chromium']) {
    try {
      return await chromium.launch({ channel, args: BROWSER_FLAGS });
    } catch (error) {
      reasons.push(`  ${channel}: ${String(error.message).split('\n')[0]}`);
    }
  }
  throw new Stop(
    'No browser could be started. Install Google Chrome, or run "npx playwright install chromium" in ' +
      `${ROOT}\n` +
      reasons.join('\n'),
  );
}

const printedMessages = new Set();
function printOnce(message) {
  if (!printedMessages.has(message)) console.log(message);
  printedMessages.add(message);
}

/**
 * Opens the page and waits until window.film is ready.
 * @returns {{ run(fn, argument): Promise }} run evaluates fn in the page and rejects on any page error.
 */
async function openFilmPage(browser, server, pagePath) {
  const page = await browser.newPage({ viewport: { width: 540, height: 960 } });
  let reportFailure;
  const failure = new Promise((_, reject) => (reportFailure = (message) => reject(new Stop(message))));
  failure.catch(() => {}); // it may come while nobody is waiting; run() still sees it
  page.on('pageerror', (error) => reportFailure(`Error in the page: ${error.stack || error}`));
  page.on('crash', () => reportFailure('The page crashed, most likely out of memory. Try fewer jobs.'));
  page.on('console', (message) => {
    const text = message.text().slice(0, 900);
    if (message.type() === 'error') {
      reportFailure(`Error in the page: ${text} (${message.location().url})`);
    } else if (/context lost/i.test(text)) {
      // From here on the canvas would stay black without any error.
      reportFailure('The graphics card dropped the page, most likely out of memory. Try fewer jobs.');
    } else if (message.type() === 'warning') {
      printOnce(`Warning in the page: ${text}`);
    }
  });
  const evaluate = (fn, argument) =>
    page.evaluate(fn, argument).catch((error) => {
      // Keep the message and the lines of the page's own files, not the inside of Playwright.
      const [message, ...stack] = error.stack.replace(/^(Error: )?page\.evaluate: /, '').split('\n');
      const places = stack.filter((line) => line.includes(server.url)).slice(0, 5);
      throw new Stop([`Error in the page: ${message}`, ...places].join('\n'));
    });
  const run = (fn, argument) => Promise.race([evaluate(fn, argument), failure]);

  let timer;
  const timeout = new Promise((_, reject) => {
    const seconds = PAGE_TIMEOUT_MS / 1000;
    const message = `${pagePath} did not set window.film, or film.ready did not finish, within ${seconds} s.`;
    timer = setTimeout(() => reject(new Stop(message)), PAGE_TIMEOUT_MS);
  });
  const load = async () => {
    await page.goto(server.url + pagePath);
    await run(async () => {
      while (!window.film) await new Promise((resolve) => setTimeout(resolve, 50));
      await window.film.ready;
    });
  };
  await Promise.race([load(), failure, timeout]).finally(() => clearTimeout(timer));
  return { run };
}

async function printGraphicsCard(page) {
  const card = await page.run(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return gl ? gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : 'none';
  });
  console.log(`Graphics: ${card}`);
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(card)) {
    console.log(
      'WARNING: this is a software renderer, not a graphics card. Expect it to be many times slower.',
    );
  }
}

// ── frame and sheet ────────────────────────────────────────────────────────────────────────────────────────

const shutterFor = (fps) => 0.5 / fps; // seconds; open for half of each frame, like a 180 degree film shutter

async function renderFrames(page, server, pagePath, seconds, { samples, width }) {
  for (const t of seconds) {
    const file = path.join(OUT, `${outputName(pagePath)}-${t.toFixed(3).replace(/0$/, '')}.jpg`);
    server.receivers.set('0', (jpeg) => fs.promises.writeFile(file, jpeg));
    await page.run(
      async ({ t, samples, shutter, width }) => {
        const { film } = window;
        film.draw(t, { samples, shutter });
        let image = film.canvas;
        if (width) {
          image = document.createElement('canvas');
          image.width = width;
          image.height = Math.round((width * film.canvas.height) / film.canvas.width);
          const g = image.getContext('2d');
          g.imageSmoothingQuality = 'high';
          g.drawImage(film.canvas, 0, 0, image.width, image.height);
        }
        const jpeg = await new Promise((resolve) => image.toBlob(resolve, 'image/jpeg', 0.95));
        const answer = await fetch('/frame?job=0', { method: 'POST', body: jpeg });
        if (!answer.ok) throw new Error(`the frame was not saved: ${await answer.text()}`);
      },
      { t, samples, shutter: shutterFor(30), width },
    );
    console.log(file);
  }
}

async function renderSheet(page, server, file, seconds, { samples, width, cols }) {
  const rows = Math.ceil(seconds.length / cols);
  const rowHeight = Math.round((width * 16) / 9) + SHEET_LABEL_HEIGHT;
  if (!(width >= 1) || cols * width > MAX_CANVAS_SIDE || rows * rowHeight > MAX_CANVAS_SIDE) {
    throw new Stop(
      `${seconds.length} pictures of width ${width} do not fit on one sheet. Use a larger step.`,
    );
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  server.receivers.set('0', (jpeg) => fs.promises.writeFile(file, jpeg));
  await page.run(
    async ({ seconds, samples, shutter, width, cols, rows, rowHeight, labelHeight }) => {
      const { film } = window;
      const sheet = document.createElement('canvas');
      sheet.width = cols * width;
      sheet.height = rows * rowHeight;
      const g = sheet.getContext('2d');
      g.fillStyle = '#111';
      g.fillRect(0, 0, sheet.width, sheet.height);
      g.imageSmoothingQuality = 'high';
      g.font = '14px Arial, sans-serif';
      g.fillStyle = '#fff';
      seconds.forEach((t, i) => {
        const x = (i % cols) * width;
        const y = Math.floor(i / cols) * rowHeight;
        film.draw(t, { samples, shutter });
        g.fillText(t.toFixed(2), x + 4, y + 15);
        g.drawImage(film.canvas, x, y + labelHeight, width, rowHeight - labelHeight);
      });
      const jpeg = await new Promise((resolve) => sheet.toBlob(resolve, 'image/jpeg', 0.9));
      const answer = await fetch('/frame?job=0', { method: 'POST', body: jpeg });
      if (!answer.ok) throw new Error(`the sheet was not saved: ${await answer.text()}`);
    },
    {
      seconds,
      samples,
      shutter: shutterFor(30),
      width,
      cols,
      rows,
      rowHeight,
      labelHeight: SHEET_LABEL_HEIGHT,
    },
  );
  console.log(file);
}

// ── film ───────────────────────────────────────────────────────────────────────────────────────────────────

/** Stops with an install hint when ffmpeg or ffprobe cannot be started. */
function requireFfmpeg() {
  for (const program of ['ffmpeg', 'ffprobe']) {
    if (spawnSync(program, ['-version']).error) {
      throw new Stop(
        `${program} was not found on the PATH. Install FFmpeg: "winget install Gyan.FFmpeg" on Windows, ` +
          '"brew install ffmpeg" on macOS, "sudo apt install ffmpeg" on Linux. Then open a new terminal.',
      );
    }
  }
}

/** Starts ffmpeg. `done` resolves when it ends well and rejects with its last words when it does not. */
function startFfmpeg(args, options = {}) {
  const child = spawn('ffmpeg', ['-v', 'error', '-y', ...args], {
    stdio: ['pipe', 'ignore', 'pipe'],
    ...options,
  });
  let messages = '';
  child.stderr.on('data', (data) => (messages = (messages + data).slice(-2000)));
  child.stdin.on('error', () => {}); // a broken pipe; the exit code below tells the reason
  const done = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => (code ? reject(new Stop(`ffmpeg failed:\n${messages}`)) : resolve()));
  });
  done.catch(() => {});
  return { child, done };
}

// The canvas arrives as JPEG (BT.601, full range); video players expect BT.709 in the limited range. Without
// accurate_rnd and full_chroma_int ffmpeg rounds down on the way, and the film is three levels too dark.
const JPEG_TO_VIDEO_COLOURS =
  'scale=in_color_matrix=bt601:in_range=pc:out_color_matrix=bt709:out_range=tv' +
  ':flags=bicubic+accurate_rnd+full_chroma_int+full_chroma_inp,format=yuv420p,' +
  'setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709';

/** Draws frames first … first + count - 1 in one page and encodes them, nearly lossless, into one file. */
async function renderPart(page, server, { job, file, first, count, from, fps, samples, onFrame }) {
  const input = ['-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(fps), '-i', '-'];
  const encoder = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-vf', JPEG_TO_VIDEO_COLOURS];
  const { child, done } = startFfmpeg([...input, ...encoder, '-r', String(fps), file]);
  server.receivers.set(String(job), async (jpeg) => {
    if (child.exitCode !== null) await done;
    if (!child.stdin.write(jpeg))
      await Promise.race([new Promise((r) => child.stdin.once('drain', r)), done]);
    onFrame();
  });
  try {
    const drawing = page.run(
      async ({ job, first, count, from, fps, samples, shutter }) => {
        const { film } = window;
        let sending = Promise.resolve();
        for (let i = first; i < first + count; i++) {
          film.draw(from + i / fps, { samples, shutter });
          const jpeg = await new Promise((resolve) => film.canvas.toBlob(resolve, 'image/jpeg', 0.95));
          await sending; // one frame may travel while the next one is drawn, not more
          sending = fetch(`/frame?job=${job}`, { method: 'POST', body: jpeg }).then((answer) => {
            if (!answer.ok) throw new Error('ffmpeg did not take the frame');
          });
        }
        await sending;
      },
      { job, first, count, from, fps, samples, shutter: shutterFor(fps) },
    );
    // When ffmpeg dies first, its own message says more than the page's.
    await Promise.race([drawing, done.then(() => drawing)]);
    child.stdin.end();
    await done;
  } finally {
    child.kill();
  }
}

/** Prints how far the drawing is, at most every 20 seconds. */
function progressPrinter(total) {
  const start = Date.now();
  let printed = start;
  let frames = 0;
  return () => {
    frames++;
    if (Date.now() - printed < 20_000) return;
    printed = Date.now();
    const left = ((printed - start) / frames) * (total - frames);
    console.log(`  ${frames}/${total} frames, about ${Math.ceil(left / 1000)} s left`);
  };
}

/** Joins the parts, adds the sound from second `from` on, and encodes the file that gets published. */
async function joinParts(folder, parts, output, { sound, from, fps, seconds }) {
  // Relative names, so that no quote or accent in the folder's path can upset the list.
  fs.writeFileSync(path.join(folder, 'parts.txt'), parts.map((name) => `file '${name}'\n`).join(''));
  const soundInput = sound ? ['-ss', String(from), '-i', sound] : [];
  // apad: a sound file that ends early is continued with silence, so sound and picture are equally long.
  const soundOutput = sound
    ? ['-map', '1:a', '-af', 'apad', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000']
    : [];
  const video = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-maxrate', '14M', '-bufsize', '28M'];
  const format = ['-profile:v', 'high', '-level', '4.2', '-g', String(fps * 2), '-pix_fmt', 'yuv420p'];
  const colours = [
    '-color_range',
    'tv',
    '-colorspace',
    'bt709',
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
  ];
  const args = [
    ...['-f', 'concat', '-safe', '0', '-i', 'parts.txt', ...soundInput, '-map', '0:v', ...soundOutput],
    ...[...video, ...format, ...colours, '-movflags', '+faststart', '-t', String(seconds), output],
  ];
  await startFfmpeg(args, { cwd: folder }).done;
}

function countFrames(file) {
  const entries = ['-count_packets', '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0'];
  const probe = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', ...entries, file], {
    encoding: 'utf8',
  });
  return parseInt(probe.stdout, 10);
}

/** Says so when the sound stops before the picture, which often means that it is out of date. */
function noteShortSound(sound, to) {
  const entries = ['-show_entries', 'format=duration', '-of', 'csv=p=0'];
  const probe = spawnSync('ffprobe', ['-v', 'error', ...entries, sound], { encoding: 'utf8' });
  const end = parseFloat(probe.stdout);
  if (Number.isNaN(end)) throw new Stop(`${sound} is not a sound file.`);
  if (end < to - 0.1)
    console.log(`Note: the sound ends at ${end.toFixed(2)} s, the picture at ${to.toFixed(2)} s`);
}

async function renderFilm(pages, server, output, options) {
  const { fps, from, samples } = options;
  const duration = await pages[0].run(() => window.film.duration);
  const to = options.to ?? duration;
  if (!(from >= 0 && to > from && to <= duration + 1 / fps)) {
    throw new Stop(`from=${from} to=${to} does not fit: the film runs from 0 to ${duration} s.`);
  }
  if (options.sound) noteShortSound(options.sound, to);
  const total = Math.max(1, Math.round((to - from) * fps));
  const jobs = Math.min(pages.length, total);
  const folder = path.join(OUT, `parts-${process.pid}`);
  fs.mkdirSync(folder, { recursive: true });
  fs.mkdirSync(path.dirname(output), { recursive: true });
  try {
    console.log(`Drawing ${total} frames (${from} to ${to} s), ${samples} samples, ${jobs} at the same time`);
    const start = Date.now();
    const onFrame = progressPrinter(total);
    const parts = Array.from({ length: jobs }, (_, job) => `part-${job}.mp4`);
    await Promise.all(
      parts.map((name, job) => {
        const first = Math.floor((job * total) / jobs);
        const count = Math.floor(((job + 1) * total) / jobs) - first;
        const file = path.join(folder, name);
        return renderPart(pages[job], server, { job, file, first, count, from, fps, samples, onFrame });
      }),
    );
    const drawn = Date.now();
    await joinParts(folder, parts, output, { sound: options.sound, from, fps, seconds: total / fps });
    const frames = countFrames(output);
    if (frames !== total) throw new Stop(`${output} has ${frames} frames instead of ${total}.`);
    const megabytes = (fs.statSync(output).size / 1e6).toFixed(1);
    console.log(`Drawn in ${inSeconds(drawn - start)}, joined in ${inSeconds(Date.now() - drawn)}`);
    console.log(`${output}  ${frames} frames, ${(total / fps).toFixed(2)} s, ${megabytes} MB`);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

const inSeconds = (milliseconds) => `${(milliseconds / 1000).toFixed(0)} s`;

// ── Start ──────────────────────────────────────────────────────────────────────────────────────────────────

async function main(argv) {
  if (!argv.length) {
    console.log(USAGE);
    return;
  }
  const { command, page: pagePath, plain, options } = parseArguments(argv);
  const pageFile = path.join(ROOT, decodeURIComponent(new URL(pagePath, 'http://x/').pathname));
  if (!fs.existsSync(pageFile)) throw new Stop(`There is no page ${pageFile}`);

  let output, times;
  if (command === 'film') {
    if (plain.length !== 1 || !plain[0].endsWith('.mp4')) {
      throw new Stop('Give one output file that ends in .mp4, for example out/film.mp4.');
    }
    output = path.resolve(ROOT, plain[0]);
    options.sound &&= path.resolve(ROOT, options.sound);
    if (options.sound && !fs.existsSync(options.sound))
      throw new Stop(`There is no sound file ${options.sound}`);
    requireFfmpeg();
  } else {
    times = parseSeconds(plain);
  }
  if (command === 'sheet') {
    output = path.resolve(ROOT, options.out || `out/${outputName(pagePath)}-sheet.jpg`);
    if (!/\.jpe?g$/i.test(output)) throw new Stop('out= must end in .jpg, for example out=out/start.jpg.');
  }

  fs.mkdirSync(OUT, { recursive: true });
  const server = await startServer();
  let browser;
  try {
    browser = await openBrowser();
    // Pages of one browser are as fast as separate browsers and need a third less memory.
    const jobs = command === 'film' ? options.jobs : 1;
    const pages = await Promise.all(
      Array.from({ length: jobs }, () => openFilmPage(browser, server, pagePath)),
    );
    await printGraphicsCard(pages[0]);
    if (command === 'frame') await renderFrames(pages[0], server, pagePath, times, options);
    if (command === 'sheet') await renderSheet(pages[0], server, output, times, options);
    if (command === 'film') await renderFilm(pages, server, output, options);
  } finally {
    await browser?.close();
    server.close();
  }
}

main(process.argv.slice(2)).then(
  () => process.exit(0),
  (error) => {
    console.error(error instanceof Stop ? error.message : error);
    process.exit(1);
  },
);
